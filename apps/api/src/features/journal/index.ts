import { Hono } from 'hono';
import type { AppEnv } from '../../platform/context.js';
import { withOrganization, type Client, type Pool } from '../../platform/db.js';
import { currentOrigin } from '../../platform/origin.js';

export interface JournalEntry {
  organizationId: string;
  projectId?: string | null;
  /** A stable code, translated by the console: `connection.created`, `project.imported`… */
  action: string;
  actorPerson: string | null;
  channel: 'console' | 'mcp' | 'system';
  /** Never a secret. */
  detail?: Record<string, unknown>;
  /** Which chat, the agent or which loop (088); by default the one carried by the request. */
  origin?: string | null;
}

/** Writes one gesture to the journal; the app role can only add, never change (FR-008). */
export async function record(client: Client, entry: JournalEntry): Promise<void> {
  await client.query(
    `INSERT INTO journal (organization_id, project_id, action, actor_person, channel, detail, origin)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      entry.organizationId,
      entry.projectId ?? null,
      entry.action,
      // Pono's own tasks act for no person (principle 9: who, through what).
      entry.channel === 'system' ? null : entry.actorPerson,
      entry.channel,
      entry.detail ?? {},
      (entry.origin ?? currentOrigin())?.slice(0, 120) ?? null,
    ],
  );
}

export interface JournalLine {
  id: string;
  projectId: string | null;
  action: string;
  actorLogin: string | null;
  channel: string;
  /** Which chat, the agent or which loop (088). */
  origin: string | null;
  /** Who it came from, for the console's filters: a chat, the console, the agent, a loop, Pono. */
  from: JournalFrom;
  detail: Record<string, unknown>;
  createdAt: string;
}

export const JOURNAL_FROM = ['console', 'chat', 'agent', 'loop', 'pono'] as const;
export type JournalFrom = (typeof JOURNAL_FROM)[number];
/** The filters: one origin, or every gesture but Pono's own readings. */
const FILTERS = [...JOURNAL_FROM, 'gestures'] as const;
type JournalFilter = (typeof FILTERS)[number];

/** The same rule in SQL and in code: the origin first, then the channel. */
const FROM_SQL: Record<JournalFilter, string> = {
  gestures: "NOT (channel = 'system' AND origin IS NULL)",
  agent: "origin = 'agent'",
  loop: "origin LIKE 'loop:%'",
  chat: "channel = 'mcp' AND (origin IS NULL OR origin LIKE 'chat:%')",
  console: "channel = 'console' AND origin IS NULL",
  pono: "channel = 'system' AND origin IS NULL",
};

function fromOf(channel: string, origin: string | null): JournalFrom {
  if (origin === 'agent') return 'agent';
  if (origin?.startsWith('loop:')) return 'loop';
  if (channel === 'mcp') return 'chat';
  return channel === 'console' ? 'console' : 'pono';
}

export async function readJournal(
  client: Client,
  options: {
    projectId?: string | undefined;
    limit?: number;
    from?: JournalFilter | undefined;
    before?: string | undefined;
  } = {},
): Promise<JournalLine[]> {
  const { rows } = await client.query<{
    id: string;
    project_id: string | null;
    action: string;
    actor_person: string | null;
    channel: string;
    origin: string | null;
    detail: Record<string, unknown>;
    created_at: Date;
  }>(
    `SELECT id, project_id, action, actor_person, channel, origin, detail, created_at FROM journal
     WHERE ($1::uuid IS NULL OR project_id = $1) AND ($3::bigint IS NULL OR id < $3)
       ${options.from ? `AND ${FROM_SQL[options.from]}` : ''}
     ORDER BY id DESC LIMIT $2`,
    [options.projectId ?? null, options.limit ?? 50, options.before ?? null],
  );
  return rows.map((row) => ({
    id: String(row.id),
    projectId: row.project_id,
    action: row.action,
    actorLogin: null,
    channel: row.channel,
    origin: row.origin,
    from: fromOf(row.channel, row.origin),
    detail: row.detail,
    createdAt: row.created_at.toISOString(),
  }));
}

/** The organisation's journal for the console (065): newest first, with the project's name. */
export function journalRoutes(deps: { pool: Pool }): Hono<AppEnv> {
  return new Hono<AppEnv>().get('/journal', async (c) => {
    const asked = Number(c.req.query('limit') ?? 50);
    const limit = Number.isInteger(asked) ? Math.min(100, Math.max(1, asked)) : 50;
    // 088: filters by origin and project, and the next page before a line.
    const from = FILTERS.find((f) => f === c.req.query('from'));
    const project = c.req.query('project');
    const projectId = project && /^[0-9a-f-]{36}$/i.test(project) ? project : undefined;
    const before = /^\d{1,19}$/.test(c.req.query('before') ?? '')
      ? c.req.query('before')
      : undefined;
    const { lines, names } = await withOrganization(
      deps.pool,
      c.var.actor.organizationId,
      async (client) => ({
        lines: await readJournal(client, { limit, from, projectId, before }),
        names: new Map(
          (
            await client.query<{ id: string; name: string }>('SELECT id, name FROM projects')
          ).rows.map((r) => [r.id, r.name]),
        ),
      }),
    );
    return c.json({
      lines: lines.map((l) => ({
        ...l,
        project: l.projectId ? (names.get(l.projectId) ?? null) : null,
      })),
    });
  });
}
