import { Hono } from 'hono';
import { z } from 'zod';
import { systemActor, type Actor, type AppEnv } from '../../platform/context.js';
import { withOrganization, type Client } from '../../platform/db.js';
import { AppError } from '../../platform/errors.js';
import { siteMetrics } from '../analytics/index.js';
import { salesCount, type BusinessDeps } from '../business/index.js';
import { activeCredentials } from '../connections/index.js';
import { declaredTools, readDeclared } from './tools.js';
import { record } from '../journal/index.js';
import { allowed, gatewayDepsOf, toolsOfServer } from '../gateway/index.js';
import {
  callSchema,
  catalogLoops,
  conditionNow,
  conditionSchema,
  measuresOf,
  fill,
  LEVELS,
  loopCeiling,
  loopSettings,
  loopsOf,
  pathLoop,
  PATH_COLUMNS,
  type ActionCall,
  type Condition,
  type Loop,
  type LoopLevel,
  type PathRow,
} from '../loops/index.js';
import { capabilitiesOf } from '../capabilities/index.js';
import { raiseSignal, resolveSignal, type SignalKind } from '../signals/index.js';
import {
  fires,
  allMeasures,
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
  'releases.broken': async (client, q) =>
    count(
      client,
      `SELECT count(*)::int AS n FROM signals
        WHERE project_id = $1 AND kind = 'release_broken' AND first_seen > $2`,
      [q.projectId, q.since],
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
  memo?: Map<string, Promise<unknown>>,
): Promise<number | null> {
  const to = deps.now();
  const from = new Date(to.getTime() - windowDays * 86_400_000);
  // A declared tool's measure (124): the person's own key, the project's production address.
  if (measure.read && measure.provider) {
    if (!deps.toolFetch) return null;
    const found = await withOrganization(deps.pool, organizationId, async (client) => ({
      credential: (await activeCredentials(client, deps.sealer, measure.source as never)).find(
        (c) => c.provider === measure.provider,
      )?.credential,
      site: (
        await client.query<{ production_url: string | null }>(
          'SELECT production_url FROM projects WHERE id = $1',
          [projectId],
        )
      ).rows[0]?.production_url,
    }));
    if (!found.credential || !found.site) return null;
    const fields = JSON.parse(found.credential) as Record<string, string>;
    return readDeclared(
      measure.provider,
      measure.read,
      { ...fields, site: found.site },
      deps.toolFetch,
      memo,
    );
  }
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
  if (measure.id === 'visitors.count') {
    if (!deps.analytics) return null;
    const m = await siteMetrics(
      { ...deps, analytics: deps.analytics },
      systemActor(organizationId),
      projectId,
      windowDays,
    );
    return m.source === 'measured' ? m.stats.visitors : null;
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
  /** The one tool that brings it, for a declared tool's measure (124). */
  tool: string | null;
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
  return allMeasures().map((m) => {
    const providers = linked
      .filter((c) => c.kind === m.source && (!m.provider || c.provider === m.provider))
      .map((c) => c.provider);
    return {
      id: m.id,
      name: m.name,
      unit: m.unit,
      source: m.source,
      via: m.via,
      windowed: m.windowed,
      available: m.source === 'pono' || providers.length > 0,
      providers,
      tool: m.provider ?? null,
    };
  });
}

const personOnly = (actor: Actor) => {
  if (actor.channel !== 'console')
    throw new AppError('loops.person_only', 403, 'A person sets the loops, in the console.');
};

/** At most this many paths an account: each is read every hour at most, on every project. */
export const MAX_PATHS = 50;

export const pathInput = z
  .object({
    name: z.string().trim().min(1).max(80),
    measure: z.string().min(1).max(60),
    projects: z.array(z.uuid()).min(1).max(100).nullable().optional(),
    windowDays: z.number().int().min(1).max(90).default(7),
    op: z.enum(OPS as [PathOp, ...PathOp[]]).optional(),
    value: z.number().finite().min(-1e9).max(1e9).optional(),
    /** 123: any condition (a value, a change, an event, all of several); else op and value. */
    condition: conditionSchema.optional(),
    rhythm: z.enum(['hourly', 'daily', 'weekly'] as [PathRhythm, ...PathRhythm[]]).default('daily'),
    /** 125: make a task (by default), or call a tool of one of the person's MCP servers. */
    action: z.enum(['task', 'call']).default('task'),
    call: callSchema.optional(),
    criteria: z.array(z.string().trim().min(1).max(200)).max(5).default([]),
    level: z.enum(LEVELS as [LoopLevel, ...LoopLevel[]]).optional(),
  })
  .refine((d) => d.condition || (d.op && d.value !== undefined))
  .refine((d) => (d.action === 'call') === !!d.call)
  .transform((d) => ({
    ...d,
    condition: d.condition ?? ({ kind: 'value', op: d.op!, value: d.value! } as Condition),
  }));

/** The events a loop may watch: the ones Pono's sources raise, and what an assistant brings back. */
export const EVENTS = (): string[] => [
  ...new Set([
    ...catalogLoops().flatMap((l) => (l.condition.kind === 'event' ? [l.condition.signal] : [])),
    'external',
  ]),
];

/** What is wrong with a condition, if anything: an unknown measure or event, an event inside « all ». */
function conditionFault(c: Condition, own: string): string | null {
  if (c.kind === 'event') return EVENTS().includes(c.signal) ? null : `event:${c.signal}`;
  if (c.kind === 'all') {
    for (const x of c.of) {
      if (x.kind === 'event') return 'event_in_all';
      const f = conditionFault(x, own);
      if (f) return f;
    }
    return null;
  }
  const m = c.measure ?? own;
  return measureOf(m) ? null : `measure:${m}`;
}
export type PathInput = z.input<typeof pathInput>;

/**
 * The tool a loop will call must exist on an active server of the person (125). The server's right
 * is not raised: at « read » a tool that changes something is refused here, at once.
 */
async function checkCall(deps: BusinessDeps, actor: Actor, call: ActionCall): Promise<void> {
  const { access, tools } = await toolsOfServer(gatewayDepsOf(deps), actor, call.server).catch(
    (e: unknown) => {
      throw e instanceof AppError && e.code.startsWith('outside.')
        ? new AppError('loops.call_server', 409, 'No such connected server.', {
            server: call.server,
          })
        : e;
    },
  );
  const tool = tools.find((t) => t.name === call.tool);
  if (!tool)
    throw new AppError('loops.call_tool', 404, 'This server has no such tool.', {
      server: call.server,
      tool: call.tool,
    });
  if (allowed(access, tool.readOnly) === 'no')
    throw new AppError(
      'loops.call_refused',
      403,
      'The person lets Pono only read this server: this tool changes something.',
      { server: call.server, tool: call.tool },
    );
}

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
  const fault = measure ? conditionFault(input.condition, measure.id) : `measure:${input.measure}`;
  if (fault)
    throw new AppError('loops.measure_unknown', 400, `Pono cannot read « ${fault} ».`, {
      measure: fault.replace(/^[a-z_]+:/u, ''),
    });
  const views = await listMeasures(deps, actor);
  const missing = [measure!.id, ...measuresOf(input.condition, measure!.id)]
    .map((id) => views.find((m) => m.id === id)!)
    .find((m) => !m.available);
  if (missing)
    throw new AppError(
      'loops.measure_unavailable',
      409,
      'Pono cannot read this measure yet: connect the tool it needs first.',
      { measure: missing.id, source: missing.source },
    );
  if (input.call) await checkCall(deps, actor, input.call);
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
                               condition, rhythm, action, call, criteria, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $12, $13, $10, $11)
       RETURNING ${PATH_COLUMNS}`,
      [
        actor.organizationId,
        input.name,
        measure!.id,
        input.projects ?? null,
        input.windowDays,
        input.condition.kind === 'value' ? input.condition.op : 'gte',
        input.condition.kind === 'value' ? input.condition.value : 0,
        input.condition,
        input.rhythm,
        input.criteria,
        actor.personId,
        input.action,
        input.call ? JSON.stringify(input.call) : null,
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
        measure: measure!.id,
        condition: input.condition,
        ...(input.call ? { call: { server: input.call.server, tool: input.call.tool } } : {}),
      },
    });
    return { id: loop.id };
  });
}

/** What Pono answers to a loop an assistant drew from the person's words (122): can it read it? */
export type Feasibility =
  | { verdict: 'yes'; measure: MeasureView; link: string }
  | { verdict: 'missing_tool'; measure: MeasureView; source: string; connect: string; link: string }
  | { verdict: 'no'; reason: 'unknown_measure' | 'invalid'; closest: MeasureView[] }
  /** 125: the tool to call is not there, or its server only lets Pono read. */
  | { verdict: 'no'; reason: 'call_server' | 'call_tool' | 'call_refused'; closest: MeasureView[] };

/** The console address that opens the loop filled in, for the person to validate or correct. */
export function newLoopLink(base: string, input: z.output<typeof pathInput>): string {
  const c = input.condition;
  const q = new URLSearchParams({
    new: '1',
    name: input.name,
    measure: input.measure,
    window: String(input.windowDays),
    rhythm: input.rhythm,
  });
  // A value reads as two words of the sentence; any other condition travels whole.
  if (c.kind === 'value') {
    q.set('op', c.op);
    q.set('value', String(c.value));
  } else q.set('when', JSON.stringify(c));
  if (input.projects?.length) q.set('projects', input.projects.join(','));
  if (input.level) q.set('level', input.level);
  for (const x of input.criteria) q.append('criteria', x);
  if (input.call) q.set('call', JSON.stringify(input.call));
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
  if (!measure || conditionFault(input.condition, measure.id)) {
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
  if (input.call) {
    const refused = await checkCall(deps, actor, input.call).then(
      () => null,
      (e: unknown) => {
        if (e instanceof AppError && e.code.startsWith('loops.call_'))
          return e.code.slice('loops.'.length) as 'call_server' | 'call_tool' | 'call_refused';
        throw e;
      },
    );
    if (refused) return { verdict: 'no', reason: refused, closest: readable };
  }
  const link = newLoopLink(deps.publicUrl, input);
  const missing = [measure.id, ...measuresOf(input.condition, measure.id)]
    .map((id) => measures.find((m) => m.id === id)!)
    .find((m) => !m.available);
  if (missing)
    return {
      verdict: 'missing_tool',
      measure: missing,
      source: missing.source,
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

type Figures = Record<string, number>;
type Reader = (measure: string, windowDays: number) => Promise<number | null>;

/**
 * Whether a condition holds, with the figures it read; null when Pono cannot read a measure now
 * (a loop never opens nor closes on a gap). Events are not read here: their source raises them.
 */
export async function evaluate(
  c: Condition,
  own: string,
  windowDays: number,
  read: Reader,
): Promise<{ holds: boolean; figures: Figures } | null> {
  if (c.kind === 'event') return null;
  if (c.kind === 'all') {
    const figures: Figures = {};
    let holds = true;
    for (const part of c.of) {
      const r = await evaluate(part, own, windowDays, read);
      if (!r) return null;
      Object.assign(figures, r.figures);
      holds &&= r.holds;
    }
    return { holds, figures };
  }
  const id = c.measure ?? own;
  const now = await read(id, windowDays);
  if (now === null) return null;
  if (c.kind === 'value')
    return { holds: fires(c.op, now, c.value), figures: { [id]: now, measured: now } };
  // A change: this window against the average of the `compare` windows before it.
  const wide = await read(id, windowDays * (c.compare + 1));
  if (wide === null) return null;
  const previous = Math.max(0, wide - now) / c.compare;
  if (previous < c.min || previous === 0)
    return { holds: false, figures: { [id]: now, measured: now, previous } };
  const change = ((now - previous) / previous) * 100;
  const holds = c.direction === 'down' ? -change >= c.percent : change >= c.percent;
  return {
    holds,
    figures: { [id]: now, measured: now, previous, change: Math.abs(Math.round(change)) },
  };
}

/** Whether a loop reads in this pass: its rhythm has elapsed, and its set hour and day have come. */
export function due(l: Loop, lastRunAt: Date | null, now: Date): boolean {
  if (l.rhythm === 'event') return false;
  if (l.at?.hour !== undefined && now.getUTCHours() !== l.at.hour) return false;
  if (l.at?.weekday !== undefined && now.getUTCDay() !== l.at.weekday) return false;
  return !lastRunAt || now.getTime() - lastRunAt.getTime() >= RHYTHM_MS[l.rhythm];
}

/**
 * The hourly pass over every loop that reads (Pono's own and the person's): each one due reads its
 * measures once per project it watches, raises its signal while the condition holds, and closes it
 * when it no longer does. What happens next is the loop's level, in the levels machinery.
 */
export async function runLoops(
  deps: BusinessDeps,
  organizationId: string,
): Promise<{ read: number; fired: number }> {
  const now = deps.now();
  const { loops, settings, projects, signalling } = await withOrganization(
    deps.pool,
    organizationId,
    async (client) => {
      const loops = await loopsOf(client);
      const projects = (
        await client.query<{ id: string; name: string }>('SELECT id, name FROM projects')
      ).rows;
      // The kinds of tool the person let signal on each project (052), for the loops that ask it.
      const signalling = new Map<string, Set<string>>();
      for (const p of projects)
        signalling.set(
          p.id,
          new Set((await capabilitiesOf(client, p.id)).filter((c) => c.signal).map((c) => c.kind)),
        );
      const off = new Set(
        (
          await client.query<{ id: string }>('SELECT id FROM loop_paths WHERE NOT enabled')
        ).rows.map((r) => r.id),
      );
      return {
        loops: loops.filter((l) => !off.has(l.id)),
        settings: await loopSettings(client, loops),
        projects,
        signalling,
      };
    },
  );
  const lastRun = await withOrganization(
    deps.pool,
    organizationId,
    async (client) =>
      new Map(
        (
          await client.query<{ loop: string; last_run_at: Date }>(
            'SELECT loop, last_run_at FROM loop_runs',
          )
        ).rows.map((r) => [r.loop, r.last_run_at]),
      ),
  );
  let read = 0;
  let fired = 0;
  // One read per measure, project and window in a pass, however many loops share it.
  const cache = new Map<string, Promise<number | null>>();
  // One call per tool request in a pass: an audit that gives two scores runs once.
  const memo = new Map<string, Promise<unknown>>();
  for (const loop of loops) {
    if (!due(loop, lastRun.get(loop.id) ?? null, now)) continue;
    const condition = conditionNow(loop, settings.get(loop.id));
    const scope = loop.projects ? projects.filter((p) => loop.projects!.includes(p.id)) : projects;
    for (const project of scope) {
      if (loop.optIn && !signalling.get(project.id)?.has(loop.source)) continue;
      const reader: Reader = (id, days) => {
        const def = measureOf(id);
        if (!def) return Promise.resolve(null);
        const key = `${id}|${project.id}|${days}`;
        if (!cache.has(key))
          cache.set(
            key,
            readMeasure(deps, organizationId, def, project.id, days, memo).catch(() => null),
          );
        return cache.get(key)!;
      };
      const result = await evaluate(condition, loop.measure, loop.windowDays, reader);
      if (!result) continue;
      read++;
      const fingerprint = `${loop.signal}:${project.id}`;
      if (result.holds) fired++;
      await withOrganization(deps.pool, organizationId, async (client) => {
        if (result.holds)
          await raiseSignal(client, {
            organizationId,
            projectId: project.id,
            source: loop.source,
            kind: loop.signal as SignalKind,
            fingerprint,
            title: `${project.name}: ${loop.title ? fill(loop.title.en, result.figures) : loop.name.en}`,
            level: 'warn',
            detail: {
              loop: loop.id,
              measure: loop.measure,
              project: project.name,
              // What the console and À décider show, in the person's language (123).
              said: loop.title
                ? {
                    fr: fill(loop.title.fr, result.figures),
                    en: fill(loop.title.en, result.figures),
                  }
                : loop.name,
              ...result.figures,
            },
          });
        else await resolveSignal(client, fingerprint);
      });
    }
    await withOrganization(deps.pool, organizationId, (client) =>
      client.query(
        `INSERT INTO loop_runs (organization_id, loop, last_run_at) VALUES ($1, $2, $3)
         ON CONFLICT (organization_id, loop) DO UPDATE SET last_run_at = EXCLUDED.last_run_at`,
        [organizationId, loop.id, now],
      ),
    );
  }
  return { read, fired };
}

/** 121's name for the pass, kept for its callers. */
export const runPaths = runLoops;

/** `/v1/measures` and the written loops: the catalogue, a path stored, a path removed. */
export function measureRoutes(deps: BusinessDeps): Hono<AppEnv> {
  return new Hono<AppEnv>()
    .get('/measures', async (c) =>
      c.json({
        measures: await listMeasures(deps, c.var.actor),
        // The events a loop may watch, each with the measure that names it.
        events: catalogLoops().flatMap((l) =>
          l.condition.kind === 'event' ? [{ signal: l.condition.signal, measure: l.measure }] : [],
        ),
        // 124: the tools declared as files, so the console names and draws them without knowing them.
        tools: declaredTools().map((t) => ({
          id: t.id,
          name: t.name,
          mark: t.mark ?? null,
          kind: t.kind,
          kindName: t.kind_name,
        })),
      }),
    )
    .post('/loops/paths', async (c) =>
      c.json(await createPath(deps, c.var.actor, await c.req.json().catch(() => null)), 201),
    )
    .delete('/loops/paths/:id', async (c) => {
      await deletePath(deps, c.var.actor, c.req.param('id'));
      return c.body(null, 204);
    });
}
