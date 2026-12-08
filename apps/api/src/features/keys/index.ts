import { Hono } from 'hono';
import { z } from 'zod';
import type { Actor, AppEnv } from '../../platform/context.js';
import { withOrganization, type Client, type Pool } from '../../platform/db.js';
import { AppError } from '../../platform/errors.js';
import { ProviderError } from '../../platform/http.js';
import type { Sealer } from '../../platform/secrets.js';
import { activeCredentials } from '../connections/index.js';
import { record } from '../journal/index.js';
import type { KeyMinter } from './ports.js';
import { close } from './revoke.js';

export type { KeyMinter } from './ports.js';
export { revokeServiceKeys } from './revoke.js';

/**
 * Keys per project (079, D-085). From the person's own key at a service, Pono makes one key per
 * project with the least rights, puts it in the project's variable, and revokes it on demand, when
 * it is made again, or when the service is cut. A leak touches one project, and is closed in one
 * click. The key itself is sealed in the variable and never read back (D-007).
 */

export interface KeysDeps {
  pool: Pool;
  sealer: Sealer;
  keyMinters?: KeyMinter[];
}

export interface ProjectKeyView {
  provider: string;
  variable: string;
  /** The service is connected: a key can be made. */
  connected: boolean;
  key: { createdAt: string } | null;
}

async function projectOf(client: Client, projectId: string) {
  const { rows } = await client.query<{ name: string; database_ref: string | null }>(
    'SELECT name, database_ref FROM projects WHERE id = $1',
    [projectId],
  );
  if (!rows[0]) throw new AppError('project.not_found', 404, 'No such project.');
  return { name: rows[0].name, databaseRef: rows[0].database_ref };
}

async function credentialOf(client: Client, sealer: Sealer, provider: string) {
  return (await activeCredentials(client, sealer)).find((c) => c.provider === provider)?.credential;
}

/** What each service can make for this project, and the key it holds now. */
export async function projectKeys(
  deps: KeysDeps,
  actor: Actor,
  projectId: string,
): Promise<ProjectKeyView[]> {
  const minters = deps.keyMinters ?? [];
  return withOrganization(deps.pool, actor.organizationId, async (client) => {
    await projectOf(client, projectId);
    const connected = new Set(
      (
        await client.query<{ provider: string }>(
          "SELECT provider FROM connections WHERE status = 'active'",
        )
      ).rows.map((r) => r.provider),
    );
    const { rows } = await client.query<{ provider: string; created_at: Date }>(
      'SELECT provider, created_at FROM project_keys WHERE project_id = $1 AND revoked_at IS NULL',
      [projectId],
    );
    const held = new Map(rows.map((r) => [r.provider, r.created_at]));
    return minters.map((m) => {
      const at = held.get(m.provider);
      return {
        provider: m.provider,
        variable: m.variable,
        connected: connected.has(m.provider),
        key: at ? { createdAt: at.toISOString() } : null,
      };
    });
  });
}

function minterOf(deps: KeysDeps, provider: string): KeyMinter {
  const minter = deps.keyMinters?.find((m) => m.provider === provider);
  if (!minter)
    throw new AppError('keys.unsupported', 404, 'This service does not make keys per project.');
  return minter;
}

function providerFailure(error: unknown): never {
  if (error instanceof AppError) throw error;
  if (error instanceof ProviderError && error.unauthorized)
    throw new AppError(
      'keys.refused',
      422,
      'The service refused: the connected key may not make keys.',
    );
  throw new AppError('keys.unreachable', 502, 'The service did not answer.');
}

/** Makes the project's key at a service (again: the previous one is revoked), in the console only. */
export async function mintKey(
  deps: KeysDeps,
  actor: Actor,
  projectId: string,
  provider: string,
): Promise<{ variable: string; createdAt: string }> {
  if (actor.channel !== 'console')
    throw new AppError('keys.person_only', 403, 'A key is made by a person, in the console.');
  const minter = minterOf(deps, provider);
  return withOrganization(deps.pool, actor.organizationId, async (client) => {
    const project = await projectOf(client, projectId);
    const credential = await credentialOf(client, deps.sealer, provider);
    if (!credential) throw new AppError('keys.not_connected', 409, 'Connect this service first.');
    const minted = await minter.mint(credential, project).catch(providerFailure);
    const previous = await client.query<{
      id: string;
      project_id: string;
      external_id: string;
      variable: string;
    }>(
      `SELECT id, project_id, external_id, variable FROM project_keys
       WHERE project_id = $1 AND provider = $2 AND revoked_at IS NULL FOR UPDATE`,
      [projectId, provider],
    );
    for (const row of previous.rows)
      await close(client, minter, credential, row, actor, 'replaced');
    const inserted = await client.query<{ created_at: Date }>(
      `INSERT INTO project_keys (organization_id, project_id, provider, external_id, variable, created_by)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING created_at`,
      [
        actor.organizationId,
        projectId,
        provider,
        minted.externalId,
        minter.variable,
        actor.personId,
      ],
    );
    await client.query(
      `INSERT INTO project_variables (organization_id, project_id, name, sealed_value, set_by, set_at)
       VALUES ($1, $2, $3, $4, $5, now())
       ON CONFLICT (project_id, name) DO UPDATE
         SET sealed_value = excluded.sealed_value, set_by = excluded.set_by, set_at = now()`,
      [
        actor.organizationId,
        projectId,
        minter.variable,
        deps.sealer.seal(minted.secret),
        actor.personId,
      ],
    );
    await client.query(
      'UPDATE alerts SET resolved_at = now() WHERE key = $1 AND resolved_at IS NULL',
      [`variable:${projectId}:${minter.variable}`],
    );
    await record(client, {
      organizationId: actor.organizationId,
      projectId,
      action: 'key.minted',
      actorPerson: actor.personId,
      channel: actor.channel,
      detail: { provider, variable: minter.variable },
    });
    return { variable: minter.variable, createdAt: inserted.rows[0]!.created_at.toISOString() };
  });
}

/** Revokes the project's key at a service and empties its variable. */
export async function revokeKey(
  deps: KeysDeps,
  actor: Actor,
  projectId: string,
  provider: string,
): Promise<{ atService: boolean }> {
  if (actor.channel !== 'console')
    throw new AppError('keys.person_only', 403, 'A key is revoked by a person, in the console.');
  const minter = minterOf(deps, provider);
  return withOrganization(deps.pool, actor.organizationId, async (client) => {
    await projectOf(client, projectId);
    const { rows } = await client.query<{
      id: string;
      project_id: string;
      external_id: string;
      variable: string;
    }>(
      `SELECT id, project_id, external_id, variable FROM project_keys
       WHERE project_id = $1 AND provider = $2 AND revoked_at IS NULL FOR UPDATE`,
      [projectId, provider],
    );
    const row = rows[0];
    if (!row) throw new AppError('keys.not_found', 404, 'This project holds no key there.');
    const credential = await credentialOf(client, deps.sealer, provider);
    return { atService: await close(client, minter, credential, row, actor, 'revoked') };
  });
}

const params = z.object({ id: z.uuid(), provider: z.string().min(1).max(40) });

/** `/v1/projects/:id/keys`: what can be made, made again, or revoked; never a key's value. */
export function keyRoutes(deps: KeysDeps): Hono<AppEnv> {
  const read = (c: { req: { param: (k: string) => string } }) => {
    const parsed = params.safeParse({ id: c.req.param('id'), provider: c.req.param('provider') });
    if (!parsed.success) throw new AppError('project.not_found', 404, 'No such project.');
    return parsed.data;
  };
  return new Hono<AppEnv>()
    .get('/projects/:id/keys', async (c) => {
      const id = c.req.param('id');
      if (!z.uuid().safeParse(id).success)
        throw new AppError('project.not_found', 404, 'No such project.');
      return c.json({ keys: await projectKeys(deps, c.var.actor, id) });
    })
    .post('/projects/:id/keys/:provider', async (c) => {
      const { id, provider } = read(c);
      return c.json({ key: await mintKey(deps, c.var.actor, id, provider) }, 201);
    })
    .delete('/projects/:id/keys/:provider', async (c) => {
      const { id, provider } = read(c);
      return c.json(await revokeKey(deps, c.var.actor, id, provider));
    });
}
