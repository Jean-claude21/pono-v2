import type { Notifier } from '../../features/operations/index.js';
import type { Connectable } from '../../features/connections/index.js';
import type { KeyMinter } from '../../features/keys/ports.js';
import { fetchJson, ProviderError, type Fetch } from '../../platform/http.js';

/** Alerts by email through Resend (D-018): Pono's own key, never a person's. */
export function resendNotifier(input: { apiKey: string; from: string; fetch: Fetch }): Notifier {
  return {
    id: 'resend',
    async send(message) {
      await fetchJson(input.fetch, {
        provider: 'resend',
        url: 'https://api.resend.com/emails',
        method: 'POST',
        headers: { authorization: `Bearer ${input.apiKey}` },
        body: { from: input.from, to: message.to, subject: message.subject, text: message.text },
      });
    },
  };
}

const RESEND = 'https://api.resend.com';
const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

interface Domains {
  data: { id: string; name: string; status: string }[];
}

/**
 * Resend as the person's mail service (079): connected with a full-access key, it makes one
 * sending-only key per project, limited to the person's verified domain.
 */
export function resendMail(fetchImpl: Fetch): Connectable & KeyMinter {
  const domains = (token: string) =>
    fetchJson<Domains>(fetchImpl, {
      provider: 'resend',
      url: `${RESEND}/domains`,
      headers: bearer(token),
    }).then((d) => d.data);
  return {
    id: 'resend',
    provider: 'resend',
    kind: 'mail',
    variable: 'RESEND_API_KEY',
    fields: ['token'],
    keyUrl: 'https://resend.com/api-keys',
    keyScopes: 'Full access',
    serverDomains: ['api.resend.com'],
    async verify(fields) {
      const token = fields.token!;
      const found = await domains(token);
      const verified = found.find((d) => d.status === 'verified');
      return { account: verified?.name ?? found[0]?.name ?? 'resend', credential: token };
    },
    async mint(credential, project) {
      const domain = (await domains(credential)).find((d) => d.status === 'verified');
      if (!domain) throw new ProviderError('resend', 403, 'No verified domain to send from.');
      const made = await fetchJson<{ id: string; token: string }>(fetchImpl, {
        provider: 'resend',
        url: `${RESEND}/api-keys`,
        method: 'POST',
        headers: bearer(credential),
        body: { name: `pono-${project.name}`, permission: 'sending_access', domain_id: domain.id },
      });
      return { externalId: made.id, secret: made.token };
    },
    async revoke(credential, externalId) {
      await fetchJson(fetchImpl, {
        provider: 'resend',
        url: `${RESEND}/api-keys/${encodeURIComponent(externalId)}`,
        method: 'DELETE',
        headers: bearer(credential),
      });
    },
  };
}
