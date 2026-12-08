import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withOrganization } from '../src/platform/db.js';
import { call, signIn, testApp, type TestApp } from './support/app.js';

// 042: what waits for the person, in one place, each with the way to the gesture.

let t: TestApp;
beforeAll(() => {
  t = testApp();
});
afterAll(async () => t.pool.end());

describe('to do now (042)', () => {
  it('says nothing when nothing waits', async () => {
    const cookie = await signIn(t, `t${randomUUID().slice(0, 8)}`);
    const { items } = await (await call(t, cookie, '/v1/todo')).json();
    expect(items).toEqual([]);
  });

  it('lists a waiting release and an old connector, each with where to act', async () => {
    const cookie = await signIn(t, `t${randomUUID().slice(0, 8)}`);
    for (const provider of ['code', 'host'])
      await call(t, cookie, '/v1/connections', {
        method: 'POST',
        body: { provider, fields: { token: 'good' } },
      });
    const name = `todo-${randomUUID().slice(0, 6)}`;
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
    const head = randomUUID().replace(/-/g, '').slice(0, 12);
    t.world.proposals.set(fullName, [
      { number: 2, title: 'Release dev', headSha: head, branch: 'dev', url: 'u/2' },
    ]);
    t.world.proposalFiles.set(`${fullName}#2`, [
      { path: 'a.ts', status: 'modified', binary: false, patch: '@@ -1 +1 @@\n+x' },
    ]);
    t.world.deployments.set(`site-${name}`, [
      {
        externalId: `p-${head}`,
        environment: 'preview',
        status: 'succeeded',
        url: null,
        commitSha: head,
        createdAt: new Date(),
      },
    ]);
    const { id } = await (
      await call(t, cookie, '/v1/projects', { method: 'POST', body: { repository: fullName } })
    ).json();
    await call(t, cookie, `/v1/projects/${id}/releases/evaluate`, { method: 'POST' });
    const agent = await (
      await call(t, cookie, '/v1/agents', {
        method: 'POST',
        body: { name: 'ChatGPT', scope: 'act' },
      })
    ).json();
    const me = await (await call(t, cookie, '/v1/me')).json();
    await withOrganization(t.pool, me.organization.id, (c) =>
      c.query("UPDATE agent_tokens SET tools_listed_at = '2026-01-01T00:00:00Z' WHERE id = $1", [
        agent.id,
      ]),
    );
    const { items } = await (await call(t, cookie, '/v1/todo')).json();
    expect(items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'release_waiting',
          projectId: id,
          detail: { number: 2, before: null, after: null },
          href: `/projects/${id}#releases`,
        }),
        expect.objectContaining({ kind: 'agent_stale', href: '/agents' }),
      ]),
    );
  });
});
