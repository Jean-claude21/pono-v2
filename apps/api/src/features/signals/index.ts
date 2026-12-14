import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../../platform/context.js';
import { withOrganization, type Client, type Pool } from '../../platform/db.js';
import { AppError } from '../../platform/errors.js';
import { record } from '../journal/index.js';

/**
 * Signals (052, D-063): what came back from a connected service (an error, a site down, a drop in
 * visits, a failed deploy), grouped by fingerprint so that 300 times the same error is one signal.
 * Everything is visible; only what needs a decision reaches the person (the inbox, the summary).
 */

export type SignalKind =
  | 'error'
  | 'uptime'
  | 'visits_drop'
  | 'deploy_failed'
  | 'usage'
  | 'dependency'
  | 'task'
  | 'external'
  | 'ci_failed'
  | 'release_broken'
  /** 121: a path the person wrote raises its own kind, `path:<id>`. */
  | `path:${string}`;
export type SignalLevel = 'info' | 'warn' | 'bad';

export interface NewSignal {
  organizationId: string;
  projectId: string | null;
  source: string;
  kind: SignalKind;
  fingerprint: string;
  title: string;
  level: SignalLevel;
  detail?: Record<string, unknown>;
}

export interface SignalView {
  id: string;
  projectId: string | null;
  source: string;
  kind: SignalKind;
  title: string;
  level: SignalLevel;
  occurrences: number;
  firstSeen: string;
  lastSeen: string;
  resolved: boolean;
  detail: Record<string, unknown>;
}

const RANK: Record<SignalLevel, number> = { info: 0, warn: 1, bad: 2 };

/** Opens a signal, or counts one more arrival of the open one; the level only rises. */
/** 142: one broken CI per working branch: the code host's hook and the release evaluation raise the same signal. */
export const ciBranchFingerprint = (projectId: string, branch: string): string =>
  `ci_failed:${projectId}:branch:${branch}`;

export async function raiseSignal(
  client: Client,
  s: NewSignal,
): Promise<{ id: string; occurrences: number }> {
  const { rows } = await client.query<{ id: string; occurrences: number; level: SignalLevel }>(
    `INSERT INTO signals (organization_id, project_id, source, kind, fingerprint, title, level, detail)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (organization_id, fingerprint) WHERE resolved_at IS NULL DO UPDATE
       SET occurrences = signals.occurrences + 1, last_seen = now(), title = EXCLUDED.title,
           detail = signals.detail || EXCLUDED.detail,
           level = CASE WHEN EXCLUDED.level = 'bad' OR signals.level = 'bad' THEN 'bad'
                        WHEN EXCLUDED.level = 'warn' OR signals.level = 'warn' THEN 'warn'
                        ELSE 'info' END
     RETURNING id, occurrences, level`,
    [
      s.organizationId,
      s.projectId,
      s.source,
      s.kind,
      s.fingerprint.slice(0, 200),
      s.title.slice(0, 300),
      s.level,
      JSON.stringify(s.detail ?? {}),
    ],
  );
  return { id: rows[0]!.id, occurrences: rows[0]!.occurrences };
}

/** Closes a signal: its cause is gone (fixed, back up, resolved at the provider). */
export async function resolveSignal(client: Client, fingerprint: string): Promise<void> {
  await client.query(
    'UPDATE signals SET resolved_at = now() WHERE fingerprint = $1 AND resolved_at IS NULL',
    [fingerprint],
  );
}

export async function listSignals(
  client: Client,
  options: { projectId?: string | null; open?: boolean; limit?: number } = {},
): Promise<SignalView[]> {
  const { rows } = await client.query<{
    id: string;
    project_id: string | null;
    source: string;
    kind: SignalKind;
    title: string;
    level: SignalLevel;
    occurrences: number;
    first_seen: Date;
    last_seen: Date;
    resolved_at: Date | null;
    detail: Record<string, unknown>;
    name: string | null;
  }>(
    `SELECT s.id, s.project_id, s.source, s.kind, s.title, s.level, s.occurrences, s.first_seen, s.last_seen,
            s.resolved_at, s.detail, p.name
       FROM signals s LEFT JOIN projects p ON p.id = s.project_id
      WHERE ($1::uuid IS NULL OR s.project_id = $1) AND (NOT $2 OR s.resolved_at IS NULL)
      ORDER BY s.resolved_at IS NOT NULL, s.last_seen DESC LIMIT $3`,
    [options.projectId ?? null, options.open ?? false, Math.min(options.limit ?? 50, 200)],
  );
  return rows
    .map((r) => ({
      id: r.id,
      projectId: r.project_id,
      source: r.source,
      kind: r.kind,
      title: r.title,
      level: r.level,
      occurrences: r.occurrences,
      firstSeen: r.first_seen.toISOString(),
      lastSeen: r.last_seen.toISOString(),
      resolved: r.resolved_at !== null,
      // 140: every signal names its project, even one raised without it.
      detail: r.name && !r.detail.project ? { ...r.detail, project: r.name } : r.detail,
    }))
    .sort((a, b) => Number(a.resolved) - Number(b.resolved) || RANK[b.level] - RANK[a.level] || 0);
}

/**
 * `/v1/signals`: what came back, newest first, open ones on top. The person closes one they dealt
 * with (060); if its cause is still there, Pono's next reading opens it again.
 */
export function signalRoutes(deps: { pool: Pool }): Hono<AppEnv> {
  return new Hono<AppEnv>()
    .get('/signals', async (c) => {
      const projectId = c.req.query('projectId') ?? null;
      if (projectId && !z.uuid().safeParse(projectId).success)
        throw new AppError('project.not_found', 404, 'No such project.');
      const signals = await withOrganization(deps.pool, c.var.actor.organizationId, (client) =>
        listSignals(client, { projectId, open: c.req.query('open') === '1' }),
      );
      return c.json({ signals });
    })
    .post('/signals/:id/resolve', async (c) => {
      const actor = c.var.actor;
      if (actor.channel !== 'console')
        throw new AppError(
          'policy.console_only',
          403,
          'The person closes a signal, in the console.',
        );
      const id = c.req.param('id');
      if (!z.uuid().safeParse(id).success)
        throw new AppError('signal.not_found', 404, 'No such signal.');
      await withOrganization(deps.pool, actor.organizationId, async (client) => {
        const closed = (
          await client.query<{ project_id: string | null; title: string }>(
            'UPDATE signals SET resolved_at = now() WHERE id = $1 AND resolved_at IS NULL RETURNING project_id, title',
            [id],
          )
        ).rows[0];
        if (!closed) throw new AppError('signal.not_found', 404, 'No such open signal.');
        await record(client, {
          organizationId: actor.organizationId,
          projectId: closed.project_id,
          action: 'signal.resolved',
          actorPerson: actor.personId,
          channel: actor.channel,
          detail: { title: closed.title },
        });
      });
      return c.body(null, 204);
    });
}
