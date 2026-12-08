import type { Actor } from '../../platform/context.js';
import type { Client } from '../../platform/db.js';
import { record } from '../journal/index.js';
import type { KeyMinter } from './ports.js';

/** Revokes a key at its service and closes it here; a refusal at the service is journaled. */
export async function close(
  client: Client,
  minter: KeyMinter,
  credential: string | undefined,
  row: { id: string; project_id: string; external_id: string; variable: string },
  actor: Pick<Actor, 'organizationId' | 'personId' | 'channel'>,
  reason: 'revoked' | 'replaced' | 'service_cut',
) {
  let atService = false;
  if (credential) {
    try {
      await minter.revoke(credential, row.external_id);
      atService = true;
    } catch {
      atService = false;
    }
  }
  await client.query('UPDATE project_keys SET revoked_at = now() WHERE id = $1', [row.id]);
  if (reason !== 'replaced')
    await client.query('DELETE FROM project_variables WHERE project_id = $1 AND name = $2', [
      row.project_id,
      row.variable,
    ]);
  await record(client, {
    organizationId: actor.organizationId,
    projectId: row.project_id,
    action: 'key.revoked',
    actorPerson: actor.personId,
    channel: actor.channel,
    detail: { provider: minter.provider, variable: row.variable, reason, atService },
  });
  return atService;
}

/**
 * When a service is cut, every project key made from it is revoked at the service first, while the
 * person's key still opens it. Called inside the connection's own transaction.
 */
export async function revokeServiceKeys(
  client: Client,
  minters: KeyMinter[] | undefined,
  provider: string,
  credential: string | null,
  actor: Pick<Actor, 'organizationId' | 'personId' | 'channel'>,
): Promise<number> {
  const minter = minters?.find((m) => m.provider === provider);
  if (!minter) return 0;
  const { rows } = await client.query<{
    id: string;
    project_id: string;
    external_id: string;
    variable: string;
  }>(
    `SELECT id, project_id, external_id, variable FROM project_keys
     WHERE provider = $1 AND revoked_at IS NULL FOR UPDATE`,
    [provider],
  );
  for (const row of rows)
    await close(client, minter, credential ?? undefined, row, actor, 'service_cut');
  return rows.length;
}
