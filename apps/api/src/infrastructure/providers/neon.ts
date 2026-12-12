import type { Connectable } from '../../features/connections/index.js';
import type { Database } from '../../features/projects/index.js';
import type { KeyMinter } from '../../features/keys/ports.js';
import { fetchJson, ProviderError, type Fetch } from '../../platform/http.js';

const ID = 'neon';
const API = 'https://console.neon.tech/api/v2';

interface ProjectsAnswer {
  projects: { id: string; name: string; org_id?: string | null }[];
}

const headers = (token: string) => ({ authorization: `Bearer ${token}` });

/** Neon projects as databases. */
export function neonDatabase(fetchImpl: Fetch, retryMs = 1500): Database & Connectable {
  const projects = (token: string, search?: string) =>
    fetchJson<ProjectsAnswer>(fetchImpl, {
      provider: ID,
      url: `${API}/projects?limit=100${search ? `&search=${encodeURIComponent(search)}` : ''}`,
      headers: headers(token),
    }).then((a) => a.projects);

  return {
    id: ID,
    kind: 'database',
    fields: ['token'],
    keyUrl: 'https://console.neon.tech/app/settings/api-keys',
    serverDomains: ['*.neon.tech'],
    keyScopes: 'A personal API key',
    async verify(fields) {
      const token = fields.token!;
      const found = await projects(token);
      const me = await fetchJson<{ email?: string; name?: string }>(fetchImpl, {
        provider: ID,
        url: `${API}/users/me`,
        headers: headers(token),
      }).catch(() => null);
      return { account: me?.email || me?.name || `${found.length} projects`, credential: token };
    },
    async findProject(token, name) {
      const wanted = name.toLowerCase();
      const match = (await projects(token, name)).find((p) => p.name.toLowerCase() === wanted);
      return match ? { ref: match.id } : null;
    },
    async provision(token, name) {
      const call = <T>(path: string, method = 'GET', body?: unknown) =>
        fetchJson<T>(fetchImpl, {
          provider: ID,
          url: `${API}${path}`,
          method,
          headers: headers(token),
          ...(body === undefined ? {} : { body }),
        });
      const wanted = name.toLowerCase();
      const all = await projects(token);
      let ref = all.find((p) => p.name.toLowerCase() === wanted)?.id ?? null;
      if (!ref) {
        // A key that belongs to organizations makes projects in one: the one holding most of the
        // person's projects, else their first.
        const orgs = await call<{ organizations?: { id: string }[] }>(
          '/users/me/organizations',
        ).catch(() => ({ organizations: [] }));
        const count = new Map<string, number>();
        for (const p of all) if (p.org_id) count.set(p.org_id, (count.get(p.org_id) ?? 0) + 1);
        const org =
          [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? orgs.organizations?.[0]?.id ?? null;
        const made = await call<{ project: { id: string } }>('/projects', 'POST', {
          project: {
            name,
            ...(org ? { org_id: org } : {}),
            // The smallest size, asleep when unused (REGLES: never keep a base awake).
            default_endpoint_settings: {
              autoscaling_limit_min_cu: 0.25,
              autoscaling_limit_max_cu: 0.25,
            },
          },
        });
        ref = made.project.id;
      }
      const branches = (await call<{ branches: NeonBranch[] }>(`/projects/${ref}/branches`))
        .branches;
      const main = branches.find((b) => b.default) ?? branches[0];
      if (!main) throw new ProviderError(ID, 409, 'The database has no branch.');
      // A project or branch just made keeps running operations for a moment: Neon answers 409 or
      // 423 (busy), or a 5xx. Those are tried again a few times; a refusal (below 409) is not (137).
      const settled = async <T>(work: () => Promise<T>): Promise<T> => {
        for (let attempt = 0; ; attempt++) {
          try {
            return await work();
          } catch (error) {
            if (attempt >= 5 || !(error instanceof ProviderError) || (error.status ?? 0) < 409)
              throw error;
            await new Promise((r) => setTimeout(r, retryMs * (attempt + 1)));
          }
        }
      };
      let dev = branches.find((b) => b.name === 'dev');
      if (!dev)
        dev = (
          await settled(() =>
            call<{ branch: NeonBranch }>(`/projects/${ref}/branches`, 'POST', {
              branch: { name: 'dev', parent_id: main.id },
              endpoints: [
                {
                  type: 'read_write',
                  autoscaling_limit_min_cu: 0.25,
                  autoscaling_limit_max_cu: 0.25,
                },
              ],
            }),
          )
        ).branch;
      const address = (branch: NeonBranch) =>
        settled(async () => {
          const db = (
            await call<{ databases: { name: string; owner_name: string }[] }>(
              `/projects/${ref}/branches/${branch.id}/databases`,
            )
          ).databases[0];
          if (!db) throw new ProviderError(ID, 409, 'The branch has no database.');
          const q = new URLSearchParams({
            branch_id: branch.id,
            database_name: db.name,
            role_name: db.owner_name,
            pooled: 'true',
          });
          return (await call<{ uri: string }>(`/projects/${ref}/connection_uri?${q}`)).uri;
        });
      return { ref, production: await address(main), development: await address(dev) };
    },
  };
}

interface NeonBranch {
  id: string;
  name: string;
  default?: boolean;
}

/**
 * Neon makes keys per project (079): an organization key limited to one Neon project, from the
 * person's personal key. A Neon project outside an organization cannot have one: said plainly.
 */
export function neonKeys(fetchImpl: Fetch): KeyMinter {
  return {
    provider: ID,
    variable: 'NEON_API_KEY',
    async mint(credential, project) {
      if (!project.databaseRef)
        throw new ProviderError(ID, 404, 'This project has no Neon database found.');
      const found = await fetchJson<{ project: { id: string; org_id?: string | null } }>(
        fetchImpl,
        {
          provider: ID,
          url: `${API}/projects/${encodeURIComponent(project.databaseRef)}`,
          headers: headers(credential),
        },
      );
      const org = found.project.org_id;
      if (!org) throw new ProviderError(ID, 403, 'Keys per project need a Neon organization.');
      const made = await fetchJson<{ id: number | string; key: string }>(fetchImpl, {
        provider: ID,
        url: `${API}/organizations/${encodeURIComponent(org)}/api_keys`,
        method: 'POST',
        headers: headers(credential),
        body: { key_name: `pono-${project.name}`, project_id: found.project.id },
      });
      // The organization goes with the id: revoking needs both.
      return { externalId: `${org}/${made.id}`, secret: made.key };
    },
    async revoke(credential, externalId) {
      const [org, id] = externalId.split('/');
      await fetchJson(fetchImpl, {
        provider: ID,
        url: `${API}/organizations/${encodeURIComponent(org!)}/api_keys/${encodeURIComponent(id!)}`,
        method: 'DELETE',
        headers: headers(credential),
      });
    },
  };
}
