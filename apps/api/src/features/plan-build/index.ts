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
 * A plan proposed from the brief (130, D-135): phases and tasks, each tied to a use of the validated
 * brief, every use served. The person validates it in the console; Pono then writes .pono/plan.yaml
 * in a pull request and adds the tasks, in order, for the routine to code. The build stops where
 * every task stops: on its criteria, accepted by the person, or on the limits already in force.
 */

const id = z.string().regex(/^[a-z0-9][a-z0-9-]{0,48}$/);
export const proposedPlan = z.strictObject({
  goal: z.string().trim().min(1).max(300).optional(),
  phases: z
    .array(
      z.strictObject({
        id,
        title: z.string().trim().min(1).max(120),
        tasks: z
          .array(
            z.strictObject({
              id,
              title: z.string().trim().min(3).max(200),
              use_case: z.string().trim().min(1).max(200),
              criteria: z.array(z.string().trim().min(2).max(300)).min(1).max(20),
              after: z.array(id).max(20).optional(),
            }),
          )
          .min(1)
          .max(60),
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
  phases: { id: string; title: string }[];
}

const COLUMNS = `x.id, x.project_id, p.name AS project_name, x.brief_id, x.plan, x.status, x.tasks,
  x.pull_request, b.uses, x.created_at`;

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
  plan.phases.flatMap((ph) => ph.tasks.map((t) => ({ ...t, phase: ph.title })));

/** The plan by use, in the brief's order, then any use the brief does not name. */
function byUse(r: Row, open: Map<number, string> | null): UseProgress[] {
  const tasks = allTasks(r.plan);
  const uses = [...new Set([...(r.uses ?? []), ...tasks.map((t) => t.use_case)])];
  return uses.map((use) => {
    const mine = tasks
      .filter((t) => t.use_case === use)
      .map((t) => {
        const number = r.tasks[t.id] ?? null;
        const state = number === null || open === null ? null : (open.get(number) ?? 'done');
        return { id: t.id, title: t.title, phase: t.phase, criteria: t.criteria, number, state };
      });
    return { use, tasks: mine, done: mine.filter((t) => t.state === 'done').length };
  });
}

function view(r: Row, open: Map<number, string> | null): PlanProposalView {
  return {
    id: r.id,
    projectId: r.project_id,
    projectName: r.project_name,
    briefId: r.brief_id,
    goal: r.plan.goal ?? null,
    status: r.status,
    pullRequest: r.pull_request,
    uses: byUse(r, open),
    phases: r.plan.phases.map((p) => ({ id: p.id, title: p.title })),
  };
}

/**
 * Ties each task to a use of the brief: its exact words, or its number in the brief (« 2 »). Every
 * use must be served by a task; a use the brief does not name is refused.
 */
export function tieToBrief(plan: ProposedPlan, uses: string[] | null): ProposedPlan {
  if (!uses) return plan;
  const unknown: string[] = [];
  const tied: ProposedPlan = {
    ...plan,
    phases: plan.phases.map((ph) => ({
      ...ph,
      tasks: ph.tasks.map((t) => {
        const n = /^\d+$/.test(t.use_case) ? uses[Number(t.use_case) - 1] : undefined;
        const use = n ?? uses.find((u) => u.trim().toLowerCase() === t.use_case.toLowerCase());
        if (!use) unknown.push(t.use_case);
        return { ...t, use_case: use ?? t.use_case };
      }),
    })),
  };
  if (unknown.length)
    throw new AppError('plan.unknown_use', 422, 'A task serves a use the brief does not name.', {
      unknown: [...new Set(unknown)],
      uses,
    });
  const served = new Set(allTasks(tied).map((t) => t.use_case));
  const missing = uses.filter((u) => !served.has(u));
  if (missing.length)
    throw new AppError('plan.uses_uncovered', 422, 'Every use of the brief needs a task.', {
      missing,
    });
  return tied;
}

/** As .pono/plan.yaml: the file the repository keeps, checked like any plan (115). */
export function asPlanFile(plan: ProposedPlan, numbers: Record<string, number> = {}): Plan {
  return {
    version: 1,
    ...(plan.goal ? { goal: plan.goal } : {}),
    phases: plan.phases.map((ph) => ({
      id: ph.id,
      title: ph.title,
      tasks: ph.tasks.map((t) => ({
        id: t.id,
        title: t.title,
        use_case: t.use_case,
        criteria: t.criteria,
        ...(t.after?.length ? { after: t.after } : {}),
        ...(numbers[t.id] ? { issue: numbers[t.id]! } : {}),
      })),
    })),
  };
}

/** A plan proposed by the chat: checked, tied to the brief, kept as a draft for the person. */
export async function proposePlan(
  deps: ManifestDeps,
  actor: Actor,
  projectId: string,
  raw: unknown,
): Promise<PlanProposalView & { link: string }> {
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
  const r = await withOrganization(deps.pool, actor.organizationId, async (client) => {
    const p = await client.query('SELECT 1 FROM projects WHERE id = $1', [projectId]);
    if (!p.rowCount) throw new AppError('project.not_found', 404, 'No such project.');
    // The project's brief: the last one validated for it (129).
    const brief = (
      await client.query<{ id: string; uses: string[] }>(
        `SELECT id, uses FROM briefs WHERE project_id = $1 AND status = 'validated'
         ORDER BY validated_at DESC LIMIT 1`,
        [projectId],
      )
    ).rows[0];
    const plan = tieToBrief(parsed.data, brief?.uses ?? null);
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO plan_proposals (organization_id, project_id, brief_id, plan, created_by)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [actor.organizationId, projectId, brief?.id ?? null, JSON.stringify(plan), actor.personId],
    );
    await record(client, {
      organizationId: actor.organizationId,
      projectId,
      action: 'plan.proposed',
      actorPerson: actor.personId,
      channel: actor.channel,
      detail: { plan: rows[0]!.id, tasks: allTasks(plan).length },
    });
    return row(client, rows[0]!.id);
  });
  return { ...view(r, null), link: `${deps.publicUrl ?? ''}/plans/${r.id}` };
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

const personOnly = (actor: Actor) => {
  if (actor.channel !== 'console')
    throw new AppError(
      'plan.person_only',
      403,
      'Only the person validates a plan, in the console.',
    );
};

const keepInput = z.object({ keep: z.array(id).max(600).optional() }).optional();

/**
 * Validated by the person, with the tasks they kept: .pono/plan.yaml in a pull request, then the
 * tasks added in the plan's order, each waiting for those it comes after.
 */
export async function validatePlan(
  deps: ManifestDeps,
  actor: Actor,
  proposalId: string,
  raw: unknown,
): Promise<PlanProposalView & { pullRequestUrl: string }> {
  personOnly(actor);
  const input = keepInput.safeParse(raw);
  if (!input.success) throw new AppError('request.invalid', 400, 'Expected the tasks to keep.');
  const r = await withOrganization(deps.pool, actor.organizationId, (c) => row(c, proposalId));
  if (r.status !== 'draft')
    throw new AppError('plan.closed', 409, 'This plan is no longer a draft.');
  const keep = input.data?.keep ? new Set(input.data.keep) : null;
  const plan: ProposedPlan = {
    ...r.plan,
    phases: r.plan.phases
      .map((ph) => ({
        ...ph,
        tasks: ph.tasks
          .filter((t) => !keep || keep.has(t.id))
          .map((t) => ({ ...t, after: (t.after ?? []).filter((a) => !keep || keep.has(a)) })),
      }))
      .filter((ph) => ph.tasks.length > 0),
  };
  if (plan.phases.length === 0) throw new AppError('plan.empty', 422, 'Keep at least one task.');
  // The tasks first, in order: their numbers go into the plan file.
  const numbers: Record<string, number> = {};
  for (const t of allTasks(plan)) {
    const added = await addTask(deps, actor, r.project_id, {
      title: t.title,
      detail: [
        `Cas d'usage : ${t.use_case}`,
        `Phase : ${t.phase}`,
        `Plan : ${PLAN_PATH} (${t.id})`,
      ].join('\n'),
      source: 'person',
      criteria: t.criteria,
    });
    numbers[t.id] = added.number;
    const after = (t.after ?? []).map((a) => numbers[a]).filter((n): n is number => !!n);
    if (after.length) await planTask(deps, actor, r.project_id, added.number, { after });
  }
  const pr = await proposeFile(deps, actor, r.project_id, {
    path: PLAN_PATH,
    content: writePlan(asPlanFile(plan, numbers)),
  });
  const done = await withOrganization(deps.pool, actor.organizationId, async (client) => {
    await client.query(
      `UPDATE plan_proposals SET status = 'validated', validated_at = now(), plan = $2, tasks = $3,
         pull_request = $4 WHERE id = $1`,
      [proposalId, JSON.stringify(plan), JSON.stringify(numbers), pr.number],
    );
    await record(client, {
      organizationId: actor.organizationId,
      projectId: r.project_id,
      action: 'plan.validated',
      actorPerson: actor.personId,
      channel: actor.channel,
      detail: { plan: proposalId, tasks: Object.keys(numbers).length, pullRequest: pr.number },
    });
    return row(client, proposalId);
  });
  return { ...view(done, await openStates(deps, actor, done)), pullRequestUrl: pr.url };
}

export async function dropPlan(
  deps: ManifestDeps,
  actor: Actor,
  proposalId: string,
): Promise<PlanProposalView> {
  personOnly(actor);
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
    const last = (
      await client.query<{ id: string }>(
        `SELECT id FROM plan_proposals WHERE project_id = $1 AND status = 'validated'
         ORDER BY validated_at DESC LIMIT 1`,
        [projectId],
      )
    ).rows[0];
    return last ? row(client, last.id) : null;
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
