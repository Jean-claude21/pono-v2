import type { Connectable } from '../../features/connections/index.js';
import type { ErrorTracker, TrackedIssue } from '../../features/errors/ports.js';
import { fetchJson, ProviderError, type Fetch } from '../../platform/http.js';

interface Credential {
  url: string;
  org: string;
  token: string;
}

/**
 * GlitchTip and Sentry share one API (054): the person's organization, its projects, their issues.
 * GlitchTip may be the person's own instance (its address); Sentry is sentry.io or its EU region.
 */
function tracker(
  fetchImpl: Fetch,
  id: 'glitchtip' | 'sentry',
  defaultUrl: string,
  keyUrl: (base: string) => string,
): ErrorTracker & Connectable {
  const open = (credential: string) => JSON.parse(credential) as Credential;
  const get = <T>(c: Credential, path: string) =>
    fetchJson<T>(fetchImpl, {
      provider: id,
      url: `${c.url}/api/0${path}`,
      headers: { authorization: `Bearer ${c.token}` },
    });
  return {
    id,
    kind: 'errors',
    fields: ['org', 'token', 'url'],
    optionalFields: ['url'],
    keyUrl: keyUrl(defaultUrl),
    keyScopes: 'project:read, project:write, event:read, org:read',
    async verify(fields) {
      const url = (fields.url || defaultUrl).replace(/\/+$/, '');
      if (!/^https:\/\/\S+$/.test(url))
        throw new ProviderError(id, 400, 'The address must start with https://');
      const c: Credential = { url, org: (fields.org ?? '').trim(), token: fields.token ?? '' };
      await get<unknown[]>(c, `/organizations/${encodeURIComponent(c.org)}/projects/`);
      return { account: c.org, credential: JSON.stringify(c) };
    },
    async listProjects(credential) {
      const c = open(credential);
      const rows = await get<{ slug: string; name: string }[]>(
        c,
        `/organizations/${encodeURIComponent(c.org)}/projects/`,
      );
      return rows.map((p) => ({ slug: p.slug, name: p.name }));
    },
    async issues(credential, project, limit) {
      const c = open(credential);
      const rows = await get<
        {
          id: string;
          title: string;
          culprit?: string | null;
          count?: string | number;
          level?: string;
          lastSeen?: string | null;
          permalink?: string;
        }[]
      >(
        c,
        `/projects/${encodeURIComponent(c.org)}/${encodeURIComponent(project)}/issues/?query=is:unresolved&limit=${limit}`,
      );
      return rows.slice(0, limit).map((i): TrackedIssue => ({
        id: String(i.id),
        title: i.title,
        culprit: i.culprit ?? null,
        count: Number(i.count ?? 0),
        level: i.level ?? 'error',
        lastSeen: i.lastSeen ?? null,
        link: i.permalink ?? `${c.url}/${c.org}/issues/${i.id}`,
      }));
    },
    async addWebhook(credential, project, url) {
      // GlitchTip takes an alert with a webhook recipient; Sentry's webhooks need an integration
      // the person installs, so they paste the address themselves.
      if (id !== 'glitchtip') return false;
      const c = open(credential);
      const base = `${c.url}/api/0/projects/${encodeURIComponent(c.org)}/${encodeURIComponent(project)}/alerts/`;
      const existing = await get<{ alertRecipients?: { url?: string }[] }[]>(
        c,
        `/projects/${encodeURIComponent(c.org)}/${encodeURIComponent(project)}/alerts/`,
      );
      if (existing.some((a) => a.alertRecipients?.some((r) => r.url === url))) return true;
      await fetchJson(fetchImpl, {
        provider: id,
        url: base,
        method: 'POST',
        headers: { authorization: `Bearer ${c.token}` },
        body: {
          name: 'Pono',
          timespanMinutes: 1,
          quantity: 1,
          uptime: true,
          alertRecipients: [{ recipientType: 'webhook', url }],
        },
      });
      return true;
    },
  };
}

export const glitchtipErrors = (fetchImpl: Fetch) =>
  tracker(fetchImpl, 'glitchtip', 'https://app.glitchtip.com', (b) => `${b}/profile/auth-tokens`);

export const sentryErrors = (fetchImpl: Fetch) =>
  tracker(
    fetchImpl,
    'sentry',
    'https://sentry.io',
    (b) => `${b}/settings/account/api/auth-tokens/`,
  );
