/** Brand names stay as the brands write them. */
const NAMES: Record<string, string> = {
  pono: 'Pono',
  github: 'GitHub',
  netlify: 'Netlify',
  vercel: 'Vercel',
  chariow: 'Chariow',
  cloudflare: 'Cloudflare',
  coolify: 'Coolify',
  neon: 'Neon',
  umami: 'Umami Cloud',
  'umami-self': 'Umami',
  posthog: 'PostHog',
  glitchtip: 'GlitchTip',
  sentry: 'Sentry',
  agent37: 'Agent37',
  stripe: 'Stripe',
  resend: 'Resend',
  moneroo: 'Moneroo',
  'claude-code': 'Claude Code',
  codex: 'Codex',
  cursor: 'Cursor',
};

export const nameOf = (provider: string): string => NAMES[provider] ?? provider;
