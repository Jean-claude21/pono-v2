import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { nextTask } from '../src/features/tasks/index.js';
import { TRACKER_BASE, setTaskSource } from '../src/features/tasks/source.js';
import { systemActor } from '../src/platform/context.js';
import { withOrganization } from '../src/platform/db.js';
import { call, signIn, testApp, type TestApp } from './support/app.js';

/** Another task source: a tracker (080, D-086). */

let t: TestApp;
beforeAll(() => {
  t = testApp();
});
afterAll(async () => t.pool.end());

async function workshop() {
  const cookie = await signIn(t, `s${randomUUID().slice(0, 8)}`);
  await call(t, cookie, '/v1/connections', {
    method: 'POST',
    body: { provider: 'code', fields: { token: 'good' } },
  });
  const name = `src-${randomUUID().slice(0, 6)}`;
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
  return {
    cookie,
    id: id as string,
    repo,
    org: me.organization.id as string,
    person: me.person.id as string,
  };
}

const add = (p: { cookie: string; id: string }, title: string) =>
  call(t, p.cookie, `/v1/projects/${p.id}/tasks`, {
    method: 'POST',
    body: { title, criteria: ['La page répond'] },
  });
const tasks = async (p: { cookie: string; id: string }) =>
  (await (await call(t, p.cookie, `/v1/projects/${p.id}/tasks`)).json()).tasks as {
    number: number;
    ref: string;
    title: string;
    body: string;
    plan: { notBefore: string | null };
  }[];
const move = (p: { cookie: string; id: string }, body: unknown) =>
  call(t, p.cookie, `/v1/projects/${p.id}/task-source`, { method: 'PUT', body });

describe('task source (080)', () => {
  it('moves the open tasks to the tracker, then reads and writes them there only', async () => {
    const p = await workshop();
    expect((await add(p, 'Réparer le formulaire')).status).toBe(201);
    expect((await add(p, 'Traduire la page')).status).toBe(201);
    await call(t, p.cookie, `/v1/projects/${p.id}/tasks/1/plan`, {
      method: 'PUT',
      body: { notBefore: '2026-11-01' },
    });
    expect((await tasks(p)).map((x) => x.ref)).toEqual(['#1', '#2']);

    let view = await (await call(t, p.cookie, `/v1/projects/${p.id}/task-source`)).json();
    expect(view).toMatchObject({
      source: 'code_host',
      team: null,
      trackers: [{ provider: 'tracker', connected: false, teams: null }],
    });
    const early = await move(p, { source: 'tracker', team: 'team-1', move: true });
    expect((await early.json()).error.code).toBe('tasks.source_missing');

    await call(t, p.cookie, '/v1/connections', {
      method: 'POST',
      body: { provider: 'tracker', fields: { token: 'good' } },
    });
    view = await (await call(t, p.cookie, `/v1/projects/${p.id}/task-source`)).json();
    expect(view.trackers[0].teams).toEqual([{ id: 'team-1', name: 'Produit', key: 'PRO' }]);
    expect((await move(p, { source: 'tracker', team: 'elsewhere', move: true })).status).toBe(400);

    const before = t.world.trackerIssues.get('team-1')?.length ?? 0;
    const moved = await move(p, { source: 'tracker', team: 'team-1', move: true });
    expect(await moved.json()).toEqual({ moved: 2, failed: 0 });
    // The code host's issues got a word and were closed; the tracker holds them, with a link back.
    expect(t.world.issues.get(p.repo) ?? []).toEqual([]);
    expect(
      t.world.comments.filter((c) => c.fullName === p.repo && c.body.includes('déplacée')),
    ).toHaveLength(2);
    const there = (t.world.trackerIssues.get('team-1') ?? []).slice(before);
    expect(there.map((i) => i.title)).toEqual(['Réparer le formulaire', 'Traduire la page']);
    expect(there[0]!.body).toContain(`Moved by Pono from https://code.test/${p.repo}/issues/1`);
    expect(there[0]!.body).toContain('La page répond');

    const now = await tasks(p);
    expect(now.map((x) => x.ref)).toEqual(there.map((i) => i.ref));
    expect(now[0]!.number).toBe(TRACKER_BASE + there[0]!.number);
    expect(now[0]!.plan.notBefore).toBe('2026-11-01');

    // A task added now goes to the tracker; the routine takes its task there.
    expect((await add(p, 'Ajouter le pied de page')).status).toBe(201);
    expect((t.world.trackerIssues.get('team-1') ?? []).at(-1)!.title).toBe(
      'Ajouter le pied de page',
    );
    const out = await nextTask(t.deps as never, systemActor(p.org), { only: [p.id] });
    expect(out.task?.ref).toMatch(/^PRO-/);
    expect(out.task!.number).toBeGreaterThan(TRACKER_BASE);

    const journal = JSON.stringify(
      await (await call(t, p.cookie, `/v1/journal?project=${p.id}`)).json(),
    );
    expect(journal).toContain('tasks.source_changed');
  });

  it('switches without moving, and back to the code host', async () => {
    const p = await workshop();
    await add(p, 'Rester sur le code');
    await call(t, p.cookie, '/v1/connections', {
      method: 'POST',
      body: { provider: 'tracker', fields: { token: 'good' } },
    });
    expect(
      await (await move(p, { source: 'tracker', team: 'team-1', move: false })).json(),
    ).toEqual({ moved: 0, failed: 0 });
    expect((t.world.issues.get(p.repo) ?? []).length).toBe(1);
    expect((await tasks(p)).some((x) => x.title === 'Rester sur le code')).toBe(false);
    expect(await (await move(p, { source: 'code_host', move: false })).json()).toEqual({
      moved: 0,
      failed: 0,
    });
    expect((await tasks(p)).map((x) => x.title)).toEqual(['Rester sur le code']);
  });

  it('is a person’s act, and refuses while a task is being worked', async () => {
    const p = await workshop();
    await add(p, 'En cours');
    await call(t, p.cookie, '/v1/connections', {
      method: 'POST',
      body: { provider: 'tracker', fields: { token: 'good' } },
    });
    await expect(
      setTaskSource(
        t.deps as never,
        { organizationId: p.org, personId: p.person, channel: 'mcp' } as never,
        p.id,
        { source: 'tracker', team: 'team-1', move: true },
      ),
    ).rejects.toMatchObject({ code: 'tasks.person_only' });
    await withOrganization(t.pool, p.org, (client) =>
      client.query("UPDATE task_runs SET state = 'running' WHERE project_id = $1", [p.id]),
    );
    const r = await move(p, { source: 'tracker', team: 'team-1', move: true });
    expect(r.status).toBe(409);
    expect((await r.json()).error.code).toBe('tasks.busy');
    const other = await signIn(t, `s${randomUUID().slice(0, 8)}`);
    expect((await call(t, other, `/v1/projects/${p.id}/task-source`)).status).toBe(404);
  });
});
