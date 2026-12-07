import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  EMPTY_PLAN,
  comparePlanned,
  makesCycle,
  planLine,
  waitsFor,
  type TaskPlan,
} from '../src/features/tasks/plan.js';
import { systemActor } from '../src/platform/context.js';
import { nextTask } from '../src/features/tasks/index.js';
import { call, signIn, testApp, type TestApp } from './support/app.js';

/** Planning a task (075, D-081). */

let t: TestApp;
beforeAll(() => {
  t = testApp();
});
afterAll(async () => t.pool.end());

const issue = (number: number, title: string, due: string | null = null) => ({
  number,
  title,
  body: '',
  url: `https://code.test/i/${number}`,
  labels: ['pono'],
  due: due ? new Date(due) : null,
  createdAt: new Date(2026, 0, number),
});
const plan = (p: Partial<TaskPlan>): TaskPlan => ({ ...EMPTY_PLAN, ...p });

async function workshop() {
  const cookie = await signIn(t, `p${randomUUID().slice(0, 8)}`);
  await call(t, cookie, '/v1/connections', {
    method: 'POST',
    body: { provider: 'code', fields: { token: 'good' } },
  });
  const name = `plan-${randomUUID().slice(0, 6)}`;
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
  await call(t, cookie, '/v1/summary', { method: 'PUT', body: { timezone: 'Europe/Paris' } });
  const org = (await (await call(t, cookie, '/v1/me')).json()).organization.id as string;
  return { cookie, id: id as string, repo, org };
}

const put = (p: { cookie: string; id: string }, number: number, body: unknown) =>
  call(t, p.cookie, `/v1/projects/${p.id}/tasks/${number}/plan`, { method: 'PUT', body });
/** The routine's next task, on this project only; the task goes back to ready after. */
const next = async (p: { id: string; org: string }) => {
  const out = await nextTask(t.deps as never, systemActor(p.org), { only: [p.id] });
  if (out.task)
    await t.pool.query(
      "UPDATE task_runs SET state = 'ready', claimed_at = NULL WHERE project_id = $1 AND number = $2",
      [p.id, out.task.number],
    );
  return out;
};

describe('the pure part (075)', () => {
  it('waits for a date, a span, a dependency, a window', () => {
    const base = { today: '2026-12-10', open: new Set([1, 2]), states: new Map(), windowId: null };
    expect(waitsFor(plan({ notBefore: '2026-12-11' }), base)).toBe('not_before');
    expect(waitsFor(plan({ notBefore: '2026-12-10' }), base)).toBeNull();
    expect(waitsFor(plan({ periodStart: '2026-12-14' }), base)).toBe('period');
    expect(waitsFor(plan({ after: [2] }), base)).toBe('after');
    // Closed, or accepted: finished.
    expect(waitsFor(plan({ after: [3] }), base)).toBeNull();
    expect(
      waitsFor(plan({ after: [2] }), { ...base, states: new Map([[2, 'accepted' as const]]) }),
    ).toBeNull();
    expect(waitsFor(plan({ windowId: 'w1' }), base)).toBe('window');
    expect(waitsFor(plan({ windowId: 'w1' }), { ...base, windowId: 'w1' })).toBeNull();
  });

  it('orders: the span running, the due date, the milestone, the person’s order, the oldest', () => {
    const today = '2026-12-10';
    const a = { issue: issue(1, 'a'), plan: plan({}) };
    const b = { issue: issue(2, 'b'), plan: plan({ due: '2026-12-20' }) };
    const c = { issue: issue(3, 'c', '2026-12-15T00:00:00Z'), plan: plan({}) };
    const d = {
      issue: issue(4, 'd'),
      plan: plan({ periodStart: '2026-12-08', periodEnd: '2026-12-12' }),
    };
    const e = { issue: issue(5, 'e'), plan: plan({ position: 1 }) };
    const order = [a, b, c, d, e]
      .sort((x, y) => comparePlanned(x, y, today))
      .map((x) => x.issue.number);
    expect(order).toEqual([4, 3, 2, 5, 1]);
  });

  it('finds a loop, and writes the plan in one line', () => {
    const plans = new Map([
      [2, plan({ after: [3] })],
      [3, plan({ after: [1] })],
    ]);
    expect(makesCycle(1, [2], plans)).toBe(true);
    expect(makesCycle(4, [2], plans)).toBe(false);
    expect(planLine(plan({ notBefore: '2026-12-14', due: '2026-12-18', after: [12] }), null)).toBe(
      'Pono · planning : pas avant le 14/12/2026 · pour le 18/12/2026 · après #12.',
    );
  });
});

describe('the routine follows the plan (075)', () => {
  it('« not before tomorrow » is never given tonight, then given tomorrow', async () => {
    const p = await workshop();
    t.world.issues.set(p.repo, [issue(1, 'Export PDF'), issue(2, 'Titre')]);
    // 22:00 in Paris on 10 December.
    t.now.value = new Date('2026-12-10T21:00:00Z');
    const set = await put(p, 1, { notBefore: '2026-12-11' });
    expect(set.status).toBe(200);
    expect((await set.json()).line).toBe('Pono · planning : pas avant le 11/12/2026.');
    // Written on the issue.
    expect(t.world.comments.some((c) => c.body.includes('pas avant le 11/12/2026'))).toBe(true);
    const tasks = (await (await call(t, p.cookie, `/v1/projects/${p.id}/tasks`)).json()).tasks;
    expect(tasks.find((x: { number: number }) => x.number === 1)).toMatchObject({
      waiting: 'not_before',
      plan: { notBefore: '2026-12-11' },
    });
    const tonight = await next(p);
    expect(tonight.task?.number).toBe(2);
    // Midnight passed in Paris (23:00 UTC): the day has come.
    t.world.issues.set(p.repo, [issue(1, 'Export PDF')]);
    t.now.value = new Date('2026-12-11T09:00:00Z');
    expect((await next(p)).task?.number).toBe(1);
  });

  it('a dependency holds a task until the other one is finished', async () => {
    const p = await workshop();
    t.world.issues.set(p.repo, [issue(1, 'Paiement'), issue(2, 'Reçu par mail')]);
    t.now.value = new Date('2026-12-12T09:00:00Z');
    // The receipt first in the person's order, but after the payment.
    await put(p, 2, { after: [1], position: 1 });
    expect((await put(p, 1, { after: [2] })).status).toBe(400);
    expect((await next(p)).task?.number).toBe(1);
  });

  it('due soon without being done: a decision, and the plan can be cleared', async () => {
    const p = await workshop();
    t.world.issues.set(p.repo, [issue(7, 'Page Tarifs')]);
    t.now.value = new Date('2026-12-13T09:00:00Z');
    await put(p, 7, { due: '2026-12-14' });
    let todo = await (await call(t, p.cookie, '/v1/todo')).json();
    expect(todo.items).toContainEqual(
      expect.objectContaining({
        kind: 'task_due_soon',
        detail: expect.objectContaining({ number: 7 }),
      }),
    );
    const cleared = await put(p, 7, { due: null });
    expect((await cleared.json()).plan).toEqual(EMPTY_PLAN);
    todo = await (await call(t, p.cookie, '/v1/todo')).json();
    expect(todo.items.map((i: { kind: string }) => i.kind)).not.toContain('task_due_soon');
    expect((await put(p, 99, { due: '2026-12-20' })).status).toBe(404);
    expect((await put(p, 7, { periodStart: '2026-12-20', periodEnd: '2026-12-18' })).status).toBe(
      400,
    );
  });
});
