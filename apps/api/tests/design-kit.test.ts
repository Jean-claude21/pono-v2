import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  WORLD_PATH,
  previewsOf,
  readWorld,
  starterDesign,
  writeWorld,
} from '../src/features/manifest/index.js';
import { call, signIn, testApp, type TestApp } from './support/app.js';

/** The design kit (117, D-121): DESIGN.md, the world in one line, switched by pull request. */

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

  it('proposes a DESIGN.md with the shared token names for a project on any stack', () => {
    const text = starterDesign('salon');
    for (const token of ['--background', '--text-muted', '--accent-text'])
      expect(text).toContain(token);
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

describe('the design in the console (117)', () => {
  it('reads DESIGN.md and the world, and switches the world in a pull request', async () => {
    const { cookie, id, fullName } = await projectWith({
      'DESIGN.md': '# Le design\n',
      [WORLD_PATH]: writeWorld('classique'),
    });
    const { files } = await (await call(t, cookie, `/v1/projects/${id}/files`)).json();
    const design = files.find((f: { kind: string }) => f.kind === 'design');
    expect(design).toMatchObject({ path: 'DESIGN.md', exists: true });
    expect(design.design).toMatchObject({ world: 'classique', previews: null });
    expect(design.design.worlds).toEqual(['classique', 'nuancier', 'vitrine']);

    const same = await call(t, cookie, `/v1/projects/${id}/design`, {
      method: 'POST',
      body: { world: 'classique' },
    });
    expect(same.status).toBe(409);
    const unknown = await call(t, cookie, `/v1/projects/${id}/design`, {
      method: 'POST',
      body: { world: 'neon' },
    });
    expect(unknown.status).toBe(400);

    const res = await call(t, cookie, `/v1/projects/${id}/design`, {
      method: 'POST',
      body: { world: 'vitrine' },
    });
    expect(res.status).toBe(201);
    const opened = t.world.opened.get(fullName)!;
    expect(opened.branch).toBe('pono/world-vitrine');
    expect(Object.keys(opened.files)).toEqual([WORLD_PATH]);
    expect(readWorld(opened.files[WORLD_PATH]!)).toBe('vitrine');
  });

  it('offers a DESIGN.md where there is none, and refuses a world the code cannot carry', async () => {
    const { cookie, id } = await projectWith({});
    const { files } = await (await call(t, cookie, `/v1/projects/${id}/files`)).json();
    const design = files.find((f: { kind: string }) => f.kind === 'design');
    expect(design).toMatchObject({ exists: false, design: { world: null } });
    expect(design.starter).toContain('--background');
    const res = await call(t, cookie, `/v1/projects/${id}/design`, {
      method: 'POST',
      body: { world: 'nuancier' },
    });
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe('design.no_world');
  });

  it('writes the world chosen at launch into the new repository', async () => {
    const cookie = await signIn(t, `l${randomUUID().slice(0, 8)}`);
    await call(t, cookie, '/v1/connections', {
      method: 'POST',
      body: { provider: 'code', fields: { token: 'good' } },
    });
    const name = `shop-${randomUUID().slice(0, 6)}`;
    const res = await call(t, cookie, '/v1/launch', {
      method: 'POST',
      body: { template: 'shop', name, world: 'nuancier' },
    });
    expect(res.status).toBe(201);
    const created = [...t.world.files.entries()].find(([full]) => full.endsWith(`/${name}`))?.[1];
    expect(created && readWorld(created[WORLD_PATH]!)).toBe('nuancier');
  });
});
