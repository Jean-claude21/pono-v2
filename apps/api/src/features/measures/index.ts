import { Hono } from 'hono';
import { z } from 'zod';
import { systemActor, type Actor, type AppEnv } from '../../platform/context.js';
import { withOrganization, type Client } from '../../platform/db.js';
import { AppError } from '../../platform/errors.js';
import { siteMetrics } from '../analytics/index.js';
import { salesCount, type BusinessDeps } from '../business/index.js';
import { record } from '../journal/index.js';
import {
  LEVELS,
  loopCeiling,
  pathLoop,
  PATH_COLUMNS,
  type LoopLevel,
  type PathRow,
} from '../loops/index.js';
import { raiseSignal, resolveSignal } from '../signals/index.js';
import {
  fires,
  MEASURES,
  measureOf,
  OPS,
  RHYTHM_MS,
  type MeasureDef,
  type PathOp,
  type PathRhythm,
} from './catalog.js';

export * from './catalog.js';

/**
 * Measures and paths (121, D-126). A path is a loop the person wrote: Pono reads its measure at its
 * rhythm, on its projects, and raises a `path:<id>` signal while the condition holds; the signal
 * closes by itself when it stops holding (the measured effect). No AI runs here: every run is the
 * same read and the same comparison. What happens next is the loop's level, as for every loop.
 */

type Since = { projectId: string; since: Date };

/** Pono's own records, counted in the window or as they are now. */
const RECORDS: Record<string, (client: Client, q: Since) => Promise<number>> = {
  'errors.count': async (client, q) =>
    count(
      client,
      `SELECT coalesce(sum(occurrences), 0)::int AS n FROM signals
        WHERE project_id = $1 AND kind = 'error' AND last_seen > $2`,
      [q.projectId, q.since],
    ),
  'site.down': async (client, q) =>
    count(
      client,
      `SELECT count(*)::int AS n FROM signals
        WHERE project_id = $1 AND kind = 'uptime' AND resolved_at IS NULL`,
      [q.projectId],
    ),
  'deploys.failed': async (client, q) =>
    count(
      client,
      `SELECT count(*)::int AS n FROM signals
        WHERE project_id = $1 AND kind = 'deploy_failed' AND first_seen > $2`,
      [q.projectId, q.since],
    ),
  'ci.failed': async (client, q) =>
    count(
      client,
      `SELECT count(*)::int AS n FROM signals
        WHERE project_id = $1 AND kind = 'ci_failed' AND first_seen > $2`,
      [q.projectId, q.since],
    ),
  'dependencies.flaws': async (client, q) =>
    count(
      client,
      `SELECT count(*)::int AS n FROM signals
        WHERE project_id = $1 AND kind = 'dependency' AND resolved_at IS NULL`,
      [q.projectId],
    ),
  'tasks.to_decide': async (client, q) =>
    count(
      client,
      `SELECT count(*)::int AS n FROM task_runs WHERE project_id = $1 AND state = 'to_decide'`,
      [q.projectId],
    ),
};

async function count(client: Client, sql: string, params: unknown[]): Promise<number> {
  return (await client.query<{ n: number }>(sql, params)).rows[0]!.n;
}

/**
 * Reads one measure on one project over the window; null when Pono cannot read it now (the tool is
 * not linked to the project, or it refused): a path never fires, nor closes, on a gap.
 */
export async function readMeasure(
  deps: BusinessDeps,
  organizationId: string,
  measure: MeasureDef,
  projectId: string,
  windowDays: number,
): Promise<number | null> {
  const to = deps.now();
  const from = new Date(to.getTime() - windowDays * 86_400_000);
  if (measure.id === 'sales.count')
    return salesCount(deps, organizationId, projectId, { from, to });
  if (measure.id === 'visits.count') {
    if (!deps.analytics) return null;
    const m = await siteMetrics(
      { ...deps, analytics: deps.analytics },
      systemActor(organizationId),
      projectId,
      windowDays,
    );
    return m.source === 'measured' ? m.stats.visits : null;
  }
  const own = RECORDS[measure.id];
  if (!own) return null;
  return withOrganization(deps.pool, organizationId, (client) =>
    own(client, { projectId, since: from }),
  );
}

export interface MeasureView {
  id: string;
  name: { fr: string; en: string };
  unit: MeasureDef['unit'];
  source: string;
  via: MeasureDef['via'];
  windowed: boolean;
  /** Whether Pono can read it for this account now: its kind of tool is connected. */
  available: boolean;
  /** The account's tools it would read from (provider ids). */
  providers: string[];
}

/** The catalogue as this account sees it: what each measure needs, and whether it is there. */
export async function listMeasures(deps: BusinessDeps, actor: Actor): Promise<MeasureView[]> {
  const linked = await withOrganization(
    deps.pool,
    actor.organizationId,
    async (client) =>
      (
        await client.query<{ kind: string; provider: string }>(
          "SELECT DISTINCT kind, provider FROM connections WHERE status = 'active' ORDER BY provider",
        )
      ).rows,
  );
  return MEASURES.map((m) => {
    const providers = linked.filter((c) => c.kind === m.source).map((c) => c.provider);
    return {
      id: m.id,
      name: m.name,
      unit: m.unit,
      source: m.source,
      via: m.via,
      windowed: m.windowed,
      available: m.source === 'pono' || providers.length > 0,
      providers,
    };
  });
}

const personOnly = (actor: Actor) => {
  if (actor.channel !== 'console')
    throw new AppError('loops.person_only', 403, 'A person sets the loops, in the console.');
};

/** At most this many paths an account: each is read every hour at most, on every project. */
export const MAX_PATHS = 50;

export const pathInput = z.object({
  name: z.string().trim().min(1).max(80),
  measure: z.string().min(1).max(60),
  projects: z.array(z.uuid()).min(1).max(100).nullable().optional(),
  windowDays: z.number().int().min(1).max(90).default(7),
  op: z.enum(OPS as [PathOp, ...PathOp[]]),
  value: z.number().finite().min(-1e9).max(1e9),
  rhythm: z.enum(['hourly', 'daily', 'weekly'] as [PathRhythm, ...PathRhythm[]]).default('daily'),
  criteria: z.array(z.string().trim().min(1).max(200)).max(5).default([]),
  level: z.enum(LEVELS as [LoopLevel, ...LoopLevel[]]).optional(),
});
export type PathInput = z.input<typeof pathInput>;

/** Stores a path the person validated: its measure must exist and be readable for this account. */
export async function createPath(
  deps: BusinessDeps,
  actor: Actor,
  raw: unknown,
): Promise<{ id: string }> {
  personOnly(actor);
  const parsed = pathInput.safeParse(raw);
  if (!parsed.success)
    throw new AppError(
      'request.invalid',
      400,
      'Expected a name, a measure, a condition (op and value), a window and a rhythm.',
    );
  const input = parsed.data;
  const measure = measureOf(input.measure);
  if (!measure)
    throw new AppError('loops.measure_unknown', 400, `No measure « ${input.measure} ».`, {
      measure: input.measure,
    });
  const view = (await listMeasures(deps, actor)).find((m) => m.id === measure.id)!;
  if (!view.available)
    throw new AppError(
      'loops.measure_unavailable',
      409,
      'Pono cannot read this measure yet: connect the tool it needs first.',
      { measure: measure.id, source: measure.source },
    );
  return withOrganization(deps.pool, actor.organizationId, async (client) => {
    const n = await count(client, 'SELECT count(*)::int AS n FROM loop_paths', []);
    if (n >= MAX_PATHS)
      throw new AppError('loops.paths_limit', 409, `At most ${MAX_PATHS} written loops.`);
    if (input.projects) {
      const known = await count(
        client,
        'SELECT count(*)::int AS n FROM projects WHERE id = ANY($1)',
        [input.projects],
      );
      if (known !== new Set(input.projects).size)
        throw new AppError('project.not_found', 404, 'No such project.');
    }
    const { rows } = await client.query<PathRow>(
      `INSERT INTO loop_paths (organization_id, name, measure, projects, window_days, op, value,
                               rhythm, action, criteria, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'task', $9, $10)
       RETURNING ${PATH_COLUMNS}`,
      [
        actor.organizationId,
        input.name,
        measure.id,
        input.projects ?? null,
        input.windowDays,
        input.op,
        input.value,
        input.rhythm,
        input.criteria,
        actor.personId,
      ],
    );
    const loop = pathLoop(rows[0]!);
    if (input.level) {
      if (input.level === 'act_alone' && !loop.reversible)
        throw new AppError(
          'loops.not_reversible',
          409,
          'This loop does nothing that can be undone: it may act in a window at most.',
        );
      const rank = LEVELS.indexOf(input.level);
      if (rank > LEVELS.indexOf(loopCeiling(loop)))
        throw new AppError('loops.level_capped', 409, 'This loop may propose, not act.');
      await client.query(
        `INSERT INTO loop_settings (organization_id, loop, level, updated_by) VALUES ($1, $2, $3, $4)`,
        [actor.organizationId, loop.id, input.level, actor.personId],
      );
    }
    await record(client, {
      organizationId: actor.organizationId,
      action: 'loop.path_created',
      actorPerson: actor.personId,
      channel: actor.channel,
      detail: {
        loop: loop.id,
        name: input.name,
        measure: measure.id,
        op: input.op,
        value: input.value,
      },
    });
    return { id: loop.id };
  });
}

/** What Pono answers to a loop an assistant drew from the person's words (122): can it read it? */
export type Feasibility =
  | { verdict: 'yes'; measure: MeasureView; link: string }
  | { verdict: 'missing_tool'; measure: MeasureView; source: string; connect: string; link: string }
  | { verdict: 'no'; reason: 'unknown_measure' | 'invalid'; closest: MeasureView[] };

/** The console address that opens the loop filled in, for the person to validate or correct. */
export function newLoopLink(base: string, input: z.output<typeof pathInput>): string {
  const q = new URLSearchParams({
    new: '1',
    name: input.name,
    measure: input.measure,
    op: input.op,
    value: String(input.value),
    window: String(input.windowDays),
    rhythm: input.rhythm,
  });
  if (input.projects?.length) q.set('projects', input.projects.join(','));
  if (input.level) q.set('level', input.level);
  for (const c of input.criteria) q.append('criteria', c);
  return `${base}/loops?${q.toString()}`;
}

/**
 * Checks a loop before anything is stored (122): the measure exists and this account can read it,
 * else which tool to connect, else the closest measures it can read. Nothing is written: the person
 * validates in the console, from the link.
 */
export async function checkPath(
  deps: BusinessDeps & { publicUrl: string },
  actor: Actor,
  raw: unknown,
): Promise<Feasibility> {
  const measures = await listMeasures(deps, actor);
  const readable = measures.filter((m) => m.available);
  const parsed = pathInput.safeParse(raw);
  if (!parsed.success) return { verdict: 'no', reason: 'invalid', closest: readable };
  const input = parsed.data;
  if (input.projects) {
    const known = await withOrganization(deps.pool, actor.organizationId, (client) =>
      count(client, 'SELECT count(*)::int AS n FROM projects WHERE id = ANY($1)', [input.projects]),
    );
    if (known !== new Set(input.projects).size)
      throw new AppError('project.not_found', 404, 'No such project.');
  }
  const measure = measures.find((m) => m.id === input.measure);
  if (!measure) {
    // The closest: the readable measures of the same family first (« sales.* » for « sales.week »).
    const family = input.measure.split('.')[0];
    return {
      verdict: 'no',
      reason: 'unknown_measure',
      closest: [
        ...readable.filter((m) => m.id.split('.')[0] === family),
        ...readable.filter((m) => m.id.split('.')[0] !== family),
      ],
    };
  }
  const link = newLoopLink(deps.publicUrl, input);
  if (!measure.available)
    return {
      verdict: 'missing_tool',
      measure,
      source: measure.source,
      connect: `${deps.publicUrl}/connections`,
      link,
    };
  return { verdict: 'yes', measure, link };
}

/** Removes a path: its level, and its open signals, which nothing watches any more. */
export async function deletePath(deps: BusinessDeps, actor: Actor, id: string): Promise<void> {
  personOnly(actor);
  if (!z.uuid().safeParse(id).success) throw new AppError('loops.not_found', 404, 'No such loop.');
  await withOrganization(deps.pool, actor.organizationId, async (client) => {
    const { rows } = await client.query<{ name: string }>(
      'DELETE FROM loop_paths WHERE id = $1 RETURNING name',
      [id],
    );
    if (!rows[0]) throw new AppError('loops.not_found', 404, 'No such loop.');
    await client.query('DELETE FROM loop_settings WHERE loop = $1', [id]);
    await client.query(
      'UPDATE signals SET resolved_at = now() WHERE kind = $1 AND resolved_at IS NULL',
      [`path:${id}`],
    );
    await record(client, {
      organizationId: actor.organizationId,
      action: 'loop.path_deleted',
      actorPerson: actor.personId,
      channel: actor.channel,
      detail: { loop: id, name: rows[0].name },
    });
  });
}

/**
 * The hourly pass over the written paths: each one due at its rhythm reads its measure once per
 * project, raises its signal while the condition holds, and closes it when it no longer does.
 */
export async function runPaths(
  deps: BusinessDeps,
  organizationId: string,
): Promise<{ read: number; fired: number }> {
  const now = deps.now();
  const { paths, projects } = await withOrganization(deps.pool, organizationId, async (client) => ({
    paths: (
      await client.query<PathRow>(
        `SELECT ${PATH_COLUMNS} FROM loop_paths WHERE enabled ORDER BY created_at`,
      )
    ).rows,
    projects: (await client.query<{ id: string; name: string }>('SELECT id, name FROM projects'))
      .rows,
  }));
  let read = 0;
  let fired = 0;
  // One read per measure, project and window in a pass, however many paths share it.
  const cache = new Map<string, Promise<number | null>>();
  for (const path of paths) {
    if (path.last_run_at && now.getTime() - path.last_run_at.getTime() < RHYTHM_MS[path.rhythm])
      continue;
    const measure = measureOf(path.measure);
    if (!measure) continue;
    const scope = path.projects ? projects.filter((p) => path.projects!.includes(p.id)) : projects;
    for (const project of scope) {
      const key = `${measure.id}|${project.id}|${path.window_days}`;
      if (!cache.has(key))
        cache.set(
          key,
          readMeasure(deps, organizationId, measure, project.id, path.window_days).catch(
            () => null,
          ),
        );
      const measured = await cache.get(key)!;
      if (measured === null) continue;
      read++;
      const fingerprint = `path:${path.id}:${project.id}`;
      const holds = fires(path.op, measured, path.value);
      if (holds) fired++;
      await withOrganization(deps.pool, organizationId, async (client) => {
        if (holds)
          await raiseSignal(client, {
            organizationId,
            projectId: project.id,
            source: measure.source,
            kind: `path:${path.id}`,
            fingerprint,
            title: `${project.name}: ${path.name}`,
            level: 'warn',
            detail: {
              path: path.id,
              measure: measure.id,
              measured,
              op: path.op,
              value: path.value,
              windowDays: path.window_days,
            },
          });
        else await resolveSignal(client, fingerprint);
      });
    }
    await withOrganization(deps.pool, organizationId, (client) =>
      client.query('UPDATE loop_paths SET last_run_at = $2 WHERE id = $1', [path.id, now]),
    );
  }
  return { read, fired };
}

/** `/v1/measures` and the written loops: the catalogue, a path stored, a path removed. */
export function measureRoutes(deps: BusinessDeps): Hono<AppEnv> {
  return new Hono<AppEnv>()
    .get('/measures', async (c) => c.json({ measures: await listMeasures(deps, c.var.actor) }))
    .post('/loops/paths', async (c) =>
      c.json(await createPath(deps, c.var.actor, await c.req.json().catch(() => null)), 201),
    )
    .delete('/loops/paths/:id', async (c) => {
      await deletePath(deps, c.var.actor, c.req.param('id'));
      return c.body(null, 204);
    });
}
