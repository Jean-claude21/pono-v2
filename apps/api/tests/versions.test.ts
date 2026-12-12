import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fullBy, type Reading } from '../src/features/usage/domain.js';
import { withOrganization } from '../src/platform/db.js';
import { call, signIn, testApp, type TestApp } from './support/app.js';

// 098: a project's versions in pictures, one put back online; a tool's free allowance at 80 %.

let t: TestApp;
beforeAll(() => {
  t = testApp();
});
afterAll(async () => t.pool.end());

async function project() {
  const cookie = await signIn(t, `v${randomUUID().slice(0, 8)}`);
  for (const provider of ['code', 'host'])
    await call(t, cookie, '/v1/connections', {
      method: 'POST',
      body: { provider, fields: { token: 'good' } },
    });
  const name = `ver-${randomUUID().slice(0, 6)}`;
  const fullName = `jc/${name}`;
  t.world.repositories.push({
    fullName,
    name,
    defaultBranch: 'main',
    url: '',
    private: false,
    pushedAt: null,
  });
  t.world.sites.set(`site-${name}`, {
    ref: `site-${name}`,
    repository: fullName,
    productionUrl: `https://${name}.test`,
    productionBranch: 'main',
    updatedAt: null,
  });
  const { id } = await (
    await call(t, cookie, '/v1/projects', { method: 'POST', body: { repository: fullName } })
  ).json();
  const me = await (await call(t, cookie, '/v1/me')).json();
  const org = me.organization.id as string;
  await withOrganization(t.pool, org, async (client) => {
    const rows: [string, string, string, string, string | null][] = [
      ['v1', 'production', 'succeeded', '3 hours', 'https://pics.test/v1.webp'],
      ['v2', 'production', 'failed', '2 hours', null],
      ['v3', 'production', 'succeeded', '1 hour', 'https://pics.test/v3.webp'],
      ['d1', 'preview', 'succeeded', '10 minutes', 'https://pics.test/d1.webp'],
    ];
    for (const [ext, env, status, ago, picture] of rows)
      await client.query(
        `INSERT INTO deployments (organization_id, project_id, environment, external_id, status, commit_sha, created_at, picture_url)
         VALUES ($1, $2, $3, $4, $5, $6, now() - $7::interval, $8)`,
        [org, id, env, ext, status, `${ext}aaaaaaaaa`, ago, picture],
      );
  });
  return { cookie, id: id as string, org, site: `site-${name}` };
}

describe('versions of a project (098)', () => {
  it('lists production versions newest first, the live one and the waiting draft', async () => {
    const p = await project();
    const body = await (await call(t, p.cookie, `/v1/projects/${p.id}/versions`)).json();
    expect(body.versions.map((v: { id: string }) => v.id)).toEqual(['v3', 'v2', 'v1']);
    expect(
      body.versions.filter((v: { live: boolean }) => v.live).map((v: { id: string }) => v.id),
    ).toEqual(['v3']);
    expect(body.versions[0]).toMatchObject({
      commit: 'v3aaaaa',
      picture: true,
      status: 'succeeded',
    });
    expect(body.draft).toMatchObject({ id: 'd1', picture: true });
    expect(body.canRestore).toBe(true);
  });

  it('puts a chosen version back online, journaled, until a newer one succeeds', async () => {
    const p = await project();
    const res = await call(t, p.cookie, `/v1/projects/${p.id}/versions/v1/restore`, {
      method: 'POST',
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ commit: 'v1aaaaa' });
    expect(t.world.restores.at(-1)).toBe(`${p.site}:v1`);
    let body = await (await call(t, p.cookie, `/v1/projects/${p.id}/versions`)).json();
    expect(body.versions.find((v: { live: boolean }) => v.live).id).toBe('v1');
    const detail = await (await call(t, p.cookie, `/v1/projects/${p.id}`)).json();
    expect(detail.journal.map((j: { action: string }) => j.action)).toContain('release.restored');

    // A newer production deployment replaces the version put back.
    await withOrganization(t.pool, p.org, (client) =>
      client.query(
        `INSERT INTO deployments (organization_id, project_id, environment, external_id, status, created_at)
         VALUES ($1, $2, 'production', 'v4', 'succeeded', now() + interval '1 minute')`,
        [p.org, p.id],
      ),
    );
    body = await (await call(t, p.cookie, `/v1/projects/${p.id}/versions`)).json();
    expect(body.versions.find((v: { live: boolean }) => v.live).id).toBe('v4');
  });

  it('refuses a failed, unknown or foreign version, and a chat', async () => {
    const p = await project();
    for (const d of ['v2', 'nope', '..%2Fx'])
      expect(
        (await call(t, p.cookie, `/v1/projects/${p.id}/versions/${d}/restore`, { method: 'POST' }))
          .status,
      ).toBe(404);
    const stranger = await signIn(t, `s${randomUUID().slice(0, 8)}`);
    expect((await call(t, stranger, `/v1/projects/${p.id}/versions`)).status).toBe(404);
    expect(
      (await call(t, stranger, `/v1/projects/${p.id}/versions/v1/restore`, { method: 'POST' }))
        .status,
    ).toBe(404);
  });
});

describe("a tool's free allowance at 80 % (098)", () => {
  const reading = (r: Partial<Reading>): Reading => ({
    provider: 'db',
    meter: 'database.compute',
    subject: 'shop',
    used: 82,
    quota: 100,
    unit: 'h',
    costMicros: 0,
    source: 'measured',
    reason: null,
    periodStart: new Date('2026-12-01T00:00:00Z'),
    periodEnd: new Date('2027-01-01T00:00:00Z'),
    ...r,
  });

  it('says when a resetting meter fills at its pace, never for storage', () => {
    const now = new Date('2026-12-18T00:00:00Z');
    // 82 h in 17 days: 100 h after about 20.7 days.
    expect(fullBy(reading({}), now)?.toISOString().slice(0, 10)).toBe('2026-12-21');
    expect(fullBy(reading({ used: 10 }), now)).toBeNull();
    expect(fullBy(reading({ meter: 'database.storage' }), now)).toBeNull();
    expect(fullBy(reading({ periodEnd: null }), now)).toBeNull();
  });

  it('shows an open quota alert as a decision, only for a database of a Pono project (109)', async () => {
    const cookie = await signIn(t, `q${randomUUID().slice(0, 8)}`);
    const me = await (await call(t, cookie, '/v1/me')).json();
    const org = me.organization.id as string;
    const alert = (subject: string) => ({
      provider: 'db',
      meter: 'database.compute',
      subject,
      used: 82,
      quota: 100,
      unit: 'h',
      ratio: 0.82,
      fullBy: '2026-12-21',
      resetAt: '2027-01-01',
    });
    await withOrganization(t.pool, org, async (client) => {
      await client.query(
        `INSERT INTO projects (organization_id, name, repository, default_branch, hosting_status, database_status, link_status, state, state_reason)
         VALUES ($1, 'shop', $2, 'main', 'missing', 'missing', 'missing', 'idle', 'no_recent_activity')`,
        [org, `jc/shop-${randomUUID().slice(0, 6)}`],
      );
      for (const subject of ['shop', 'other-company'])
        await client.query(
          `INSERT INTO alerts (organization_id, key, kind, level, detail) VALUES ($1, $2, 'quota', 'warn', $3)`,
          [org, `quota:db:database.compute:${subject}`, alert(subject)],
        );
    });
    const { decisions } = await (await call(t, cookie, '/v1/decisions')).json();
    const quotas = decisions.filter((d: { kind: string }) => d.kind === 'quota_warning');
    expect(quotas).toHaveLength(1);
    expect(quotas[0]).toMatchObject({
      id: 'quota_warning::quota:db:database.compute:shop',
      detail: { provider: 'db', ratio: 0.82, fullBy: '2026-12-21', unit: 'h' },
    });
  });
});
