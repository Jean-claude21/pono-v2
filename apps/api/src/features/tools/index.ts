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
export type KnownUse = (typeof USES)[number];
/** A use: one Pono knows, or the person's own (092), as a slug. */
export type Use = string;

/** A use's slug: lowercase letters, digits and dashes (092). */
export const USE_SLUG = /^[a-z0-9][a-z0-9-]{0,39}$/u;
const known = (usage: string): usage is KnownUse => (USES as readonly string[]).includes(usage);

/** The kind of connection that answers a use when nothing is chosen. */
const KIND_OF: Partial<Record<KnownUse, string>> = {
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
  /** The person's own wording for a use Pono does not know (092). */
  label?: string;
  provider: string;
  source: ToolSource;
  /** The person's instruction for this use, read by the agent with the tool (092). */
  note?: string;
}

interface ChoiceRow {
  project_id: string | null;
  usage: Use;
  label: string | null;
  provider: string;
  note: string | null;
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
      `SELECT project_id, usage, label, provider, note FROM tool_choices
       ORDER BY usage, project_id NULLS FIRST`,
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
  for (const usage of usesOf(rows)) {
    const own = projectId && rows.find((r) => r.usage === usage && r.project_id === projectId);
    const account = rows.find((r) => r.usage === usage && r.project_id === null);
    const kind = known(usage) ? KIND_OF[usage] : undefined;
    const conn = kind ? conns.find((c) => c.kind === kind) : undefined;
    const label = rows.find((r) => r.usage === usage && r.label)?.label;
    const extra = (row: ChoiceRow) => ({
      ...(label ? { label } : {}),
      ...(row.note ? { note: row.note } : {}),
    });
    if (own) out.push({ usage, provider: own.provider, source: 'project', ...extra(own) });
    else if (account)
      out.push({ usage, provider: account.provider, source: 'account', ...extra(account) });
    else if (conn) out.push({ usage, provider: conn.provider, source: 'connection' });
  }
  return out;
}

/** The uses Pono knows, then the person's own, in the order they were named. */
function usesOf(rows: ChoiceRow[]): Use[] {
  return [...new Set<Use>([...USES, ...rows.map((r) => r.usage)])];
}

/**
 * A tool's name folded to the form an outside server is filed under (108): « Trello », « trello.com »
 * and « trello » are the same tool.
 */
export function toolSlug(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//u, '')
    .replace(/\.(com|io|dev|app|co|so|net|org)$/u, '')
    .replace(/[\s_.]+/gu, '-');
}

interface OutsideRow {
  id: string;
  name: string;
  created_at: Date;
}

/** The person's own MCP servers that answer (078): a tool linked this way counts as linked (108). */
async function outsideServers(client: Client): Promise<OutsideRow[]> {
  return (
    await client.query<OutsideRow>(
      "SELECT id, name, created_at FROM outside_servers WHERE status = 'active' ORDER BY created_at",
    )
  ).rows;
}

/** The tools in force for a project (or the account when null). */
export async function toolsFor(client: Client, projectId: string | null): Promise<ToolInForce[]> {
  return resolve(await choices(client), await connections(client), projectId);
}

const USE_NAMES: Record<KnownUse, { fr: string; en: string }> = {
  tasks: { fr: 'Tâches', en: 'Tasks' },
  errors: { fr: 'Erreurs', en: 'Errors' },
  deploys: { fr: 'Déploiements', en: 'Deploys' },
  mail: { fr: 'Mails', en: 'Emails' },
  payments: { fr: 'Paiements', en: 'Payments' },
  visits: { fr: 'Visites', en: 'Visits' },
  marketing: { fr: 'Marketing', en: 'Marketing' },
  database: { fr: 'Base de données', en: 'Database' },
};
const USE_FR = Object.fromEntries(Object.entries(USE_NAMES).map(([k, v]) => [k, v.fr])) as Record<
  KnownUse,
  string
>;

/** Other words a plan may use for a known use, so the roadmap still finds it (136). */
export const USE_ALIASES: Partial<Record<KnownUse, string[]>> = {
  deploys: ['Hébergement', 'Hosting', 'Mise en ligne', 'Site'],
  database: ['Base', 'Données', 'Data'],
  mail: ['E-mail', 'Email', 'Courriel'],
};

/** A known use's name, null for the person's own (their label says it). */
export const knownUseName = (usage: string): { fr: string; en: string } | null =>
  known(usage) ? USE_NAMES[usage] : null;

/** The kind of connection that answers a use Pono knows; null for one it does not. */
export const kindOfUse = (usage: string): string | null =>
  known(usage) ? (KIND_OF[usage] ?? null) : null;

/** The person's own uses (092), with their wording. */
export async function ownUses(client: Client): Promise<{ id: string; label: string | null }[]> {
  const rows = await choices(client);
  const out = new Map<string, string | null>();
  for (const r of rows) if (!known(r.usage) && !out.has(r.usage)) out.set(r.usage, r.label);
  return [...out].map(([id, label]) => ({ id, label }));
}

/** The lines the agent reads: one per use, in the person's language (the task file is French). */
export function toolLines(tools: ToolInForce[]): string {
  if (!tools.length) return '';
  return [
    '## Outils de la personne',
    '',
    'Pour chaque usage, l’outil à employer ; aucun autre, même s’il est déjà dans le code. La consigne qui suit un outil vient de la personne : suis-la.',
    '',
    ...tools.map(
      (t) =>
        `- ${known(t.usage) ? USE_FR[t.usage] : oneLine(t.label ?? t.usage)} : ${oneLine(t.provider)}` +
        (t.note ? ` (consigne : ${oneLine(t.note)})` : ''),
    ),
  ].join('\n');
}

/** A person's text on one line: it never opens a new section in the agent's sheet. */
function oneLine(text: string): string {
  return text
    .replace(/\s+/gu, ' ')
    .replace(/^#+\s*/u, '')
    .trim();
}

export interface ToolsView {
  uses: {
    usage: Use;
    /** The person's own wording, for a use Pono does not know (092). */
    label?: string;
    custom: boolean;
    account: { provider: string; source: 'account' | 'connection'; note?: string } | null;
    projects: { projectId: string; provider: string; note?: string }[];
  }[];
  tools: {
    provider: string;
    kind: string | null;
    connectionId: string | null;
    connectedAt: string | null;
    /** Its own MCP server, when the person linked the tool that way (108). */
    outsideId: string | null;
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
  const outside = await outsideServers(client);
  const projects = (
    await client.query<{ id: string; name: string }>('SELECT id, name FROM projects ORDER BY name')
  ).rows;
  const account = resolve(rows, conns, null);
  const perProject = new Map(projects.map((p) => [p.id, resolve(rows, conns, p.id)]));
  const uses = usesOf(rows).map((usage) => {
    const a = account.find((t) => t.usage === usage);
    const label = rows.find((r) => r.usage === usage && r.label)?.label;
    return {
      usage,
      ...(label ? { label } : {}),
      custom: !known(usage),
      account: a
        ? {
            provider: a.provider,
            source: a.source as 'account' | 'connection',
            ...(a.note ? { note: a.note } : {}),
          }
        : null,
      projects: rows
        .filter((r) => r.usage === usage && r.project_id)
        .map((r) => ({
          projectId: r.project_id!,
          provider: r.provider,
          ...(r.note ? { note: r.note } : {}),
        })),
    };
  });
  // One card per tool: a chosen name and its linked server are the same tool (108).
  const named = new Map<string, string>();
  for (const name of [
    ...conns.filter((c) => c.kind !== 'ai').map((c) => c.provider),
    ...rows.map((r) => r.provider),
    ...outside.map((o) => o.name),
  ])
    if (!named.has(toolSlug(name))) named.set(toolSlug(name), name);
  const names = new Set<string>(named.values());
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
    const slug = toolSlug(provider);
    const c = conns.find((x) => toolSlug(x.provider) === slug);
    const o = outside.find((x) => x.name === slug);
    const serves = (t: ToolInForce) => toolSlug(t.provider) === slug;
    return {
      provider,
      kind: c?.kind ?? null,
      connectionId: c?.id ?? null,
      connectedAt: (c?.created_at ?? o?.created_at)?.toISOString() ?? null,
      outsideId: o?.id ?? null,
      guide: c?.guide ?? null,
      signal: c?.signal ?? null,
      uses: usesOf(rows).filter(
        (u) =>
          account.some((t) => t.usage === u && serves(t)) ||
          [...perProject.values()].some((l) => l.some((t) => t.usage === u && serves(t))),
      ),
      projects: projects.filter((p) => perProject.get(p.id)!.some(serves)).map((p) => p.id),
      lastUsedAt: last.get(provider)?.toISOString() ?? null,
    };
  });
  return { uses, tools, projects };
}

export const toolInput = z.object({
  /** null clears the choice: the project follows the account, the account its connections. */
  provider: z.string().trim().min(1).max(60).nullable(),
  projectId: z.uuid().nullable().optional(),
  /** The person's wording for their own use (092); ignored for a use Pono knows. */
  label: z.string().trim().min(1).max(60).optional(),
  /** One instruction the agent reads with this tool (092). */
  note: z.string().trim().max(600).nullable().optional(),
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
  if (!USE_SLUG.test(usage))
    throw new AppError('tool.unknown_use', 404, 'A use is a short name in lowercase.');
  const label = known(usage) ? null : (input.label ?? usage);
  const note = input.note?.trim() ? input.note.trim() : null;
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
        `INSERT INTO tool_choices (organization_id, project_id, usage, provider, label, note)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [actor.organizationId, projectId, usage, input.provider, label, note],
      );
    await record(client, {
      organizationId: actor.organizationId,
      ...(projectId ? { projectId } : {}),
      action: 'tool.chosen',
      actorPerson: actor.personId,
      channel: actor.channel,
      detail: { usage, provider: input.provider, ...(note ? { note: true } : {}) },
    });
    return toolsView(client);
  });
}

/**
 * Takes a tool out of every use, for the account and every project (108), journaled. Its connection
 * or its server, if any, stays: cutting is a separate gesture.
 */
export async function dropTool(pool: Pool, actor: Actor, provider: string): Promise<ToolsView> {
  if (actor.channel !== 'console')
    throw new AppError('tool.console_only', 403, 'The person chooses their tools in the console.');
  const slug = toolSlug(provider);
  return withOrganization(pool, actor.organizationId, async (client) => {
    const rows = (
      await client.query<{ id: string; provider: string }>('SELECT id, provider FROM tool_choices')
    ).rows.filter((r) => toolSlug(r.provider) === slug);
    if (rows.length) {
      await client.query('DELETE FROM tool_choices WHERE id = ANY($1)', [rows.map((r) => r.id)]);
      await record(client, {
        organizationId: actor.organizationId,
        action: 'tool.dropped',
        actorPerson: actor.personId,
        channel: actor.channel,
        detail: { provider: slug, choices: rows.length },
      });
    }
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
    })
    .delete('/tools/by-name/:provider', async (c) =>
      c.json(await dropTool(deps.pool, c.var.actor, c.req.param('provider'))),
    );
}
