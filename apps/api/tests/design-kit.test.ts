import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  DESIGN_PATH,
  WORLD_PATH,
  presetPath,
  previewsOf,
  readDesign,
  readWorld,
  starterDesign,
  withWorld,
  writeWorld,
} from '../src/features/manifest/index.js';
import { call, signIn, testApp, type TestApp } from './support/app.js';

/**
 * The design kit (117, D-121) and its harness (117b, D-122): DESIGN.md in Google's format is the one
 * source of the tokens, checked by Google's lint and Pono's rules; a world is a starting point.
 */

const VITRINE = `# The tokens of the vitrine world.
colors:
  primary: "#0f3b2e"
  on-primary: "#f2efe6"
  background: "#f2efe6"
  surface: "#fbfaf5"
  text: "#1a1a1a"
  text-muted: "#55524a"
  line: "#cfc8b6"
typography:
  headline-lg:
    fontFamily: Bodoni Moda
    fontSize: 34px
  body-md:
    fontFamily: Karla
    fontSize: 16px
fonts:
  Karla: "wght@400;700"
components:
  page:
    backgroundColor: "{colors.background}"
    textColor: "{colors.text}"
`;

describe('the world line', () => {
  it('reads the world it writes, and nothing from a file that imports none', () => {
    expect(readWorld(writeWorld('nuancier'))).toBe('nuancier');
    expect(readWorld("@import './worlds/vitrine.css';")).toBe('vitrine');
    expect(readWorld('body { color: red; }')).toBeNull();
  });

  it('shows previews only for Pono starters', () => {
    expect(previewsOf('kete-africa/pono-starter-shop')).toBe('shop');
    expect(previewsOf('someone/my-template')).toBeNull();
    expect(previewsOf(null)).toBeNull();
  });

  it('proposes a DESIGN.md in Google format that passes its own checks, on any stack', () => {
    const reading = readDesign(starterDesign('salon'));
    expect(reading).toMatchObject({ name: 'salon', tokens: true, problems: [] });
    expect(reading.colors.map((c) => c.name)).toEqual(
      expect.arrayContaining(['primary', 'on-primary', 'background', 'text-muted', 'line']),
    );
    expect(reading.thesis).toMatch(/^Un point de départ neutre\. .* \(skill design-direction\)\.$/);
  });
});

describe('reading a DESIGN.md (117b)', () => {
  it('passes every palette of the design-direction skill through the checks', () => {
    const text = readFileSync(
      new URL('../catalog/skills/design-direction/references/palettes.md', import.meta.url),
      'utf8',
    );
    const blocks = [...text.matchAll(/```yaml\n([\s\S]*?)```/g)].map((m) => m[1]!);
    expect(blocks.length).toBe(12);
    for (const block of blocks) {
      const doc = starterDesign('palette').replace(/colors:\n( {2}.*\n)+/, block);
      expect(doc).toContain(block.split('\n')[1]!);
      expect(readDesign(doc).problems, block).toEqual([]);
    }
  });

  it('blocks a text that does not read, a missing token and a pale grey', () => {
    expect(readDesign('# Le design\n\nDes règles en prose.\n').problems[0]).toMatch(/no tokens/);
    const pale = starterDesign('x').replace('text-muted: "#5b5850"', 'text-muted: "#c9c6bf"');
    expect(readDesign(pale).problems.join('\n')).toMatch(/text-muted on background/);
    const missing = starterDesign('x').replace(/\n {2}line: "#e7e3da"/, '');
    expect(readDesign(missing).problems.join('\n')).toMatch(/token line is missing/);
  });

  it('checks the dark palette and the swatch inks, and keeps two font families', () => {
    const dark = starterDesign('x').replace(
      'colors:\n',
      'colors:\n  dark:\n    background: "#151412"\n    text: "#2a2826"\n',
    );
    expect(readDesign(dark).problems.join('\n')).toMatch(/\(dark\): text on background/);
    const ink = starterDesign('x').replace(
      'colors:\n',
      'colors:\n  swatch-1: "#e8a317"\n  on-swatch-1: "#ffffff"\n',
    );
    expect(readDesign(ink).problems.join('\n')).toMatch(/on-swatch-1 on swatch-1/);
    const three = starterDesign('x')
      .replace(/(headline-display:\n {4}fontFamily: )"[^"]+"/, '$1Fraunces')
      .replace(/(label-md:\n {4}fontFamily: )"[^"]+"/, '$1Inter');
    const reading = readDesign(three);
    expect(reading.problems.join('\n')).toMatch(/3 font families/);
    expect(reading.notes.join('\n')).toMatch(/Inter is the default/);
  });

  it("takes a world's tokens and keeps the name, the spacing and the prose", () => {
    const merged = withWorld(starterDesign('salon'), VITRINE);
    const reading = readDesign(merged);
    expect(reading.name).toBe('salon');
    expect(reading.fonts).toEqual(['Bodoni Moda', 'Karla']);
    expect(reading.colors.find((c) => c.name === 'primary')?.hex).toBe('#0f3b2e');
    expect(merged).toContain('spacing:\n  sm: 8px');
    expect(merged).toContain('# Le design de salon');
    expect(merged).toContain('Karla: "wght@400;700"');
  });
});

let t: TestApp;
beforeAll(() => {
  t = testApp();
});
afterAll(async () => t.pool.end());

async function projectWith(files: Record<string, string>) {
  const cookie = await signIn(t, `d${randomUUID().slice(0, 8)}`);
  await call(t, cookie, '/v1/connections', {
    method: 'POST',
    body: { provider: 'code', fields: { token: 'good' } },
  });
  const name = `design-${randomUUID().slice(0, 6)}`;
  const fullName = `jc/${name}`;
  t.world.repositories.push({
    fullName,
    name,
    defaultBranch: 'main',
    url: '',
    private: true,
    pushedAt: null,
  });
  t.world.files.set(fullName, { 'pono.yaml': `version: 1\nname: ${name}\n`, ...files });
  const { id } = await (
    await call(t, cookie, '/v1/projects', { method: 'POST', body: { repository: fullName } })
  ).json();
  return { cookie, id: id as string, fullName };
}

describe('the design of a project (117, 117b)', () => {
  it('reads the direction of DESIGN.md and the starting world', async () => {
    const { cookie, id } = await projectWith({
      'DESIGN.md': starterDesign('boutique'),
      [WORLD_PATH]: writeWorld('nuancier'),
    });
    const { files } = await (await call(t, cookie, `/v1/projects/${id}/files`)).json();
    const design = files.find((f: { kind: string }) => f.kind === 'design');
    expect(design).toMatchObject({ path: 'DESIGN.md', exists: true });
    expect(design.design).toMatchObject({
      world: 'nuancier',
      reading: { name: 'boutique', tokens: true, problems: [] },
    });
  });

  it('says a DESIGN.md from before 117b is prose only', async () => {
    const { cookie, id } = await projectWith({ 'DESIGN.md': '# Le design\n\nDes règles.\n' });
    const { files } = await (await call(t, cookie, `/v1/projects/${id}/files`)).json();
    const design = files.find((f: { kind: string }) => f.kind === 'design');
    expect(design.design).toMatchObject({ world: null, reading: { tokens: false } });
  });

  it('offers a DESIGN.md in Google format where there is none', async () => {
    const { cookie, id } = await projectWith({});
    const { files } = await (await call(t, cookie, `/v1/projects/${id}/files`)).json();
    const design = files.find((f: { kind: string }) => f.kind === 'design');
    expect(design).toMatchObject({ exists: false, design: { world: null, reading: null } });
    expect(readDesign(design.starter).problems).toEqual([]);
  });

  it('no longer switches worlds from the console (removed in 117b)', async () => {
    const { cookie, id } = await projectWith({ [WORLD_PATH]: writeWorld('classique') });
    const res = await call(t, cookie, `/v1/projects/${id}/design`, {
      method: 'POST',
      body: { world: 'vitrine' },
    });
    expect(res.status).toBe(404);
  });

  it('writes the world chosen at launch into the new repository', async () => {
    const cookie = await signIn(t, `l${randomUUID().slice(0, 8)}`);
    await call(t, cookie, '/v1/connections', {
      method: 'POST',
      body: { provider: 'code', fields: { token: 'good' } },
    });
    // The starter keeps each world's tokens: chosen without a direction, they go into DESIGN.md.
    const starter = 'kete-africa/pono-starter-shop';
    const before = t.world.files.get(starter);
    t.world.files.set(starter, {
      ...before,
      [DESIGN_PATH]: starterDesign('Classique'),
      [presetPath('nuancier')]: VITRINE,
    });
    const name = `shop-${randomUUID().slice(0, 6)}`;
    const res = await call(t, cookie, '/v1/launch', {
      method: 'POST',
      body: { template: 'shop', name, world: 'nuancier' },
    });
    if (before) t.world.files.set(starter, before);
    else t.world.files.delete(starter);
    expect(res.status).toBe(201);
    const created = [...t.world.files.entries()].find(([full]) => full.endsWith(`/${name}`))?.[1];
    expect(created && readWorld(created[WORLD_PATH]!)).toBe('nuancier');
    expect(readDesign(created![DESIGN_PATH]!)).toMatchObject({ fonts: ['Bodoni Moda', 'Karla'] });
  });

  it('writes the direction given at launch, and refuses one that fails the checks', async () => {
    const cookie = await signIn(t, `l${randomUUID().slice(0, 8)}`);
    await call(t, cookie, '/v1/connections', {
      method: 'POST',
      body: { provider: 'code', fields: { token: 'good' } },
    });
    const bad = `bad-${randomUUID().slice(0, 6)}`;
    const refused = await call(t, cookie, '/v1/launch', {
      method: 'POST',
      body: {
        template: 'shop',
        name: bad,
        design: starterDesign(bad).replace('text-muted: "#5b5850"', 'text-muted: "#dddddd"'),
      },
    });
    expect(refused.status).toBe(400);
    const error = (await refused.json()).error;
    expect(error.code).toBe('design.invalid');
    expect(error.detail.problems.join('\n')).toMatch(/text-muted on background/);
    expect([...t.world.files.keys()].some((full) => full.endsWith(`/${bad}`))).toBe(false);

    const name = `shoes-${randomUUID().slice(0, 6)}`;
    const direction = starterDesign(name);
    const res = await call(t, cookie, '/v1/launch', {
      method: 'POST',
      body: { template: 'shop', name, design: direction },
    });
    expect(res.status).toBe(201);
    const { next } = await res.json();
    expect(next.join('\n')).toMatch(/DESIGN\.md is the design direction you gave/);
    const created = [...t.world.files.entries()].find(([full]) => full.endsWith(`/${name}`))?.[1];
    expect(created?.[DESIGN_PATH]).toBe(direction);
  });

  it('asks for the direction when the launch gives none', async () => {
    const cookie = await signIn(t, `l${randomUUID().slice(0, 8)}`);
    await call(t, cookie, '/v1/connections', {
      method: 'POST',
      body: { provider: 'code', fields: { token: 'good' } },
    });
    const res = await call(t, cookie, '/v1/launch', {
      method: 'POST',
      body: { template: 'shop', name: `plain-${randomUUID().slice(0, 6)}` },
    });
    expect((await res.json()).next.join('\n')).toMatch(/Write the design direction/);
  });
});
