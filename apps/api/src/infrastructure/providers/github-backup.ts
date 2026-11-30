import type { BackupStore } from '../../features/operations/backup.js';
import { fetchJson, ProviderError, type Fetch } from '../../platform/http.js';

const API = 'https://api.github.com';

/**
 * Pono's backups in a private repository (040): one sealed file a night in `backups/`, written and
 * removed through the contents API with a token limited to that repository (Contents: read and
 * write). The files are sealed before they leave Pono: the repository holds no readable data.
 */
export function githubBackupStore(
  fetchImpl: Fetch,
  token: string,
  repository: string,
): BackupStore {
  const headers = {
    authorization: `Bearer ${token}`,
    accept: 'application/vnd.github+json',
    'x-github-api-version': '2022-11-28',
    'user-agent': 'pono-backup',
  };
  const url = (name = '') => `${API}/repos/${repository}/contents/backups${name ? `/${name}` : ''}`;
  const sha = async (name: string): Promise<string | null> => {
    try {
      return (
        await fetchJson<{ sha: string }>(fetchImpl, { provider: 'github', url: url(name), headers })
      ).sha;
    } catch (error) {
      if (error instanceof ProviderError && error.status === 404) return null;
      throw error;
    }
  };
  return {
    id: 'github',
    async list() {
      try {
        const entries = await fetchJson<{ name: string; type: string }[]>(fetchImpl, {
          provider: 'github',
          url: url(),
          headers,
        });
        return entries.filter((e) => e.type === 'file').map((e) => e.name);
      } catch (error) {
        if (error instanceof ProviderError && error.status === 404) return [];
        throw error;
      }
    },
    async put(name, content) {
      const existing = await sha(name);
      await fetchJson(fetchImpl, {
        provider: 'github',
        url: url(name),
        method: 'PUT',
        headers,
        body: {
          message: `backup: ${name}`,
          content: Buffer.from(content, 'utf8').toString('base64'),
          ...(existing ? { sha: existing } : {}),
        },
        timeoutMs: 60_000,
      });
    },
    async get(name) {
      try {
        // The raw media type serves files above the contents API's 1 MB inline limit.
        const r = await fetchImpl(url(name), {
          headers: { ...headers, accept: 'application/vnd.github.raw+json' },
          signal: AbortSignal.timeout(60_000),
        });
        if (r.status === 404) return null;
        if (!r.ok) throw new ProviderError('github', r.status, `github answered ${r.status}`);
        return await r.text();
      } catch (error) {
        if (error instanceof ProviderError) throw error;
        throw new ProviderError('github', null, 'No answer: backup');
      }
    },
    async remove(name) {
      const existing = await sha(name);
      if (!existing) return;
      await fetchJson(fetchImpl, {
        provider: 'github',
        url: url(name),
        method: 'DELETE',
        headers,
        body: { message: `backup: remove ${name}`, sha: existing },
      });
    },
  };
}
