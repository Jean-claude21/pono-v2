import { Hono } from 'hono';
import { z } from 'zod';
import type { Actor, AppEnv } from '../../platform/context.js';
import { withOrganization, type Client } from '../../platform/db.js';
import { AppError } from '../../platform/errors.js';
import type { BusinessDeps } from '../business/index.js';
import { record } from '../journal/index.js';
import { measureOf } from '../measures/catalog.js';
import { listMeasures, readMeasure } from '../measures/index.js';

/**
 * Numeric goals (126, D-131). A goal is a measure of the catalogue on one project, a target to reach
 * (at least, or at most) by a date. Pono reads it once a day with the loops' own readers: where it
 * started, where it is now, and so how far along it is, and whether it keeps pace with the days.
 */

export type GoalStatus = 'unread' | 'on_track' | 'behind' | 'reached' | 'missed';

export interface GoalView {
  id: string;
  projectId: string;
  measure: string;
  name: { fr: string; en: string };
  unit: string;
  direction: 'at_least' | 'at_most';
  target: number;
  windowDays: number;
  windowed: boolean;
  startsOn: string;
  dueOn: string;
  start: number | null;
  current: number | null;
  lastReadAt: string | null;
  /** 0 to 1: the way from where it started to the target. */
  progress: number | null;
  /** 0 to 1: the share of the time already gone. */
  elapsed: number;
  status: GoalStatus;
  reachedAt: string | null;
}

interface GoalRow {
  id: string;
  project_id: string;
  measure: string;
  direction: 'at_least' | 'at_most';
  target: number;
  window_days: number;
  starts_on: string;
  due_on: string;
  start_value: number | null;
  last_value: number | null;
  last_read_at: Date | null;
  reached_at: Date | null;
}

const COLUMNS = `id, project_id, measure, direction, target::float8 AS target, window_days,
  to_char(starts_on, 'YYYY-MM-DD') AS starts_on, to_char(due_on, 'YYYY-MM-DD') AS due_on,
  start_value::float8 AS start_value, last_value::float8 AS last_value, last_read_at, reached_at`;

/** At most this many goals an account: each is read once a day. */
export const MAX_GOALS = 50;

const reached = (direction: GoalRow['direction'], value: number, target: number) =>
  direction === 'at_least' ? value >= target : value <= target;

/** The way done from the start to the target, 0 to 1; a start already at the target is done. */
export function progressOf(
  direction: GoalRow['direction'],
  start: number | null,
  current: number | null,
  target: number,
): number | null {
  if (start === null || current === null) return null;
  if (reached(direction, current, target)) return 1;
  const way = target - start;
  if (way === 0) return 1;
  return Math.min(1, Math.max(0, (current - start) / way));
}

const DAY = 86_400_000;
const dayOf = (iso: string) => Date.parse(`${iso}T00:00:00Z`);

/** The goal as the person reads it: where it is, how far along, and whether it keeps pace. */
export function goalView(r: GoalRow, now: Date): GoalView {
  const def = measureOf(r.measure);
  const progress = progressOf(r.direction, r.start_value, r.last_value, r.target);
  const span = dayOf(r.due_on) - dayOf(r.starts_on);
  const elapsed = Math.min(1, Math.max(0, (now.getTime() - dayOf(r.starts_on)) / span));
  const past = now.getTime() >= dayOf(r.due_on) + DAY;
  const met = r.last_value !== null && reached(r.direction, r.last_value, r.target);
  const status: GoalStatus =
    r.reached_at || (met && !past)
      ? 'reached'
      : past
        ? 'missed'
        : progress === null
          ? 'unread'
          : elapsed - progress > 0.25
            ? 'behind'
            : 'on_track';
  return {
    id: r.id,
    projectId: r.project_id,
    measure: r.measure,
    name: def?.name ?? { fr: r.measure, en: r.measure },
    unit: def?.unit ?? 'count',
    direction: r.direction,
    target: r.target,
    windowDays: r.window_days,
    windowed: def?.windowed ?? false,
    startsOn: r.starts_on,
    dueOn: r.due_on,
    start: r.start_value,
    current: r.last_value,
    lastReadAt: r.last_read_at?.toISOString() ?? null,
    progress,
    elapsed,
    status,
    reachedAt: r.reached_at?.toISOString() ?? null,
  };
}

export async function goalsOf(client: Client, now: Date, projectId?: string): Promise<GoalView[]> {
  const { rows } = await client.query<GoalRow>(
    `SELECT ${COLUMNS} FROM goals WHERE ($1::uuid IS NULL OR project_id = $1) ORDER BY due_on, created_at`,
    [projectId ?? null],
  );
  return rows.map((r) => goalView(r, now));
}

export const goalInput = z.object({
  measure: z.string().min(1).max(60),
  direction: z.enum(['at_least', 'at_most']),
  target: z.number().finite().min(-1e9).max(1e9),
  windowDays: z.number().int().min(1).max(90).default(7),
  dueOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/u),
});

const personOnly = (actor: Actor) => {
  if (actor.channel !== 'console')
    throw new AppError('goals.person_only', 403, 'A person sets the goals, in the console.');
};

/** A goal the person set: its measure readable for this account, its date ahead; read at once. */
export async function createGoal(
  deps: BusinessDeps,
  actor: Actor,
  projectId: string,
  raw: unknown,
): Promise<GoalView> {
  personOnly(actor);
  const parsed = goalInput.safeParse(raw);
  if (!parsed.success || !z.uuid().safeParse(projectId).success)
    throw new AppError(
      'request.invalid',
      400,
      'Expected a measure, a direction, a target and a date.',
    );
  const input = parsed.data;
  const def = measureOf(input.measure);
  if (!def) throw new AppError('loops.measure_unknown', 400, 'Pono cannot read this measure.');
  const view = (await listMeasures(deps, actor)).find((m) => m.id === def.id);
  if (!view?.available)
    throw new AppError(
      'loops.measure_unavailable',
      409,
      'Pono cannot read this measure yet: connect the tool it needs first.',
      { measure: def.id, source: def.source },
    );
  const today = deps.now().toISOString().slice(0, 10);
  if (input.dueOn <= today)
    throw new AppError('goals.due_past', 400, 'The date of a goal is after today.');
  const start = await readMeasure(
    deps,
    actor.organizationId,
    def,
    projectId,
    input.windowDays,
  ).catch(() => null);
  return withOrganization(deps.pool, actor.organizationId, async (client) => {
    const project = await client.query('SELECT 1 FROM projects WHERE id = $1', [projectId]);
    if (!project.rowCount) throw new AppError('project.not_found', 404, 'No such project.');
    const n = (await client.query<{ n: number }>('SELECT count(*)::int AS n FROM goals')).rows[0]!
      .n;
    if (n >= MAX_GOALS) throw new AppError('goals.limit', 409, `At most ${MAX_GOALS} goals.`);
    const { rows } = await client.query<GoalRow>(
      `INSERT INTO goals (organization_id, project_id, measure, direction, target, window_days,
                          starts_on, due_on, start_value, last_value, last_read_at, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9, $10, $11)
       RETURNING ${COLUMNS}`,
      [
        actor.organizationId,
        projectId,
        def.id,
        input.direction,
        input.target,
        input.windowDays,
        today,
        input.dueOn,
        start,
        start === null ? null : deps.now(),
        actor.personId,
      ],
    );
    await record(client, {
      organizationId: actor.organizationId,
      projectId,
      action: 'goal.created',
      actorPerson: actor.personId,
      channel: actor.channel,
      detail: {
        goal: rows[0]!.id,
        measure: def.id,
        direction: input.direction,
        target: input.target,
      },
    });
    return goalView(rows[0]!, deps.now());
  });
}

export async function deleteGoal(deps: BusinessDeps, actor: Actor, id: string): Promise<void> {
  personOnly(actor);
  if (!z.uuid().safeParse(id).success) throw new AppError('goals.not_found', 404, 'No such goal.');
  await withOrganization(deps.pool, actor.organizationId, async (client) => {
    const { rows } = await client.query<{ project_id: string; measure: string }>(
      'DELETE FROM goals WHERE id = $1 RETURNING project_id, measure',
      [id],
    );
    if (!rows[0]) throw new AppError('goals.not_found', 404, 'No such goal.');
    await record(client, {
      organizationId: actor.organizationId,
      projectId: rows[0].project_id,
      action: 'goal.deleted',
      actorPerson: actor.personId,
      channel: actor.channel,
      detail: { goal: id, measure: rows[0].measure },
    });
  });
}

/**
 * The daily reading (hourly job, each goal at most once in 23 hours, until its date has passed):
 * the value now, the start where there was none, and the day it is reached, journaled once.
 */
export async function readGoals(deps: BusinessDeps, organizationId: string): Promise<number> {
  const now = deps.now();
  const due = await withOrganization(
    deps.pool,
    organizationId,
    async (client) =>
      (
        await client.query<GoalRow>(
          `SELECT ${COLUMNS} FROM goals
         WHERE reached_at IS NULL AND due_on >= $1::date - 1
           AND (last_read_at IS NULL OR last_read_at < $2::timestamptz)`,
          [now.toISOString().slice(0, 10), new Date(now.getTime() - 23 * 3_600_000)],
        )
      ).rows,
  );
  let read = 0;
  for (const g of due) {
    const def = measureOf(g.measure);
    if (!def) continue;
    const value = await readMeasure(deps, organizationId, def, g.project_id, g.window_days).catch(
      () => null,
    );
    if (value === null) continue;
    read++;
    const done = reached(g.direction, value, g.target);
    await withOrganization(deps.pool, organizationId, async (client) => {
      await client.query(
        `UPDATE goals SET last_value = $2, last_read_at = $3::timestamptz,
                start_value = COALESCE(start_value, $2), reached_at = CASE WHEN $4 THEN $3::timestamptz END
         WHERE id = $1`,
        [g.id, value, now, done],
      );
      if (done)
        await record(client, {
          organizationId,
          projectId: g.project_id,
          action: 'goal.reached',
          actorPerson: null,
          channel: 'system',
          detail: { goal: g.id, measure: g.measure, target: g.target, value },
        });
    });
  }
  return read;
}

export function goalRoutes(deps: BusinessDeps): Hono<AppEnv> {
  return new Hono<AppEnv>()
    .get('/goals', async (c) =>
      c.json({
        goals: await withOrganization(deps.pool, c.var.actor.organizationId, (client) =>
          goalsOf(client, deps.now()),
        ),
      }),
    )
    .get('/projects/:id/goals', async (c) => {
      const id = c.req.param('id');
      if (!z.uuid().safeParse(id).success)
        throw new AppError('project.not_found', 404, 'No such project.');
      return c.json({
        goals: await withOrganization(deps.pool, c.var.actor.organizationId, (client) =>
          goalsOf(client, deps.now(), id),
        ),
      });
    })
    .post('/projects/:id/goals', async (c) =>
      c.json(
        await createGoal(
          deps,
          c.var.actor,
          c.req.param('id'),
          await c.req.json().catch(() => null),
        ),
        201,
      ),
    )
    .delete('/goals/:id', async (c) => {
      await deleteGoal(deps, c.var.actor, c.req.param('id'));
      return c.body(null, 204);
    });
}
