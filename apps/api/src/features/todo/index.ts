import { Hono } from 'hono';
import type { Actor, AppEnv } from '../../platform/context.js';
import { withOrganization, type Pool } from '../../platform/db.js';
import { TOOLS_CHANGED_AT } from '../agents/mcp.js';
import { VARIABLE_NEEDS } from '../agents/needs.js';
import { resolveTemplate, catalogFor, type Catalog } from '../catalog/index.js';

/**
 * What waits for the person now (042), in one place: the console's first card. Each item says
 * what, for which project, and where the gesture is. Read from the database only, no provider.
 */

export type TodoKind =
  | 'release_waiting'
  | 'release_not_live'
  | 'rollback_requested'
  | 'production_rolled_back'
  | 'agent_stale'
  | 'key_missing';

export interface TodoItem {
  kind: TodoKind;
  projectId: string | null;
  projectName: string | null;
  /** Facts the console shows as they are (a release number, a key name, an agent's name). */
  detail: Record<string, string | number | null>;
  /** Where the gesture is, in the console. */
  href: string;
}

export async function todo(
  deps: { pool: Pool; catalog: Catalog },
  actor: Actor,
): Promise<TodoItem[]> {
  const catalog = await catalogFor(deps.pool, deps.catalog, actor.organizationId);
  return withOrganization(deps.pool, actor.organizationId, async (client) => {
    const items: TodoItem[] = [];
    const releases = (
      await client.query<{
        project_id: string;
        name: string;
        number: number;
        status: string;
        live: string | null;
      }>(
        `SELECT DISTINCT ON (r.project_id, r.number) r.project_id, p.name, r.number, r.status, r.live
         FROM releases r JOIN projects p ON p.id = r.project_id
         WHERE (r.status = 'waiting' OR r.live = 'not_live')
         ORDER BY r.project_id, r.number, r.created_at DESC`,
      )
    ).rows;
    for (const r of releases)
      items.push({
        kind: r.status === 'waiting' ? 'release_waiting' : 'release_not_live',
        projectId: r.project_id,
        projectName: r.name,
        detail: { number: r.number },
        href: `/projects/${r.project_id}#releases`,
      });

    const alerts = (
      await client.query<{ key: string; kind: string; detail: Record<string, unknown> }>(
        "SELECT key, kind, detail FROM alerts WHERE resolved_at IS NULL AND kind = 'release'",
      )
    ).rows;
    const names = new Map(
      (await client.query<{ id: string; name: string }>('SELECT id, name FROM projects')).rows.map(
        (p) => [p.id, p.name],
      ),
    );
    for (const a of alerts) {
      const projectId = typeof a.detail.projectId === 'string' ? a.detail.projectId : null;
      if (a.key.startsWith('rollback:') || a.key.startsWith('rolled-back:'))
        items.push({
          kind: a.key.startsWith('rollback:') ? 'rollback_requested' : 'production_rolled_back',
          projectId,
          projectName: projectId ? (names.get(projectId) ?? null) : null,
          detail: { reason: typeof a.detail.reason === 'string' ? a.detail.reason : null },
          href: projectId ? `/projects/${projectId}#releases` : '/',
        });
    }

    const agents = (
      await client.query<{ name: string }>(
        'SELECT name FROM agent_tokens WHERE revoked_at IS NULL AND tools_listed_at < $1',
        [TOOLS_CHANGED_AT],
      )
    ).rows;
    for (const a of agents)
      items.push({
        kind: 'agent_stale',
        projectId: null,
        projectName: null,
        detail: { agent: a.name },
        href: '/agents',
      });

    // A launched project whose template needs a key (emails, payments) that nobody gave yet.
    const launched = (
      await client.query<{ id: string; name: string; template: string | null }>(
        `SELECT p.id, p.name, (SELECT detail->>'template' FROM journal j WHERE j.project_id = p.id
           AND j.action = 'project.launched' ORDER BY j.created_at DESC LIMIT 1) AS template
         FROM projects p`,
      )
    ).rows.filter((p) => p.template);
    for (const p of launched) {
      const needs = resolveTemplate(catalog.templates, p.template!)?.needs ?? [];
      const keys = new Set(
        (
          await client.query<{ name: string }>(
            'SELECT name FROM project_variables WHERE project_id = $1 AND sealed_value IS NOT NULL',
            [p.id],
          )
        ).rows.map((r) => r.name),
      );
      for (const need of ['emails', 'payments'] as const) {
        const wanted = VARIABLE_NEEDS[need];
        if (needs.includes(need) && wanted && !wanted.names.some((n) => keys.has(n)))
          items.push({
            kind: 'key_missing',
            projectId: p.id,
            projectName: p.name,
            detail: { need, example: wanted.names[0]! },
            href: `/projects/${p.id}#variables`,
          });
      }
    }
    return items;
  });
}

export function todoRoutes(deps: { pool: Pool; catalog: Catalog }): Hono<AppEnv> {
  return new Hono<AppEnv>().get('/todo', async (c) =>
    c.json({ items: await todo(deps, c.var.actor) }),
  );
}

/**
 * Each item in one plain sentence, with its gesture (051): an assistant relays it as it is, so a
 * missing key is never dropped as « not a decision ». English: the assistant speaks the person's
 * language.
 */
export function sayItem(item: TodoItem): string {
  const p = item.projectName ?? 'A project';
  const d = item.detail;
  const why = typeof d.reason === 'string' && d.reason ? ` (${d.reason})` : '';
  switch (item.kind) {
    case 'release_waiting':
      return `${p}: release #${d.number} waits for your approval in the console.`;
    case 'release_not_live':
      return `${p}: release #${d.number} is merged, but production does not serve it yet.`;
    case 'rollback_requested':
      return `${p}: a rollback was requested${why}; you decide it in the console.`;
    case 'production_rolled_back':
      return `${p}: production was rolled back automatically${why}.`;
    case 'agent_stale':
      return `${String(d.agent)} uses an old list of Pono's tools: remove it in your AI and add it again with the same address.`;
    case 'key_missing':
      return `${p}: the ${String(d.need)} key is missing (for example ${String(d.example)}); set it in the project's variables in the console.`;
  }
}
