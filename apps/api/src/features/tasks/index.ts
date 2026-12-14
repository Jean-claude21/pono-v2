import { Hono } from 'hono';
import { z } from 'zod';
import { systemActor, type Actor, type AppEnv } from '../../platform/context.js';
import { withOrganization, type Client } from '../../platform/db.js';
import { AppError } from '../../platform/errors.js';
import { activeCredentials } from '../connections/index.js';
import { record } from '../journal/index.js';
import { isQuiet, summarySettings } from '../night/index.js';
import { isStopped, stoppedProjects } from '../minutes/index.js';
import { policyOf } from '../policy/index.js';
import { evaluateReleases, proposeFromDev } from '../releases/index.js';
import type { CodeHost, Issue, ProjectsDeps } from '../projects/index.js';
import { proposeNote } from '../business/index.js';
import type { ChangedFile } from '../releases/guards.js';
import {
  pausedProjects,
  timezoneOf,
  windowGate,
  type Gate,
  type OpenWindow,
} from '../windows/index.js';
import { localParts } from '../windows/domain.js';
import {
  EMPTY_PLAN,
  addDays,
  comparePlanned,
  isEmpty,
  makesCycle,
  planLine,
  waitsFor,
  type TaskPlan,
  type Waiting,
} from './plan.js';
import { raiseSignal, resolveSignal } from '../signals/index.js';
import { issueSource } from './source.js';
import {
  move,
  readCriteria,
  criteriaSection,
  TAKEABLE,
  TaskMoveRefused,
  type Criterion,
  type TaskMove,
  type TaskState,
} from './states.js';
import {
  failedLine,
  judge,
  keepVerify,
  type CheckStatus,
  type Shot,
  type TaskChecks,
  type VerifyOutcome,
} from './checks.js';

/**
 * Tasks and the night routine (056, D-066).
 *
 * The tasks are the project's code-host issues labelled « pono »: the person reads, writes, orders
 * and closes them there (a milestone's due date orders them). Pono keeps only how their execution
 * went (task_runs) and hands them to the assistant's scheduled routine one at a time:
 *   - one task per project per night, projects one after the other;
 *   - the earliest due first, then the oldest;
 *   - a task blocked, or out of attempts, goes back to the person, with a signal.
 * Nothing here polls: the issues are read when the routine or the console asks.
 */

export const LABEL = 'pono';
/** How long a project counts as « worked on tonight » once the routine took one of its tasks. */
const NIGHT_MS = 12 * 3_600_000;

/** 140 (T1): a task taken by a chat and left « in progress » this long, with no work of Pono's on it. */
export const STALE_MS = 6 * 3_600_000;

/**
 * Gives back to the queue what a chat took and never reported on (140): a task « running » or
 * « scheduled » for more than STALE_MS, with no job of Pono's running on it, is ready again. Not an
 * attempt; the journal says so. Without this, one forgotten task blocks every task that depends on it.
 */
export async function releaseStale(
  client: Client,
  actor: Actor,
  projectId: string,
  now: Date,
): Promise<number[]> {
  const { rows } = await client.query<{ number: number; state: 'running' | 'scheduled' }>(
    `SELECT r.number, r.state FROM task_runs r
     WHERE r.project_id = $1 AND r.state IN ('running', 'scheduled')
       AND NOT EXISTS (SELECT 1 FROM jobs j WHERE j.project_id = r.project_id AND j.number = r.number AND j.status = 'running')
       AND COALESCE((SELECT max(e.created_at) FROM task_events e WHERE e.project_id = r.project_id AND e.number = r.number), r.claimed_at, '-infinity') < $2`,
    [projectId, new Date(now.getTime() - STALE_MS)],
  );
  for (const r of rows) {
    await transition(
      client,
      actor,
      projectId,
      r.number,
      r.state === 'running' ? 'pause' : 'unclaim',
      {
        note: 'Prise sans nouvelles depuis plus de 6 heures : remise dans la file.',
      },
    );
    await record(client, {
      organizationId: actor.organizationId,
      projectId,
      action: 'task.released',
      actorPerson: actor.personId,
      channel: actor.channel,
      detail: { number: r.number, from: r.state },
    });
  }
  return rows.map((r) => r.number);
}

export type Outcome = 'done' | 'failed' | 'blocked';

export interface TaskView {
  projectId: string;
  project: string;
  number: number;
  /** How the person names it at its source: « #12 », or « ENG-12 » in a tracker (080). */
  ref: string;
  title: string;
  body: string;
  url: string;
  due: string | null;
  source: string;
  attempts: number;
  lastOutcome: Outcome | null;
  lastNote: string | null;
  lastAttemptAt: string | null;
  handedBack: boolean;
  /** Where the task stands (068): see states.ts for the moves. */
  state: TaskState;
  /** The checkboxes of the issue's « Critères » section. */
  criteria: Criterion[];
  /** The agent's report on its last attempt. */
  report: AttemptReport;
  durationSeconds: number | null;
  costMicros: number | null;
  commit: string | null;
  agentLogUrl: string | null;
  /** The person's word when they sent it back. */
  returnNote: string | null;
  /** Pono's checks on the last attempt (069); the captures are read apart (`…/shots`). */
  checks: (Omit<TaskChecks, 'shots'> & { shots: number }) | null;
  /** When the agent may take it, by when, after what (075). */
  plan: TaskPlan;
  /** What it waits for before the agent may take it, when it waits. */
  waiting: Waiting | null;
}

export interface AttemptReport {
  done?: string | undefined;
  doubts?: string | undefined;
  notDone?: string | undefined;
}

interface RunRow {
  number: number;
  source: string;
  attempts: number;
  claimed_at: Date | null;
  last_outcome: Outcome | null;
  last_note: string | null;
  last_attempt_at: Date | null;
  handed_back: boolean;
  state: TaskState;
  report: AttemptReport;
  duration_seconds: number | null;
  cost_micros: string | null;
  commit_sha: string | null;
  agent_log_url: string | null;
  return_note: string | null;
  checks: TaskChecks | null;
}

interface ProjectRow {
  id: string;
  name: string;
  repository: string;
}

/** task_runs without the verify captures, which only the shots route reads. */
const RUN_COLUMNS = `number, source, attempts, claimed_at, last_outcome, last_note, last_attempt_at,
  handed_back, state, report, duration_seconds, cost_micros, commit_sha, agent_log_url, return_note,
  CASE WHEN checks IS NULL THEN NULL
       ELSE jsonb_set(checks, '{shots}', COALESCE(
         (SELECT jsonb_agg(jsonb_build_object('device', e->>'device', 'image', ''))
          FROM jsonb_array_elements(checks->'shots') e), '[]'::jsonb)) END AS checks`;

export async function codeHost(
  deps: ProjectsDeps,
  actor: Actor,
): Promise<{ host: CodeHost; credential: string }> {
  const creds = await withOrganization(deps.pool, actor.organizationId, (client) =>
    activeCredentials(client, deps.sealer),
  );
  const host = deps.adapters.codeHosts.find((h) => creds.some((c) => c.provider === h.id));
  const credential = creds.find((c) => c.provider === host?.id)?.credential;
  if (!host || !credential)
    throw new AppError('connection.code_host_missing', 409, 'Connect your code host first.');
  if (!host.listIssues)
    throw new AppError('tasks.unsupported', 409, 'This code host does not hold tasks.');
  return { host, credential };
}

async function projectRow(client: Client, id: string): Promise<ProjectRow> {
  if (!z.uuid().safeParse(id).success)
    throw new AppError('project.not_found', 404, 'No such project.');
  const { rows } = await client.query<ProjectRow>(
    'SELECT id, name, repository FROM projects WHERE id = $1',
    [id],
  );
  if (!rows[0]) throw new AppError('project.not_found', 404, 'No such project.');
  return rows[0];
}

/** The earliest due first (no date last), then the oldest. */
export function byPriority(a: Issue, b: Issue): number {
  const da = a.due?.getTime() ?? Number.POSITIVE_INFINITY;
  const db = b.due?.getTime() ?? Number.POSITIVE_INFINITY;
  return da - db || a.createdAt.getTime() - b.createdAt.getTime() || a.number - b.number;
}

function view(
  p: ProjectRow,
  issue: Issue,
  run: RunRow | undefined,
  plan: TaskPlan = EMPTY_PLAN,
  waiting: Waiting | null = null,
): TaskView {
  const state: TaskState = run?.state ?? 'ready';
  return {
    projectId: p.id,
    project: p.name,
    number: issue.number,
    ref: issue.ref ?? `#${issue.number}`,
    title: issue.title,
    body: issue.body.slice(0, 4000),
    url: issue.url,
    due: issue.due?.toISOString() ?? null,
    source: run?.source ?? 'person',
    attempts: run?.attempts ?? 0,
    lastOutcome: run?.last_outcome ?? null,
    lastNote: run?.last_note ?? null,
    lastAttemptAt: run?.last_attempt_at?.toISOString() ?? null,
    handedBack: state === 'handed_back',
    state,
    criteria: readCriteria(issue.body),
    report: run?.report ?? {},
    durationSeconds: run?.duration_seconds ?? null,
    costMicros:
      run?.cost_micros === null || run?.cost_micros === undefined ? null : Number(run.cost_micros),
    commit: run?.commit_sha ?? null,
    agentLogUrl: run?.agent_log_url ?? null,
    returnNote: run?.return_note ?? null,
    checks: run?.checks ? { ...run.checks, shots: run.checks.shots.length } : null,
    plan,
    waiting,
  };
}

interface PlanRow {
  number: number;
  not_before: string | null;
  period_start: string | null;
  period_end: string | null;
  due: string | null;
  after: number[];
  window_id: string | null;
  position: number | null;
}

/** A project's plans (075), by task number. */
export async function readPlans(client: Client, projectId: string): Promise<Map<number, TaskPlan>> {
  const { rows } = await client.query<PlanRow>(
    `SELECT number, to_char(not_before, 'YYYY-MM-DD') AS not_before,
            to_char(period_start, 'YYYY-MM-DD') AS period_start,
            to_char(period_end, 'YYYY-MM-DD') AS period_end, to_char(due, 'YYYY-MM-DD') AS due,
            after, window_id, position
     FROM task_plans WHERE project_id = $1`,
    [projectId],
  );
  return new Map(
    rows.map((r) => [
      r.number,
      {
        notBefore: r.not_before,
        periodStart: r.period_start,
        periodEnd: r.period_end,
        due: r.due,
        after: r.after,
        windowId: r.window_id,
        position: r.position,
      },
    ]),
  );
}

/** The person's day now, in their time zone (UTC when unknown). */
export async function todayOf(client: Client, now: Date): Promise<string> {
  return localParts(now, await timezoneOf(client)).date;
}

/**
 * Orders the issues (075) and tells, for each, what it waits for: the routine's order and the
 * console's are the same.
 */
function planned(
  p: ProjectRow,
  issues: Issue[],
  runs: RunRow[],
  plans: Map<number, TaskPlan>,
  today: string,
  windowId: string | null,
): TaskView[] {
  const open = new Set(issues.map((i) => i.number));
  const states = new Map(runs.map((r) => [r.number, r.state]));
  return issues
    .map((issue) => ({ issue, plan: plans.get(issue.number) ?? EMPTY_PLAN }))
    .sort((a, b) => comparePlanned(a, b, today))
    .map(({ issue, plan }) =>
      view(
        p,
        issue,
        runs.find((r) => r.number === issue.number),
        plan,
        waitsFor(plan, { today, open, states, windowId }),
      ),
    );
}

/**
 * Moves a task (068): reads its state under a lock, asks `move`, writes the new state and one line
 * of history. A move the state does not allow is refused with 409.
 */
export async function transition(
  client: Client,
  actor: Actor,
  projectId: string,
  number: number,
  how: TaskMove,
  options: { note?: string | null; max?: number } = {},
): Promise<{ from: TaskState; to: TaskState; attempts: number }> {
  await client.query(
    `INSERT INTO task_runs (organization_id, project_id, number) VALUES ($1, $2, $3)
     ON CONFLICT (project_id, number) DO NOTHING`,
    [actor.organizationId, projectId, number],
  );
  const row = (
    await client.query<{ state: TaskState; attempts: number }>(
      'SELECT state, attempts FROM task_runs WHERE project_id = $1 AND number = $2 FOR UPDATE',
      [projectId, number],
    )
  ).rows[0]!;
  let to: TaskState;
  try {
    to = move(row.state, how, { used: row.attempts, max: options.max ?? Number.POSITIVE_INFINITY });
  } catch (e) {
    if (e instanceof TaskMoveRefused)
      throw new AppError('task.move_refused', 409, e.message, { from: e.from, move: e.move });
    throw e;
  }
  // A new attempt starts clean: the previous verdict and checks belonged to the previous one.
  await client.query(
    `UPDATE task_runs SET state = $3, handed_back = ($3 = 'handed_back'),
       verify_result = CASE WHEN $4 THEN NULL ELSE verify_result END,
       checks = CASE WHEN $4 THEN NULL ELSE checks END
     WHERE project_id = $1 AND number = $2`,
    [projectId, number, to, how === 'start'],
  );
  await client.query(
    `INSERT INTO task_events (organization_id, project_id, number, from_state, to_state, move, actor_person, channel, note)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      actor.organizationId,
      projectId,
      number,
      row.state,
      to,
      how,
      actor.channel === 'system' ? null : actor.personId,
      actor.channel,
      options.note?.slice(0, 2000) ?? null,
    ],
  );
  return { from: row.state, to, attempts: row.attempts };
}

/**
 * 136: the tasks the assistant's pushed work advances start (« En cours »), as when the routine takes
 * one. A task already further along stays where it is; a number the project does not have is said.
 */
export async function startTasks(
  deps: ProjectsDeps,
  actor: Actor,
  projectId: string,
  numbers: number[],
): Promise<{ number: number; state: TaskState | null }[]> {
  const known = new Set((await listTasks(deps, actor, projectId)).map((t) => t.number));
  const out: { number: number; state: TaskState | null }[] = [];
  for (const number of [...new Set(numbers)]) {
    if (!known.has(number)) {
      out.push({ number, state: null });
      continue;
    }
    const state = await withOrganization(deps.pool, actor.organizationId, async (client) => {
      const now = await client.query<{ state: TaskState }>(
        'SELECT state FROM task_runs WHERE project_id = $1 AND number = $2',
        [projectId, number],
      );
      const from = now.rows[0]?.state ?? 'ready';
      if (from !== 'ready' && from !== 'scheduled' && from !== 'returned') return from;
      return (await transition(client, actor, projectId, number, 'start')).to;
    });
    out.push({ number, state });
  }
  return out;
}

/**
 * 138: a release that reached production finishes the plan tasks it names: each is accepted, its
 * issue closed with a word saying which release carried it. A task already accepted keeps its state
 * and only has its issue closed; the code host being away leaves the state right.
 */
export async function shipTasks(
  deps: ProjectsDeps,
  actor: Actor,
  projectId: string,
  numbers: number[],
  release: number,
): Promise<number[]> {
  const shipped: number[] = [];
  for (const number of [...new Set(numbers)]) {
    const moved = await withOrganization(deps.pool, actor.organizationId, async (client) => {
      const now = await client.query<{ state: TaskState }>(
        'SELECT state FROM task_runs WHERE project_id = $1 AND number = $2',
        [projectId, number],
      );
      if (now.rows[0]?.state === 'accepted') return false;
      // A number the project's runs never saw is still a task of the plan: it starts at ready.
      await transition(client, actor, projectId, number, 'ship', {
        note: `Mise en ligne n° ${release}`,
      });
      await record(client, {
        organizationId: actor.organizationId,
        projectId,
        action: 'task.shipped',
        actorPerson: actor.personId,
        channel: actor.channel,
        detail: { number, release },
      });
      return true;
    });
    if (moved) shipped.push(number);
    const source = await issueSource(deps, actor, projectId).catch(() => null);
    await source
      ?.comment(
        number,
        `Pono · livrée en production avec la mise en ligne n° ${release}. Shipped to production with release #${release}.`,
      )
      .catch(() => undefined);
    await source?.close?.(number).catch(() => undefined);
  }
  return shipped;
}

/** A project's open tasks, in the order the routine takes them. */
/**
 * 141 (P1): what to tell the assistant when a release names no plan task while some are open: they
 * would stay open forever, and Pono's agent would redo work already live. Null when none is open.
 */
export function openTasksHint(
  tasks: Pick<TaskView, 'number' | 'title' | 'state'>[],
): string | null {
  const open = tasks.filter((t) => t.state !== 'accepted').slice(0, 15);
  if (!open.length) return null;
  return `This release names no plan task, and these are open: ${open
    .map((t) => `#${t.number} ${t.title}`)
    .join(
      ' · ',
    )}. Before the person says yes, call propose_release again with tasks: the numbers this release finishes, so they close once it is live and nobody works on them again.`;
}

export async function listTasks(
  deps: ProjectsDeps,
  actor: Actor,
  projectId: string,
): Promise<TaskView[]> {
  const { p, runs, plans, today, gate } = await withOrganization(
    deps.pool,
    actor.organizationId,
    async (client) => {
      const p = await projectRow(client, projectId);
      return {
        p,
        runs: (
          await client.query<RunRow>(`SELECT ${RUN_COLUMNS} FROM task_runs WHERE project_id = $1`, [
            p.id,
          ])
        ).rows,
        plans: await readPlans(client, p.id),
        today: await todayOf(client, deps.now()),
        gate: await windowGate(client, deps.now()),
      };
    },
  );
  const issues = await (await issueSource(deps, actor, p.id)).list(LABEL);
  const windowId = !gate.free && gate.window ? gate.window.id : null;
  return planned(p, issues, runs, plans, today, windowId);
}

/**
 * Adds a task: an issue labelled « pono » on the project's repository. `source` names where it
 * comes from: « person » (the console), « chat » (the person asked their assistant), or the
 * assistant's other source (« linear », « notion »…), allowed only when the rules let it.
 */
export async function addTask(
  deps: ProjectsDeps,
  actor: Actor,
  projectId: string,
  input: {
    title: string;
    detail?: string | undefined;
    source: string;
    reference?: string | undefined;
    /** A signal this task answers (059): one task per signal, from the person's own services. */
    signalId?: string | undefined;
    /** What « done » means, as checkboxes the agent ticks (068). */
    criteria?: string[] | undefined;
  },
): Promise<TaskView & { existing?: boolean }> {
  const source = input.signalId
    ? 'signal'
    : input.source.trim().toLowerCase().slice(0, 60) || 'person';
  const reference = input.signalId ?? input.reference;
  const p = await withOrganization(deps.pool, actor.organizationId, async (client) => {
    if (input.signalId) {
      const signal = (
        await client.query<{ project_id: string | null; task: number | null }>(
          "SELECT project_id, (detail->>'task')::int AS task FROM signals WHERE id = $1",
          [input.signalId],
        )
      ).rows[0];
      if (!signal) throw new AppError('signal.not_found', 404, 'No such signal.');
      if (signal.project_id && signal.project_id !== projectId)
        throw new AppError('request.invalid', 400, 'This signal belongs to another project.');
      if (signal.task !== null)
        throw new AppError('task.exists', 409, 'This signal already has its task.', {
          number: signal.task,
        });
    } else if (!['person', 'chat'].includes(source)) {
      const policy = await policyOf(client);
      if (policy.external_sources.value === false)
        throw new AppError(
          'policy.external_off',
          403,
          'The person does not let tasks come from other sources.',
        );
    }
    return projectRow(client, projectId);
  });
  const tasks = await issueSource(deps, actor, p.id);
  // 138: the same task is never opened twice. An open task with the same title (case, spaces and
  // punctuation aside) is the one asked for: it is answered as it is, marked existing.
  const same = sameTitle(input.title);
  const open = !input.signalId ? await tasks.list(LABEL).catch(() => [] as Issue[]) : [];
  const twin = open.find((i) => sameTitle(i.title) === same);
  if (twin) return { ...view(p, twin, undefined), source, existing: true };
  const origin =
    source === 'person'
      ? ''
      : `\n\n---\nAdded through Pono · source: ${source}${reference ? ` (${reference.slice(0, 200)})` : ''}`;
  const issue = await tasks.create({
    title: input.title.slice(0, 200),
    body: [(input.detail ?? '').slice(0, 6000), criteriaSection(input.criteria ?? [])]
      .filter(Boolean)
      .join('\n\n')
      .concat(origin)
      .trim(),
    labels: [LABEL],
  });
  await withOrganization(deps.pool, actor.organizationId, async (client) => {
    await client.query(
      `INSERT INTO task_runs (organization_id, project_id, number, source, title) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (project_id, number) DO UPDATE SET source = EXCLUDED.source, title = EXCLUDED.title`,
      [actor.organizationId, p.id, issue.number, source, issue.title.slice(0, 200)],
    );
    if (input.signalId)
      await client.query(
        `UPDATE signals SET detail = detail || jsonb_build_object('task', $2::int) WHERE id = $1`,
        [input.signalId, issue.number],
      );
    await record(client, {
      organizationId: actor.organizationId,
      projectId: p.id,
      action: 'task.added',
      actorPerson: actor.personId,
      channel: actor.channel,
      detail: { number: issue.number, source },
    });
  });
  return { ...view(p, issue, undefined), source };
}

/** 138: a title as compared for twins: lower case, letters and digits only, accents kept apart. */
export function sameTitle(title: string): string {
  return title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * The next task for the routine: across the organization's projects, one per project per night,
 * the first ready one by priority. Marks it taken, so the next call moves to another project.
 * Answers null when nothing is left tonight.
 */
export async function nextTask(
  deps: ProjectsDeps,
  actor: Actor,
  options: { only?: string[] } = {},
): Promise<
  { task: TaskView; attemptsLeft: number; window: OpenWindow | null } | { task: null; gate: Gate }
> {
  const now = deps.now();
  const { projects, max, gate, spent } = await withOrganization(
    deps.pool,
    actor.organizationId,
    async (client) => ({
      // 071: inside an open window only, once the person has set one.
      gate: await windowGate(client, now),
      // Projects the routine has not touched tonight, the least recently worked first.
      projects: (
        await client.query<ProjectRow>(
          `SELECT p.id, p.name, p.repository FROM projects p
           LEFT JOIN LATERAL (SELECT max(claimed_at) AS last FROM task_runs t WHERE t.project_id = p.id) t ON true
           WHERE $2 OR t.last IS NULL OR t.last < $1
           ORDER BY t.last NULLS FIRST, p.name`,
          // 072: Pono's own launch runs one task at a time per project, a new one each hour.
          [new Date(now.getTime() - NIGHT_MS), !!options.only],
        )
      ).rows,
      paused: await pausedProjects(client, now),
      // 074: a spent month (the account's or a project's budget) gives no task.
      stopped: await stoppedProjects(client, now),
      max: Number((await policyOf(client)).max_attempts.value),
    }),
  ).then(({ projects, paused, stopped, ...rest }) => ({
    ...rest,
    spent: stopped === 'all',
    projects: projects.filter((p) => !paused.has(p.id) && !isStopped(stopped, p.id)),
  }));
  if (spent) return { task: null, gate: { free: false, window: null, reason: 'budget' } };
  if (!gate.free && !gate.window) return { task: null, gate };
  const window = gate.free ? null : gate.window;
  const allowed = window?.projects
    ? projects.filter((p) => window.projects!.includes(p.id))
    : projects;
  // 072: Pono's own launch narrows to the projects it can start a sandbox for.
  const only = options.only;
  const eligible = only ? allowed.filter((p) => only.includes(p.id)) : allowed;
  if (!eligible.length) return { task: null, gate };
  for (const p of eligible) {
    const issues = await issueSource(deps, actor, p.id)
      .then((tasks) => tasks.list(LABEL))
      .catch(() => [] as Issue[]);
    if (!issues.length) continue;
    const { runs, plans, today } = await withOrganization(
      deps.pool,
      actor.organizationId,
      async (client) => ({
        // 140: what a chat took and forgot goes back first, so it no longer blocks the plan.
        released: await releaseStale(client, actor, p.id, now),
        runs: (
          await client.query<RunRow>(`SELECT ${RUN_COLUMNS} FROM task_runs WHERE project_id = $1`, [
            p.id,
          ])
        ).rows,
        plans: await readPlans(client, p.id),
        today: await todayOf(client, now),
      }),
    );
    // 075: in the planned order, only what may start now (date, span, dependencies, window).
    const ready = planned(p, issues, runs, plans, today, window?.id ?? null).find(
      (t) => TAKEABLE.includes(t.state) && t.attempts < max && t.waiting === null,
    );
    if (!ready) continue;
    const state = await withOrganization(deps.pool, actor.organizationId, async (client) => {
      await client.query(
        `INSERT INTO task_runs (organization_id, project_id, number, claimed_at, title) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (project_id, number) DO UPDATE SET claimed_at = EXCLUDED.claimed_at, title = EXCLUDED.title`,
        [actor.organizationId, p.id, ready.number, deps.now(), ready.title.slice(0, 200)],
      );
      await transition(client, actor, p.id, ready.number, 'claim');
      return (await transition(client, actor, p.id, ready.number, 'start')).to;
    });
    return { task: { ...ready, state }, attemptsLeft: max - ready.attempts, window };
  }
  return { task: null, gate };
}

/**
 * How an attempt went (056, 068). The note is written on the issue, so the person reads it where the
 * task lives. Done goes to verifying, then to the person's decision; failed goes back to ready while
 * attempts are left; blocked, or out of attempts, goes back to the person with a signal.
 */
export async function reportAttempt(
  deps: ProjectsDeps,
  actor: Actor,
  projectId: string,
  input: {
    number: number;
    outcome: Outcome;
    note: string;
    report?: AttemptReport | undefined;
    durationSeconds?: number | undefined;
    costMicros?: number | undefined;
    commit?: string | undefined;
    agentLogUrl?: string | undefined;
    /** One thing the next agent on this project should know (084). */
    lesson?: string | undefined;
    /** 142: the criteria the agent checked itself, word for word. */
    met?: string[] | undefined;
  },
): Promise<{
  handedBack: boolean;
  attempts: number;
  state: TaskState;
  checks: Omit<TaskChecks, 'shots'> | null;
  next: string;
}> {
  const note = input.note.trim().slice(0, 2000);
  // 142: what the agent says it checked counts for the criteria, kept before they are read.
  if (input.outcome === 'done' && input.met?.length)
    await withOrganization(deps.pool, actor.organizationId, (client) =>
      client.query(
        `INSERT INTO task_runs (organization_id, project_id, number, criteria_met) VALUES ($1, $2, $3, $4)
         ON CONFLICT (project_id, number) DO UPDATE SET criteria_met = EXCLUDED.criteria_met`,
        [
          actor.organizationId,
          projectId,
          input.number,
          (input.met ?? []).slice(0, 20).map((m) => m.slice(0, 300)),
        ],
      ),
    );
  // A done attempt is checked against the task's criteria: read them before the transaction.
  const criteria =
    input.outcome === 'done' ? await criteriaOf(deps, actor, projectId, input.number) : [];
  const report: AttemptReport = Object.fromEntries(
    Object.entries(input.report ?? {})
      .filter(([, v]) => typeof v === 'string' && v.trim())
      .map(([k, v]) => [k, String(v).trim().slice(0, 2000)]),
  );
  const { p, state, attempts, max, checks } = await withOrganization(
    deps.pool,
    actor.organizationId,
    async (client) => {
      const p = await projectRow(client, projectId);
      const max = Number((await policyOf(client)).max_attempts.value);
      await client.query(
        `INSERT INTO task_runs (organization_id, project_id, number) VALUES ($1, $2, $3)
         ON CONFLICT (project_id, number) DO NOTHING`,
        [actor.organizationId, p.id, input.number],
      );
      const current = (
        await client.query<{ state: TaskState }>(
          'SELECT state FROM task_runs WHERE project_id = $1 AND number = $2',
          [p.id, input.number],
        )
      ).rows[0]!.state;
      // An assistant working outside the routine reports without having been handed the task.
      if (TAKEABLE.includes(current)) await transition(client, actor, p.id, input.number, 'start');
      const { rows } = await client.query<{ attempts: number }>(
        `UPDATE task_runs SET attempts = attempts + 1, last_outcome = $3, last_note = $4, last_attempt_at = $5,
           report = $6, duration_seconds = $7, cost_micros = $8, commit_sha = $9, agent_log_url = $10
         WHERE project_id = $1 AND number = $2 RETURNING attempts`,
        [
          p.id,
          input.number,
          input.outcome,
          note,
          deps.now(),
          report,
          input.durationSeconds ?? null,
          input.costMicros ?? null,
          input.commit?.slice(0, 64) ?? null,
          input.agentLogUrl?.slice(0, 500) ?? null,
        ],
      );
      const attempts = rows[0]!.attempts;
      let state: TaskState;
      let checks: TaskChecks | null = null;
      if (input.outcome === 'done') {
        await transition(client, actor, p.id, input.number, 'report_done', { note });
        // 069: Pono judges the attempt on the verdict taken while it ran, or waits for one.
        const verify = await verifyDuringAttempt(client, p.id, input.number);
        checks = judge({
          verify,
          criteria,
          hasServer: await hasServer(client, p.id),
          at: deps.now(),
        });
        state = checks ? await settle(client, actor, p.id, input.number, checks, max) : 'verifying';
      } else
        state = (
          await transition(
            client,
            actor,
            p.id,
            input.number,
            input.outcome === 'blocked' ? 'report_blocked' : 'report_failed',
            { note, max },
          )
        ).to;
      const back = state === 'handed_back';
      if (state === 'verifying') return { p, state, attempts, max, checks };
      await record(client, {
        organizationId: actor.organizationId,
        projectId: p.id,
        action: back ? 'task.handed_back' : `task.${input.outcome}`,
        actorPerson: actor.personId,
        channel: actor.channel,
        detail: { number: input.number, attempts },
      });
      if (back)
        await raiseSignal(client, {
          organizationId: actor.organizationId,
          projectId: p.id,
          source: 'pono',
          kind: 'task',
          fingerprint: `task:${p.id}:${input.number}`,
          title: `${p.name} #${input.number}: ${note.slice(0, 200)}`,
          level: 'warn',
          detail: { number: input.number, project: p.name, outcome: input.outcome },
        });
      return { p, state, attempts, max, checks };
    },
  );
  // 084: what the agent learnt, proposed for the project's instructions; the person accepts it.
  if (input.lesson?.trim())
    await withOrganization(deps.pool, actor.organizationId, (client) =>
      proposeNote(client, actor.organizationId, p.id, input.number, input.lesson!),
    ).catch(() => undefined);
  const failed = checks?.verdict === 'red' ? failedLine(checks) : '';
  const next =
    state === 'verifying'
      ? 'Pono checks before the person decides: call verify on this project now. A green verdict sends the task to the person; a red one sends it back to you.'
      : failed
        ? `Pono's checks failed, the task is not done: ${failed}. ${state === 'handed_back' ? 'It went back to the person.' : 'Fix it on the next attempt.'}`
        : state === 'to_decide'
          ? 'Checked: the task waits for the person’s decision. Tell them in one sentence what changed.'
          : state === 'handed_back'
            ? 'The task went back to the person: say plainly what blocks it.'
            : 'The routine will try again on a later night.';
  if (state === 'verifying') return { handedBack: false, attempts, state, checks: null, next };
  if (state === 'to_decide')
    await whenTaskReady(deps, actor.organizationId, projectId, input.number).catch(() => undefined);
  const head =
    state === 'to_decide'
      ? 'Pono · essai réussi et vérifié, en attente de ta décision. Attempt done and checked, waiting for your decision.'
      : failed && state !== 'handed_back'
        ? `Pono · essai ${attempts} sur ${max} : les contrôles ont échoué, la routine réessaiera. Attempt ${attempts} of ${max}: the checks failed, the routine tries again.\n\n${failed}`
        : state === 'handed_back'
          ? `Pono · rendue après ${attempts} essai(s), elle t'attend. Handed back to you after ${attempts} attempt(s).`
          : `Pono · essai ${attempts} sur ${max} sans succès, la routine réessaiera. Attempt ${attempts} of ${max} did not succeed; the routine tries again.`;
  const lines = [
    report.done && `**Fait / Done** : ${report.done}`,
    report.doubts && `**Doutes / Doubts** : ${report.doubts}`,
    report.notDone && `**Non fait / Not done** : ${report.notDone}`,
  ].filter(Boolean);
  await issueSource(deps, actor, p.id)
    .then((tasks) => tasks.comment(input.number, [head, note, ...lines].join('\n\n')))
    .catch(() => undefined);
  return {
    handedBack: state === 'handed_back',
    attempts,
    state,
    checks: checks && { verdict: checks.verdict, steps: checks.steps, at: checks.at },
    next,
  };
}

/** 142: a criterion's words, compared without case, accents or punctuation. */
const criterionKey = (text: string): string => sameTitle(text);

/**
 * 142: the issue's criteria, each met when ticked on the issue OR named by the agent as checked
 * (`met`, from its report): no agent can tick an issue's boxes.
 */
export function withMet(
  criteria: Criterion[],
  met: readonly string[] | null | undefined,
): Criterion[] {
  const said = new Set((met ?? []).map(criterionKey).filter(Boolean));
  return criteria.map((c) => (c.done || said.has(criterionKey(c.text)) ? { ...c, done: true } : c));
}

/** The task's criteria, read from its issue, with those the agent reported met; none when unread. */
async function criteriaOf(
  deps: ProjectsDeps,
  actor: Actor,
  projectId: string,
  number: number,
): Promise<Criterion[]> {
  try {
    const issue = (await (await issueSource(deps, actor, projectId)).list(LABEL)).find(
      (i) => i.number === number,
    );
    if (!issue) return [];
    const met = await withOrganization(
      deps.pool,
      actor.organizationId,
      async (client) =>
        (
          await client.query<{ criteria_met: string[] | null }>(
            'SELECT criteria_met FROM task_runs WHERE project_id = $1 AND number = $2',
            [projectId, number],
          )
        ).rows[0]?.criteria_met ?? null,
    );
    return withMet(readCriteria(issue.body), met);
  } catch {
    return [];
  }
}

async function hasServer(client: Client, projectId: string): Promise<boolean> {
  const { rows } = await client.query(
    "SELECT 1 FROM project_servers WHERE project_id = $1 AND status <> 'released' LIMIT 1",
    [projectId],
  );
  return rows.length > 0;
}

/**
 * The verdict taken while this attempt ran. An assistant working outside the routine may verify
 * before it reports (the task was not running yet): its project's verdict of the last hour counts.
 */
async function verifyDuringAttempt(
  client: Client,
  projectId: string,
  number: number,
): Promise<VerifyOutcome | null> {
  const own = (
    await client.query<{ verify_result: VerifyOutcome | null }>(
      'SELECT verify_result FROM task_runs WHERE project_id = $1 AND number = $2',
      [projectId, number],
    )
  ).rows[0]?.verify_result;
  if (own) return own;
  const { rows } = await client.query<{
    detail: {
      verdict?: 'green' | 'red';
      steps?: { step: string; status: CheckStatus; summary: string }[];
    };
    created_at: Date;
  }>(
    `SELECT detail, created_at FROM journal
     WHERE project_id = $1 AND action = 'code.verified' AND created_at > now() - interval '1 hour'
       AND created_at >= (SELECT coalesce(max(created_at), '-infinity') FROM task_events
                          WHERE project_id = $1 AND number = $2 AND move IN ('accept', 'return'))
     ORDER BY created_at DESC LIMIT 1`,
    [projectId, number],
  );
  const row = rows[0];
  if (!row?.detail.verdict) return null;
  return keepVerify({
    verdict: row.detail.verdict,
    steps: row.detail.steps ?? [],
    at: row.created_at,
  });
}

/** Writes the checks with the task and moves it: green to the person, red back to the routine. */
async function settle(
  client: Client,
  actor: Actor,
  projectId: string,
  number: number,
  checks: TaskChecks,
  max: number,
): Promise<TaskState> {
  await client.query('UPDATE task_runs SET checks = $3 WHERE project_id = $1 AND number = $2', [
    projectId,
    number,
    checks,
  ]);
  return checks.verdict === 'green'
    ? (await transition(client, actor, projectId, number, 'checks_green')).to
    : (
        await transition(client, actor, projectId, number, 'checks_red', {
          note: failedLine(checks),
          max,
        })
      ).to;
}

/**
 * After every `verify` (069): the verdict is kept with the project's attempt under way, and a task
 * that waited in « Vérification » moves on, to the person when green, back to the routine when red.
 */
export async function recordVerify(
  deps: ProjectsDeps,
  actor: Actor,
  projectId: string,
  result: {
    verdict: 'green' | 'red';
    steps: { step: string; status: CheckStatus; summary: string }[];
    shots?: Shot[] | undefined;
  },
): Promise<{ settled: { number: number; state: TaskState }[] }> {
  const outcome = keepVerify({ ...result, at: deps.now() });
  const waiting = await withOrganization(deps.pool, actor.organizationId, async (client) => {
    const { rows } = await client.query<{ number: number; state: TaskState }>(
      `UPDATE task_runs SET verify_result = $2
       WHERE project_id = $1 AND state IN ('running', 'verifying')
       RETURNING number, state`,
      [projectId, outcome],
    );
    return rows.filter((r) => r.state === 'verifying').map((r) => r.number);
  });
  const settled: { number: number; state: TaskState }[] = [];
  for (const number of waiting) {
    const criteria = await criteriaOf(deps, actor, projectId, number);
    const state = await withOrganization(deps.pool, actor.organizationId, async (client) => {
      const current = (
        await client.query<{ state: TaskState }>(
          'SELECT state FROM task_runs WHERE project_id = $1 AND number = $2 FOR UPDATE',
          [projectId, number],
        )
      ).rows[0]?.state;
      if (current !== 'verifying') return null;
      const max = Number((await policyOf(client)).max_attempts.value);
      const checks = judge({ verify: outcome, criteria, hasServer: true, at: deps.now() })!;
      const to = await settle(client, actor, projectId, number, checks, max);
      await record(client, {
        organizationId: actor.organizationId,
        projectId,
        action:
          to === 'to_decide'
            ? 'task.done'
            : to === 'handed_back'
              ? 'task.handed_back'
              : 'task.checks_failed',
        actorPerson: actor.personId,
        channel: actor.channel,
        detail: { number, checks: checks.verdict },
      });
      return to;
    });
    if (state) settled.push({ number, state });
    if (state === 'to_decide')
      await whenTaskReady(deps, actor.organizationId, projectId, number).catch(() => undefined);
  }
  return { settled };
}

/**
 * A task reached « to decide » (104). With the person's rule « accept when green », Pono accepts it,
 * proposes dev for release and lets the project's release rule decide (Auto ships, Ask waits);
 * otherwise the person is told at once.
 */
export async function whenTaskReady(
  deps: ProjectsDeps,
  organizationId: string,
  projectId: string,
  number: number,
): Promise<void> {
  const auto = await withOrganization(
    deps.pool,
    organizationId,
    async (client) => (await policyOf(client)).auto_accept.value === true,
  );
  if (!auto) {
    await tellTaskReady(deps, organizationId, projectId, number);
    return;
  }
  const system = systemActor(organizationId);
  await decideTask(deps, system, projectId, number, {
    verdict: 'accept',
    note: 'Acceptée par ta règle : les contrôles sont verts. Accepted by your rule: the checks are green.',
  });
  const proposed = await proposeFromDev(deps, system, projectId).catch(() => null);
  // 138: the release carries the task it was proposed for, and closes it once in production.
  if (proposed)
    await evaluateReleases(deps, system, projectId, {
      tasks: { number: proposed.number, list: [number] },
    }).catch(() => undefined);
  await tellTaskReady(deps, organizationId, projectId, number, true);
}

/**
 * A task waits for the person's decision (104): one short email at once, with the way to it, the
 * verdict and the preview. In the quiet hours it waits for the morning summary instead (D-067).
 */
export async function tellTaskReady(
  deps: ProjectsDeps,
  organizationId: string,
  projectId: string,
  number: number,
  accepted = false,
): Promise<boolean> {
  if (!deps.notifier || !deps.publicUrl) return false;
  const facts = await withOrganization(deps.pool, organizationId, async (client) => {
    if (isQuiet(await summarySettings(client), deps.now())) return null;
    const row = (
      await client.query<{ name: string; title: string | null; note: string | null }>(
        `SELECT p.name, t.title, t.last_note AS note FROM task_runs t JOIN projects p ON p.id = t.project_id
         WHERE t.project_id = $1 AND t.number = $2 AND t.state = $3`,
        [projectId, number, accepted ? 'accepted' : 'to_decide'],
      )
    ).rows[0];
    if (!row) return null;
    const to = (
      await client.query<{ email: string }>('SELECT email FROM organization_recipients($1)', [
        organizationId,
      ])
    ).rows.map((r) => r.email);
    return to.length ? { ...row, to } : null;
  });
  if (!facts) return false;
  const task = `${facts.title ?? `#${number}`} (${facts.name})`;
  const open = `${deps.publicUrl}/decide`;
  const preview = `${deps.publicUrl}/v1/projects/${projectId}/preview`;
  await deps.notifier.send({
    to: facts.to,
    subject: accepted
      ? `Pono : une tâche est acceptée · A task was accepted`
      : `Pono : une tâche t'attend · A task is waiting for you`,
    text: [
      accepted
        ? `Contrôles verts : Pono a accepté ta tâche selon ta règle, et l'a proposée à la mise en ligne : ${task}.`
        : `Ta tâche est prête et les contrôles sont verts : ${task}.`,
      ...(facts.note ? [facts.note] : []),
      '',
      `Décider (captures, changements) : ${open}`,
      `Voir l'aperçu : ${preview}`,
      '',
      'In English',
      accepted
        ? `Green checks: Pono accepted your task by your rule, and proposed its release: ${task}.`
        : `Your task is ready and the checks are green: ${task}.`,
      `Decide (captures, changes): ${open}`,
      `See the preview: ${preview}`,
    ].join('\n'),
  });
  return true;
}

/** The captures Pono took when it checked the last attempt (069). */
export async function taskShots(
  deps: ProjectsDeps,
  actor: Actor,
  projectId: string,
  number: number,
): Promise<{ shots: Shot[] }> {
  return withOrganization(deps.pool, actor.organizationId, async (client) => {
    await projectRow(client, projectId);
    const { rows } = await client.query<{ shots: Shot[] | null }>(
      "SELECT checks->'shots' AS shots FROM task_runs WHERE project_id = $1 AND number = $2",
      [projectId, number],
    );
    return { shots: rows[0]?.shots ?? [] };
  });
}

/**
 * The agent's subscription hit its limit (102): the task goes back to the queue with a word for the
 * person, and the attempt is not counted. It leaves at the next window, once the limit is lifted.
 */
export async function pauseAttempt(
  deps: ProjectsDeps,
  actor: Actor,
  projectId: string,
  number: number,
  note: string,
): Promise<void> {
  await withOrganization(deps.pool, actor.organizationId, async (client) => {
    const p = await projectRow(client, projectId);
    await transition(client, actor, p.id, number, 'pause', { note });
    await client.query(
      `UPDATE task_runs SET last_note = $3, last_attempt_at = $4, claimed_at = NULL
       WHERE project_id = $1 AND number = $2`,
      [p.id, number, note.slice(0, 2000), deps.now()],
    );
  });
}

/** The person gives a task back to the routine (056): its attempts start over. */
export async function retryTask(
  deps: ProjectsDeps,
  actor: Actor,
  projectId: string,
  number: number,
): Promise<void> {
  await withOrganization(deps.pool, actor.organizationId, async (client) => {
    const p = await projectRow(client, projectId);
    const current = (
      await client.query<{ state: TaskState }>(
        'SELECT state FROM task_runs WHERE project_id = $1 AND number = $2',
        [p.id, number],
      )
    ).rows[0]?.state;
    await transition(client, actor, p.id, number, current === 'later' ? 'resume' : 'retry');
    await client.query(
      `UPDATE task_runs SET attempts = 0, last_outcome = NULL, claimed_at = NULL
       WHERE project_id = $1 AND number = $2`,
      [p.id, number],
    );
    await resolveSignal(client, `task:${p.id}:${number}`);
    await record(client, {
      organizationId: actor.organizationId,
      projectId: p.id,
      action: 'task.retried',
      actorPerson: actor.personId,
      channel: actor.channel,
      detail: { number },
    });
  });
}

export type Verdict = 'accept' | 'return' | 'later' | 'resume';

/**
 * The person decides a task (068): accept it, send it back with a word for the agent, put it off,
 * or bring it back from later. The word is written on the issue.
 */
export async function decideTask(
  deps: ProjectsDeps,
  actor: Actor,
  projectId: string,
  number: number,
  input: { verdict: Verdict; note?: string | undefined },
): Promise<{ state: TaskState }> {
  const note = input.note?.trim().slice(0, 2000) || null;
  if (input.verdict === 'return' && !note)
    throw new AppError('request.invalid', 400, 'Say what to change when sending a task back.');
  const { p, to } = await withOrganization(deps.pool, actor.organizationId, async (client) => {
    const p = await projectRow(client, projectId);
    const { to } = await transition(client, actor, p.id, number, input.verdict, { note });
    if (input.verdict === 'return')
      await client.query(
        `UPDATE task_runs SET return_note = $3, attempts = 0, claimed_at = NULL
         WHERE project_id = $1 AND number = $2`,
        [p.id, number, note],
      );
    if (input.verdict === 'resume')
      await client.query(
        'UPDATE task_runs SET attempts = 0, claimed_at = NULL WHERE project_id = $1 AND number = $2',
        [p.id, number],
      );
    await record(client, {
      organizationId: actor.organizationId,
      projectId: p.id,
      action: `task.${input.verdict === 'return' ? 'returned' : input.verdict === 'accept' ? 'accepted' : input.verdict === 'later' ? 'postponed' : 'resumed'}`,
      actorPerson: actor.personId,
      channel: actor.channel,
      detail: { number },
    });
    return { p, to };
  });
  // The word on the issue is a courtesy: the decision stands even when the code host is away.
  if (input.verdict === 'accept' || input.verdict === 'return') {
    const head =
      input.verdict === 'accept'
        ? 'Pono · acceptée. Accepted.'
        : 'Pono · renvoyée à l’agent. Sent back to the agent.';
    await issueSource(deps, actor, p.id)
      .then((tasks) => tasks.comment(number, note ? `${head}\n\n${note}` : head))
      .catch(() => undefined);
  }
  return { state: to };
}

export interface TaskEvent {
  from: TaskState;
  to: TaskState;
  move: TaskMove;
  channel: string;
  note: string | null;
  at: string;
}

/** A task's history (068), oldest first. */
export async function taskHistory(
  deps: ProjectsDeps,
  actor: Actor,
  projectId: string,
  number: number,
): Promise<TaskEvent[]> {
  return withOrganization(deps.pool, actor.organizationId, async (client) => {
    const p = await projectRow(client, projectId);
    const { rows } = await client.query<{
      from_state: TaskState;
      to_state: TaskState;
      move: TaskMove;
      channel: string;
      note: string | null;
      created_at: Date;
    }>(
      `SELECT from_state, to_state, move, channel, note, created_at FROM task_events
       WHERE project_id = $1 AND number = $2 ORDER BY id`,
      [p.id, number],
    );
    return rows.map((r) => ({
      from: r.from_state,
      to: r.to_state,
      move: r.move,
      channel: r.channel,
      note: r.note,
      at: r.created_at.toISOString(),
    }));
  });
}

const PATCH_MAX = 20_000;

/**
 * One task in full (070), to decide without opening the code host: the task, its history, and what
 * its last attempt changed (the commit the agent reported), each file's diff cut at 20 kB.
 */
export const planInput = z.object({
  notBefore: z.iso.date().nullable().optional(),
  periodStart: z.iso.date().nullable().optional(),
  periodEnd: z.iso.date().nullable().optional(),
  due: z.iso.date().nullable().optional(),
  after: z.array(z.number().int().positive()).max(20).optional(),
  windowId: z.uuid().nullable().optional(),
  position: z.number().int().min(1).max(100_000).nullable().optional(),
});

/**
 * Plans a task (075): only the fields given change, null clears one. The plan is written on the
 * issue in one line, best effort: the plan stands without the code host.
 */
export async function planTask(
  deps: ProjectsDeps,
  actor: Actor,
  projectId: string,
  number: number,
  input: z.infer<typeof planInput>,
  /** A task Pono has just opened: the code host may not list it yet (134, real test). */
  opened?: { title: string },
): Promise<{ plan: TaskPlan; line: string }> {
  const task = opened
    ? { title: opened.title, plan: EMPTY_PLAN }
    : (await listTasks(deps, actor, projectId)).find((t) => t.number === number);
  if (!task) throw new AppError('task.not_found', 404, 'No such open task in this project.');
  const plan: TaskPlan = { ...task.plan };
  for (const key of Object.keys(input) as (keyof typeof input)[]) {
    const value = input[key];
    if (value === undefined) continue;
    (plan as unknown as Record<string, unknown>)[key] =
      key === 'after' ? [...new Set(value as number[])] : value;
  }
  if (plan.periodStart && plan.periodEnd && plan.periodEnd < plan.periodStart)
    throw new AppError('plan.invalid', 400, 'The span ends before it starts.');
  if (plan.after.includes(number))
    throw new AppError('plan.invalid', 400, 'A task cannot wait for itself.');
  const { line } = await withOrganization(deps.pool, actor.organizationId, async (client) => {
    const p = await projectRow(client, projectId);
    if (makesCycle(number, plan.after, await readPlans(client, p.id)))
      throw new AppError('plan.cycle', 400, 'These tasks would wait for each other.');
    let windowName: string | null = null;
    if (plan.windowId) {
      const w = await client.query<{ name: string }>('SELECT name FROM windows WHERE id = $1', [
        plan.windowId,
      ]);
      if (!w.rowCount) throw new AppError('window.not_found', 404, 'No such window.');
      windowName = w.rows[0]!.name;
    }
    if (isEmpty(plan))
      await client.query('DELETE FROM task_plans WHERE project_id = $1 AND number = $2', [
        p.id,
        number,
      ]);
    else
      await client.query(
        `INSERT INTO task_plans (organization_id, project_id, number, title, not_before, period_start,
           period_end, due, after, window_id, position, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
         ON CONFLICT (project_id, number) DO UPDATE SET title = EXCLUDED.title,
           not_before = EXCLUDED.not_before, period_start = EXCLUDED.period_start,
           period_end = EXCLUDED.period_end, due = EXCLUDED.due, after = EXCLUDED.after,
           window_id = EXCLUDED.window_id, position = EXCLUDED.position, updated_at = EXCLUDED.updated_at`,
        [
          actor.organizationId,
          p.id,
          number,
          task.title.slice(0, 200),
          plan.notBefore,
          plan.periodStart,
          plan.periodEnd,
          plan.due,
          plan.after,
          plan.windowId,
          plan.position,
          deps.now(),
        ],
      );
    const line = planLine(plan, windowName);
    await record(client, {
      organizationId: actor.organizationId,
      projectId: p.id,
      action: 'task.planned',
      actorPerson: actor.personId,
      channel: actor.channel,
      detail: { number, line },
    });
    return { line, repository: p.repository };
  }).then(async (out) => {
    await issueSource(deps, actor, projectId)
      .then((tasks) => tasks.comment(number, out.line))
      .catch(() => undefined);
    return out;
  });
  return { plan, line };
}

/** Tasks whose « pour le » comes within two days and that are not accepted yet (075). */
export async function dueSoon(
  client: Client,
  now: Date,
): Promise<{ project_id: string; name: string; number: number; title: string; due: string }[]> {
  const today = await todayOf(client, now);
  return (
    await client.query<{
      project_id: string;
      name: string;
      number: number;
      title: string;
      due: string;
    }>(
      `SELECT t.project_id, p.name, t.number, t.title, to_char(t.due, 'YYYY-MM-DD') AS due
       FROM task_plans t JOIN projects p ON p.id = t.project_id
       LEFT JOIN task_runs r ON r.project_id = t.project_id AND r.number = t.number
       WHERE t.due IS NOT NULL AND t.due <= $1::date AND coalesce(r.state, 'ready') <> 'accepted'
       ORDER BY t.due, p.name, t.number`,
      [addDays(today, 2)],
    )
  ).rows;
}

export async function taskDetail(
  deps: ProjectsDeps,
  actor: Actor,
  projectId: string,
  number: number,
): Promise<{
  task: TaskView;
  events: TaskEvent[];
  changes: ChangedFile[] | null;
  usage: { minutes: number; tokensIn: number; tokensOut: number };
}> {
  const tasks = await listTasks(deps, actor, projectId);
  const task = tasks.find((t) => t.number === number);
  if (!task) throw new AppError('task.not_found', 404, 'No such open task in this project.');
  const events = await taskHistory(deps, actor, projectId, number);
  let changes: ChangedFile[] | null = null;
  if (task.commit) {
    const commit = task.commit;
    const { host, credential } = await codeHost(deps, actor);
    const repository = await withOrganization(
      deps.pool,
      actor.organizationId,
      async (client) => (await projectRow(client, projectId)).repository,
    );
    changes =
      (await host
        .commitFiles?.(credential, repository, commit)
        .then((files) =>
          files.map((f) => ({
            ...f,
            patch:
              f.patch && f.patch.length > PATCH_MAX
                ? `${f.patch.slice(0, PATCH_MAX)}
…`
                : f.patch,
          })),
        )
        .catch(() => null)) ?? null;
  }
  // 074: what Pono's launches of this task used, sandbox minutes and the agent's tokens.
  const usage = await withOrganization(deps.pool, actor.organizationId, async (client) => {
    const row = (
      await client.query<{ minutes: string; tokens_in: string; tokens_out: string }>(
        `SELECT coalesce(sum(minutes), 0) AS minutes, coalesce(sum(tokens_in), 0) AS tokens_in,
                coalesce(sum(tokens_out), 0) AS tokens_out
         FROM usage_minutes WHERE project_id = $1 AND number = $2`,
        [task.projectId, number],
      )
    ).rows[0];
    return {
      minutes: Math.round(Number(row?.minutes ?? 0)),
      tokensIn: Number(row?.tokens_in ?? 0),
      tokensOut: Number(row?.tokens_out ?? 0),
    };
  });
  return { task, events, changes, usage };
}

/**
 * The code host's security alerts on each project's dependencies, as signals (056): high and
 * critical ones only; an alert closed at the code host closes its signal. Read once a day.
 */
export async function dependencySignals(deps: ProjectsDeps, actor: Actor): Promise<number> {
  const projects = await withOrganization(
    deps.pool,
    actor.organizationId,
    async (client) =>
      (await client.query<ProjectRow>('SELECT id, name, repository FROM projects')).rows,
  );
  if (!projects.length) return 0;
  const creds = await withOrganization(deps.pool, actor.organizationId, (client) =>
    activeCredentials(client, deps.sealer),
  );
  const host = deps.adapters.codeHosts.find((h) => creds.some((c) => c.provider === h.id));
  const credential = creds.find((c) => c.provider === host?.id)?.credential;
  if (!host?.dependencyAlerts || !credential) return 0;
  let raised = 0;
  for (const p of projects) {
    const alerts = await host.dependencyAlerts(credential, p.repository).catch(() => null);
    if (!alerts) continue;
    const serious = alerts.filter((a) => a.severity === 'high' || a.severity === 'critical');
    await withOrganization(deps.pool, actor.organizationId, async (client) => {
      const open = (
        await client.query<{ fingerprint: string }>(
          "SELECT fingerprint FROM signals WHERE project_id = $1 AND kind = 'dependency' AND resolved_at IS NULL",
          [p.id],
        )
      ).rows.map((r) => r.fingerprint);
      const now = serious.map((a) => `dependency:${p.id}:${a.number}`);
      for (const fp of open) if (!now.includes(fp)) await resolveSignal(client, fp);
      for (const a of serious) {
        const fp = `dependency:${p.id}:${a.number}`;
        if (open.includes(fp)) continue;
        await raiseSignal(client, {
          organizationId: actor.organizationId,
          projectId: p.id,
          source: host.id,
          kind: 'dependency',
          fingerprint: fp,
          title: `${p.name}: ${a.package} (${a.severity}) ${a.summary}`,
          level: a.severity === 'critical' ? 'bad' : 'warn',
          detail: { package: a.package, severity: a.severity, url: a.url, project: p.name },
        });
        raised++;
      }
    });
  }
  return raised;
}

/** `/v1/projects/:id/tasks`: the tasks as the person sees them, adds them and gives them back. */
export function taskRoutes(deps: ProjectsDeps): Hono<AppEnv> {
  return new Hono<AppEnv>()
    .get('/projects/:id/tasks', async (c) =>
      c.json({ tasks: await listTasks(deps, c.var.actor, c.req.param('id')) }),
    )
    .put('/projects/:id/tasks/:number/plan', async (c) => {
      const number = Number(c.req.param('number'));
      const body = planInput.safeParse(await c.req.json().catch(() => null));
      if (!Number.isInteger(number) || number < 1 || !body.success)
        throw new AppError('request.invalid', 400, 'Expected a plan.');
      return c.json(await planTask(deps, c.var.actor, c.req.param('id'), number, body.data));
    })
    .post('/projects/:id/tasks', async (c) => {
      const body = z
        .object({
          title: z.string().trim().min(3).max(200),
          detail: z.string().max(6000).optional(),
          criteria: z.array(z.string().trim().min(2).max(300)).max(20).optional(),
        })
        .safeParse(await c.req.json().catch(() => null));
      if (!body.success) throw new AppError('request.invalid', 400, 'Expected a title.');
      return c.json(
        await addTask(deps, c.var.actor, c.req.param('id'), { ...body.data, source: 'person' }),
        201,
      );
    })
    .post('/projects/:id/tasks/:number/retry', async (c) => {
      if (c.var.actor.channel !== 'console')
        throw new AppError('tasks.person_only', 403, 'Only the person gives a task back.');
      const number = Number(c.req.param('number'));
      if (!Number.isInteger(number) || number < 1)
        throw new AppError('request.invalid', 400, 'Expected a task number.');
      await retryTask(deps, c.var.actor, c.req.param('id'), number);
      return c.body(null, 204);
    })
    .post('/projects/:id/tasks/:number/decide', async (c) => {
      if (c.var.actor.channel !== 'console')
        throw new AppError('tasks.person_only', 403, 'Only the person decides a task here.');
      const number = Number(c.req.param('number'));
      const body = z
        .object({
          verdict: z.enum(['accept', 'return', 'later', 'resume']),
          note: z.string().max(2000).optional(),
        })
        .safeParse(await c.req.json().catch(() => null));
      if (!Number.isInteger(number) || number < 1 || !body.success)
        throw new AppError('request.invalid', 400, 'Expected a verdict.');
      return c.json(await decideTask(deps, c.var.actor, c.req.param('id'), number, body.data));
    })
    .get('/projects/:id/tasks/:number', async (c) => {
      const number = Number(c.req.param('number'));
      if (!Number.isInteger(number) || number < 1)
        throw new AppError('request.invalid', 400, 'Expected a task number.');
      return c.json(await taskDetail(deps, c.var.actor, c.req.param('id'), number));
    })
    .get('/projects/:id/tasks/:number/shots', async (c) => {
      const number = Number(c.req.param('number'));
      if (!Number.isInteger(number) || number < 1)
        throw new AppError('request.invalid', 400, 'Expected a task number.');
      return c.json(await taskShots(deps, c.var.actor, c.req.param('id'), number));
    })
    .get('/projects/:id/tasks/:number/history', async (c) => {
      const number = Number(c.req.param('number'));
      if (!Number.isInteger(number) || number < 1)
        throw new AppError('request.invalid', 400, 'Expected a task number.');
      return c.json({ events: await taskHistory(deps, c.var.actor, c.req.param('id'), number) });
    });
}
