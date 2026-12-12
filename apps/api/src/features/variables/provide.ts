import { randomBytes } from 'node:crypto';
import type { Actor } from '../../platform/context.js';
import { withOrganization, type Client } from '../../platform/db.js';
import { AppError } from '../../platform/errors.js';
import { ProviderError } from '../../platform/http.js';
import { activeCredentials } from '../connections/index.js';
import { record } from '../journal/index.js';
import type { ProjectsDeps, ProvidedVariable } from '../projects/index.js';

/**
 * Variables Pono fills itself (136, D-141). The person of the real test did not know what « the
 * database address » or « the key that protects sign-ins » were, and should not have to: when the
 * project needs them, Pono makes them.
 *
 * - generated: a random secret, one for development and another for production.
 * - database: the project's database on the database tool the person linked, made when it does not
 *   exist, with a production branch and a development one; the sandbox gets the development address,
 *   the hosting the production one.
 *
 * Values are sealed at once and never read back nor shown (D-007). The production values reach the
 * hosting only, when the project has a site, and again whenever one changes.
 */

export type ProvidedFrom = 'generated' | 'database';

const secret = () => randomBytes(32).toString('base64url');

async function projectRow(client: Client, projectId: string) {
  const { rows } = await client.query<{
    repository: string;
    hosting_provider: string | null;
    hosting_ref: string | null;
  }>('SELECT repository, hosting_provider, hosting_ref FROM projects WHERE id = $1', [projectId]);
  if (!rows[0]) throw new AppError('project.not_found', 404, 'No such project.');
  return rows[0];
}

async function keep(
  deps: ProjectsDeps,
  actor: Actor,
  client: Client,
  projectId: string,
  name: string,
  from: ProvidedFrom,
  values: { development: string; production: string },
) {
  await client.query(
    `INSERT INTO project_variables
       (organization_id, project_id, name, sealed_value, sealed_production, origin, set_at)
     VALUES ($1, $2, $3, $4, $5, $6, now())
     ON CONFLICT (project_id, name) DO UPDATE
       SET sealed_value = excluded.sealed_value, sealed_production = excluded.sealed_production,
           origin = excluded.origin, set_by = NULL, set_at = now()`,
    [
      actor.organizationId,
      projectId,
      name,
      deps.sealer.seal(values.development),
      deps.sealer.seal(values.production),
      from,
    ],
  );
  // A request the agent made earlier for this name is answered.
  await client.query(
    'UPDATE alerts SET resolved_at = now() WHERE key = $1 AND resolved_at IS NULL',
    [`variable:${projectId}:${name}`],
  );
  await record(client, {
    organizationId: actor.organizationId,
    projectId,
    action: 'variable.provided',
    actorPerson: actor.personId,
    channel: actor.channel,
    // The name and where it comes from: never a value.
    detail: { name, from },
  });
}

/** The project's database on the linked database tool, its addresses sealed in `name`. */
async function provideDatabase(
  deps: ProjectsDeps,
  actor: Actor,
  projectId: string,
  name: string,
): Promise<{ provider: string }> {
  const { repository, credential, adapter } = await withOrganization(
    deps.pool,
    actor.organizationId,
    async (client) => {
      const p = await projectRow(client, projectId);
      const creds = await activeCredentials(client, deps.sealer, 'database');
      const found = deps.adapters.databases
        .filter((d) => d.provision)
        .map((adapter) => ({
          adapter,
          credential: creds.find((c) => c.provider === adapter.id)?.credential,
        }))
        .find((d) => d.credential);
      return { repository: p.repository, credential: found?.credential, adapter: found?.adapter };
    },
  );
  if (!adapter || !credential)
    throw new AppError(
      'database.not_connected',
      409,
      'No database tool is linked that Pono can make a database at. Ask the person to link one (what_is_missing with goal database gives the link), then call again.',
    );
  const made = await adapter.provision!(credential, repository.split('/')[1]!).catch(
    (error: unknown) => {
      if (error instanceof ProviderError && error.unauthorized)
        throw new AppError(
          'database.refused',
          422,
          'The database tool refused: its key may not create projects.',
        );
      if (error instanceof ProviderError && (error.status === 402 || error.status === 422))
        throw new AppError(
          'database.limit',
          409,
          'The database tool refused a new database (its plan limit). Tell the person plainly; never retry in a loop.',
        );
      throw error;
    },
  );
  await withOrganization(deps.pool, actor.organizationId, async (client) => {
    await client.query(
      `UPDATE projects SET database_provider = $2, database_ref = $3, database_status = 'found'
       WHERE id = $1`,
      [projectId, adapter.id, made.ref],
    );
    await keep(deps, actor, client, projectId, name, 'database', made);
  });
  return { provider: adapter.id };
}

/**
 * Fills a variable the project needs, without the person: a generated secret, or the address of the
 * project's database. Then the production values reach the hosting, when the project has a site.
 */
export async function provideVariable(
  deps: ProjectsDeps,
  actor: Actor,
  projectId: string,
  name: string,
  from: ProvidedFrom,
): Promise<{ provided: string; from: ProvidedFrom; provider?: string; hosting: boolean }> {
  let provider: string | undefined;
  if (from === 'database')
    provider = (await provideDatabase(deps, actor, projectId, name)).provider;
  else
    await withOrganization(deps.pool, actor.organizationId, async (client) => {
      await projectRow(client, projectId);
      await keep(deps, actor, client, projectId, name, 'generated', {
        development: secret(),
        production: secret(),
      });
    });
  const hosting = await sendToHosting(deps, actor, projectId);
  return { provided: name, from, ...(provider ? { provider } : {}), hosting };
}

/**
 * Writes the variables Pono filled into the project's site (production and development values).
 * False when the project has no site yet, or its hosting cannot hold variables: they are sent when
 * the site is made.
 */
export async function sendToHosting(
  deps: ProjectsDeps,
  actor: Actor,
  projectId: string,
): Promise<boolean> {
  const found = await withOrganization(deps.pool, actor.organizationId, async (client) => {
    const p = await projectRow(client, projectId);
    if (!p.hosting_provider || !p.hosting_ref) return null;
    const adapter = deps.adapters.hostings.find((h) => h.id === p.hosting_provider);
    const credential = (await activeCredentials(client, deps.sealer, 'hosting')).find(
      (c) => c.provider === p.hosting_provider,
    )?.credential;
    if (!adapter?.setVariables || !credential) return null;
    const { rows } = await client.query<{
      name: string;
      sealed_value: string | null;
      sealed_production: string | null;
    }>(
      `SELECT name, sealed_value, sealed_production FROM project_variables
       WHERE project_id = $1 AND sealed_production IS NOT NULL ORDER BY name`,
      [projectId],
    );
    const variables: ProvidedVariable[] = rows.flatMap((r) => {
      const production = deps.sealer.open(r.sealed_production!);
      const development = r.sealed_value ? deps.sealer.open(r.sealed_value) : null;
      return production === null
        ? []
        : [{ name: r.name, production, development: development ?? production }];
    });
    return { adapter, credential, ref: p.hosting_ref, variables };
  });
  if (!found || !found.variables.length) return false;
  await found.adapter.setVariables!(found.credential, found.ref, found.variables);
  await withOrganization(deps.pool, actor.organizationId, (client) =>
    record(client, {
      organizationId: actor.organizationId,
      projectId,
      action: 'variable.sent_to_hosting',
      actorPerson: actor.personId,
      channel: actor.channel,
      detail: { names: found.variables.map((v) => v.name) },
    }),
  );
  return true;
}
