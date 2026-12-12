import { BRANDS } from './brands';
import { Logo, LOGO_OF } from './logos';

/**
 * Any tool the person names, recognised at a glance (092): its own mark when Pono has it, else its
 * initial on a hue drawn from its name. The name is written the brand's way.
 */

const NAMES: Record<string, string> = {
  github: 'GitHub',
  netlify: 'Netlify',
  vercel: 'Vercel',
  cloudflare: 'Cloudflare',
  coolify: 'Coolify',
  neon: 'Neon',
  umami: 'Umami',
  'umami-self': 'Umami',
  posthog: 'PostHog',
  sentry: 'Sentry',
  glitchtip: 'GlitchTip',
  postmark: 'Postmark',
  toggl: 'Toggl',
  chariow: 'Chariow',
  moneroo: 'Moneroo',
  plausible: 'Plausible',
  claude: 'Claude',
  chatgpt: 'ChatGPT',
  'claude-code': 'Claude Code',
  codex: 'Codex',
  gemini: 'Gemini',
  copilot: 'Copilot',
  monday: 'monday.com',
  webflow: 'Webflow',
  canva: 'Canva',
  paypal: 'PayPal',
};

/** Other spellings a person types, to the id Pono knows. */
const ALIASES: Record<string, string> = {
  plausibleanalytics: 'plausible',
  googleanalytics: 'google-analytics',
  ga4: 'google-analytics',
  'lemon-squeezy': 'lemonsqueezy',
  'fly-io': 'fly',
  flyio: 'fly',
  uptimekuma: 'uptime-kuma',
  'better-stack': 'betterstack',
  googlecalendar: 'google-calendar',
  'monday-com': 'monday',
  mondaycom: 'monday',
  atlassian: 'jira',
  mistral: 'le-chat',
  'mistral-ai': 'le-chat',
  lechat: 'le-chat',
  'github-copilot': 'copilot',
  githubcopilot: 'copilot',
  'google-gemini': 'gemini',
};

/** « Resend », « resend.com », « Google Analytics » → the id the marks are filed under. */
export function toolId(name: string): string {
  const id = name
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//u, '')
    .replace(/\.(com|io|dev|app|co|so|net|org)$/u, '')
    .replace(/[\s_.]+/gu, '-');
  return ALIASES[id] ?? id;
}

/** The tool's name as its brand writes it. */
export function toolName(name: string): string {
  const id = toolId(name);
  return NAMES[id] ?? BRANDS[id]?.title ?? name.trim();
}

/**
 * A tool declared as a file at Pono (124) brings its name and mark: once the console has read them,
 * every place that names the tool draws it.
 */
export function rememberTool(t: {
  id: string;
  name: string;
  mark: { viewBox: string; d: string; fill: string } | null;
}): void {
  if (BRANDS[t.id]) return;
  BRANDS[t.id] = {
    title: t.name,
    hex: t.mark ? t.mark.fill.replace('#', '') : '000000',
    path: t.mark?.d ?? '',
  };
}

/** Whether Pono draws this tool's own mark. */
export function hasMark(name: string): boolean {
  const id = toolId(name);
  return !!LOGO_OF[id] || !!BRANDS[id]?.path;
}

function hueOf(text: string): number {
  let h = 0;
  for (const ch of text) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
}

/** A brand colour too dark to read on the dark theme follows the text colour instead. */
function dark(hex: string): boolean {
  const n = Number.parseInt(hex, 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 60;
}

export function ToolMark({ name, size = 18 }: Readonly<{ name: string; size?: number }>) {
  const id = toolId(name);
  const own = LOGO_OF[id];
  if (own)
    return (
      <span className="tool-mark" style={{ width: size, height: size }} aria-hidden="true">
        <Logo name={own} />
      </span>
    );
  const brand = BRANDS[id];
  if (brand?.path)
    return (
      <span className="tool-mark" style={{ width: size, height: size }} aria-hidden="true">
        <svg viewBox="0 0 24 24" focusable="false">
          <path d={brand.path} fill={dark(brand.hex) ? 'currentColor' : `#${brand.hex}`} />
        </svg>
      </span>
    );
  const letter = toolName(name).charAt(0).toUpperCase() || '?';
  return (
    <span
      className="tool-mark tool-initial"
      style={{ width: size, height: size, ['--tool-hue' as string]: String(hueOf(id)) }}
      aria-hidden="true"
    >
      {letter}
    </span>
  );
}

/** The mark and the name, side by side: how a tool is shown everywhere in the console. */
export function ToolChip({ name }: Readonly<{ name: string }>) {
  return (
    <span className="tool-chip">
      <ToolMark name={name} />
      <span>{toolName(name)}</span>
    </span>
  );
}

/** Every tool Pono can draw, for suggestions as the person types. */
export const KNOWN_TOOLS: string[] = [
  ...new Set([
    ...Object.keys(LOGO_OF),
    ...Object.keys(BRANDS),
    ...['postmark', 'chariow', 'glitchtip', 'monday', 'webflow', 'canva', 'paypal'],
  ]),
].filter((id) => !['claude', 'chatgpt', 'claude-code', 'codex', 'umami-self'].includes(id));

/** Which assistant an access is for, from the name it was given: its real mark, never a letter. */
const ASSISTANTS: readonly [RegExp, string][] = [
  [/claude[\s-]?code/i, 'claude-code'],
  [/codex/i, 'codex'],
  [/chatgpt|openai/i, 'chatgpt'],
  [/claude/i, 'claude'],
  [/cursor/i, 'cursor'],
  [/copilot|vs\s?code/i, 'copilot'],
  [/gemini/i, 'gemini'],
  [/le\s?chat|mistral/i, 'le-chat'],
  [/windsurf/i, 'windsurf'],
];

/** The assistant an access or a chat is for, from the name it was given (111); null if unknown. */
export function assistantId(name: string | null | undefined): string | null {
  if (!name) return null;
  return ASSISTANTS.find(([re]) => re.test(name))?.[1] ?? (hasMark(name) ? name : null);
}
