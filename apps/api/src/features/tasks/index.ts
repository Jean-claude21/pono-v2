import { Hono } from 'hono';
import { z } from 'zod';
import type { Actor, AppEnv } from '../../platform/context.js';
import { withOrganization, type Client } from '../../platform/db.js';
import { AppError } from '../../platform/errors.js';
import { activeCredentials } from '../connections/index.js';
import { record } from '../journal/index.js';
import { policyOf } from '../policy/index.js';
import type { CodeHost, Issue, ProjectsDeps } from '../projects/index.js';
import { raiseSignal, resolveSignal } from '../signals/index.js';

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

export type Outcome = 'done' | 'failed' | 'blocked';

export interface TaskView {
  projectId: string;
  project: string;
  number: number;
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
  /** What the routine does with it next. */
  state: 'ready' | 'done' | 'handed_back' | 'later';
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
}

interface ProjectRow {
  id: string;
  name: string;
  repository: string;
}

async function codeHost(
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

function view(p: ProjectRow, issue: Issue, run: RunRow | undefined, maxAttempts: number): TaskView {
  const attempts = run?.attempts ?? 0;
  const state: TaskView['state'] =
    run?.last_outcome === 'done'
      ? 'done'
      : run?.handed_back || attempts >= maxAttempts
        ? 'handed_back'
        : 'ready';
  return {
    projectId: p.id,
    project: p.name,
    number: issue.number,
    title: issue.title,
    body: issue.body.slice(0, 4000),
    url: issue.url,
    due: issue.due?.toISOString() ?? null,
    source: run?.source ?? 'person',
    attempts,
    lastOutcome: run?.last_outcome ?? null,
    lastNote: run?.last_note ?? null,
    lastAttemptAt: run?.last_attempt_at?.toISOString() ?? null,
    handedBack: state === 'handed_back',
    state,
  };
}

/** A project's open tasks, in the order the routine takes them. */
export async function listTasks(
  deps: ProjectsDeps,
  actor: Actor,
  projectId: string,
): Promise<TaskView[]> {
  const { p, runs, max } = await withOrganization(
    deps.pool,
    actor.organizationId,
    async (client) => ({
      p: await projectRow(client, projectId),
      runs: (
        await client.query<RunRow>('SELECT * FROM task_runs WHERE project_id = $1', [projectId])
      ).rows,
      max: Number((await policyOf(client)).max_attempts.value),
    }),
  );
  const { host, credential } = await codeHost(deps, actor);
  const issues = (await host.listIssues!(credential, p.repository, LABEL)).sort(byPriority);
  return issues.map((i) =>
    view(
      p,
      i,
      runs.find((r) => r.number === i.number),
      max,
    ),
  );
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
  },
): Promise<TaskView> {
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
  const { host, credential } = await codeHost(deps, actor);
  if (!host.createIssue)
    throw new AppError('tasks.unsupported', 409, 'This code host does not hold tasks.');
  const origin =
    source === 'person'
      ? ''
      : `\n\n---\nAdded through Pono · source: ${source}${reference ? ` (${reference.slice(0, 200)})` : ''}`;
  const issue = await host.createIssue(credential, p.repository, {
    title: input.title.slice(0, 200),
    body: `${(input.detail ?? '').slice(0, 6000)}${origin}`.trim(),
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
  return { ...view(p, issue, undefined, Number.POSITIVE_INFINITY), source };
}

/**
 * The next task for the routine: across the organization's projects, one per project per night,
 * the first ready one by priority. Marks it taken, so the next call moves to another project.
 * Answers null when nothing is left tonight.
 */
export async function nextTask(
  deps: ProjectsDeps,
  actor: Actor,
): Promise<{ task: TaskView; attemptsLeft: number } | null> {
  const { projects, max } = await withOrganization(
    deps.pool,
    actor.organizationId,
    async (client) => ({
      // Projects the routine has not touched tonight, the least recently worked first.
      projects: (
        await client.query<ProjectRow>(
          `SELECT p.id, p.name, p.repository FROM projects p
           LEFT JOIN LATERAL (SELECT max(claimed_at) AS last FROM task_runs t WHERE t.project_id = p.id) t ON true
           WHERE t.last IS NULL OR t.last < $1
           ORDER BY t.last NULLS FIRST, p.name`,
          [new Date(deps.now().getTime() - NIGHT_MS)],
        )
      ).rows,
      max: Number((await policyOf(client)).max_attempts.value),
    }),
  );
  if (!projects.length) return null;
  const { host, credential } = await codeHost(deps, actor);
  for (const p of projects) {
    const issues = await host.listIssues!(credential, p.repository, LABEL).catch(() => []);
    if (!issues.length) continue;
    const runs = await withOrganization(
      deps.pool,
      actor.organizationId,
      async (client) =>
        (await client.query<RunRow>('SELECT * FROM task_runs WHERE project_id = $1', [p.id])).rows,
    );
    const ready = issues
      .sort(byPriority)
      .map((i) =>
        view(
          p,
          i,
          runs.find((r) => r.number === i.number),
          max,
        ),
      )
      .find((t) => t.state === 'ready');
    if (!ready) continue;
    await withOrganization(deps.pool, actor.organizationId, (client) =>
      client.query(
        `INSERT INTO task_runs (organization_id, project_id, number, claimed_at, title) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (project_id, number) DO UPDATE SET claimed_at = EXCLUDED.claimed_at, title = EXCLUDED.title`,
        [actor.organizationId, p.id, ready.number, deps.now(), ready.title.slice(0, 200)],
      ),
    );
    return { task: ready, attemptsLeft: max - ready.attempts };
  }
  return null;
}

/**
 * How an attempt went. The note is written on the issue, so the person reads it where the task
 * lives. Blocked, or out of attempts: the task goes back to the person, with a signal.
 */
export async function reportAttempt(
  deps: ProjectsDeps,
  actor: Actor,
  projectId: string,
  input: { number: number; outcome: Outcome; note: string },
): Promise<{ handedBack: boolean; attempts: number }> {
  const note = input.note.trim().slice(0, 2000);
  const { p, run, max } = await withOrganization(
    deps.pool,
    actor.organizationId,
    async (client) => {
      const p = await projectRow(client, projectId);
      const max = Number((await policyOf(client)).max_attempts.value);
      const { rows } = await client.query<RunRow>(
        `INSERT INTO task_runs (organization_id, project_id, number, attempts, last_outcome, last_note, last_attempt_at)
         VALUES ($1, $2, $3, 1, $4, $5, $6)
         ON CONFLICT (project_id, number) DO UPDATE
           SET attempts = task_runs.attempts + 1, last_outcome = EXCLUDED.last_outcome,
               last_note = EXCLUDED.last_note, last_attempt_at = EXCLUDED.last_attempt_at
         RETURNING *`,
        [actor.organizationId, p.id, input.number, input.outcome, note, deps.now()],
      );
      const run = rows[0]!;
      const back =
        input.outcome === 'blocked' || (input.outcome === 'failed' && run.attempts >= max);
      if (back) {
        await client.query(
          'UPDATE task_runs SET handed_back = true WHERE project_id = $1 AND number = $2',
          [p.id, input.number],
        );
        run.handed_back = true;
      }
      await record(client, {
        organizationId: actor.organizationId,
        projectId: p.id,
        action: back ? 'task.handed_back' : `task.${input.outcome}`,
        actorPerson: actor.personId,
        channel: actor.channel,
        detail: { number: input.number, attempts: run.attempts },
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
      return { p, run, max };
    },
  );
  const { host, credential } = await codeHost(deps, actor);
  const head =
    input.outcome === 'done'
      ? 'Pono · essai réussi, en attente de ta validation. Attempt done, waiting for your validation.'
      : run.handed_back
        ? `Pono · rendue après ${run.attempts} essai(s), elle t'attend. Handed back to you after ${run.attempts} attempt(s).`
        : `Pono · essai ${run.attempts} sur ${max} sans succès, la routine réessaiera une autre nuit. Attempt ${run.attempts} of ${max} did not succeed; the routine tries again another night.`;
  await host
    .commentIssue?.(credential, p.repository, input.number, `${head}\n\n${note}`)
    .catch(() => undefined);
  return { handedBack: run.handed_back, attempts: run.attempts };
}

/** The person gives a task back to the routine: its attempts start over. */
export async function retryTask(
  deps: ProjectsDeps,
  actor: Actor,
  projectId: string,
  number: number,
): Promise<void> {
  await withOrganization(deps.pool, actor.organizationId, async (client) => {
    const p = await projectRow(client, projectId);
    await client.query(
      `UPDATE task_runs SET attempts = 0, handed_back = false, last_outcome = NULL, claimed_at = NULL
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
    .post('/projects/:id/tasks', async (c) => {
      const body = z
        .object({
          title: z.string().trim().min(3).max(200),
          detail: z.string().max(6000).optional(),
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
    });
}
