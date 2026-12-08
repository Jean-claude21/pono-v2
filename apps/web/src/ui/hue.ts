/** Eight hues that stay readable with white text, in both themes. */
const HUES = [
  '#475569',
  '#0f766e',
  '#7c3aed',
  '#be185d',
  '#1d4ed8',
  '#4d7c0f',
  '#b45309',
  '#0e7490',
];

/** A project's colour (065): stable for its id, so it looks the same on every screen. */
export function projectHue(id: string): string {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return HUES[h % HUES.length] ?? HUES[0]!;
}
