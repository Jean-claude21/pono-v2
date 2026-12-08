import { Hono } from 'hono';
import type { Actor, AppEnv } from '../../platform/context.js';
import { withOrganization, type Pool } from '../../platform/db.js';
import type { Catalog } from '../catalog/index.js';
import { readJournal } from '../journal/index.js';
import { minutesView } from '../minutes/index.js';
import { nightReport } from '../night/index.js';
import { decisions } from '../todo/index.js';
import { usageView } from '../usage/index.js';

/**
 * The desk (066), in one call: what waits (the decisions, in the same order as the chat's
 * whats_waiting), what happened while the person was away, the projects, the people's recent
 * gestures and the month. Read from the database only: no provider is asked.
 */
type DeskDeps = { pool: Pool; catalog: Catalog; now: () => Date };

export type DeskView = Awaited<ReturnType<typeof deskView>>;

/** The desk's facts, for the console and for the chat's show_desk (086). */
export async function deskView(deps: DeskDeps, actor: Actor) {
  const waiting = await decisions(deps, actor);
  const rest = await withOrganization(deps.pool, actor.organizationId, async (client) => {
    const projects = (
      await client.query<{
        id: string;
        name: string;
        state: string;
        production_url: string | null;
        last_commit_at: Date | null;
        picture: boolean;
      }>(
        `SELECT id, name, state, production_url, last_commit_at, picture_url IS NOT NULL AS picture
           FROM projects ORDER BY last_commit_at DESC NULLS LAST`,
      )
    ).rows.map((p) => ({
      id: p.id,
      name: p.name,
      state: p.state,
      productionUrl: p.production_url,
      lastCommitAt: p.last_commit_at?.toISOString() ?? null,
      picture: p.picture,
    }));
    const names = new Map(projects.map((p) => [p.id, p.name]));
    const activity = (await readJournal(client, { limit: 60 }))
      .filter((l) => l.channel !== 'system')
      .slice(0, 8)
      .map((l) => ({ ...l, project: l.projectId ? (names.get(l.projectId) ?? null) : null }));
    const away = await nightReport(client, new Date(deps.now().getTime() - 24 * 3_600_000));
    const usage = await usageView(client);
    // 074: the month's sandbox minutes, for the « Ce mois » tile.
    const minutes = (await minutesView(client, deps.now())).minutes;
    // 085: « Pour que ça avance sans toi » — a sandbox to work in, a window, the tools.
    const autonomy = (
      await client.query<{ sandbox: boolean; window: boolean; tools: number }>(
        `SELECT EXISTS (SELECT 1 FROM project_servers WHERE status <> 'released') AS sandbox,
                  EXISTS (SELECT 1 FROM windows WHERE enabled) AS window,
                  (SELECT count(*)::int FROM connections
                     WHERE status = 'active' AND kind <> 'code_host') AS tools`,
      )
    ).rows[0]!;
    // 093: the work running now, with its task's title, for « En cours ».
    const running = (
      await client.query<{
        project_id: string;
        number: number;
        started_at: Date;
        title: string | null;
      }>(
        `SELECT j.project_id, j.number, j.started_at,
                (SELECT t.title FROM task_runs t WHERE t.project_id = j.project_id AND t.number = j.number) AS title
           FROM jobs j WHERE j.status = 'running' ORDER BY j.started_at`,
      )
    ).rows.map((r) => ({
      projectId: r.project_id,
      project: names.get(r.project_id) ?? null,
      number: r.number,
      title: r.title,
      startedAt: r.started_at.toISOString(),
    }));
    // 093: for each release that waits, the live deployment and the preview, as pictures.
    const compares: { projectId: string; before: string | null; after: string | null }[] = [];
    for (const projectId of new Set(
      waiting.filter((w) => w.kind === 'release_waiting' && w.projectId).map((w) => w.projectId!),
    )) {
      const pick = async (environment: 'production' | 'preview') =>
        (
          await client.query<{ external_id: string }>(
            `SELECT external_id FROM deployments
              WHERE project_id = $1 AND environment = $2 AND status = 'succeeded' AND picture_url IS NOT NULL
              ORDER BY created_at DESC LIMIT 1`,
            [projectId, environment],
          )
        ).rows[0]?.external_id ?? null;
      compares.push({ projectId, before: await pick('production'), after: await pick('preview') });
    }
    return {
      projects,
      activity,
      away,
      monthMicros: usage.total.totalMicros,
      minutes,
      autonomy,
      running,
      compares,
    };
  });
  return { decisions: waiting, ...rest };
}

export function deskRoutes(deps: DeskDeps): Hono<AppEnv> {
  return new Hono<AppEnv>().get('/desk', async (c) => c.json(await deskView(deps, c.var.actor)));
}
