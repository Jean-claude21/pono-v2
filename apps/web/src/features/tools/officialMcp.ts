import { api } from '@/lib/api';

/**
 * The providers' own MCP servers, with sign-in at the provider (096). Each address was checked:
 * it answers as an MCP server, names its authorisation server, and lets Pono register itself, so
 * the person clicks, signs in at the provider and accepts; no key to copy. The API key stays the
 * fallback.
 */
export const OFFICIAL_MCP: Readonly<Record<string, string>> = {
  netlify: 'https://netlify-mcp.netlify.app/mcp',
  vercel: 'https://mcp.vercel.com',
  cloudflare: 'https://bindings.mcp.cloudflare.com/mcp',
  neon: 'https://mcp.neon.tech/mcp',
  supabase: 'https://mcp.supabase.com/mcp',
  resend: 'https://mcp.resend.com/mcp',
  sentry: 'https://mcp.sentry.dev/mcp',
  posthog: 'https://mcp.posthog.com/mcp',
  stripe: 'https://mcp.stripe.com',
  linear: 'https://mcp.linear.app/mcp',
  notion: 'https://mcp.notion.com/mcp',
  // 108: checked the same way, through Pono's own sign-in, on 2026-12-10.
  jira: 'https://mcp.atlassian.com/v1/mcp',
  intercom: 'https://mcp.intercom.com/mcp',
  clickup: 'https://mcp.clickup.com/mcp',
  zapier: 'https://mcp.zapier.com/api/mcp/mcp',
  mailchimp: 'https://mcp.mailchimp.com/mcp',
  airtable: 'https://mcp.airtable.com/mcp',
  monday: 'https://mcp.monday.com/mcp',
  webflow: 'https://mcp.webflow.com/mcp',
  canva: 'https://mcp.canva.com/mcp',
  paypal: 'https://mcp.paypal.com/mcp',
};

export interface McpServer {
  id: string;
  name: string;
  status: 'pending' | 'active' | 'failed';
}

/**
 * Connects a provider's own MCP server: Pono registers itself, then the browser goes to the
 * provider to sign in and accept. A sign-in left half-way is started again, never doubled.
 */
export async function connectOfficial(
  provider: string,
  existing: McpServer | undefined,
): Promise<{ ok: true } | { ok: false; code: string }> {
  const url = OFFICIAL_MCP[provider];
  if (!url) return { ok: false, code: 'outside.unreachable' };
  if (existing && existing.status !== 'active')
    await api(`/v1/outside/${existing.id}`, { method: 'DELETE' });
  const r = await api<{ authorizeUrl: string | null }>('/v1/outside', {
    method: 'POST',
    body: { name: provider, url },
  });
  if (!r.ok) return { ok: false, code: r.error.code };
  if (r.data.authorizeUrl) window.location.href = r.data.authorizeUrl;
  return { ok: true };
}
