import { readdirSync, readFileSync } from 'node:fs';
import { Hono } from 'hono';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { withOrigin } from '../../platform/origin.js';
import { z } from 'zod';
import { systemActor, type Actor, type AppEnv } from '../../platform/context.js';
import { withOrganization, type Client } from '../../platform/db.js';
import { AppError } from '../../platform/errors.js';
import { record } from '../journal/index.js';
import type { ProjectsDeps } from '../projects/index.js';
import type { SignalKind } from '../signals/index.js';
import { rollbackProduction } from '../releases/index.js';
import { addTask } from '../tasks/index.js';
import {
  ACTIONS,
  maxLevelOf,
  measureOf,
  type LoopAction,
  type PathOp,
  type PathRhythm,
} from '../measures/catalog.js';

/**
 * The loop engine (081, D-087): one mechanism for everything Pono watches. A loop is a card: where
 * it reads (source), when (trigger), from when it counts (threshold), what it does (action), how far
 * it may go (level), and where the person sees it. Today's signals are its first loops; their
 * behaviour at the default level (« observe ») is the one they had before the engine.
 */

export type LoopLevel = 'observe' | 'propose' | 'act_window' | 'act_alone';
export const LEVELS: readonly LoopLevel[] = ['observe', 'propose', 'act_window', 'act_alone'];

export interface Loop {
  id: string;
  /** The signals this loop owns. */
  kinds: SignalKind[];
  /** Where it reads, as a kind of connection (121: open, a new tool brings its own). */
  source: string;
  trigger: 'hourly' | 'daily' | 'webhook' | 'weekly';
  /** 120: a loop of the weekly business pass reads its proposals, not signals. */
  weekly?: 'no_sales' | 'sales_drop' | 'sales_up' | 'visits_drop';
  /** Its level when the person never set one (the weekly ones proposed before they were loops). */
  defaultLevel?: LoopLevel;
  /** Its own threshold, when the person may move it. */
  threshold?: { unit: 'percent' | 'count'; default: number; min: number; max: number };
  /** What acting means: a repair task, or putting the previous version back online (083). */
  action: LoopAction;
  /** « Act alone » is offered only when what the loop does can be undone (083: a rollback). */
  reversible: boolean;
  /** What « done » means for the task it makes, written in the task. */
  criteria: string[];
  /** 121: the highest level it may reach (a path read through an aggregator only proposes). */
  maxLevel?: LoopLevel;
  /** 121: a path the person wrote: the measure, the condition, the scope. */
  custom?: LoopPath;
}

/** A loop the person wrote (121, D-126): one measure, a condition, a window, a rhythm. */
export interface LoopPath {
  name: string;
  measure: string;
  projects: string[] | null;
  windowDays: number;
  /** Whether the measure counts over the window, or is read as it is now. */
  windowed: boolean;
  op: PathOp;
  value: number;
  rhythm: PathRhythm;
}

export const LOOPS: readonly Loop[] = [
  {
    id: 'site_down',
    kinds: ['uptime'],
    source: 'hosting',
    trigger: 'hourly',
    action: 'task',
    reversible: false,
    criteria: ['Production answers again at its address'],
  },
  {
    id: 'deploy_failed',
    kinds: ['deploy_failed'],
    source: 'hosting',
    trigger: 'hourly',
    action: 'task',
    reversible: false,
    criteria: ['The production build succeeds again'],
  },
  {
    id: 'dependency',
    kinds: ['dependency'],
    source: 'code_host',
    trigger: 'daily',
    action: 'task',
    reversible: false,
    criteria: ['The vulnerable package is updated or removed', 'The checks are green'],
  },
  {
    id: 'visits_drop',
    kinds: ['visits_drop'],
    source: 'analytics',
    trigger: 'daily',
    threshold: { unit: 'percent', default: 40, min: 10, max: 95 },
    action: 'task',
    reversible: false,
    criteria: ['The cause of the drop is found and written in the task'],
  },
  {
    id: 'error',
    kinds: ['error'],
    source: 'errors',
    trigger: 'webhook',
    threshold: { unit: 'count', default: 1, min: 1, max: 1000 },
    action: 'task',
    reversible: false,
    criteria: ['The error no longer happens', 'A test covers it'],
  },
  {
    id: 'ci_failed',
    kinds: ['ci_failed'],
    source: 'code_host',
    trigger: 'webhook',
    action: 'task',
    reversible: false,
    criteria: ['The workflow passes again on the default branch'],
  },
  {
    // 083: in the hour after a merge, production down or new errors; the answer is a rollback,
    // which a later release undoes, so this loop alone may act without asking.
    id: 'post_release',
    kinds: ['release_broken'],
    source: 'hosting',
    trigger: 'hourly',
    action: 'rollback',
    reversible: true,
    criteria: ['The previous version is back online', 'The cause is fixed in a new release'],
  },
  // 120: the weekly business pass, Monday morning: each proposal it made is now a loop
  // the person can quiet (observe), keep (propose, as before) or let act (a task at once).
  {
    id: 'no_sales',
    kinds: [],
    weekly: 'no_sales',
    source: 'sales',
    trigger: 'weekly',
    defaultLevel: 'propose',
    action: 'task',
    reversible: false,
    criteria: ['A test purchase goes through', 'What blocked buyers, if anything, is fixed'],
  },
  {
    id: 'sales_drop',
    kinds: [],
    weekly: 'sales_drop',
    source: 'sales',
    trigger: 'weekly',
    defaultLevel: 'propose',
    action: 'task',
    reversible: false,
    criteria: ['The likely cause is written in the task', 'One change is proposed to fix it'],
  },
  {
    id: 'sales_up',
    kinds: [],
    weekly: 'sales_up',
    source: 'sales',
    trigger: 'weekly',
    defaultLevel: 'propose',
    action: 'task',
    reversible: false,
    criteria: ['What worked is written in the task', 'One next step is proposed'],
  },
  {
    id: 'visits_week',
    kinds: [],
    weekly: 'visits_drop',
    source: 'analytics',
    trigger: 'weekly',
    defaultLevel: 'propose',
    action: 'task',
    reversible: false,
    criteria: ['The cause of the drop is found and written in the task'],
  },
];

const byId = new Map(LOOPS.map((l) => [l.id, l]));
/** 120: the loop behind a weekly business proposal. */
export const loopOfWeekly = (kind: string): Loop | undefined =>
  LOOPS.find((l) => l.weekly === kind);
const loopOfKindIn = (loops: readonly Loop[], kind: SignalKind): Loop | undefined =>
  loops.find((l) => l.kinds.includes(kind));
export const loopOfKind = (kind: SignalKind): Loop | undefined => loopOfKindIn(LOOPS, kind);

const LEVEL_RANK: Record<LoopLevel, number> = {
  observe: 0,
  propose: 1,
  act_window: 2,
  act_alone: 3,
};
/** The level a loop may reach: its cap, else « act alone » only when what it does can be undone. */
export const loopCeiling = (l: Loop): LoopLevel =>
  l.maxLevel ?? (l.reversible ? 'act_alone' : 'act_window');
const above = (level: LoopLevel, ceiling: LoopLevel) => LEVEL_RANK[level] > LEVEL_RANK[ceiling];

export interface PathRow {
  id: string;
  name: string;
  measure: string;
  projects: string[] | null;
  window_days: number;
  op: PathOp;
  value: number;
  rhythm: PathRhythm;
  action: string;
  criteria: string[];
  enabled: boolean;
  last_run_at: Date | null;
}

export const PATH_COLUMNS = `id, name, measure, projects, window_days, op, value::float8 AS value, rhythm,
  action, criteria, enabled, last_run_at`;

/** A stored path as a loop: it raises `path:<id>` signals, and the levels machinery does the rest. */
export function pathLoop(r: PathRow): Loop {
  const measure = measureOf(r.measure);
  const action: LoopAction = r.action in ACTIONS ? (r.action as LoopAction) : 'task';
  return {
    id: r.id,
    kinds: [`path:${r.id}`],
    source: measure?.source ?? 'pono',
    trigger: r.rhythm,
    defaultLevel: 'propose',
    action,
    reversible: ACTIONS[action].reversible,
    maxLevel: maxLevelOf(measure?.via ?? 'pono', action),
    criteria: r.criteria.length ? r.criteria : [`« ${r.name} » no longer holds`],
    custom: {
      name: r.name,
      measure: r.measure,
      projects: r.projects,
      windowDays: r.window_days,
      windowed: measure?.windowed ?? true,
      op: r.op,
      value: r.value,
      rhythm: r.rhythm,
    },
  };
}

/** Every loop of the organization in context: Pono's own, then the paths the person wrote. */
export async function loopsOf(client: Client): Promise<Loop[]> {
  const { rows } = await client.query<PathRow>(
    `SELECT ${PATH_COLUMNS} FROM loop_paths ORDER BY created_at`,
  );
  return [...LOOPS, ...rows.map(pathLoop)];
}

export interface LoopSetting {
  level: LoopLevel;
  threshold: number | null;
}

/** Each loop's level and threshold for the organization in context; defaults where unset. */
export async function loopSettings(client: Client): Promise<Map<string, LoopSetting>> {
  const { rows } = await client.query<{ loop: string; level: LoopLevel; threshold: number | null }>(
    'SELECT loop, level, threshold FROM loop_settings',
  );
  const set = new Map(rows.map((r) => [r.loop, r]));
  return new Map(
    (await loopsOf(client)).map((l) => [
      l.id,
      {
        level: set.get(l.id)?.level ?? l.defaultLevel ?? 'observe',
        threshold: set.get(l.id)?.threshold ?? l.threshold?.default ?? null,
      },
    ]),
  );
}

/** The loop's threshold now (its default when the person did not move it). */
export async function loopThreshold(client: Client, id: string): Promise<number | null> {
  return (await loopSettings(client)).get(id)?.threshold ?? null;
}

interface OpenSignal {
  id: string;
  project_id: string;
  name: string;
  kind: SignalKind;
  title: string;
  occurrences: number;
  detail: Record<string, unknown>;
}

/**
 * Open signals a loop may act on at `level`: on a project, without a task yet, past the loop's
 * count threshold (the other thresholds act when the signal is raised).
 */
async function actionable(
  client: Client,
  level: LoopLevel,
): Promise<(OpenSignal & { loop: Loop })[]> {
  const settings = await loopSettings(client);
  const loops = await loopsOf(client);
  // Above « propose », only the task loops act here; the rollback loop acts in the releases (083).
  const kinds = loops
    .filter(
      (l) => settings.get(l.id)?.level === level && (level === 'propose' || l.action === 'task'),
    )
    .flatMap((l) => l.kinds);
  if (!kinds.length) return [];
  const { rows } = await client.query<OpenSignal>(
    `SELECT s.id, s.project_id, p.name, s.kind, s.title, s.occurrences, s.detail
     FROM signals s JOIN projects p ON p.id = s.project_id
     WHERE s.resolved_at IS NULL AND s.kind = ANY($1) AND s.detail->>'task' IS NULL
     ORDER BY s.last_seen DESC LIMIT 50`,
    [kinds],
  );
  return rows.flatMap((r) => {
    const loop = loopOfKindIn(loops, r.kind)!;
    const s = settings.get(loop.id)!;
    if (loop.threshold?.unit === 'count' && r.occurrences < (s.threshold ?? 1)) return [];
    return [{ ...r, loop }];
  });
}

/** A signal's title without the project's name in front: the card and the task already name it. */
export function bare(title: string, project: string): string {
  if (!title.startsWith(`${project}: `)) return title;
  const rest = title.slice(project.length + 2);
  return rest.charAt(0).toUpperCase() + rest.slice(1);
}

/** What waits for the person at « propose » (À décider): a signal that could become a task. */
export async function loopProposals(client: Client) {
  return (await actionable(client, 'propose')).map((s) => ({
    signal: s.id,
    loop: s.loop.id,
    action: s.loop.action,
    projectId: s.project_id,
    projectName: s.name,
    title: bare(s.title, s.name),
    /** 121: a path's own name, the person's words; null for Pono's loops (named by id). */
    loopName: s.loop.custom?.name ?? null,
    occurrences: s.occurrences,
    release: typeof s.detail.release === 'number' ? s.detail.release : null,
  }));
}

/** The task a loop makes from a signal: what happened, what « done » means, where it came from. */
async function taskFrom(
  deps: ProjectsDeps,
  actor: Actor,
  s: OpenSignal & { loop: Loop },
): Promise<number> {
  const link = typeof s.detail.link === 'string' ? s.detail.link : null;
  const task = await addTask(deps, actor, s.project_id, {
    title: bare(s.title, s.name).slice(0, 200),
    detail: [
      `Pono's loop « ${s.loop.custom?.name ?? s.loop.id} » raised this (seen ${s.occurrences} time(s)).`,
      link ? `Details: ${link}` : '',
    ]
      .filter(Boolean)
      .join('\n\n'),
    source: 'signal',
    signalId: s.id,
    criteria: s.loop.criteria,
  });
  return task.number;
}

/**
 * The engine's hourly pass, before Pono launches the work: at « act in a window », each signal past
 * its threshold becomes a ready task, done in the next window like any other. Nothing else runs.
 */
export async function loopCycle(deps: ProjectsDeps, organizationId: string): Promise<number> {
  const actor = systemActor(organizationId);
  const due = await withOrganization(deps.pool, organizationId, (client) =>
    actionable(client, 'act_window'),
  );
  let made = 0;
  for (const s of due) {
    // 088: what a loop does is journaled under its name.
    const acted = await withOrigin(`loop:${s.loop.id}`, async () => {
      const number = await taskFrom(deps, actor, s).catch(() => null);
      if (number === null) return false;
      await withOrganization(deps.pool, organizationId, (client) =>
        record(client, {
          organizationId,
          projectId: s.project_id,
          action: 'loop.acted',
          actorPerson: actor.personId,
          channel: 'system',
          detail: { loop: s.loop.id, signal: s.id, task: number },
        }),
      );
      return true;
    });
    if (acted) made++;
  }
  return made;
}

export interface LoopView {
  id: string;
  /** 121: the person's words for a path they wrote; null for Pono's own loops. */
  name: string | null;
  /** 121: what a written path reads and when it fires; null for Pono's own loops. */
  custom: LoopPath | null;
  /** 121: the highest level it may reach. */
  ceiling: LoopLevel;
  source: Loop['source'];
  trigger: Loop['trigger'];
  action: Loop['action'];
  level: LoopLevel;
  threshold: { value: number; unit: 'percent' | 'count'; min: number; max: number } | null;
  reversible: boolean;
  /** Open signals of this loop now. */
  open: number;
  /** 119: the person's tools it reads from (provider ids), none when its source is not linked. */
  providers: string[];
  /** 119: its last runs, newest first: what it saw, on which project, and what became of it. */
  history: LoopRun[];
  /** 119: the last 30 days replayed: how often it fired, on how many projects. */
  month: { fired: number; projects: number };
}

/** What a weekly loop saw, in the history (the proposal's own text lives in À décider). */
const WEEKLY_TITLE: Record<NonNullable<Loop['weekly']>, string> = {
  no_sales: 'Visits and no sale last week',
  sales_drop: 'Sales dropped last week',
  sales_up: 'Sales rose last week',
  visits_drop: 'Visits dropped last week',
};

export interface LoopRun {
  at: string;
  projectId: string | null;
  project: string | null;
  title: string;
  occurrences: number;
  resolved: boolean;
  task: number | null;
}

/** How often Pono reads each source (119): never more than hourly; webhooks are read as they come. */
export const READ_RHYTHM = { floorMinutes: 60, webhooksFirst: true } as const;

export async function listLoops(deps: ProjectsDeps, actor: Actor): Promise<LoopView[]> {
  return withOrganization(deps.pool, actor.organizationId, async (client) => {
    const settings = await loopSettings(client);
    const loops = await loopsOf(client);
    const { rows } = await client.query<{ kind: SignalKind; n: number }>(
      'SELECT kind, count(*)::int AS n FROM signals WHERE resolved_at IS NULL GROUP BY kind',
    );
    const open = new Map(rows.map((r) => [r.kind, r.n]));
    const linked = (
      await client.query<{ kind: string; provider: string }>(
        "SELECT DISTINCT kind, provider FROM connections WHERE status = 'active' ORDER BY provider",
      )
    ).rows;
    // The last runs of every loop: at most eight a loop, read in one query.
    const runs = (
      await client.query<{
        kind: SignalKind;
        at: Date;
        project_id: string | null;
        name: string | null;
        title: string;
        occurrences: number;
        resolved: boolean;
        task: string | null;
        n: number;
      }>(
        `SELECT * FROM (
           SELECT s.kind, s.last_seen AS at, s.project_id, p.name, s.title, s.occurrences,
                  s.resolved_at IS NOT NULL AS resolved, s.detail->>'task' AS task,
                  row_number() OVER (PARTITION BY s.kind ORDER BY s.last_seen DESC)::int AS n
           FROM signals s LEFT JOIN projects p ON p.id = s.project_id
           WHERE s.kind = ANY($1)) x
         WHERE n <= 8 ORDER BY at DESC`,
        [loops.flatMap((l) => l.kinds)],
      )
    ).rows;
    const month = new Map(
      (
        await client.query<{ kind: SignalKind; fired: number; projects: number }>(
          `SELECT kind, count(*)::int AS fired, count(DISTINCT project_id)::int AS projects
           FROM signals WHERE first_seen > now() - interval '30 days' GROUP BY kind`,
        )
      ).rows.map((r) => [r.kind, r]),
    );
    // 120: the weekly loops' runs are the business pass's proposals.
    const weekly = (
      await client.query<{
        kind: string;
        at: Date;
        project_id: string;
        name: string;
        status: string;
        task_number: number | null;
        n: number;
      }>(
        `SELECT * FROM (
           SELECT b.kind, b.created_at AS at, b.project_id, p.name, b.status, b.task_number,
                  row_number() OVER (PARTITION BY b.kind ORDER BY b.created_at DESC)::int AS n
           FROM business_proposals b JOIN projects p ON p.id = b.project_id) x
         WHERE n <= 8 ORDER BY at DESC`,
      )
    ).rows;
    const weeklyMonth = new Map(
      (
        await client.query<{ kind: string; fired: number; projects: number }>(
          `SELECT kind, count(*)::int AS fired, count(DISTINCT project_id)::int AS projects
           FROM business_proposals WHERE created_at > now() - interval '30 days' GROUP BY kind`,
        )
      ).rows.map((r) => [r.kind, r]),
    );
    return loops.map((l) => {
      const s = settings.get(l.id)!;
      const weeklyRuns = l.weekly ? weekly.filter((r) => r.kind === l.weekly) : null;
      return {
        id: l.id,
        name: l.custom?.name ?? null,
        custom: l.custom ?? null,
        ceiling: loopCeiling(l),
        source: l.source,
        trigger: l.trigger,
        action: l.action,
        level: s.level,
        threshold: l.threshold
          ? {
              value: s.threshold ?? l.threshold.default,
              unit: l.threshold.unit,
              min: l.threshold.min,
              max: l.threshold.max,
            }
          : null,
        reversible: l.reversible,
        open: l.kinds.reduce((n, k) => n + (open.get(k) ?? 0), 0),
        providers: linked.filter((c) => c.kind === l.source).map((c) => c.provider),
        history: weeklyRuns
          ? weeklyRuns.map((r) => ({
              at: r.at.toISOString(),
              projectId: r.project_id,
              project: r.name,
              title: WEEKLY_TITLE[l.weekly!],
              occurrences: 1,
              resolved: r.status !== 'proposed',
              task: r.task_number,
            }))
          : runs
              .filter((r) => l.kinds.includes(r.kind))
              .slice(0, 8)
              .map((r) => ({
                at: r.at.toISOString(),
                projectId: r.project_id,
                project: r.name,
                title: r.name ? bare(r.title, r.name) : r.title,
                occurrences: r.occurrences,
                resolved: r.resolved,
                task: r.task === null ? null : Number(r.task),
              })),
        month: l.weekly
          ? {
              fired: weeklyMonth.get(l.weekly)?.fired ?? 0,
              projects: weeklyMonth.get(l.weekly)?.projects ?? 0,
            }
          : l.kinds.reduce(
              (m, k) => ({
                fired: m.fired + (month.get(k)?.fired ?? 0),
                projects: Math.max(m.projects, month.get(k)?.projects ?? 0),
              }),
              { fired: 0, projects: 0 },
            ),
      };
    });
  });
}

const personOnly = (actor: Actor) => {
  if (actor.channel !== 'console')
    throw new AppError('loops.person_only', 403, 'A person sets the loops, in the console.');
};

export async function setLoop(
  deps: ProjectsDeps,
  actor: Actor,
  id: string,
  input: { level: LoopLevel; threshold?: number | null | undefined },
): Promise<void> {
  personOnly(actor);
  await withOrganization(deps.pool, actor.organizationId, async (client) => {
    const loop =
      byId.get(id) ??
      (z.uuid().safeParse(id).success
        ? (await loopsOf(client)).find((l) => l.id === id)
        : undefined);
    if (!loop) throw new AppError('loops.not_found', 404, 'No such loop.');
    if (input.level === 'act_alone' && !loop.reversible)
      throw new AppError(
        'loops.not_reversible',
        409,
        'This loop does nothing that can be undone: it may act in a window at most.',
      );
    if (above(input.level, loopCeiling(loop)))
      throw new AppError(
        'loops.level_capped',
        409,
        'This loop reads through an aggregator: it may propose, not act.',
      );
    const t = input.threshold ?? null;
    if (t !== null && (!loop.threshold || t < loop.threshold.min || t > loop.threshold.max))
      throw new AppError('request.invalid', 400, 'This threshold is out of bounds.');
    await client.query(
      `INSERT INTO loop_settings (organization_id, loop, level, threshold, updated_by)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (organization_id, loop) DO UPDATE
         SET level = EXCLUDED.level, threshold = EXCLUDED.threshold,
             updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [actor.organizationId, loop.id, input.level, t, actor.personId],
    );
    await record(client, {
      organizationId: actor.organizationId,
      action: 'loop.set',
      actorPerson: actor.personId,
      channel: actor.channel,
      detail: { loop: id, level: input.level, threshold: t },
    });
  });
}

async function openSignal(deps: ProjectsDeps, actor: Actor, id: string) {
  if (!z.uuid().safeParse(id).success)
    throw new AppError('signal.not_found', 404, 'No such signal.');
  return withOrganization(deps.pool, actor.organizationId, async (client) => {
    const { rows } = await client.query<OpenSignal>(
      `SELECT s.id, s.project_id, p.name, s.kind, s.title, s.occurrences, s.detail
       FROM signals s JOIN projects p ON p.id = s.project_id
       WHERE s.id = $1 AND s.resolved_at IS NULL`,
      [id],
    );
    const s = rows[0];
    const loop = s && loopOfKindIn(await loopsOf(client), s.kind);
    if (!s || !loop) throw new AppError('signal.not_found', 404, 'No such signal.');
    return { ...s, loop };
  });
}

/**
 * Loop templates (120): a file anyone can read and share. Its `loops` say each loop's level, and a
 * threshold where the loop has one. Applying one only moves levels the person could move by hand.
 */
export interface LoopTemplate {
  id: string;
  name: { fr: string; en: string };
  description: { fr: string; en: string };
  loops: Record<string, { level: LoopLevel; threshold: number | null }>;
}

const templateFile = z.object({
  name: z.object({ fr: z.string().min(1).max(80), en: z.string().min(1).max(80) }),
  description: z.object({ fr: z.string().max(400), en: z.string().max(400) }),
  loops: z.record(
    z.string(),
    z.union([
      z.enum(LEVELS as [LoopLevel, ...LoopLevel[]]),
      z.object({
        level: z.enum(LEVELS as [LoopLevel, ...LoopLevel[]]),
        threshold: z.number().int().nullable().optional(),
      }),
    ]),
  ),
});

/** A template's text, checked against the loops: unknown loops, « act alone » where nothing can be undone, thresholds out of bounds. */
export function readLoopTemplate(id: string, text: string): LoopTemplate {
  let raw: unknown;
  try {
    raw = parseYaml(text);
  } catch {
    throw new AppError('loops.template_invalid', 400, 'This file is not YAML.');
  }
  const parsed = templateFile.safeParse(raw);
  if (!parsed.success)
    throw new AppError('loops.template_invalid', 400, 'Expected name, description and loops.');
  const loops: LoopTemplate['loops'] = {};
  for (const [loopId, value] of Object.entries(parsed.data.loops)) {
    const loop = byId.get(loopId);
    if (!loop) throw new AppError('loops.template_invalid', 400, `No loop « ${loopId} ».`);
    const setting = typeof value === 'string' ? { level: value } : value;
    if (setting.level === 'act_alone' && !loop.reversible)
      throw new AppError('loops.not_reversible', 409, `« ${loopId} » may act in a window at most.`);
    const t = setting.threshold ?? null;
    if (t !== null && (!loop.threshold || t < loop.threshold.min || t > loop.threshold.max))
      throw new AppError(
        'loops.template_invalid',
        400,
        `The threshold of « ${loopId} » is out of bounds.`,
      );
    loops[loopId] = { level: setting.level, threshold: t };
  }
  return { id, name: parsed.data.name, description: parsed.data.description, loops };
}

const TEMPLATES_DIR = new URL('../../../catalog/loops/', import.meta.url);
let templates: LoopTemplate[] | null = null;
/** Pono's loop templates, read once from `catalog/loops`. */
export function loopTemplates(): LoopTemplate[] {
  templates ??= readdirSync(TEMPLATES_DIR)
    .filter((f) => f.endsWith('.yaml'))
    .sort()
    .map((f) =>
      readLoopTemplate(
        f.slice(0, -'.yaml'.length),
        readFileSync(new URL(f, TEMPLATES_DIR), 'utf8'),
      ),
    );
  return templates;
}

/** Applies a template's levels, all at once, as the person (each change journaled like by hand). */
export async function applyLoopTemplate(
  deps: ProjectsDeps,
  actor: Actor,
  template: LoopTemplate,
): Promise<number> {
  personOnly(actor);
  for (const [id, s] of Object.entries(template.loops))
    await setLoop(deps, actor, id, { level: s.level, threshold: s.threshold });
  await withOrganization(deps.pool, actor.organizationId, (client) =>
    record(client, {
      organizationId: actor.organizationId,
      action: 'loop.template_applied',
      actorPerson: actor.personId,
      channel: actor.channel,
      detail: { template: template.id, loops: Object.keys(template.loops).length },
    }),
  );
  return Object.keys(template.loops).length;
}

/** The account's loops as a template file, to keep or to share (Pono's loops: a path belongs to its account). */
export async function exportLoops(deps: ProjectsDeps, actor: Actor): Promise<string> {
  const settings = await withOrganization(deps.pool, actor.organizationId, loopSettings);
  const loops: Record<string, unknown> = {};
  for (const l of LOOPS) {
    const s = settings.get(l.id)!;
    loops[l.id] =
      l.threshold && s.threshold !== null && s.threshold !== l.threshold.default
        ? { level: s.level, threshold: s.threshold }
        : s.level;
  }
  return stringifyYaml({
    name: { fr: 'Mes boucles', en: 'My loops' },
    description: {
      fr: 'Les réglages de boucles de mon compte.',
      en: 'The loop settings of my account.',
    },
    loops,
  });
}

const levelInput = z.object({
  level: z.enum(LEVELS as [LoopLevel, ...LoopLevel[]]),
  threshold: z.number().int().nullable().optional(),
});

/** `/v1/loops`: the cards, their levels, and the person's answer to a proposal. */
export function loopRoutes(deps: ProjectsDeps): Hono<AppEnv> {
  return (
    new Hono<AppEnv>()
      .get('/loops', async (c) => {
        const projects = await withOrganization(
          deps.pool,
          c.var.actor.organizationId,
          async (client) =>
            (await client.query<{ n: number }>('SELECT count(*)::int AS n FROM projects')).rows[0]!
              .n,
        );
        return c.json({
          loops: await listLoops(deps, c.var.actor),
          projects,
          rhythm: READ_RHYTHM,
        });
      })
      .put('/loops/:id', async (c) => {
        const body = levelInput.safeParse(await c.req.json().catch(() => null));
        if (!body.success) throw new AppError('request.invalid', 400, 'Expected a level.');
        await setLoop(deps, c.var.actor, c.req.param('id'), body.data);
        return c.body(null, 204);
      })
      .post('/loops/signals/:id/task', async (c) => {
        personOnly(c.var.actor);
        const s = await openSignal(deps, c.var.actor, c.req.param('id'));
        if (s.loop.action !== 'task')
          throw new AppError('loops.wrong_action', 409, 'This loop rolls back; it makes no task.');
        return c.json({ number: await taskFrom(deps, c.var.actor, s) }, 201);
      })
      // 120: « Toujours faire ça »: this task now, and the loop acts in a window from now on.
      .post('/loops/signals/:id/always', async (c) => {
        personOnly(c.var.actor);
        const s = await openSignal(deps, c.var.actor, c.req.param('id'));
        if (s.loop.action !== 'task')
          throw new AppError('loops.wrong_action', 409, 'This loop rolls back; it makes no task.');
        const number = await taskFrom(deps, c.var.actor, s);
        const current = await withOrganization(deps.pool, c.var.actor.organizationId, loopSettings);
        await setLoop(deps, c.var.actor, s.loop.id, {
          level: 'act_window',
          threshold: current.get(s.loop.id)?.threshold ?? null,
        });
        return c.json({ number, loop: s.loop.id, level: 'act_window' }, 201);
      })
      // 083: the person answers « roll back » to the « after » loop's proposal.
      .post('/loops/signals/:id/rollback', async (c) => {
        const s = await openSignal(deps, c.var.actor, c.req.param('id'));
        if (s.loop.action !== 'rollback')
          throw new AppError(
            'loops.wrong_action',
            409,
            'This loop makes a task; it rolls nothing back.',
          );
        return c.json(await rollbackProduction(deps, c.var.actor, s.project_id));
      })
      .get('/loops/templates', (c) => c.json({ templates: loopTemplates() }))
      .post('/loops/templates/:id/apply', async (c) => {
        const template = loopTemplates().find((t) => t.id === c.req.param('id'));
        if (!template) throw new AppError('loops.template_not_found', 404, 'No such template.');
        return c.json({ applied: await applyLoopTemplate(deps, c.var.actor, template) });
      })
      .get('/loops/export', async (c) => {
        c.header('content-type', 'application/yaml; charset=utf-8');
        c.header('content-disposition', 'attachment; filename="pono-loops.yaml"');
        return c.body(await exportLoops(deps, c.var.actor));
      })
      .post('/loops/import', async (c) => {
        const body = z
          .object({ text: z.string().min(1).max(20_000) })
          .safeParse(await c.req.json().catch(() => null));
        if (!body.success) throw new AppError('request.invalid', 400, 'Expected the file text.');
        const template = readLoopTemplate('imported', body.data.text);
        return c.json({ applied: await applyLoopTemplate(deps, c.var.actor, template) });
      })
      .post('/loops/signals/:id/dismiss', async (c) => {
        personOnly(c.var.actor);
        const s = await openSignal(deps, c.var.actor, c.req.param('id'));
        await withOrganization(deps.pool, c.var.actor.organizationId, async (client) => {
          await client.query('UPDATE signals SET resolved_at = now() WHERE id = $1', [s.id]);
          await record(client, {
            organizationId: c.var.actor.organizationId,
            projectId: s.project_id,
            action: 'loop.dismissed',
            actorPerson: c.var.actor.personId,
            channel: c.var.actor.channel,
            detail: { loop: s.loop.id, signal: s.id },
          });
        });
        return c.body(null, 204);
      })
  );
}
