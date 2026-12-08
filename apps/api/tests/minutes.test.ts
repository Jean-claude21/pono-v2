import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchCycle, type JobsDeps } from '../src/features/jobs/index.js';
import { levelOf, readTokens, splitByDay } from '../src/features/minutes/index.js';
import { runCycle } from '../src/features/operations/index.js';
import { withOrganization } from '../src/platform/db.js';
import { call, signIn, testApp, type TestApp } from './support/app.js';

/** Minutes, budget and tokens (074, D-080). */

let t: TestApp;
beforeAll(() => {
  t = testApp();
});
afterAll(async () => t.pool.end());

const at = (iso: string) => new Date(iso);

async function workshop() {
  const cookie = await signIn(t, `m${randomUUID().slice(0, 8)}`);
  await call(t, cookie, '/v1/connections', {
    method: 'POST',
    body: { provider: 'code', fields: { token: 'good' } },
  });
  const name = `min-${randomUUID().slice(0, 6)}`;
  const repo = `jc/${name}`;
  t.world.repositories.push({
    fullName: repo,
    name,
    defaultBranch: 'main',
    url: '',
    private: true,
    pushedAt: null,
  });
  t.world.files.set(repo, { 'pono.yaml': `version: 1\nname: ${name}\n` });
  const { id } = await (
    await call(t, cookie, '/v1/projects', { method: 'POST', body: { repository: repo } })
  ).json();
  const org = (await (await call(t, cookie, '/v1/me')).json()).organization.id as string;
  return { cookie, id: id as string, repo, org };
}

const minutes = async (cookie: string) => (await call(t, cookie, '/v1/minutes')).json();
const server = async (p: { cookie: string; id: string }) => {
  const res = await call(t, p.cookie, `/v1/projects/${p.id}/server`, {
    method: 'POST',
    body: { agent: 'claude-code' },
  });
  const body = await res.json();
  return {
    id: body.server.id as string,
    externalId: [...t.world.servers.keys()].at(-1)!,
  };
};

describe('the pure part (074)', () => {
  it('cuts a stretch at each UTC midnight', () => {
    expect(splitByDay(at('2026-12-07T23:30:00Z'), at('2026-12-08T00:45:00Z'))).toEqual([
      { day: '2026-12-07', minutes: 30 },
      { day: '2026-12-08', minutes: 45 },
    ]);
    expect(splitByDay(at('2026-12-07T10:00:00Z'), at('2026-12-07T10:00:00Z'))).toEqual([]);
  });

  it('warns at 80 % and stops at 100 %', () => {
    expect(levelOf(79, 100)).toBe('ok');
    expect(levelOf(80, 100)).toBe('warning');
    expect(levelOf(100, 100)).toBe('reached');
    expect(levelOf(5000, null)).toBe('ok');
  });

  it('reads the tokens Claude Code and Codex print at the end', () => {
    const result = JSON.stringify({
      type: 'result',
      result: 'Fini.',
      usage: {
        input_tokens: 1200,
        cache_creation_input_tokens: 300,
        cache_read_input_tokens: 8000,
        output_tokens: 2500,
      },
    });
    expect(readTokens(`${result}\n`)).toEqual({ input: 9500, output: 2500 });
    expect(readTokens('tokens used: 48,213\n')).toEqual({ input: 48213, output: 0 });
    expect(readTokens('{"type":"result","usa')).toEqual({ input: 0, output: 0 });
    expect(readTokens('')).toEqual({ input: 0, output: 0 });
  });
});

describe('counting the minutes (074)', () => {
  it('counts awake minutes at each reading, and at most the idle time once it fell asleep alone', async () => {
    const p = await workshop();
    t.now.value = at('2026-12-07T10:00:00Z');
    const s = await server(p);
    // Awake 30 minutes: the reading counts them, for the console that woke it.
    t.now.value = at('2026-12-07T10:30:00Z');
    await call(t, p.cookie, '/v1/servers');
    let view = await minutes(p.cookie);
    expect(view.minutes.used).toBe(30);
    expect(view.byOrigin).toEqual({ window: 0, chat: 0, console: 30 });
    // It falls asleep on its own; Pono sees it two hours later: 30 minutes of idle time at most.
    t.world.servers.get(s.externalId)!.status = 'sleeping';
    t.now.value = at('2026-12-07T12:30:00Z');
    await call(t, p.cookie, '/v1/servers');
    view = await minutes(p.cookie);
    expect(view.minutes.used).toBe(60);
    // Asleep, nothing more is counted.
    t.now.value = at('2026-12-07T15:00:00Z');
    await call(t, p.cookie, '/v1/servers');
    expect((await minutes(p.cookie)).minutes.used).toBe(60);
    // Woken by the person, put to sleep 12 minutes later by the person.
    await call(t, p.cookie, `/v1/servers/${s.id}/wake`, { method: 'POST' });
    t.now.value = at('2026-12-07T15:12:00Z');
    await call(t, p.cookie, `/v1/servers/${s.id}/sleep`, { method: 'POST' });
    view = await minutes(p.cookie);
    expect(view.minutes.used).toBe(72);
    expect(view.byDay).toEqual([{ day: '2026-12-07', minutes: 72 }]);
    expect(view.projects[0]).toMatchObject({ id: p.id, minutes: 72 });
  });

  it('a spent budget warns, then stops: no waking, sandboxes asleep, no task, a decision', async () => {
    const p = await workshop();
    t.now.value = at('2026-12-08T10:00:00Z');
    const s = await server(p);
    const set = await call(t, p.cookie, '/v1/budgets', { method: 'PUT', body: { minutes: 50 } });
    expect(set.status).toBe(200);
    t.now.value = at('2026-12-08T10:42:00Z');
    await call(t, p.cookie, '/v1/servers');
    let view = await minutes(p.cookie);
    expect(view.minutes).toMatchObject({
      used: 42,
      budget: 50,
      limit: 50,
      left: 8,
      level: 'warning',
    });
    let todo = await (await call(t, p.cookie, '/v1/todo')).json();
    expect(todo.items.map((i: { kind: string }) => i.kind)).toContain('minutes_warning');

    // The hourly cycle at 11:00: 60 minutes counted, the sandbox goes to sleep.
    t.now.value = at('2026-12-08T11:00:00Z');
    await runCycle(t.deps as never, [p.org]);
    view = await minutes(p.cookie);
    expect(view.minutes.level).toBe('reached');
    expect(view.stopped).toBe(true);
    expect(t.world.servers.get(s.externalId)!.status).toBe('sleeping');
    todo = await (await call(t, p.cookie, '/v1/todo')).json();
    const kinds = todo.items.map((i: { kind: string }) => i.kind);
    expect(kinds).toContain('minutes_reached');
    expect(kinds).not.toContain('minutes_warning');
    const wake = await call(t, p.cookie, `/v1/servers/${s.id}/wake`, { method: 'POST' });
    expect(wake.status).toBe(402);
    expect((await wake.json()).error.code).toBe('minutes.reached');

    // A window open, a task ready: Pono launches nothing.
    await call(t, p.cookie, '/v1/windows', { method: 'POST', body: { preset: 'now' } });
    expect((await launchCycle(t.deps as unknown as JobsDeps, p.org)).started).toBe(0);

    // The person raises the budget: the sandbox wakes again.
    await call(t, p.cookie, '/v1/budgets', { method: 'PUT', body: { minutes: 600 } });
    expect((await call(t, p.cookie, `/v1/servers/${s.id}/wake`, { method: 'POST' })).status).toBe(
      204,
    );
    expect((await minutes(p.cookie)).minutes.level).toBe('ok');
  });

  it('a project’s own budget stops that project only', async () => {
    const p = await workshop();
    t.now.value = at('2026-12-09T10:00:00Z');
    const s = await server(p);
    const res = await call(t, p.cookie, '/v1/budgets', {
      method: 'PUT',
      body: { projectId: p.id, minutes: 10 },
    });
    expect((await res.json()).projects[0]).toMatchObject({ id: p.id, budget: 10 });
    t.now.value = at('2026-12-09T10:20:00Z');
    await runCycle(t.deps as never, [p.org]);
    const view = await minutes(p.cookie);
    expect(view.stopped).toBe(false);
    expect(view.projects[0]).toMatchObject({ level: 'reached' });
    expect(t.world.servers.get(s.externalId)!.status).toBe('sleeping');
    const journal = await (await call(t, p.cookie, '/v1/journal')).json();
    expect(journal.lines.map((l: { action: string }) => l.action)).toContain('minutes.reached');
  });

  it('the chat and the console give the same figure', async () => {
    const p = await workshop();
    t.now.value = at('2026-12-10T08:00:00Z');
    await server(p);
    t.now.value = at('2026-12-10T08:25:00Z');
    await call(t, p.cookie, '/v1/servers');
    const desk = await (await call(t, p.cookie, '/v1/desk')).json();
    expect(desk.minutes.used).toBe(25);
    expect((await minutes(p.cookie)).minutes.used).toBe(25);
    // No other account sees these minutes.
    const other = await workshop();
    expect((await minutes(other.cookie)).minutes.used).toBe(0);
    await withOrganization(t.pool, other.org, async (c) => {
      expect((await c.query('SELECT count(*)::int AS n FROM usage_minutes')).rows[0].n).toBe(0);
    });
  });
});
