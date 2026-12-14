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
import { gatewayDepsOf, useOutsideTool } from '../gateway/index.js';
import type { FetchLike } from '../gateway/outside.js';

/** What the loops need: a project's world, and how Pono reaches the person's MCP servers (125). */
export type LoopsDeps = ProjectsDeps & { outsideFetch?: FetchLike | undefined };
import type { SignalKind } from '../signals/index.js';
import { rollbackProduction } from '../releases/index.js';
import { addTask, transition } from '../tasks/index.js';
import { issueSource } from '../tasks/source.js';
import { measureOf } from '../measures/catalog.js';
import {
  catalogLoops,
  LEVELS,
  PATH_COLUMNS,
  pathLoop,
  thresholdOf,
  withThreshold,
  type Condition,
  type Loop,
  type LoopLevel,
  type PathRow,
} from './definitions.js';

export * from './definitions.js';

/**
 * The loop engine (081, D-087), loops as data since 123 (D-128): every loop is a path, Pono's own
 * read from `catalog/paths/`, the person's from `loop_paths`. Each has a level (loop_settings) that
 * says how far it may go when its condition holds: observe, propose, act in a window, act alone.
 */

/** 120: the loop behind a weekly business proposal made before 123. */
export const loopOfWeekly = (kind: string): Loop | undefined =>
  catalogLoops().find((l) => l.proposal === kind);
const loopOfKindIn = (loops: readonly Loop[], kind: string): Loop | undefined =>
  loops.find((l) => l.kinds.includes(kind));
export const loopOfKind = (kind: SignalKind): Loop | undefined =>
  loopOfKindIn(catalogLoops(), kind);

const LEVEL_RANK: Record<LoopLevel, number> = {
  observe: 0,
  propose: 1,
  act_window: 2,
  act_alone: 3,
};
/** The level a loop may reach: « act alone » only when what it does can be undone, « propose » through an aggregator. */
export const loopCeiling = (l: Loop): LoopLevel =>
  LEVEL_RANK[l.maxLevel] < LEVEL_RANK[l.reversible ? 'act_alone' : 'act_window']
    ? l.maxLevel
    : l.reversible
      ? 'act_alone'
      : 'act_window';
const above = (level: LoopLevel, ceiling: LoopLevel) => LEVEL_RANK[level] > LEVEL_RANK[ceiling];

/** Every loop of the organization in context: Pono's own, then the paths the person wrote. */
export async function loopsOf(client: Client): Promise<Loop[]> {
  const { rows } = await client.query<PathRow>(
    `SELECT ${PATH_COLUMNS} FROM loop_paths ORDER BY created_at`,
  );
  return [...catalogLoops(), ...rows.map(pathLoop)];
}

export interface LoopSetting {
  level: LoopLevel;
  threshold: number | null;
}

/** Each loop's level and threshold for the organization in context; defaults where unset. */
export async function loopSettings(
  client: Client,
  loops?: readonly Loop[],
): Promise<Map<string, LoopSetting>> {
  const { rows } = await client.query<{
    loop: string;
    level: LoopLevel;
    threshold: number | null;
  }>('SELECT loop, level, threshold FROM loop_settings');
  const set = new Map(rows.map((r) => [r.loop, r]));
  return new Map(
    (loops ?? (await loopsOf(client))).map((l) => [
      l.id,
      {
        level: set.get(l.id)?.level ?? l.defaultLevel,
        threshold: set.get(l.id)?.threshold ?? (l.adjust ? thresholdOf(l.condition) : null),
      },
    ]),
  );
}

/** The loop's condition with the person's threshold in place. */
export const conditionNow = (l: Loop, s: LoopSetting | undefined): Condition =>
  l.adjust ? withThreshold(l.condition, s?.threshold ?? null) : l.condition;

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
 * Open signals a loop may act on at `level`: on a project it watches, without a task yet, past an
 * event's count. One signal goes to one loop: the first that owns it.
 */
async function actionable(
  client: Client,
  level: LoopLevel,
): Promise<(OpenSignal & { loop: Loop })[]> {
  const loops = await loopsOf(client);
  const settings = await loopSettings(client, loops);
  // Above « propose », only the task loops act here; the rollback loop acts in the releases (083).
  const mine = loops.filter(
    (l) =>
      settings.get(l.id)?.level === level &&
      (level === 'propose' || l.action === 'task' || l.action === 'call'),
  );
  const kinds = [...new Set(mine.flatMap((l) => l.kinds))];
  if (!kinds.length) return [];
  const { rows } = await client.query<OpenSignal>(
    `SELECT s.id, s.project_id, p.name, s.kind, s.title, s.occurrences, s.detail
     FROM signals s JOIN projects p ON p.id = s.project_id
     WHERE s.resolved_at IS NULL AND s.kind = ANY($1) AND s.detail->>'task' IS NULL
       AND s.detail->>'acted' IS NULL
     ORDER BY s.last_seen DESC LIMIT 50`,
    [kinds],
  );
  return rows.flatMap((r) => {
    const loop = mine.find((l) => {
      if (!l.kinds.includes(r.kind)) return false;
      if (l.projects && !l.projects.includes(r.project_id)) return false;
      const c = conditionNow(l, settings.get(l.id));
      return c.kind !== 'event' || r.occurrences >= c.count;
    });
    // The loop that owns it at another level keeps it there (one signal, one loop).
    const first = loopOfKindIn(
      loops.filter((l) => !l.projects || l.projects.includes(r.project_id)),
      r.kind,
    );
    if (!loop || (first && first.id !== loop.id && settings.get(first.id)?.level !== level))
      return [];
    return [{ ...r, loop }];
  });
}

/** The words a loop's engine raised a signal with, in both languages (123); null for an event. */
export function saidOf(detail: Record<string, unknown>): { fr: string; en: string } | null {
  const w = detail.said as { fr?: unknown; en?: unknown } | undefined;
  return w && typeof w.fr === 'string' && typeof w.en === 'string' ? { fr: w.fr, en: w.en } : null;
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
    call: s.loop.call ? { server: s.loop.call.server, tool: s.loop.call.tool } : null,
    projectId: s.project_id,
    projectName: s.name,
    title: bare(s.title, s.name),
    /** What the loop's engine raised, in French and English, when it said it (123). */
    said: saidOf(s.detail),
    /** The loop's name, in French and English (the person's own words for a path they wrote). */
    loopName: s.loop.name,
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
  // 140 (T3): the task reads in French first, like every word Pono writes for the person (D-061).
  const said = saidOf(s.detail);
  const task = await addTask(deps, actor, s.project_id, {
    title: (said ? said.fr : bare(s.title, s.name)).slice(0, 200),
    detail: [
      `Pono's loop « ${s.loop.name.en} » raised this (seen ${s.occurrences} time(s)).`,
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

/** A call's arguments with `{project}`, `{site}` and `{title}` filled. */
function callArguments(value: unknown, vars: Record<string, string>): unknown {
  if (typeof value === 'string')
    return value.replace(/\{(project|site|title)\}/gu, (_, k: string) => vars[k] ?? '');
  if (Array.isArray(value)) return value.map((v) => callArguments(v, vars));
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, callArguments(v, vars)]));
  return value;
}

export type CallOutcome = 'called' | 'proposed' | 'failed';

/**
 * The call a loop makes (125): one tool of the person's MCP server, through the gateway, so its
 * right still applies (« propose » waits for the person again in À décider). The signal is marked
 * as acted on, whatever the outcome, so the same signal is never called twice.
 */
async function callFrom(
  deps: LoopsDeps,
  actor: Actor,
  s: OpenSignal & { loop: Loop },
): Promise<CallOutcome> {
  const call = s.loop.call;
  if (!call) throw new AppError('loops.wrong_action', 409, 'This loop calls no tool.');
  const site = await withOrganization(
    deps.pool,
    actor.organizationId,
    async (client) =>
      (
        await client.query<{ production_url: string | null }>(
          'SELECT production_url FROM projects WHERE id = $1',
          [s.project_id],
        )
      ).rows[0]?.production_url,
  );
  const args = callArguments(call.arguments, {
    project: s.name,
    site: site ?? '',
    title: bare(s.title, s.name),
  }) as Record<string, unknown>;
  let outcome: CallOutcome = 'failed';
  try {
    const r = await useOutsideTool(
      gatewayDepsOf(deps),
      actor,
      { projectId: s.project_id, task: null },
      call.server,
      call.tool,
      args,
    );
    outcome = 'proposed' in r ? 'proposed' : r.isError ? 'failed' : 'called';
  } catch {
    outcome = 'failed';
  }
  await withOrganization(deps.pool, actor.organizationId, async (client) => {
    await client.query(
      `UPDATE signals SET detail = detail || jsonb_build_object('acted', $2::jsonb) WHERE id = $1`,
      [s.id, JSON.stringify({ action: 'call', outcome, at: deps.now().toISOString() })],
    );
    await record(client, {
      organizationId: actor.organizationId,
      projectId: s.project_id,
      action: 'loop.called',
      actorPerson: actor.personId,
      channel: actor.channel,
      detail: { loop: s.loop.id, signal: s.id, server: call.server, tool: call.tool, outcome },
    });
  });
  return outcome;
}

/**
 * The engine's hourly pass, before Pono launches the work: at « act in a window », each signal past
 * its threshold becomes a ready task, done in the next window like any other. Nothing else runs.
 */
/**
 * 143 (real test on production): a loop's task whose cause went away before anyone worked on it (the
 * CI passes again, the site answers) is closed: its signal closed, the task is still waiting. The
 * reason is written on the task. A task an agent or the person already took stays theirs.
 */
export async function settleLoopTasks(deps: LoopsDeps, organizationId: string): Promise<number> {
  const actor = systemActor(organizationId);
  const settled = await withOrganization(
    deps.pool,
    organizationId,
    async (client) =>
      (
        await client.query<{ id: string; project_id: string; task: string }>(
          `SELECT s.id, s.project_id, s.detail->>'task' AS task FROM signals s
         LEFT JOIN task_runs r ON r.project_id = s.project_id AND r.number = (s.detail->>'task')::int
         WHERE s.resolved_at IS NOT NULL AND s.resolved_at > now() - interval '7 days'
           AND s.project_id IS NOT NULL AND s.detail->>'task' ~ '^[0-9]+$'
           AND s.detail->>'taskSettled' IS NULL
           AND COALESCE(r.state, 'ready') IN ('ready', 'later', 'handed_back')
           AND COALESCE(r.attempts, 0) = 0`,
        )
      ).rows,
  );
  let closed = 0;
  for (const s of settled) {
    const number = Number(s.task);
    const ok = await withOrganization(deps.pool, organizationId, async (client) => {
      await transition(client, actor, s.project_id, number, 'accept', {
        note: 'Réglé : la cause du signal a disparu avant que quiconque y travaille.',
      }).catch(() => null);
      await client.query(
        `UPDATE signals SET detail = detail || '{"taskSettled": true}'::jsonb WHERE id = $1`,
        [s.id],
      );
      await record(client, {
        organizationId,
        projectId: s.project_id,
        action: 'task.settled',
        actorPerson: null,
        channel: 'system',
        detail: { number, signal: s.id },
      });
      return true;
    }).catch(() => false);
    if (!ok) continue;
    const source = await issueSource(deps, actor, s.project_id).catch(() => null);
    await source
      ?.comment(
        number,
        'Pono · réglé tout seul : la cause du signal a disparu (par exemple, la CI passe de nouveau) avant que quiconque y travaille. Settled: the cause went away before anyone worked on it.',
      )
      .catch(() => undefined);
    await source?.close?.(number).catch(() => undefined);
    closed++;
  }
  return closed;
}

export async function loopCycle(deps: LoopsDeps, organizationId: string): Promise<number> {
  const actor = systemActor(organizationId);
  // 143: what settled by itself since the last cycle closes first.
  await settleLoopTasks(deps, organizationId).catch(() => 0);
  const due = await withOrganization(deps.pool, organizationId, (client) =>
    actionable(client, 'act_window'),
  );
  let made = 0;
  for (const s of due) {
    // 088: what a loop does is journaled under its name.
    const acted = await withOrigin(`loop:${s.loop.id}`, async () => {
      // 125: a loop that calls a tool calls it now; its server's right still decides.
      if (s.loop.action === 'call') return (await callFrom(deps, actor, s)) !== 'failed';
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
  /** Pono's own loop (a catalogue file), or one the person wrote. */
  builtin: boolean;
  /** Its name, and for Pono's own its sentence and its test, in French and English. */
  name: { fr: string; en: string };
  says: { fr: string; en: string } | null;
  test: { fr: string; en: string } | null;
  /** What it reads and when it fires: every loop is a path (123). */
  path: {
    measure: string;
    windowed: boolean;
    windowDays: number;
    condition: Condition;
    projects: string[] | null;
    rhythm: Loop['rhythm'];
  };
  /** The highest level it may reach. */
  ceiling: LoopLevel;
  source: string;
  /** When it reads, as the map says it (an event is read « as the source says it »). */
  trigger: 'hourly' | 'daily' | 'weekly' | 'webhook';
  action: Loop['action'];
  /** 125: the tool it calls, when its action is `call`. */
  call: { server: string; tool: string; arguments: Record<string, unknown> } | null;
  level: LoopLevel;
  threshold: {
    value: number;
    unit: 'percent' | 'count' | 'score';
    min: number;
    max: number;
  } | null;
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
    const loops = await loopsOf(client);
    const settings = await loopSettings(client, loops);
    const { rows } = await client.query<{ kind: SignalKind; n: number }>(
      'SELECT kind, count(*)::int AS n FROM signals WHERE resolved_at IS NULL GROUP BY kind',
    );
    const open = new Map(rows.map((r) => [r.kind as string, r.n]));
    const linked = (
      await client.query<{ kind: string; provider: string }>(
        "SELECT DISTINCT kind, provider FROM connections WHERE status = 'active' ORDER BY provider",
      )
    ).rows;
    // The last runs of every loop: at most eight a loop, read in one query.
    const runs = (
      await client.query<{
        kind: string;
        at: Date;
        project_id: string | null;
        name: string | null;
        title: string;
        occurrences: number;
        resolved: boolean;
        task: string | null;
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
        await client.query<{ kind: string; fired: number; projects: number }>(
          `SELECT kind, count(*)::int AS fired, count(DISTINCT project_id)::int AS projects
           FROM signals WHERE first_seen > now() - interval '30 days' GROUP BY kind`,
        )
      ).rows.map((r) => [r.kind, r]),
    );
    // The weekly proposals made before 123 stay in their loop's history.
    const before = (
      await client.query<{
        kind: string;
        at: Date;
        project_id: string;
        name: string;
        status: string;
        task_number: number | null;
      }>(
        `SELECT b.kind, b.created_at AS at, b.project_id, p.name, b.status, b.task_number
         FROM business_proposals b JOIN projects p ON p.id = b.project_id
         ORDER BY b.created_at DESC LIMIT 40`,
      )
    ).rows;
    return loops.map((l) => {
      const s = settings.get(l.id)!;
      const measure = measureOf(l.measure);
      const history: LoopRun[] = [
        ...runs
          .filter((r) => l.kinds.includes(r.kind))
          .map((r) => ({
            at: r.at.toISOString(),
            projectId: r.project_id,
            project: r.name,
            title: r.name ? bare(r.title, r.name) : r.title,
            occurrences: r.occurrences,
            resolved: r.resolved,
            task: r.task === null ? null : Number(r.task),
          })),
        ...before
          .filter((r) => l.proposal && r.kind === l.proposal)
          .map((r) => ({
            at: r.at.toISOString(),
            projectId: r.project_id,
            project: r.name,
            title: l.name.en,
            occurrences: 1,
            resolved: r.status !== 'proposed',
            task: r.task_number,
          })),
      ]
        .sort((a, b) => b.at.localeCompare(a.at))
        .slice(0, 8);
      return {
        id: l.id,
        builtin: l.builtin,
        name: l.name,
        says: l.says,
        test: l.test,
        path: {
          measure: l.measure,
          windowed: measure?.windowed ?? true,
          windowDays: l.windowDays,
          condition: conditionNow(l, s),
          projects: l.projects,
          rhythm: l.rhythm,
        },
        ceiling: loopCeiling(l),
        source: l.source,
        trigger: l.rhythm === 'event' ? 'webhook' : l.rhythm,
        action: l.action,
        call: l.call ?? null,
        level: s.level,
        threshold:
          l.adjust && s.threshold !== null
            ? { value: s.threshold, unit: l.adjust.unit, min: l.adjust.min, max: l.adjust.max }
            : null,
        reversible: l.reversible,
        open: l.kinds.reduce((n, k) => n + (open.get(k) ?? 0), 0),
        providers: linked.filter((c) => c.kind === l.source).map((c) => c.provider),
        history,
        month: l.kinds.reduce(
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
    const loop = (await loopsOf(client)).find((l) => l.id === id);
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
    if (t !== null && (!loop.adjust || t < loop.adjust.min || t > loop.adjust.max))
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
    const loop = catalogLoops().find((l) => l.id === loopId);
    if (!loop) throw new AppError('loops.template_invalid', 400, `No loop « ${loopId} ».`);
    const setting = typeof value === 'string' ? { level: value } : value;
    if (setting.level === 'act_alone' && !loop.reversible)
      throw new AppError('loops.not_reversible', 409, `« ${loopId} » may act in a window at most.`);
    const t = setting.threshold ?? null;
    if (t !== null && (!loop.adjust || t < loop.adjust.min || t > loop.adjust.max))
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
  for (const l of catalogLoops()) {
    const s = settings.get(l.id)!;
    loops[l.id] =
      l.adjust && s.threshold !== null && s.threshold !== thresholdOf(l.condition)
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
export function loopRoutes(deps: LoopsDeps): Hono<AppEnv> {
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
      // 125: the person's answer to any loop: its own action, whatever it is.
      .post('/loops/signals/:id/act', async (c) => {
        personOnly(c.var.actor);
        const s = await openSignal(deps, c.var.actor, c.req.param('id'));
        if (s.loop.action === 'rollback')
          return c.json(await rollbackProduction(deps, c.var.actor, s.project_id));
        if (s.loop.action === 'call')
          return c.json({ outcome: await callFrom(deps, c.var.actor, s) }, 201);
        return c.json({ number: await taskFrom(deps, c.var.actor, s) }, 201);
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
