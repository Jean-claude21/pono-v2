import { Hono } from 'hono';
import { z } from 'zod';
import type { Actor, AppEnv } from '../../platform/context.js';
import { withOrganization, type Client, type Pool } from '../../platform/db.js';
import { AppError } from '../../platform/errors.js';
import { record } from '../journal/index.js';

/**
 * « For …, I use … » (077, D-083). Each use has a tool: the account's choice, a project's exception
 * over it, or else the connected service of its kind. The agent reads the result with every task and
 * in get_capabilities: changing a line here changes what it sees, with no other gesture.
 */

export const USES = [
  'tasks',
  'errors',
  'deploys',
  'mail',
  'payments',
  'visits',
  'marketing',
  'database',
] as const;
export type Use = (typeof USES)[number];

/** The kind of connection that answers a use when nothing is chosen. */
const KIND_OF: Partial<Record<Use, string>> = {
  tasks: 'code_host',
  errors: 'errors',
  deploys: 'hosting',
  payments: 'sales',
  visits: 'analytics',
  database: 'database',
};

export type ToolSource = 'project' | 'account' | 'connection';

export interface ToolInForce {
  usage: Use;
  provider: string;
  source: ToolSource;
}

interface ChoiceRow {
  project_id: string | null;
  usage: Use;
  provider: string;
}
interface ConnectionRow {
  id: string;
  provider: string;
  kind: string;
  guide: boolean;
  signal: boolean;
  created_at: Date;
}

async function choices(client: Client): Promise<ChoiceRow[]> {
  return (
    await client.query<ChoiceRow>(
      'SELECT project_id, usage, provider FROM tool_choices ORDER BY usage, project_id NULLS FIRST',
    )
  ).rows;
}
async function connections(client: Client): Promise<ConnectionRow[]> {
  return (
    await client.query<ConnectionRow>(
      "SELECT id, provider, kind, guide, signal, created_at FROM connections WHERE status = 'active' ORDER BY created_at",
    )
  ).rows;
}

function resolve(
  rows: ChoiceRow[],
  conns: ConnectionRow[],
  projectId: string | null,
): ToolInForce[] {
  const out: ToolInForce[] = [];
  for (const usage of USES) {
    const own = projectId && rows.find((r) => r.usage === usage && r.project_id === projectId);
    const account = rows.find((r) => r.usage === usage && r.project_id === null);
    const kind = KIND_OF[usage];
    const conn = kind ? conns.find((c) => c.kind === kind) : undefined;
    if (own) out.push({ usage, provider: own.provider, source: 'project' });
    else if (account) out.push({ usage, provider: account.provider, source: 'account' });
    else if (conn) out.push({ usage, provider: conn.provider, source: 'connection' });
  }
  return out;
}

/** The tools in force for a project (or the account when null). */
export async function toolsFor(client: Client, projectId: string | null): Promise<ToolInForce[]> {
  return resolve(await choices(client), await connections(client), projectId);
}

const USE_FR: Record<Use, string> = {
  tasks: 'Tâches',
  errors: 'Erreurs',
  deploys: 'Déploiements',
  mail: 'Mails',
  payments: 'Paiements',
  visits: 'Visites',
  marketing: 'Marketing',
  database: 'Base de données',
};

/** The lines the agent reads: one per use, in the person's language (the task file is French). */
export function toolLines(tools: ToolInForce[]): string {
  if (!tools.length) return '';
  return [
    '## Outils de la personne',
    '',
    'Pour chaque usage, l’outil à employer ; aucun autre, même s’il est déjà dans le code.',
    '',
    ...tools.map((t) => `- ${USE_FR[t.usage]} : ${t.provider}`),
  ].join('\n');
}

export interface ToolsView {
  uses: {
    usage: Use;
    account: { provider: string; source: 'account' | 'connection' } | null;
    projects: { projectId: string; provider: string }[];
  }[];
  tools: {
    provider: string;
    kind: string | null;
    connectionId: string | null;
    connectedAt: string | null;
    guide: boolean | null;
    signal: boolean | null;
    /** The uses it serves, for the account or for at least one project. */
    uses: Use[];
    /** Projects it serves, for at least one use. */
    projects: string[];
    lastUsedAt: string | null;
  }[];
  projects: { id: string; name: string }[];
}

/** The Outils screen (077): the table of uses, then one card per tool. */
export async function toolsView(client: Client): Promise<ToolsView> {
  const rows = await choices(client);
  const conns = await connections(client);
  const projects = (
    await client.query<{ id: string; name: string }>('SELECT id, name FROM projects ORDER BY name')
  ).rows;
  const account = resolve(rows, conns, null);
  const perProject = new Map(projects.map((p) => [p.id, resolve(rows, conns, p.id)]));
  const uses = USES.map((usage) => {
    const a = account.find((t) => t.usage === usage);
    return {
      usage,
      account: a ? { provider: a.provider, source: a.source as 'account' | 'connection' } : null,
      projects: rows
        .filter((r) => r.usage === usage && r.project_id)
        .map((r) => ({ projectId: r.project_id!, provider: r.provider })),
    };
  });
  const names = new Set<string>([
    ...conns.filter((c) => c.kind !== 'ai').map((c) => c.provider),
    ...rows.map((r) => r.provider),
  ]);
  const last = new Map(
    (
      await client.query<{ provider: string; at: Date }>(
        `SELECT detail->>'provider' AS provider, max(created_at) AS at FROM journal
         WHERE detail ? 'provider' AND detail->>'provider' = ANY($1)
           AND action NOT IN ('tool.chosen', 'capability.set') GROUP BY 1`,
        [[...names]],
      )
    ).rows.map((r) => [r.provider, r.at]),
  );
  const tools = [...names].map((provider) => {
    const c = conns.find((x) => x.provider === provider);
    return {
      provider,
      kind: c?.kind ?? null,
      connectionId: c?.id ?? null,
      connectedAt: c?.created_at.toISOString() ?? null,
      guide: c?.guide ?? null,
      signal: c?.signal ?? null,
      uses: USES.filter(
        (u) =>
          account.some((t) => t.usage === u && t.provider === provider) ||
          [...perProject.values()].some((l) =>
            l.some((t) => t.usage === u && t.provider === provider),
          ),
      ),
      projects: projects
        .filter((p) => perProject.get(p.id)!.some((t) => t.provider === provider))
        .map((p) => p.id),
      lastUsedAt: last.get(provider)?.toISOString() ?? null,
    };
  });
  return { uses, tools, projects };
}

export const toolInput = z.object({
  /** null clears the choice: the project follows the account, the account its connections. */
  provider: z.string().trim().min(1).max(60).nullable(),
  projectId: z.uuid().nullable().optional(),
});

/** Sets « for this use, I use … » for the account or one project (console only), journaled. */
export async function setTool(
  pool: Pool,
  actor: Actor,
  usage: string,
  input: z.infer<typeof toolInput>,
): Promise<ToolsView> {
  if (actor.channel !== 'console')
    throw new AppError('tool.console_only', 403, 'The person chooses their tools in the console.');
  if (!(USES as readonly string[]).includes(usage))
    throw new AppError('tool.unknown_use', 404, 'No such use.');
  const projectId = input.projectId ?? null;
  return withOrganization(pool, actor.organizationId, async (client) => {
    if (projectId) {
      const p = await client.query('SELECT 1 FROM projects WHERE id = $1', [projectId]);
      if (!p.rowCount) throw new AppError('project.not_found', 404, 'No such project.');
    }
    await client.query(
      'DELETE FROM tool_choices WHERE usage = $1 AND project_id IS NOT DISTINCT FROM $2',
      [usage, projectId],
    );
    if (input.provider)
      await client.query(
        `INSERT INTO tool_choices (organization_id, project_id, usage, provider)
         VALUES ($1, $2, $3, $4)`,
        [actor.organizationId, projectId, usage, input.provider],
      );
    await record(client, {
      organizationId: actor.organizationId,
      ...(projectId ? { projectId } : {}),
      action: 'tool.chosen',
      actorPerson: actor.personId,
      channel: actor.channel,
      detail: { usage, provider: input.provider },
    });
    return toolsView(client);
  });
}

export function toolRoutes(deps: { pool: Pool }): Hono<AppEnv> {
  return new Hono<AppEnv>()
    .get('/tools', async (c) =>
      c.json(await withOrganization(deps.pool, c.var.actor.organizationId, toolsView)),
    )
    .put('/tools/:usage', async (c) => {
      const body = toolInput.safeParse(await c.req.json().catch(() => null));
      if (!body.success)
        throw new AppError(
          'request.invalid',
          400,
          'Expected a provider (or null) and a projectId.',
        );
      return c.json(await setTool(deps.pool, c.var.actor, c.req.param('usage'), body.data));
    });
}
