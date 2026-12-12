import { BRANDS } from '@/features/shell/brands';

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
  // The sandbox provider is never named to the person: it is « sandbox » (Pono's plumbing).
  agent37: 'Sandbox',
  stripe: 'Stripe',
  resend: 'Resend',
  linear: 'Linear',
  moneroo: 'Moneroo',
  'claude-code': 'Claude Code',
  codex: 'Codex',
  vscode: 'VS Code',
  cursor: 'Cursor',
};

/** A tool declared as a file (124) is named by its file, once the console has read it. */
export const nameOf = (provider: string): string =>
  NAMES[provider] ?? BRANDS[provider]?.title ?? provider;
