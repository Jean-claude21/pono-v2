import type { Connectable } from '../../features/connections/index.js';
import type { Database } from '../../features/projects/index.js';
import type { KeyMinter } from '../../features/keys/ports.js';
import { fetchJson, ProviderError, type Fetch } from '../../platform/http.js';

const ID = 'neon';
const API = 'https://console.neon.tech/api/v2';

interface ProjectsAnswer {
  projects: { id: string; name: string }[];
}

const headers = (token: string) => ({ authorization: `Bearer ${token}` });

/** Neon projects as databases. */
export function neonDatabase(fetchImpl: Fetch): Database & Connectable {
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
  };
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
