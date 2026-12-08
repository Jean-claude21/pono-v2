import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withOrganization } from '../src/platform/db.js';
import { call, signIn, testApp, type TestApp } from './support/app.js';

// 066: the desk in one call, and « À décider » with what each person has seen.

let t: TestApp;
beforeAll(() => {
  t = testApp();
});
afterAll(async () => t.pool.end());

async function handBack(cookie: string): Promise<string> {
  const me = await (await call(t, cookie, '/v1/me')).json();
  const org = me.organization.id as string;
  return withOrganization(t.pool, org, async (client) => {
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO projects (organization_id, name, repository, default_branch, hosting_status, database_status, link_status, state, state_reason)
       VALUES ($1, 'site-desk', $2, 'main', 'missing', 'missing', 'missing', 'idle', 'no_recent_activity') RETURNING id`,
      [org, `jc/desk-${randomUUID().slice(0, 6)}`],
    );
    await client.query(
      `INSERT INTO task_runs (organization_id, project_id, number, title, attempts, last_outcome, last_note, last_attempt_at, handed_back)
       VALUES ($1, $2, 7, 'Page Tarifs', 3, 'blocked', 'La clé Stripe manque.', now(), true)`,
      [org, rows[0]!.id],
    );
    return rows[0]!.id;
  });
}

describe('desk and decisions (066)', () => {
  it('lists a handed-back task as a decision, unseen until the person opens it', async () => {
    const cookie = await signIn(t, `t${randomUUID().slice(0, 8)}`);
    const projectId = await handBack(cookie);
    const { decisions } = await (await call(t, cookie, '/v1/decisions')).json();
    const task = decisions.find((d: { kind: string }) => d.kind === 'task_handed_back');
    expect(task).toMatchObject({
      id: `task_handed_back:${projectId}:7`,
      projectName: 'site-desk',
      seen: false,
      detail: { number: 7, title: 'Page Tarifs', note: 'La clé Stripe manque.' },
      href: `/decide?tache=${projectId}-7`,
    });

    const seen = await call(t, cookie, '/v1/decisions/seen', {
      method: 'POST',
      body: { ids: [task.id] },
    });
    expect(seen.status).toBe(204);
    const after = (await (await call(t, cookie, '/v1/decisions')).json()).decisions;
    expect(after.find((d: { id: string }) => d.id === task.id).seen).toBe(true);
    expect(
      (await call(t, cookie, '/v1/decisions/seen', { method: 'POST', body: { ids: [] } })).status,
    ).toBe(400);
  });

  it('gives the desk in one call, in the same order as the chat', async () => {
    const cookie = await signIn(t, `t${randomUUID().slice(0, 8)}`);
    await handBack(cookie);
    const desk = await (await call(t, cookie, '/v1/desk')).json();
    const todo = await (await call(t, cookie, '/v1/todo')).json();
    expect(desk.decisions.map((d: { id: string }) => d.id)).toEqual(
      todo.items.map((i: { id: string }) => i.id),
    );
    expect(desk.projects.map((p: { name: string }) => p.name)).toContain('site-desk');
    expect(desk.away).toHaveProperty('handedBack');
    expect(desk.away.handedBack[0]).toMatchObject({ number: 7, project: 'site-desk' });
    // 096, D-101: amounts live in Administration only, never on the desk.
    expect(desk).not.toHaveProperty('monthMicros');
    expect(Array.isArray(desk.activity)).toBe(true);
  });

  it('keeps one organisation’s decisions away from another', async () => {
    const mine = await signIn(t, `t${randomUUID().slice(0, 8)}`);
    const other = await signIn(t, `t${randomUUID().slice(0, 8)}`);
    await handBack(mine);
    const theirs = (await (await call(t, other, '/v1/decisions')).json()).decisions;
    expect(theirs.some((d: { kind: string }) => d.kind === 'task_handed_back')).toBe(false);
  });
});
