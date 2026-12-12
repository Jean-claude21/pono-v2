import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createGoal, progressOf, readGoals } from '../src/features/goals/index.js';
import { raiseSignal, resolveSignal } from '../src/features/signals/index.js';
import { systemActor } from '../src/platform/context.js';
import { withOrganization } from '../src/platform/db.js';
import { call, signIn, testApp, type TestApp } from './support/app.js';

/** Numeric goals (126, D-131): a figure to reach by a date, read every day, with its progress. */

let t: TestApp;
beforeAll(() => {
  t = testApp();
});
afterAll(async () => t.pool.end());

async function workshop() {
  const cookie = await signIn(t, `o${randomUUID().slice(0, 8)}`);
  await call(t, cookie, '/v1/connections', {
    method: 'POST',
    body: { provider: 'code', fields: { token: 'good' } },
  });
  const name = `goal-${randomUUID().slice(0, 6)}`;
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
  const me = await (await call(t, cookie, '/v1/me')).json();
  return { cookie, id: id as string, name, org: me.organization.id as string };
}
type W = Awaited<ReturnType<typeof workshop>>;

const flaw = (p: W, n: number) =>
  withOrganization(t.pool, p.org, (client) =>
    raiseSignal(client, {
      organizationId: p.org,
      projectId: p.id,
      source: 'test',
      kind: 'dependency',
      fingerprint: `dep:${p.id}:${n}`,
      title: `${p.name}: flaw ${n}`,
      level: 'bad',
    }),
  );
const fix = (p: W, n: number) =>
  withOrganization(t.pool, p.org, (c) => resolveSignal(c, `dep:${p.id}:${n}`));
const later = (days: number) => {
  t.now.value = new Date(t.now.value.getTime() + days * 86_400_000);
};
const goals = async (p: W) =>
  (await (await call(t, p.cookie, `/v1/projects/${p.id}/goals`)).json()).goals as {
    id: string;
    start: number | null;
    current: number | null;
    progress: number | null;
    status: string;
  }[];

describe('numeric goals (126)', () => {
  it('starts where the measure is, shows the way done, and records the day it is reached', async () => {
    const p = await workshop();
    for (const n of [1, 2, 3]) await flaw(p, n);
    const due = new Date(t.now.value.getTime() + 30 * 86_400_000).toISOString().slice(0, 10);
    const made = await call(t, p.cookie, `/v1/projects/${p.id}/goals`, {
      method: 'POST',
      body: { measure: 'dependencies.flaws', direction: 'at_most', target: 0, dueOn: due },
    });
    expect(made.status).toBe(201);
    expect(await made.json()).toMatchObject({
      start: 3,
      current: 3,
      progress: 0,
      status: 'on_track',
    });
    // Two flaws fixed: the next day's reading shows two thirds of the way.
    await fix(p, 1);
    await fix(p, 2);
    later(1);
    expect(await readGoals(t.deps as never, p.org)).toBe(1);
    // Read once a day: not again within the hour.
    expect(await readGoals(t.deps as never, p.org)).toBe(0);
    const [g] = await goals(p);
    expect(g).toMatchObject({ start: 3, current: 1 });
    expect(g!.progress).toBeCloseTo(2 / 3, 5);
    // The last one fixed: reached, journaled once, and no longer read.
    await fix(p, 3);
    later(1);
    await readGoals(t.deps as never, p.org);
    expect((await goals(p))[0]).toMatchObject({ status: 'reached', progress: 1 });
    later(1);
    expect(await readGoals(t.deps as never, p.org)).toBe(0);
    const journal = JSON.stringify(await (await call(t, p.cookie, '/v1/journal')).json());
    expect(journal).toContain('goal.reached');
    // The project's path says it, for the chat.
    const path = await (await call(t, p.cookie, `/v1/projects/${p.id}/path`)).json();
    expect(path.goals).toEqual([
      expect.objectContaining({ measure: 'dependencies.flaws', target: 0, status: 'reached' }),
    ]);
  });

  it('refuses a past date, a measure Pono cannot read, and a goal set from a chat', async () => {
    const p = await workshop();
    const today = t.now.value.toISOString().slice(0, 10);
    const past = await call(t, p.cookie, `/v1/projects/${p.id}/goals`, {
      method: 'POST',
      body: { measure: 'dependencies.flaws', direction: 'at_most', target: 0, dueOn: today },
    });
    expect((await past.json()).error.code).toBe('goals.due_past');
    const unread = await call(t, p.cookie, `/v1/projects/${p.id}/goals`, {
      method: 'POST',
      body: { measure: 'sales.count', direction: 'at_least', target: 10, dueOn: '2027-06-01' },
    });
    expect(unread.status).toBe(409);
    await expect(
      createGoal(t.deps as never, systemActor(p.org), p.id, {
        measure: 'dependencies.flaws',
        direction: 'at_most',
        target: 0,
        dueOn: '2027-06-01',
      }),
    ).rejects.toMatchObject({ code: 'goals.person_only' });
  });

  it('is removed by the person, and says when it falls behind the days', async () => {
    const p = await workshop();
    for (const n of [1, 2]) await flaw(p, n);
    const due = new Date(t.now.value.getTime() + 10 * 86_400_000).toISOString().slice(0, 10);
    await call(t, p.cookie, `/v1/projects/${p.id}/goals`, {
      method: 'POST',
      body: { measure: 'dependencies.flaws', direction: 'at_most', target: 0, dueOn: due },
    });
    // Six days of ten gone, nothing fixed: behind.
    later(6);
    await readGoals(t.deps as never, p.org);
    const [g] = await goals(p);
    expect(g!.status).toBe('behind');
    expect((await call(t, p.cookie, `/v1/goals/${g!.id}`, { method: 'DELETE' })).status).toBe(204);
    expect(await goals(p)).toEqual([]);
  });

  it('measures the way done in both directions', () => {
    expect(progressOf('at_least', 40, 70, 90)).toBeCloseTo(0.6, 5);
    expect(progressOf('at_least', 40, 95, 90)).toBe(1);
    expect(progressOf('at_most', 10, 4, 0)).toBeCloseTo(0.6, 5);
    expect(progressOf('at_least', 40, 30, 90)).toBe(0);
    expect(progressOf('at_least', null, 30, 90)).toBeNull();
  });
});
