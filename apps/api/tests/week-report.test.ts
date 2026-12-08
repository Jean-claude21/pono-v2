import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { weekReport } from '../src/features/report/week.js';
import { withOrganization } from '../src/platform/db.js';
import { call, signIn, testApp, type TestApp } from './support/app.js';

/** The full tour's measures (090): a week read from the journal, the history and the minutes. */

let t: TestApp;
beforeAll(() => {
  t = testApp();
});
afterAll(async () => t.pool.end());

describe('the week in figures (090)', () => {
  it('counts tasks by origin, decisions and their wait, launches, releases, rollbacks, minutes', async () => {
    const cookie = await signIn(t, `w${randomUUID().slice(0, 8)}`);
    await call(t, cookie, '/v1/connections', {
      method: 'POST',
      body: { provider: 'code', fields: { token: 'good' } },
    });
    const name = `week-${randomUUID().slice(0, 6)}`;
    t.world.repositories.push({
      fullName: `jc/${name}`,
      name,
      defaultBranch: 'main',
      url: '',
      private: true,
      pushedAt: null,
    });
    const { id } = await (
      await call(t, cookie, '/v1/projects', { method: 'POST', body: { repository: `jc/${name}` } })
    ).json();
    const me = await (await call(t, cookie, '/v1/me')).json();
    const org = me.organization.id as string;
    const person = me.person.id as string;
    const at = (hours: number) => new Date(Date.UTC(2026, 11, 1, hours));
    await withOrganization(t.pool, org, async (c) => {
      const line = (action: string, channel: string, origin: string | null, when: Date) =>
        c.query(
          `INSERT INTO journal (organization_id, project_id, action, actor_person, channel, origin, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [org, id, action, channel === 'system' ? null : person, channel, origin, when],
        );
      await line('task.added', 'mcp', 'chat:Claude', at(8));
      await line('task.added', 'mcp', 'chat:ChatGPT', at(9));
      await line('task.added', 'system', 'loop:error', at(10));
      await line('release.approved', 'mcp', 'chat:Claude', at(20));
      await line('release.auto_rolled_back', 'system', 'loop:post_release', at(21));
      // Outside the week: not counted.
      await line('task.added', 'console', null, new Date(Date.UTC(2026, 10, 1)));
      const move = (n: number, from: string, to: string, channel: string, when: Date) =>
        c.query(
          `INSERT INTO task_events (organization_id, project_id, number, from_state, to_state, move, actor_person, channel, created_at)
           VALUES ($1, $2, $3, $4, $5, 'test', $6, $7, $8)`,
          [org, id, n, from, to, channel === 'system' ? null : person, channel, when],
        );
      await move(1, 'verifying', 'to_decide', 'system', at(11));
      await move(1, 'to_decide', 'accepted', 'console', new Date(at(11).getTime() + 30 * 60000));
      await move(2, 'verifying', 'to_decide', 'system', at(12));
      await move(2, 'to_decide', 'returned', 'mcp', new Date(at(12).getTime() + 90 * 60000));
      await c.query(
        `INSERT INTO usage_minutes (organization_id, project_id, day, origin, number, minutes, tokens_in, tokens_out)
         VALUES ($1, $2, '2026-12-01', 'window', 1, 42.5, 1000, 2500)`,
        [org, id],
      );
    });
    const report = await withOrganization(t.pool, org, (c) =>
      weekReport(c, at(0), new Date(Date.UTC(2026, 11, 8))),
    );
    expect(report.tasksAdded).toEqual({ 'chat:Claude': 1, 'chat:ChatGPT': 1, 'loop:error': 1 });
    expect(report.errorsToTasks).toBe(1);
    expect(report.decisions).toEqual({
      count: 2,
      byVerdict: { accepted: 1, returned: 1 },
      byChannel: { console: 1, mcp: 1 },
      medianMinutes: 60,
    });
    expect(report.releases).toEqual({ approved: 1, automatic: 0, fromChat: 1 });
    expect(report.rollbacks).toEqual({ byPerson: 0, byLoop: 1 });
    expect(report.minutes).toBe(42.5);
    expect(report.tokens).toBe(3500);
  });
});
