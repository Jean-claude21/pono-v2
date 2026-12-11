import { contrastRatio, lint } from '@google/design.md/linter';

/**
 * The design of a project (117, 117b): DESIGN.md in Google's format is the one source of its tokens
 * and its direction; `src/design/world.css` reads the generated tokens, then one world's layout.
 * Worlds are names only here: their files live in the starters, their words in the console.
 */
export const DESIGN_PATH = 'DESIGN.md';
export const WORLD_PATH = 'src/design/world.css';

/** The worlds every Pono starter carries; `classique` is the look the starters always had. */
export const WORLDS = ['classique', 'nuancier', 'vitrine'] as const;
export type World = (typeof WORLDS)[number];

/** Where a starter keeps a world's tokens, in DESIGN.md form. */
export const presetPath = (world: World) => `src/design/worlds/${world}.yaml`;

/** The name a starter's DESIGN.md carries until the project's own direction is written. */
export const STARTER_DESIGN_NAME = 'Classique';

const IMPORT = /@import\s+['"]\.\/worlds\/([a-z0-9-]+)\.css['"]/;

/** The world `world.css` imports, or null when it imports none. */
export function readWorld(css: string): string | null {
  return IMPORT.exec(css)?.[1] ?? null;
}

export function writeWorld(world: World): string {
  return [
    "/* The project's visual world: the tokens (generated from DESIGN.md), then one world's layout. */",
    "@import './tokens.css';",
    `@import './worlds/${world}.css';`,
    '',
  ].join('\n');
}

/** The previews a project can show: its Pono starter (`shop`, `site`…), none for other code. */
export function previewsOf(starter: string | null | undefined): string | null {
  return /^kete-africa\/pono-starter-([a-z]+)$/.exec(starter ?? '')?.[1] ?? null;
}

/** The DESIGN.md keys a world owns: choosing a world replaces them, every other key stays. */
const WORLD_KEYS = ['colors', 'typography', 'rounded', 'fonts', 'components'];

/**
 * DESIGN.md with a world's tokens: its front matter keeps name, description, spacing and motion,
 * and the prose stays as written. The same merge as the starters' `design-tokens.mjs --world`.
 */
export function withWorld(markdown: string, preset: string): string {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(markdown);
  if (!m) throw new Error('DESIGN.md has no front matter.');
  const chunks = (text: string) =>
    text.split(/\r?\n(?=[A-Za-z_])/).filter((c) => /^[A-Za-z_]/.test(c));
  const key = (chunk: string) => chunk.split(':')[0]!.trim();
  const kept = chunks(m[1]!).filter((c) => !WORLD_KEYS.includes(key(c)));
  const added = chunks(preset.replace(/^#.*\r?\n/gm, '')).filter((c) =>
    WORLD_KEYS.includes(key(c)),
  );
  return `---\n${[...kept, ...added].map((c) => c.replace(/\s+$/, '')).join('\n')}\n---\n${markdown.slice(m[0].length)}`;
}

/** What Pono reads in a DESIGN.md: its direction, palette and fonts, and what is wrong with it. */
export interface DesignReading {
  name: string | null;
  /** The first paragraph of `## Overview`: the visual thesis. */
  thesis: string | null;
  /** The light palette (top level or `light`), in the file's order. */
  colors: { name: string; hex: string }[];
  fonts: string[];
  /** In Google's format (YAML tokens): false for an older, prose-only DESIGN.md. */
  tokens: boolean;
  /** What blocks it: Google's errors and blocking warnings, then Pono's rules. */
  problems: string[];
  /** Worth reading, not blocking (unused colours, a default font). */
  notes: string[];
}

const REQUIRED = ['primary', 'on-primary', 'background', 'surface', 'text', 'text-muted', 'line'];
const PAIRS: [string, string][] = [
  ['text', 'background'],
  ['text-muted', 'background'],
  ['text', 'surface'],
  ['on-primary', 'primary'],
];
// Google's warnings that make a DESIGN.md wrong rather than incomplete.
const BLOCKING = new Set([
  'contrast-ratio',
  'broken-ref',
  'missing-primary',
  'missing-typography',
  'section-order',
  'unknown-key',
  'token-like-ignored',
]);
const DEFAULT_FONTS = /^(inter|roboto|arial|space grotesk)$/i;

type Color = Parameters<typeof contrastRatio>[0];

/**
 * Reads a DESIGN.md with Google's lint and Pono's rules (the starters' `check-design.mjs`, the same
 * rules): shared tokens present, contrasts in light and dark, two font families at most.
 */
export function readDesign(markdown: string): DesignReading {
  const tokens = /^---\r?\n[\s\S]*?\r?\n---/.test(markdown);
  // The first paragraph under `## Overview`: up to a blank line or the next heading.
  const overview = /^##\s+(?:Overview|Brand & Style)\s*$/m.exec(markdown);
  const after = overview ? markdown.slice(overview.index + overview[0].length).trimStart() : '';
  const thesis =
    after
      .split(/\r?\n\s*\r?\n|\r?\n(?=#)/)[0]
      ?.replace(/\s+/g, ' ')
      .trim() || null;
  const empty = { name: null, thesis, colors: [], fonts: [], tokens, notes: [] };
  if (!tokens)
    return {
      ...empty,
      problems: ['DESIGN.md has no tokens: write them in YAML at the top (Google format).'],
    };
  let report;
  try {
    report = lint(markdown);
  } catch (error) {
    return { ...empty, problems: [`DESIGN.md cannot be read: ${(error as Error).message}`] };
  }
  const problems: string[] = [];
  const notes: string[] = [];
  for (const f of report.findings) {
    const line = `${f.path ? `${f.path}: ` : ''}${f.message} (${f.rule})`;
    if (f.severity === 'error' || (f.severity === 'warning' && BLOCKING.has(f.rule ?? '')))
      problems.push(line);
    else if (f.severity === 'warning') notes.push(line);
  }

  const light = new Map<string, Color>();
  const dark = new Map<string, Color>();
  for (const [path, value] of report.designSystem.colors ?? new Map<string, Color>()) {
    const [group, ...rest] = path.split('.');
    if (group === 'dark' && rest.length) dark.set(rest.join('.'), value);
    else if (group === 'light' && rest.length) light.set(rest.join('.'), value);
    else light.set(path, value);
  }
  for (const name of REQUIRED)
    if (!light.has(name))
      problems.push(`colors: the token ${name} is missing (top level or in light).`);
  const palettes: [string, Map<string, Color>][] = [
    ['', light],
    ...(dark.size
      ? [[' (dark)', new Map([...light, ...dark])] as [string, Map<string, Color>]]
      : []),
  ];
  for (const [where, palette] of palettes) {
    const inks = [...palette.keys()]
      .filter((k) => k !== 'primary' && palette.has(`on-${k}`))
      .map((k): [string, string] => [`on-${k}`, k]);
    for (const [fg, bg] of [...PAIRS, ...inks]) {
      const a = palette.get(fg);
      const b = palette.get(bg);
      if (!a || !b) continue;
      const r = contrastRatio(a, b);
      if (r < 4.5)
        problems.push(`colors${where}: ${fg} on ${bg} reads at ${r.toFixed(2)}:1, under 4.5:1.`);
    }
  }

  const fonts = [
    ...new Set(
      [...(report.designSystem.typography ?? new Map()).values()]
        .map((t) =>
          t.fontFamily
            ?.split(',')[0]!
            .trim()
            .replace(/^['"]|['"]$/g, ''),
        )
        .filter((f): f is string => !!f),
    ),
  ];
  if (fonts.length > 2)
    problems.push(`typography: ${fonts.length} font families (${fonts.join(', ')}); two at most.`);
  for (const f of fonts)
    if (DEFAULT_FONTS.test(f))
      notes.push(
        `typography: ${f} is the default of countless generated sites; keep it only if the brief asks for it.`,
      );

  return {
    name: report.designSystem.name ?? null,
    thesis,
    colors: [...light].map(([name, c]) => ({ name, hex: c.hex ?? '' })),
    fonts,
    tokens,
    problems,
    notes,
  };
}

/**
 * A first DESIGN.md for a project that has none, on any stack: Google's format, the shared token
 * names, a neutral palette to replace with the project's direction (skill design-direction).
 */
export function starterDesign(name: string): string {
  const sans = '"ui-sans-serif, system-ui, -apple-system, \'Segoe UI\', sans-serif"';
  const type = (size: number, weight: number, line: number) =>
    `    fontFamily: ${sans}\n    fontSize: ${size}px\n    fontWeight: ${weight}\n    lineHeight: ${line}`;
  return `---
version: alpha
name: ${JSON.stringify(name)}
description: Un point de départ neutre, à remplacer par la direction du projet (skill design-direction).
colors:
  primary: "#b4532a"
  on-primary: "#ffffff"
  background: "#fbfaf7"
  surface: "#ffffff"
  text: "#1c1b19"
  text-muted: "#5b5850"
  line: "#e7e3da"
typography:
  headline-display:
${type(56, 700, 1.1)}
  headline-lg:
${type(28, 700, 1.2)}
  headline-md:
${type(18, 700, 1.3)}
  body-md:
${type(16, 400, 1.6)}
  label-md:
${type(14, 500, 1.4)}
rounded:
  sm: 10px
  md: 14px
spacing:
  sm: 8px
  md: 16px
  lg: 32px
components:
  page:
    backgroundColor: "{colors.background}"
    textColor: "{colors.text}"
  page-muted:
    backgroundColor: "{colors.background}"
    textColor: "{colors.text-muted}"
  card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.md}"
  divider:
    backgroundColor: "{colors.line}"
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
---

# Le design de ${name}

> Format DESIGN.md de Google : les jetons en tête sont la source des couleurs, polices et formes ;
> le texte dit comment s'en servir. Un composant lit un jeton, il n'écrit jamais une couleur.

## Overview

Un point de départ neutre. La première tâche de design est d'écrire ici la direction du projet,
tirée de PRODUCT.md : son sujet, ses gens, sa matière (skill design-direction).

## Colors

- **primary** : la seule couleur d'action. **background**, **surface** : le fond et les objets.
- **text**, **text-muted** : le texte et le secondaire. **line** : les séparations.

## Typography

Deux familles au plus : une police de titre qui a du caractère, une police de texte sobre.

## Do's and Don'ts

- Do : une action principale par écran, une idée par section, un contraste d'au moins 4,5:1.
- Don't : des cartes partout, du texte de remplissage, Inter, Roboto ou Arial par défaut.

## Images

Les photos de la personne d'abord ; sinon une banque libre, source et licence notées dans
\`public/images/CREDITS.md\`. Jamais une image qui fait croire à ce qui n'existe pas.

## Tests before a pull request

- **La marque** : sans le logo, ce premier écran pourrait-il être celui d'un autre site ?
- **L'image** : l'image principale montre-t-elle le vrai sujet ?
- **La hiérarchie** : on comprend quoi faire en cinq secondes, et la page se lit à 390 px.
`;
}
