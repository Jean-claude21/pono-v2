import { Hono } from 'hono';
import { z } from 'zod';
import type { Actor, AppEnv } from '../../platform/context.js';
import { withOrganization, type Client } from '../../platform/db.js';
import { AppError } from '../../platform/errors.js';
import { record } from '../journal/index.js';
import { PLAN_PATH, readPlan, writePlan, type Plan } from '../manifest/files.js';
import { proposeFile, type ManifestDeps } from '../manifest/index.js';
import { addTask, listTasks, planTask } from '../tasks/index.js';

/**
 * A plan in phases (130, D-135; 132, D-137): each phase says what changes for the person, its
 * features, its exit criteria and its tasks. Pono checks it and says what is missing, never refuses
 * it for that. On the person's word (in the chat or in the console) Pono writes .pono/plan.yaml in a
 * pull request and opens the tasks of one phase at a time (rolling wave); the next phase starts when
 * the person says so, once its exit criteria are met.
 */

const id = z.string().regex(/^[a-z0-9][a-z0-9-]{0,48}$/);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const sentences = (max: number) => z.array(z.string().trim().min(1).max(300)).max(max);
export const proposedPlan = z.strictObject({
  goal: z.string().trim().min(1).max(300).optional(),
  phases: z
    .array(
      z.strictObject({
        id,
        title: z.string().trim().min(1).max(120),
        outcome: z.string().trim().min(1).max(500).optional(),
        features: sentences(40).optional(),
        exit: sentences(20).optional(),
        tools: z.array(z.string().trim().min(1).max(80)).max(20).optional(),
        /** 134: the phase's milestone day, read by the roadmap and the calendar. */
        milestone: day.optional(),
        tasks: z
          .array(
            z.strictObject({
              id,
              title: z.string().trim().min(3).max(200),
              use_case: z.string().trim().min(1).max(200).optional(),
              criteria: sentences(20).optional(),
              after: z.array(id).max(20).optional(),
              not_before: day.optional(),
              due: day.optional(),
            }),
          )
          .max(60)
          .default([]),
      }),
    )
    .min(1)
    .max(12),
});
export type ProposedPlan = z.infer<typeof proposedPlan>;

interface Row {
  id: string;
  project_id: string;
  project_name: string;
  brief_id: string | null;
  plan: ProposedPlan;
  status: 'draft' | 'validated' | 'dropped';
  tasks: Record<string, number>;
  pull_request: number | null;
  current_phase: string | null;
  uses: string[] | null;
  created_at: Date;
}

export interface UseProgress {
  use: string;
  tasks: {
    id: string;
    title: string;
    phase: string;
    criteria: string[];
    number: number | null;
    /** open: waits or runs; done: closed (accepted); null before validation. */
    state: string | null;
  }[];
  done: number;
}

export interface PhaseProgress {
  id: string;
  title: string;
  outcome: string | null;
  features: string[];
  exit: string[];
  tools: string[];
  /** done: every task opened for it is closed; running: the current one; planned: not started. */
  state: 'done' | 'running' | 'planned';
  tasks: number;
  done: number;
}

export interface PlanProposalView {
  id: string;
  projectId: string;
  projectName: string;
  briefId: string | null;
  goal: string | null;
  status: Row['status'];
  pullRequest: number | null;
  /** The plan read by use case (130): each use of the brief, its tasks, how many are done. */
  uses: UseProgress[];
  phases: PhaseProgress[];
  /** The phase running now (132), null before the plan starts. */
  current: string | null;
  /** The phase that comes next, once the current one is done; null when none is left. */
  next: string | null;
}

const COLUMNS = `x.id, x.project_id, p.name AS project_name, x.brief_id, x.plan, x.status, x.tasks,
  x.pull_request, x.current_phase, b.uses, x.created_at`;

async function row(client: Client, proposalId: string): Promise<Row> {
  if (!z.string().uuid().safeParse(proposalId).success)
    throw new AppError('plan.not_found', 404, 'No such plan.');
  const r = (
    await client.query<Row>(
      `SELECT ${COLUMNS} FROM plan_proposals x JOIN projects p ON p.id = x.project_id
       LEFT JOIN briefs b ON b.id = x.brief_id WHERE x.id = $1`,
      [proposalId],
    )
  ).rows[0];
  if (!r) throw new AppError('plan.not_found', 404, 'No such plan.');
  return r;
}

const allTasks = (plan: ProposedPlan) =>
  plan.phases.flatMap((ph) => ph.tasks.map((t) => ({ ...t, phase: ph.title, phaseId: ph.id })));

const NO_USE = '';

/** The plan by use, in the brief's order, then any use the brief does not name. */
function byUse(r: Row, open: Map<number, string> | null): UseProgress[] {
  const tasks = allTasks(r.plan);
  const uses = [...new Set([...(r.uses ?? []), ...tasks.map((t) => t.use_case ?? NO_USE)])];
  return uses.map((use) => {
    const mine = tasks
      .filter((t) => (t.use_case ?? NO_USE) === use)
      .map((t) => {
        const number = r.tasks[t.id] ?? null;
        const state = number === null || open === null ? null : (open.get(number) ?? 'done');
        const criteria = t.criteria ?? [];
        return { id: t.id, title: t.title, phase: t.phase, criteria, number, state };
      });
    return { use, tasks: mine, done: mine.filter((t) => t.state === 'done').length };
  });
}

function phasesOf(r: Row, open: Map<number, string> | null): PhaseProgress[] {
  return r.plan.phases.map((ph) => {
    const numbers = ph.tasks.map((t) => r.tasks[t.id]).filter((n): n is number => !!n);
    const done = open === null ? 0 : numbers.filter((n) => !open.has(n)).length;
    const started = numbers.length > 0;
    const state =
      started && open !== null && done === numbers.length
        ? 'done'
        : ph.id === r.current_phase
          ? 'running'
          : started
            ? 'running'
            : 'planned';
    return {
      id: ph.id,
      title: ph.title,
      outcome: ph.outcome ?? null,
      features: ph.features ?? [],
      exit: ph.exit ?? [],
      tools: ph.tools ?? [],
      state,
      tasks: ph.tasks.length,
      done,
    };
  });
}

function view(r: Row, open: Map<number, string> | null): PlanProposalView {
  const phases = phasesOf(r, open);
  const at = phases.findIndex((p) => p.id === r.current_phase);
  const next =
    at >= 0 && phases[at]!.state === 'done'
      ? (phases.find((p) => p.state === 'planned')?.id ?? null)
      : null;
  return {
    id: r.id,
    projectId: r.project_id,
    projectName: r.project_name,
    briefId: r.brief_id,
    goal: r.plan.goal ?? null,
    status: r.status,
    pullRequest: r.pull_request,
    uses: byUse(r, open),
    phases,
    current: r.current_phase,
    next,
  };
}

export interface PlanGaps {
  /** Uses the brief names that no task serves yet. */
  uncovered: string[];
  /** Uses a task names that the brief does not. */
  unknown: string[];
  /** Tasks with nothing to check them by. */
  withoutCriteria: string[];
  /** Phases with no exit criteria: nobody can say when they are over. */
  withoutExit: string[];
}

/**
 * Ties each task to a use of the brief: its exact words, or its number in the brief (« 2 »). What
 * does not tie is said, never refused (132): the person may decide a use waits, or a task stands
 * on its own.
 */
export function tieToBrief(
  plan: ProposedPlan,
  uses: string[] | null,
): { plan: ProposedPlan; gaps: PlanGaps } {
  const unknown: string[] = [];
  const tied: ProposedPlan = {
    ...plan,
    phases: plan.phases.map((ph) => ({
      ...ph,
      tasks: ph.tasks.map((t) => {
        if (!uses?.length || !t.use_case) return t;
        const n = /^\d+$/.test(t.use_case) ? uses[Number(t.use_case) - 1] : undefined;
        const use = n ?? uses.find((u) => u.trim().toLowerCase() === t.use_case!.toLowerCase());
        if (!use) unknown.push(t.use_case);
        return { ...t, use_case: use ?? t.use_case };
      }),
    })),
  };
  const served = new Set(allTasks(tied).map((t) => t.use_case));
  return {
    plan: tied,
    gaps: {
      uncovered: (uses ?? []).filter((u) => !served.has(u)),
      unknown: [...new Set(unknown)],
      withoutCriteria: allTasks(tied)
        .filter((t) => !t.criteria?.length)
        .map((t) => t.id),
      withoutExit: tied.phases.filter((p) => !p.exit?.length).map((p) => p.id),
    },
  };
}

/** As .pono/plan.yaml: the file the repository keeps, checked like any plan (115). */
export function asPlanFile(
  plan: ProposedPlan,
  numbers: Record<string, number> = {},
  current: string | null = null,
): Plan {
  return {
    version: 1,
    ...(plan.goal ? { goal: plan.goal } : {}),
    ...(current ? { current } : {}),
    phases: plan.phases.map((ph) => ({
      id: ph.id,
      title: ph.title,
      ...(ph.outcome ? { outcome: ph.outcome } : {}),
      ...(ph.features?.length ? { features: ph.features } : {}),
      ...(ph.exit?.length ? { exit: ph.exit } : {}),
      ...(ph.tools?.length ? { tools: ph.tools } : {}),
      ...(ph.milestone ? { milestone: ph.milestone } : {}),
      tasks: ph.tasks.map((t) => ({
        id: t.id,
        title: t.title,
        ...(t.use_case ? { use_case: t.use_case } : {}),
        ...(t.criteria?.length ? { criteria: t.criteria } : {}),
        ...(t.after?.length ? { after: t.after } : {}),
        ...(t.not_before ? { not_before: t.not_before } : {}),
        ...(t.due ? { due: t.due } : {}),
        ...(numbers[t.id] ? { issue: numbers[t.id]! } : {}),
      })),
    })),
  };
}

/** Reads a plan as the chat sends it: its shape, then the checks of any plan.yaml (115). */
export function readProposed(raw: unknown): ProposedPlan {
  const parsed = proposedPlan.safeParse(raw);
  if (!parsed.success)
    throw new AppError('plan.invalid', 422, 'The plan does not read.', {
      problems: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    });
  const reading = readPlan(writePlan(asPlanFile(parsed.data)));
  if (!reading.ok)
    throw new AppError('plan.invalid', 422, 'The plan does not read.', {
      problems: reading.problems,
    });
  return parsed.data;
}

/** The project's brief: the last one validated for it (129). */
async function projectBrief(client: Client, projectId: string) {
  return (
    await client.query<{ id: string; uses: string[] }>(
      `SELECT id, uses FROM briefs WHERE project_id = $1 AND status = 'validated'
       ORDER BY validated_at DESC LIMIT 1`,
      [projectId],
    )
  ).rows[0];
}

async function insertPlan(
  client: Client,
  actor: Actor,
  projectId: string,
  raw: unknown,
  briefId?: string | null,
): Promise<{ id: string; gaps: PlanGaps }> {
  const p = await client.query('SELECT 1 FROM projects WHERE id = $1', [projectId]);
  if (!p.rowCount) throw new AppError('project.not_found', 404, 'No such project.');
  const brief = await projectBrief(client, projectId);
  const { plan, gaps } = tieToBrief(readProposed(raw), brief?.uses ?? null);
  const { rows } = await client.query<{ id: string }>(
    `INSERT INTO plan_proposals (organization_id, project_id, brief_id, plan, created_by)
     VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [
      actor.organizationId,
      projectId,
      briefId ?? brief?.id ?? null,
      JSON.stringify(plan),
      actor.personId,
    ],
  );
  await record(client, {
    organizationId: actor.organizationId,
    projectId,
    action: 'plan.proposed',
    actorPerson: actor.personId,
    channel: actor.channel,
    detail: { plan: rows[0]!.id, tasks: allTasks(plan).length },
  });
  return { id: rows[0]!.id, gaps };
}

/** A plan proposed by the chat: checked, tied to the brief, kept as a draft with what it lacks. */
export async function proposePlan(
  deps: ManifestDeps,
  actor: Actor,
  projectId: string,
  raw: unknown,
): Promise<PlanProposalView & { link: string; gaps: PlanGaps }> {
  const { r, gaps } = await withOrganization(deps.pool, actor.organizationId, async (client) => {
    const made = await insertPlan(client, actor, projectId, raw);
    return { r: await row(client, made.id), gaps: made.gaps };
  });
  return { ...view(r, null), link: `${deps.publicUrl ?? ''}/plans/${r.id}`, gaps };
}

async function openStates(
  deps: ManifestDeps,
  actor: Actor,
  r: Row,
): Promise<Map<number, string> | null> {
  if (r.status !== 'validated') return null;
  const open = await listTasks(deps, actor, r.project_id).catch(() => null);
  return open ? new Map(open.map((t) => [t.number, t.state])) : null;
}

export async function getPlanProposal(
  deps: ManifestDeps,
  actor: Actor,
  proposalId: string,
): Promise<PlanProposalView> {
  const r = await withOrganization(deps.pool, actor.organizationId, (c) => row(c, proposalId));
  return view(r, await openStates(deps, actor, r));
}

/** The plans that wait for the person (130): for À décider. */
export async function draftPlans(
  client: Client,
): Promise<{ id: string; projectId: string; projectName: string; tasks: number; uses: number }[]> {
  const { rows } = await client.query<Row>(
    `SELECT ${COLUMNS} FROM plan_proposals x JOIN projects p ON p.id = x.project_id
     LEFT JOIN briefs b ON b.id = x.brief_id WHERE x.status = 'draft' ORDER BY x.created_at`,
  );
  return rows.map((r) => ({
    id: r.id,
    projectId: r.project_id,
    projectName: r.project_name,
    tasks: allTasks(r.plan).length,
    uses: byUse(r, null).length,
  }));
}

const keepInput = z.object({ keep: z.array(id).max(600).optional() }).optional();

/**
 * Opens the tasks of one phase, in the plan's order, each waiting for those it comes after, then
 * writes .pono/plan.yaml in a pull request with the phase running (132: one phase at a time).
 */
async function startPhase(
  deps: ManifestDeps,
  actor: Actor,
  r: Row,
  plan: ProposedPlan,
  phaseId: string,
): Promise<{ numbers: Record<string, number>; pullRequest: { url: string; number: number } }> {
  const phase = plan.phases.find((p) => p.id === phaseId);
  if (!phase) throw new AppError('plan.unknown_phase', 404, 'No such phase in this plan.');
  const numbers: Record<string, number> = { ...r.tasks };
  for (const t of allTasks(plan).filter((x) => x.phaseId === phaseId && !numbers[x.id])) {
    const added = await addTask(deps, actor, r.project_id, {
      title: t.title,
      detail: [
        ...(t.use_case ? [`Cas d'usage : ${t.use_case}`] : []),
        `Phase : ${t.phase}`,
        `Plan : ${PLAN_PATH} (${t.id})`,
      ].join('\n'),
      source: 'person',
      criteria: t.criteria ?? [],
    });
    numbers[t.id] = added.number;
    const after = (t.after ?? []).map((a) => numbers[a]).filter((n): n is number => !!n);
    // 134: the plan's dates become the task's own, so the routine waits for them.
    if (after.length || t.not_before || t.due)
      await planTask(
        deps,
        actor,
        r.project_id,
        added.number,
        {
          ...(after.length ? { after } : {}),
          ...(t.not_before ? { notBefore: t.not_before } : {}),
          ...(t.due ? { due: t.due } : {}),
        },
        { title: t.title },
      );
  }
  const pullRequest = await proposeFile(deps, actor, r.project_id, {
    path: PLAN_PATH,
    content: writePlan(asPlanFile(plan, numbers, phaseId)),
  });
  await withOrganization(deps.pool, actor.organizationId, async (client) => {
    await client.query(
      `UPDATE plan_proposals SET status = 'validated', validated_at = COALESCE(validated_at, now()),
         plan = $2, tasks = $3, pull_request = $4, current_phase = $5 WHERE id = $1`,
      [r.id, JSON.stringify(plan), JSON.stringify(numbers), pullRequest.number, phaseId],
    );
    // One plan runs per project (134, real test): the other proposals stop waiting for the person.
    await client.query(
      `UPDATE plan_proposals SET status = 'dropped' WHERE project_id = $1 AND id <> $2 AND status = 'draft'`,
      [r.project_id, r.id],
    );
    await record(client, {
      organizationId: actor.organizationId,
      projectId: r.project_id,
      action: r.status === 'validated' ? 'plan.phase_started' : 'plan.validated',
      actorPerson: actor.personId,
      channel: actor.channel,
      detail: { plan: r.id, phase: phaseId, pullRequest: pullRequest.number },
    });
  });
  return { numbers, pullRequest };
}

/**
 * Validated on the person's word, in the chat or the console, with the tasks they kept: the first
 * phase starts (132: no channel is refused; the chat relays the person's yes).
 */
export async function validatePlan(
  deps: ManifestDeps,
  actor: Actor,
  proposalId: string,
  raw: unknown,
): Promise<PlanProposalView & { pullRequestUrl: string }> {
  const input = keepInput.safeParse(raw);
  if (!input.success) throw new AppError('request.invalid', 400, 'Expected the tasks to keep.');
  const r = await withOrganization(deps.pool, actor.organizationId, (c) => row(c, proposalId));
  if (r.status !== 'draft')
    throw new AppError('plan.closed', 409, 'This plan is no longer a draft.');
  const keep = input.data?.keep ? new Set(input.data.keep) : null;
  const plan: ProposedPlan = {
    ...r.plan,
    phases: r.plan.phases.map((ph) => ({
      ...ph,
      tasks: ph.tasks
        .filter((t) => !keep || keep.has(t.id))
        .map((t) => ({ ...t, after: (t.after ?? []).filter((a) => !keep || keep.has(a)) })),
    })),
  };
  const first = plan.phases.find((p) => p.tasks.length > 0);
  if (!first) throw new AppError('plan.empty', 422, 'Keep at least one task.');
  const { pullRequest } = await startPhase(deps, actor, r, plan, first.id);
  const done = await withOrganization(deps.pool, actor.organizationId, (c) => row(c, proposalId));
  return { ...view(done, await openStates(deps, actor, done)), pullRequestUrl: pullRequest.url };
}

/** At launch (132): the plan agreed in the chat starts at once, its first phase opened. */
export async function acceptPlan(
  deps: ManifestDeps,
  actor: Actor,
  projectId: string,
  briefId: string,
  raw: unknown,
): Promise<{ build: PlanProposalView; gaps: PlanGaps; pullRequestUrl: string | null }> {
  const made = await withOrganization(deps.pool, actor.organizationId, (c) =>
    insertPlan(c, actor, projectId, raw, briefId),
  );
  const r = await withOrganization(deps.pool, actor.organizationId, (c) => row(c, made.id));
  const first = r.plan.phases.find((p) => p.tasks.length > 0) ?? r.plan.phases[0]!;
  const { pullRequest } = await startPhase(deps, actor, r, r.plan, first.id);
  const done = await withOrganization(deps.pool, actor.organizationId, (c) => row(c, made.id));
  return {
    build: view(done, await openStates(deps, actor, done)),
    gaps: made.gaps,
    pullRequestUrl: pullRequest.url,
  };
}

/**
 * The next phase, on the person's word in the chat (132): the plan may come back detailed (the
 * tasks of the phase written now, rolling wave); the tasks already opened keep their numbers. With
 * no phase named, the one after the current phase starts.
 */
export async function nextPhase(
  deps: ManifestDeps,
  actor: Actor,
  projectId: string,
  input: { phase?: string; plan?: unknown },
): Promise<{ build: PlanProposalView; gaps: PlanGaps | null; pullRequestUrl: string }> {
  // No plan running yet (134, real test): the person's word starts the plan last proposed in the
  // chat, or the one given now; the chat never has to send them to the console.
  let r = await withOrganization(deps.pool, actor.organizationId, async (client) => {
    const last = (await lastValidated(client, projectId)) ?? (await lastDraft(client, projectId));
    return last ? row(client, last) : null;
  });
  if (!r) {
    if (input.plan === undefined)
      throw new AppError('plan.none', 404, 'This project has no plan running yet.');
    const proposed = await proposePlan(deps, actor, projectId, input.plan);
    r = await withOrganization(deps.pool, actor.organizationId, (c) => row(c, proposed.id));
  }
  let plan = r.plan;
  let gaps: PlanGaps | null = null;
  if (input.plan !== undefined) {
    const brief = await withOrganization(deps.pool, actor.organizationId, (c) =>
      projectBrief(c, projectId),
    );
    ({ plan, gaps } = tieToBrief(readProposed(input.plan), brief?.uses ?? null));
  }
  const at = plan.phases.findIndex((p) => p.id === r.current_phase);
  const phaseId = input.phase ?? plan.phases[at + 1]?.id;
  if (!phaseId) throw new AppError('plan.finished', 409, 'Every phase of this plan has started.');
  const { pullRequest } = await startPhase(deps, actor, r, plan, phaseId);
  const done = await withOrganization(deps.pool, actor.organizationId, (c) => row(c, r.id));
  return {
    build: view(done, await openStates(deps, actor, done)),
    gaps,
    pullRequestUrl: pullRequest.url,
  };
}

async function lastDraft(client: Client, projectId: string): Promise<string | null> {
  const last = (
    await client.query<{ id: string }>(
      `SELECT id FROM plan_proposals WHERE project_id = $1 AND status = 'draft'
       ORDER BY created_at DESC LIMIT 1`,
      [projectId],
    )
  ).rows[0];
  return last?.id ?? null;
}

async function lastValidated(client: Client, projectId: string): Promise<string | null> {
  const last = (
    await client.query<{ id: string }>(
      `SELECT id FROM plan_proposals WHERE project_id = $1 AND status = 'validated'
       ORDER BY validated_at DESC LIMIT 1`,
      [projectId],
    )
  ).rows[0];
  return last?.id ?? null;
}

export async function dropPlan(
  deps: ManifestDeps,
  actor: Actor,
  proposalId: string,
): Promise<PlanProposalView> {
  return view(
    await withOrganization(deps.pool, actor.organizationId, async (client) => {
      const r = await row(client, proposalId);
      if (r.status !== 'draft')
        throw new AppError('plan.closed', 409, 'This plan is no longer a draft.');
      await client.query("UPDATE plan_proposals SET status = 'dropped' WHERE id = $1", [
        proposalId,
      ]);
      await record(client, {
        organizationId: actor.organizationId,
        projectId: r.project_id,
        action: 'plan.dropped',
        actorPerson: actor.personId,
        channel: actor.channel,
        detail: { plan: proposalId },
      });
      return row(client, proposalId);
    }),
    null,
  );
}

/** The project's last validated plan, read by use (130): what the build has done so far. */
export async function projectBuild(
  deps: ManifestDeps,
  actor: Actor,
  projectId: string,
): Promise<PlanProposalView | null> {
  const r = await withOrganization(deps.pool, actor.organizationId, async (client) => {
    const last = await lastValidated(client, projectId);
    return last ? row(client, last) : null;
  });
  return r ? view(r, await openStates(deps, actor, r)) : null;
}

export function planBuildRoutes(deps: ManifestDeps): Hono<AppEnv> {
  return new Hono<AppEnv>()
    .get('/plans/:id', async (c) =>
      c.json(await getPlanProposal(deps, c.var.actor, c.req.param('id'))),
    )
    .post('/plans/:id/validate', async (c) =>
      c.json(
        await validatePlan(
          deps,
          c.var.actor,
          c.req.param('id'),
          await c.req.json().catch(() => ({})),
        ),
      ),
    )
    .post('/plans/:id/drop', async (c) =>
      c.json(await dropPlan(deps, c.var.actor, c.req.param('id'))),
    )
    .get('/projects/:id/build', async (c) =>
      c.json({ build: await projectBuild(deps, c.var.actor, c.req.param('id')) }),
    );
}

/** The running plan as stored (134): the roadmap reads its phases, dates, issues and current phase. */
export async function runningPlan(
  deps: ManifestDeps,
  actor: Actor,
  projectId: string,
): Promise<{
  id: string;
  plan: ProposedPlan;
  tasks: Record<string, number>;
  current: string | null;
  pullRequest: number | null;
} | null> {
  return withOrganization(deps.pool, actor.organizationId, async (client) => {
    const last = await lastValidated(client, projectId);
    if (!last) return null;
    const r = await row(client, last);
    return {
      id: r.id,
      plan: r.plan,
      tasks: r.tasks,
      current: r.current_phase,
      pullRequest: r.pull_request,
    };
  });
}
