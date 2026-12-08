import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pictureAllowed } from '../src/features/projects/picture.js';
import { withOrganization } from '../src/platform/db.js';
import { call, signIn, testApp, type TestApp } from './support/app.js';

// 093: sites as pictures. Pono relays the hosting's picture; the browser never asks the CDN.

let t: TestApp;
const asked: string[] = [];
beforeAll(() => {
  t = testApp();
  (t.deps.adapters.hostings[0] as unknown as { pictureHosts: string[] }).pictureHosts = [
    '*.pics.test',
  ];
  t.world.fetchPicture = async (url) => {
    asked.push(String(url));
    if (String(url).includes('not-image'))
      return new Response('<html>', { headers: { 'content-type': 'text/html' } });
    return new Response(new Uint8Array([82, 73, 70, 70]), {
      headers: { 'content-type': 'image/webp' },
    });
  };
});
afterAll(async () => t.pool.end());

async function projectWith(cookie: string, picture: string | null, deploy?: string) {
  const me = await (await call(t, cookie, '/v1/me')).json();
  const org = me.organization.id as string;
  return withOrganization(t.pool, org, async (client) => {
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO projects (organization_id, name, repository, default_branch, hosting_provider, hosting_status,
         database_status, link_status, state, state_reason, picture_url)
       VALUES ($1, 'site-pic', $2, 'main', 'host', 'found', 'missing', 'up', 'healthy', 'ok', $3) RETURNING id`,
      [org, `jc/pic-${randomUUID().slice(0, 6)}`, picture],
    );
    if (deploy)
      await client.query(
        `INSERT INTO deployments (organization_id, project_id, environment, external_id, status, created_at, picture_url)
         VALUES ($1, $2, 'preview', 'dep1', 'succeeded', now(), $3)`,
        [org, rows[0]!.id, deploy],
      );
    return rows[0]!.id;
  });
}

describe('pictures of sites (093)', () => {
  it('accepts only https on a declared host', () => {
    expect(pictureAllowed('https://d1.pics.test/a.webp', ['*.pics.test'])).toBe(true);
    expect(pictureAllowed('https://pics.test.evil.io/a.webp', ['*.pics.test'])).toBe(false);
    expect(pictureAllowed('http://d1.pics.test/a.webp', ['*.pics.test'])).toBe(false);
    expect(pictureAllowed('https://other.test/a.webp', ['*.pics.test'])).toBe(false);
    expect(pictureAllowed('not a url', ['*.pics.test'])).toBe(false);
  });

  it('relays the site and a deployment picture to its owner only', async () => {
    const cookie = await signIn(t, `p${randomUUID().slice(0, 8)}`);
    const id = await projectWith(
      cookie,
      'https://d1.pics.test/site.webp',
      'https://d1.pics.test/dep.webp',
    );
    const site = await call(t, cookie, `/v1/projects/${id}/picture`);
    expect(site.status).toBe(200);
    expect(site.headers.get('content-type')).toBe('image/webp');
    expect(site.headers.get('cache-control')).toBe('private, max-age=3600');
    expect((await call(t, cookie, `/v1/projects/${id}/picture?d=dep1`)).status).toBe(200);
    expect(asked).toContain('https://d1.pics.test/dep.webp');

    const stranger = await signIn(t, `s${randomUUID().slice(0, 8)}`);
    expect((await call(t, stranger, `/v1/projects/${id}/picture`)).status).toBe(404);
    expect((await call(t, cookie, `/v1/projects/${id}/picture?d=nope`)).status).toBe(404);
    expect((await call(t, cookie, `/v1/projects/${id}/picture?d=../x`)).status).toBe(404);
  });

  it('refuses a host the hosting did not declare, and what is not an image', async () => {
    const cookie = await signIn(t, `p${randomUUID().slice(0, 8)}`);
    const foreign = await projectWith(cookie, 'https://evil.test/site.webp');
    const before = asked.length;
    expect((await call(t, cookie, `/v1/projects/${foreign}/picture`)).status).toBe(404);
    expect(asked.length).toBe(before);
    const html = await projectWith(cookie, 'https://d1.pics.test/not-image');
    expect((await call(t, cookie, `/v1/projects/${html}/picture`)).status).toBe(404);
    const none = await projectWith(cookie, null);
    expect((await call(t, cookie, `/v1/projects/${none}/picture`)).status).toBe(404);
  });

  it('gives the desk the pictures, the running work and the release compares', async () => {
    const cookie = await signIn(t, `p${randomUUID().slice(0, 8)}`);
    await projectWith(cookie, 'https://d1.pics.test/site.webp');
    const desk = await (await call(t, cookie, '/v1/desk')).json();
    expect(desk.projects[0]).toMatchObject({ name: 'site-pic', picture: true });
    expect(desk.running).toEqual([]);
    expect(desk.compares).toEqual([]);
  });
});
