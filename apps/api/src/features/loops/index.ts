import { Hono } from 'hono';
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
  /** Where it reads, as a kind of connection. */
  source: 'hosting' | 'code_host' | 'analytics' | 'errors';
  trigger: 'hourly' | 'daily' | 'webhook';
  /** Its own threshold, when the person may move it. */
  threshold?: { unit: 'percent' | 'count'; default: number; min: number; max: number };
  /** What acting means: a repair task, or putting the previous version back online (083). */
  action: 'task' | 'rollback';
  /** « Act alone » is offered only when what the loop does can be undone (083: a rollback). */
  reversible: boolean;
  /** What « done » means for the task it makes, written in the task. */
  criteria: string[];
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
];

const byId = new Map(LOOPS.map((l) => [l.id, l]));
export const loopOfKind = (kind: SignalKind): Loop | undefined =>
  LOOPS.find((l) => l.kinds.includes(kind));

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
    LOOPS.map((l) => [
      l.id,
      {
        level: set.get(l.id)?.level ?? 'observe',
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
  // Above « propose », only the task loops act here; the rollback loop acts in the releases (083).
  const kinds = LOOPS.filter(
    (l) => settings.get(l.id)?.level === level && (level === 'propose' || l.action === 'task'),
  ).flatMap((l) => l.kinds);
  if (!kinds.length) return [];
  const { rows } = await client.query<OpenSignal>(
    `SELECT s.id, s.project_id, p.name, s.kind, s.title, s.occurrences, s.detail
     FROM signals s JOIN projects p ON p.id = s.project_id
     WHERE s.resolved_at IS NULL AND s.kind = ANY($1) AND s.detail->>'task' IS NULL
     ORDER BY s.last_seen DESC LIMIT 50`,
    [kinds],
  );
  return rows.flatMap((r) => {
    const loop = loopOfKind(r.kind)!;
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
      `Pono's loop « ${s.loop.id} » raised this (seen ${s.occurrences} time(s)).`,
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
        [LOOPS.flatMap((l) => l.kinds)],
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
    return LOOPS.map((l) => {
      const s = settings.get(l.id)!;
      return {
        id: l.id,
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
        history: runs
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
  const loop = byId.get(id);
  if (!loop) throw new AppError('loops.not_found', 404, 'No such loop.');
  if (input.level === 'act_alone' && !loop.reversible)
    throw new AppError(
      'loops.not_reversible',
      409,
      'This loop does nothing that can be undone: it may act in a window at most.',
    );
  const t = input.threshold ?? null;
  if (t !== null && (!loop.threshold || t < loop.threshold.min || t > loop.threshold.max))
    throw new AppError('request.invalid', 400, 'This threshold is out of bounds.');
  await withOrganization(deps.pool, actor.organizationId, async (client) => {
    await client.query(
      `INSERT INTO loop_settings (organization_id, loop, level, threshold, updated_by)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (organization_id, loop) DO UPDATE
         SET level = EXCLUDED.level, threshold = EXCLUDED.threshold,
             updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [actor.organizationId, id, input.level, t, actor.personId],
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
    const loop = s && loopOfKind(s.kind);
    if (!s || !loop) throw new AppError('signal.not_found', 404, 'No such signal.');
    return { ...s, loop };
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
