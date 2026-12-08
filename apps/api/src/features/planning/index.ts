import { Hono } from 'hono';
import type { Actor, AppEnv } from '../../platform/context.js';
import { withOrganization } from '../../platform/db.js';
import { AppError } from '../../platform/errors.js';
import { ProviderError } from '../../platform/http.js';
import type { ProjectsDeps } from '../projects/index.js';
import { codeHost, listTasks, todayOf, type TaskView } from '../tasks/index.js';
import { listWindows, type PauseView, type WindowView } from '../windows/index.js';

export interface MilestoneView {
  projectId: string;
  number: number;
  title: string;
  due: string | null;
  open: number;
  closed: number;
  url: string;
}

export interface ReleaseMark {
  projectId: string;
  number: number;
  title: string;
  /** When it went to production. */
  at: string;
}

export interface PlanningView {
  today: string;
  timezone: string | null;
  projects: { id: string; name: string; error: string | null }[];
  tasks: TaskView[];
  milestones: MilestoneView[];
  releases: ReleaseMark[];
  windows: WindowView[];
  pauses: PauseView[];
}

/** How far back releases are shown as markers: the Month view's reach and a little more. */
const RELEASE_DAYS = 62;

/**
 * The Planning page (076), in one call: every project's tasks in the order the agent takes them,
 * their milestones, the releases gone to production, the windows and the pauses. A project whose
 * code host fails keeps its place with the error's code: one broken repository never hides the
 * others.
 */
export async function planningView(deps: ProjectsDeps, actor: Actor): Promise<PlanningView> {
  const now = deps.now();
  const base = await withOrganization(deps.pool, actor.organizationId, async (client) => ({
    today: await todayOf(client, now),
    projects: (
      await client.query<{ id: string; name: string; repository: string }>(
        'SELECT id, name, repository FROM projects ORDER BY name',
      )
    ).rows,
    releases: (
      await client.query<{ project_id: string; number: number; title: string; at: Date }>(
        `SELECT DISTINCT ON (project_id, number) project_id, number, title,
           COALESCE(decided_at, created_at) AS at
         FROM releases WHERE status = 'merged' AND COALESCE(decided_at, created_at) > $1
         ORDER BY project_id, number, at DESC`,
        [new Date(now.getTime() - RELEASE_DAYS * 86_400_000)],
      )
    ).rows,
  }));
  const { windows, pauses, timezone } = await listWindows(deps.pool, actor, now);
  let host: Awaited<ReturnType<typeof codeHost>> | null = null;
  let hostError: string | null = null;
  try {
    host = await codeHost(deps, actor);
  } catch (e) {
    hostError = planningError(e);
  }
  const per = await Promise.all(
    base.projects.map(async (p) => {
      if (!host) return { p, tasks: [], milestones: [], error: hostError };
      try {
        const [tasks, milestones] = await Promise.all([
          listTasks(deps, actor, p.id),
          host.host.listMilestones?.(host.credential, p.repository) ?? Promise.resolve([]),
        ]);
        return { p, tasks, milestones, error: null };
      } catch (e) {
        return { p, tasks: [], milestones: [], error: planningError(e) };
      }
    }),
  );
  return {
    today: base.today,
    timezone,
    projects: per.map(({ p, error }) => ({ id: p.id, name: p.name, error })),
    tasks: per.flatMap((x) => x.tasks),
    milestones: per.flatMap(({ p, milestones }) =>
      milestones.map((m) => ({
        projectId: p.id,
        number: m.number,
        title: m.title,
        due: m.due ? m.due.toISOString().slice(0, 10) : null,
        open: m.open,
        closed: m.closed,
        url: m.url,
      })),
    ),
    releases: base.releases.map((r) => ({
      projectId: r.project_id,
      number: r.number,
      title: r.title,
      at: r.at.toISOString(),
    })),
    windows,
    pauses,
  };
}

export function planningRoutes(deps: ProjectsDeps): Hono<AppEnv> {
  return new Hono<AppEnv>().get('/planning', async (c) =>
    c.json(await planningView(deps, c.var.actor)),
  );
}

/** Why one project's plan could not be read, in a code the console words (091): never « internal ». */
export function planningError(e: unknown): string {
  if (e instanceof AppError) return e.code;
  if (e instanceof ProviderError)
    return e.status === 404 ? 'repository.missing' : 'provider.unavailable';
  console.error('planning', e);
  return 'provider.unavailable';
}
