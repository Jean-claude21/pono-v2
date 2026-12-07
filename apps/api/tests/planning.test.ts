import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withOrganization } from '../src/platform/db.js';
import { call, signIn, testApp, type TestApp } from './support/app.js';

/** The Planning page in one call (076, D-082). */

let t: TestApp;
beforeAll(() => {
  t = testApp();
});
afterAll(async () => t.pool.end());

describe('GET /v1/planning (076)', () => {
  it('gathers tasks, milestones, releases, windows and pauses', async () => {
    const cookie = await signIn(t, `g${randomUUID().slice(0, 8)}`);
    await call(t, cookie, '/v1/connections', {
      method: 'POST',
      body: { provider: 'code', fields: { token: 'good' } },
    });
    const name = `pl-${randomUUID().slice(0, 6)}`;
    const repo = `jc/${name}`;
    t.world.repositories.push({
      fullName: repo,
      name,
      defaultBranch: 'main',
      url: '',
      private: true,
      pushedAt: null,
    });
    const { id } = await (
      await call(t, cookie, '/v1/projects', { method: 'POST', body: { repository: repo } })
    ).json();
    t.world.issues.set(repo, [
      {
        number: 1,
        title: 'Export PDF',
        body: '',
        url: 'https://code.test/1',
        labels: ['pono'],
        due: new Date('2026-12-20'),
        createdAt: new Date(2026, 0, 1),
      },
    ]);
    t.world.milestones.set(repo, [
      {
        number: 3,
        title: 'Bêta',
        due: new Date('2026-12-20T08:00:00Z'),
        open: 1,
        closed: 3,
        url: 'https://code.test/m/3',
      },
    ]);
    const org = (await (await call(t, cookie, '/v1/me')).json()).organization.id as string;
    await withOrganization(t.pool, org, (client) =>
      client.query(
        `INSERT INTO releases (organization_id, project_id, number, title, head_sha, branch, mode,
           verdict, guards, status, decided_at)
         VALUES ($1, $2, 7, 'Mise en ligne 7', 'abc', 'dev', 'ask', 'passed', '[]', 'merged', $3)`,
        [org, id, t.now.value],
      ),
    );
    await call(t, cookie, '/v1/windows', { method: 'POST', body: { preset: 'night' } });
    await call(t, cookie, '/v1/pauses', {
      method: 'POST',
      body: { startsOn: '2026-12-24', endsOn: '2026-12-26' },
    });
    await call(t, cookie, `/v1/projects/${id}/tasks/1/plan`, {
      method: 'PUT',
      body: { notBefore: '2026-12-15' },
    });

    const res = await call(t, cookie, '/v1/planning');
    expect(res.status).toBe(200);
    const view = await res.json();
    expect(view.projects).toEqual([{ id, name: expect.any(String), error: null }]);
    expect(view.tasks).toHaveLength(1);
    expect(view.tasks[0].plan.notBefore).toBe('2026-12-15');
    expect(view.milestones).toEqual([
      expect.objectContaining({
        projectId: id,
        title: 'Bêta',
        due: '2026-12-20',
        open: 1,
        closed: 3,
      }),
    ]);
    expect(view.releases).toEqual([expect.objectContaining({ projectId: id, number: 7 })]);
    expect(view.windows.map((w: { kind: string }) => w.kind)).toEqual(['night']);
    expect(view.pauses).toHaveLength(1);
    expect(view.today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('keeps the page when no code host is connected', async () => {
    const cookie = await signIn(t, `h${randomUUID().slice(0, 8)}`);
    const view = await (await call(t, cookie, '/v1/planning')).json();
    expect(view.tasks).toEqual([]);
    expect(view.projects).toEqual([]);
  });
});
