import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** Every source file of the API, recursively. */
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : path.endsWith('.ts') ? [path] : [];
  });
}

describe('journal codes (109)', () => {
  it('every literal code written to the journal has words in the console', () => {
    const src = join(import.meta.dirname, '..', 'src');
    const written = new Set<string>();
    for (const file of files(src)) {
      const text = readFileSync(file, 'utf8');
      for (const call of text.matchAll(/record\(\w+, \{[\s\S]{0,400}?action: ([^,\n]+)/g)) {
        for (const code of (call[1] ?? '').matchAll(/'([a-z_]+\.[a-z_]+)'/g))
          written.add(code[1] ?? '');
      }
    }
    const labels = readFileSync(
      join(import.meta.dirname, '..', '..', 'web', 'src', 'lib', 'labels.ts'),
      'utf8',
    );
    const start = labels.indexOf('  action: {');
    const table = labels.slice(start, labels.indexOf('\n  },', start));
    const known = new Set([...table.matchAll(/'([a-z_.]+)':/g)].map((m) => m[1] ?? ''));
    expect(written.size).toBeGreaterThan(50);
    expect([...written].filter((code) => !known.has(code))).toEqual([]);
  });
});
