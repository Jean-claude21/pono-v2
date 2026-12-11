/**
 * The design kit of a project (117): DESIGN.md says the rules every agent reads, and
 * `src/design/world.css` picks the visual world in one line. Worlds are names only here: their
 * files live in the starters, their words in the console's messages.
 */
export const DESIGN_PATH = 'DESIGN.md';
export const WORLD_PATH = 'src/design/world.css';

/** The worlds every Pono starter carries; `classique` is the look the starters always had. */
export const WORLDS = ['classique', 'nuancier', 'vitrine'] as const;
export type World = (typeof WORLDS)[number];

const IMPORT = /@import\s+['"]\.\/worlds\/([a-z0-9-]+)\.css['"]/;

/** The world `world.css` imports, or null when it imports none. */
export function readWorld(css: string): string | null {
  return IMPORT.exec(css)?.[1] ?? null;
}

export function writeWorld(world: World): string {
  return [
    "/* The project's visual world: one line, changed from Pono or by hand. Worlds live in ./worlds/. */",
    `@import './worlds/${world}.css';`,
    '',
  ].join('\n');
}

/** The previews a project can show: its Pono starter (`shop`, `site`…), none for other code. */
export function previewsOf(starter: string | null | undefined): string | null {
  return /^kete-africa\/pono-starter-([a-z]+)$/.exec(starter ?? '')?.[1] ?? null;
}

/**
 * A first DESIGN.md for a project that has none, on any stack: the shared token names, the rules
 * and the tests. A Pono starter brings its own, with its worlds.
 */
export function starterDesign(name: string): string {
  return `# Le design de ${name}

> Les règles visuelles que tout agent suit avant de toucher une page. Les valeurs vivent dans un
> seul fichier de jetons, jamais dans un composant.

## Les jetons

Les couleurs et les polices sont des variables : \`--background\`, \`--surface\`, \`--text\`,
\`--text-muted\`, \`--line\`, \`--accent\`, \`--accent-text\`. Un composant lit un jeton, il n'écrit
jamais une couleur en dur.

## Les règles

1. **Une action principale par écran**, visible sans défiler.
2. **Une idée par section.**
3. **Deux polices au plus, une couleur d'accent.**
4. **Pas de cartes par défaut** : une carte sert à un objet qu'on manipule.
5. **Les états s'écrivent en mots**, pas seulement en couleur.
6. **Pas de texte de remplissage.**
7. **Le texte reste lisible** : contraste d'au moins 4,5:1, focus clavier visible.

## Les tests avant une pull request

- **La marque** : sans la navigation, le premier écran pourrait-il être celui d'un autre site ?
- **Le premier écran** : on comprend ce que c'est et quoi faire en cinq secondes.
- **Le téléphone** : la page se lit à 390 px de large, sans défilement horizontal.
`;
}
