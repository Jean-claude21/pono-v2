import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadCatalog } from '../src/features/catalog/index.js';

// 041: Pono's skills are read by other agents, often from a chat that cannot run a terminal. Each
// one must say when to use it, point only to files that exist, credit what it copies, and never
// send an agent to a command it cannot run.

const catalog = loadCatalog();
const dir = new URL('../catalog/skills/', import.meta.url);

describe('every skill of the catalog (041)', () => {
  for (const skill of catalog.skills) {
    it(`${skill.name}: says when to use it, in a description the standard accepts`, () => {
      expect(skill.description.length).toBeGreaterThan(40);
      expect(skill.description.length).toBeLessThanOrEqual(1024);
      // Pono's own say « Use when… »; the vendors' copied as they are say « when… » or « for… ».
      expect(skill.description).toMatch(/\b(use|when|for)\b/iu);
      expect(skill.body.trim().length).toBeGreaterThan(200);
    });

    it(`${skill.name}: every file it points to exists`, () => {
      const folder = new URL(`${skill.name}/`, dir);
      const linked = [
        ...skill.body.matchAll(/`?((?:references|scripts|assets)\/[\w./-]+\.\w+)`?/gu),
      ].map((m) => m[1]!);
      // A path is the skill's own, or another skill's it names (« impeccable → references/… »).
      const anywhere = (path: string) =>
        existsSync(new URL(path, folder)) ||
        catalog.skills.some((s) => existsSync(new URL(`${s.name}/${path}`, dir)));
      for (const path of linked) expect(anywhere(path), path).toBe(true);
    });

    it(`${skill.name}: never asks for a secret in the chat, never leaves a placeholder`, () => {
      expect(skill.body).not.toMatch(/\b(TODO|TBD|lorem ipsum)\b/iu);
      expect(skill.body).not.toMatch(/paste (your|the) (key|token|secret) (here|in the chat)/iu);
    });
  }

  it('credits and licenses every skill copied from someone else', () => {
    for (const name of readdirSync(dir)) {
      const text = readFileSync(new URL(`${name}/SKILL.md`, dir), 'utf8');
      const copied = /\bfrom\b[^\n]*\b(by|maintained by)\b/iu.test(text.split('---')[1] ?? '');
      if (copied || /Apache|MIT/u.test(text.split('---')[1] ?? ''))
        expect(existsSync(new URL(`${name}/LICENSE`, dir)) || /license:/u.test(text), name).toBe(
          true,
        );
    }
  });

  it('gives a chat agent a way to look at the page instead of a terminal command', () => {
    const impeccable = catalog.skills.find((s) => s.name === 'impeccable')!;
    expect(impeccable.body).toMatch(/review_design/u);
    expect(impeccable.body).toMatch(/show_site/u);
    expect(impeccable.body).not.toMatch(/^\s*-?\s*run `npx impeccable/mu);
  });

  it('puts honest copy in every template, and a working contact form in the site', () => {
    for (const t of catalog.templates.filter((x) => !x.parent))
      expect(t.skills, t.id).toContain('honest-copy');
    expect(catalog.templates.find((t) => t.id === 'site')!.skills).toEqual(
      expect.arrayContaining(['contact-form', 'client-legal-pages', 'impeccable', 'seo']),
    );
  });
});
