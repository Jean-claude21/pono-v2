import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { call, signIn, testApp, type TestApp } from './support/app.js';

/** The sign-up path (085, D-091): repositories understood, several imported, the desk's card. */

let t: TestApp;
beforeAll(() => {
  t = testApp();
});
afterAll(async () => t.pool.end());

describe('arriving (085)', () => {
  it('lists the repositories with what Pono understood, and where to allow more', async () => {
    const cookie = await signIn(t, `n${randomUUID().slice(0, 8)}`);
    for (const provider of ['code', 'host'])
      await call(t, cookie, '/v1/connections', {
        method: 'POST',
        body: { provider, fields: { token: 'good' } },
      });
    const name = `arrive-${randomUUID().slice(0, 6)}`;
    const other = `quiet-${randomUUID().slice(0, 6)}`;
    t.world.repositories.unshift(
      {
        fullName: `jc/${name}`,
        name,
        defaultBranch: 'main',
        url: '',
        private: false,
        pushedAt: new Date(),
        language: 'TypeScript',
        homepage: null,
      },
      {
        fullName: `jc/${other}`,
        name: other,
        defaultBranch: 'main',
        url: '',
        private: true,
        pushedAt: new Date(),
        language: null,
        homepage: null,
      },
    );
    t.world.sites.set(`site-${name}`, {
      ref: `site-${name}`,
      repository: `jc/${name}`,
      productionUrl: `https://${name}.test`,
      productionBranch: 'main',
      updatedAt: null,
    });
    t.world.links.set(`https://${name}.test`, 'up');

    const r = await call(t, cookie, '/v1/repositories/understood');
    expect(r.status).toBe(200);
    const body = await r.json();
    const one = body.repositories.find((x: { fullName: string }) => x.fullName === `jc/${name}`);
    expect(one).toMatchObject({
      language: 'TypeScript',
      hosting: { provider: 'host', url: `https://${name}.test` },
      live: 'up',
      projectId: null,
    });
    const two = body.repositories.find((x: { fullName: string }) => x.fullName === `jc/${other}`);
    expect(two).toMatchObject({ hosting: null, live: null, language: null });
    expect(body.access.install).toBe('https://code.test/apps/pono/installations/new');

    // Several imported, one after the other; the list then says they are in.
    for (const repo of [`jc/${name}`, `jc/${other}`])
      expect(
        (await call(t, cookie, '/v1/projects', { method: 'POST', body: { repository: repo } }))
          .status,
      ).toBe(201);
    const after = await (await call(t, cookie, '/v1/repositories/understood')).json();
    expect(
      after.repositories
        .filter((x: { fullName: string }) => [`jc/${name}`, `jc/${other}`].includes(x.fullName))
        .every((x: { projectId: string | null }) => x.projectId),
    ).toBe(true);

    // The desk says what is missing for the work to go on without the person.
    const desk = await (await call(t, cookie, '/v1/desk')).json();
    expect(desk.autonomy).toMatchObject({ sandbox: false, window: false, tools: 1 });
    await call(t, cookie, '/v1/windows', { method: 'POST', body: { preset: 'night' } });
    expect((await (await call(t, cookie, '/v1/desk')).json()).autonomy.window).toBe(true);
  });

  it('says the code host is missing before anything else', async () => {
    const cookie = await signIn(t, `n${randomUUID().slice(0, 8)}`);
    const r = await call(t, cookie, '/v1/repositories/understood');
    expect(r.status).toBe(409);
    expect((await r.json()).error.code).toBe('connection.code_host_missing');
  });
});
