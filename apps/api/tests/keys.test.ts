import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mintKey } from '../src/features/keys/index.js';
import { call, signIn, testApp, type TestApp } from './support/app.js';

/** Keys per project (079, D-085): made with the least rights, kept sealed, revoked in one click. */

let t: TestApp;
beforeAll(() => {
  t = testApp();
});
afterAll(async () => t.pool.end());

async function project(cookie: string) {
  await call(t, cookie, '/v1/connections', {
    method: 'POST',
    body: { provider: 'code', fields: { token: 'good' } },
  });
  const name = `k-${randomUUID().slice(0, 6)}`;
  t.world.repositories.push({
    fullName: `jc/${name}`,
    name,
    defaultBranch: 'main',
    url: '',
    private: true,
    pushedAt: null,
  });
  const p = await (
    await call(t, cookie, '/v1/projects', { method: 'POST', body: { repository: `jc/${name}` } })
  ).json();
  return { id: (p.project ?? p).id as string, name };
}

const connect = async (cookie: string, provider: string) =>
  (
    await (
      await call(t, cookie, '/v1/connections', {
        method: 'POST',
        body: { provider, fields: { token: 'good' } },
      })
    ).json()
  ).connection.id as string;

const keysOf = async (cookie: string, id: string) =>
  (await (await call(t, cookie, `/v1/projects/${id}/keys`)).json()).keys as {
    provider: string;
    variable: string;
    connected: boolean;
    key: { createdAt: string } | null;
  }[];

const variable = async (cookie: string, id: string, name: string) =>
  (
    (await (await call(t, cookie, `/v1/projects/${id}/variables`)).json()).variables as {
      name: string;
      set: boolean;
    }[]
  ).find((v) => v.name === name);

describe('keys per project (079)', () => {
  it('makes a key into the project variable, makes it again, revokes it', async () => {
    const cookie = await signIn(t, `k${randomUUID().slice(0, 8)}`);
    const p = await project(cookie);
    let keys = await keysOf(cookie, p.id);
    expect(keys.find((k) => k.provider === 'mail')).toMatchObject({
      variable: 'MAIL_API_KEY',
      connected: false,
      key: null,
    });
    const early = await call(t, cookie, `/v1/projects/${p.id}/keys/mail`, { method: 'POST' });
    expect(early.status).toBe(409);
    expect((await early.json()).error.code).toBe('keys.not_connected');

    await connect(cookie, 'mail');
    const made = await call(t, cookie, `/v1/projects/${p.id}/keys/mail`, { method: 'POST' });
    expect(made.status).toBe(201);
    const body = await made.json();
    expect(JSON.stringify(body)).not.toContain('secret-');
    expect(await variable(cookie, p.id, 'MAIL_API_KEY')).toMatchObject({ set: true });
    const first = [...t.world.madeKeys].find(([, k]) => k.project === p.name)!;
    expect(first[1].revoked).toBe(false);
    keys = await keysOf(cookie, p.id);
    expect(keys.find((k) => k.provider === 'mail')!.key).not.toBeNull();

    // Made again: the previous one is revoked at the service, the variable stays filled.
    expect(
      (await call(t, cookie, `/v1/projects/${p.id}/keys/mail`, { method: 'POST' })).status,
    ).toBe(201);
    expect(t.world.madeKeys.get(first[0])!.revoked).toBe(true);
    const mine = [...t.world.madeKeys.values()].filter((k) => k.project === p.name);
    expect(mine.filter((k) => !k.revoked)).toHaveLength(1);
    expect(await variable(cookie, p.id, 'MAIL_API_KEY')).toMatchObject({ set: true });

    const revoked = await call(t, cookie, `/v1/projects/${p.id}/keys/mail`, { method: 'DELETE' });
    expect(await revoked.json()).toEqual({ atService: true });
    expect(
      [...t.world.madeKeys.values()].filter((k) => k.project === p.name && !k.revoked),
    ).toEqual([]);
    expect(await variable(cookie, p.id, 'MAIL_API_KEY')).toBeUndefined();
    expect((await keysOf(cookie, p.id)).find((k) => k.provider === 'mail')!.key).toBeNull();

    const journal = await (await call(t, cookie, `/v1/journal?project=${p.id}`)).json();
    const actions = JSON.stringify(journal);
    expect(actions).toContain('key.minted');
    expect(actions).toContain('key.revoked');
    expect(actions).not.toContain('secret-');
  });

  it('says plainly when the connected key may not make keys', async () => {
    const cookie = await signIn(t, `k${randomUUID().slice(0, 8)}`);
    const p = await project(cookie);
    await connect(cookie, 'mail');
    t.world.keysRefused = true;
    try {
      const r = await call(t, cookie, `/v1/projects/${p.id}/keys/mail`, { method: 'POST' });
      expect(r.status).toBe(422);
      expect((await r.json()).error.code).toBe('keys.refused');
      expect(await variable(cookie, p.id, 'MAIL_API_KEY')).toBeUndefined();
    } finally {
      t.world.keysRefused = false;
    }
  });

  it('cutting the service revokes every project key made from it', async () => {
    const cookie = await signIn(t, `k${randomUUID().slice(0, 8)}`);
    const a = await project(cookie);
    const b = await project(cookie);
    const connection = await connect(cookie, 'db');
    for (const p of [a, b])
      expect(
        (await call(t, cookie, `/v1/projects/${p.id}/keys/db`, { method: 'POST' })).status,
      ).toBe(201);
    expect(
      (await call(t, cookie, `/v1/connections/${connection}`, { method: 'DELETE' })).status,
    ).toBe(204);
    const theirs = [...t.world.madeKeys.values()].filter(
      (k) => k.project === a.name || k.project === b.name,
    );
    expect(theirs).toHaveLength(2);
    expect(theirs.every((k) => k.revoked)).toBe(true);
    for (const p of [a, b]) {
      expect(await variable(cookie, p.id, 'DB_API_KEY')).toBeUndefined();
      expect((await keysOf(cookie, p.id)).find((k) => k.provider === 'db')).toMatchObject({
        connected: false,
        key: null,
      });
    }
  });

  it('is a person’s act in the console, and stays inside the organization', async () => {
    const cookie = await signIn(t, `k${randomUUID().slice(0, 8)}`);
    const p = await project(cookie);
    const me = await (await call(t, cookie, '/v1/me')).json();
    await expect(
      mintKey(
        t.deps,
        { organizationId: me.organization.id, personId: me.person.id, channel: 'mcp' } as never,
        p.id,
        'mail',
      ),
    ).rejects.toMatchObject({ code: 'keys.person_only' });
    const other = await signIn(t, `k${randomUUID().slice(0, 8)}`);
    expect((await call(t, other, `/v1/projects/${p.id}/keys`)).status).toBe(404);
    expect(
      (await call(t, other, `/v1/projects/${p.id}/keys/mail`, { method: 'POST' })).status,
    ).toBe(404);
  });
});
