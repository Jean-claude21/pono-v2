import { randomUUID } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runCycle } from '../src/features/operations/index.js';
import {
  hoursLong,
  localParts,
  nowStretch,
  openAt,
  pausedOn,
  type WindowSpec,
} from '../src/features/windows/domain.js';
import { withOrganization } from '../src/platform/db.js';
import { call, signIn, testApp, type TestApp } from './support/app.js';

let t: TestApp;
beforeAll(() => {
  t = testApp();
});
afterAll(async () => t.pool.end());

async function agent(token: string): Promise<Client> {
  const client = new Client({ name: 'test-agent', version: '1.0.0' });
  const transport = new StreamableHTTPClientTransport(new URL('http://pono.test/mcp'), {
    requestInit: { headers: { authorization: `Bearer ${token}` } },
    fetch: (url, init) =>
      Promise.resolve(
        t.app.request(String(url).replace('http://pono.test', ''), init as RequestInit),
      ),
  });
  await client.connect(transport);
  return client;
}
const tool = async (client: Client, name: string, args: Record<string, unknown> = {}) => {
  const r = (await client.callTool({ name, arguments: args })) as {
    content: { type: string; text: string }[];
    isError?: boolean;
  };
  const text = r.content.find((c) => c.type === 'text')!.text;
  return { body: JSON.parse(text.startsWith('{') ? text : '{}'), isError: r.isError };
};

async function workshop() {
  const login = `w${randomUUID().slice(0, 8)}`;
  const cookie = await signIn(t, login);
  await call(t, cookie, '/v1/connections', {
    method: 'POST',
    body: { provider: 'code', fields: { token: 'good' } },
  });
  const projects: { id: string; repo: string }[] = [];
  for (let i = 0; i < 2; i++) {
    const name = `win-${randomUUID().slice(0, 6)}`;
    t.world.repositories.push({
      fullName: `jc/${name}`,
      name,
      defaultBranch: 'main',
      url: '',
      private: true,
      pushedAt: null,
    });
    const project = await (
      await call(t, cookie, '/v1/projects', { method: 'POST', body: { repository: `jc/${name}` } })
    ).json();
    projects.push({ id: (project.project ?? project).id as string, repo: `jc/${name}` });
  }
  const key = await (
    await call(t, cookie, '/v1/agents', { method: 'POST', body: { name: 'Claude', scope: 'act' } })
  ).json();
  const org = (await (await call(t, cookie, '/v1/me')).json()).organization.id as string;
  await call(t, cookie, '/v1/summary', { method: 'PUT', body: { timezone: 'UTC' } });
  return { login, cookie, projects, token: key.token as string, org };
}

const at = (iso: string) => new Date(iso);
const night: WindowSpec = {
  kind: 'night',
  days: [0, 1, 2, 3, 4, 5, 6],
  startHour: 23,
  endHour: 7,
  startsAt: null,
  endsAt: null,
};

describe('windows, the pure part (071)', () => {
  it('opens a night window across midnight, in the person’s time zone', () => {
    expect(hoursLong(23, 7)).toBe(8);
    expect(hoursLong(9, 9)).toBe(24);
    // Thursday 2026-12-10, 23:00 in Paris is 22:00 UTC.
    expect(openAt(night, at('2026-12-10T21:59:00Z'), 'Europe/Paris').open).toBe(false);
    expect(openAt(night, at('2026-12-10T22:00:00Z'), 'Europe/Paris')).toEqual({
      open: true,
      startedOn: '2026-12-10',
    });
    // 3 h on Friday still belongs to Thursday's night.
    expect(openAt(night, at('2026-12-11T02:00:00Z'), 'Europe/Paris')).toEqual({
      open: true,
      startedOn: '2026-12-10',
    });
    expect(openAt(night, at('2026-12-11T06:00:00Z'), 'Europe/Paris').open).toBe(false);
  });

  it('keeps to its days, its one-off bounds and the pauses', () => {
    const weekend = { ...night, kind: 'weekend' as const, days: [6, 0], startHour: 9, endHour: 19 };
    expect(openAt(weekend, at('2026-12-12T10:00:00Z'), 'UTC').open).toBe(true); // Saturday
    expect(openAt(weekend, at('2026-12-14T10:00:00Z'), 'UTC').open).toBe(false); // Monday
    const stretch = nowStretch(at('2026-12-10T14:20:00Z'));
    expect(stretch.endsAt.toISOString()).toBe('2026-12-10T17:00:00.000Z');
    const now = { ...night, kind: 'now' as const, ...stretch };
    expect(openAt(now, at('2026-12-10T16:59:00Z'), 'UTC').open).toBe(true);
    expect(openAt(now, at('2026-12-10T17:00:00Z'), 'UTC').open).toBe(false);
    const pauses = [{ projectId: null, startsOn: '2026-12-10', endsOn: '2026-12-10' }];
    expect(pausedOn(pauses, '2026-12-10')).toBe(true);
    expect(pausedOn(pauses, '2026-12-11')).toBe(false);
    expect(pausedOn([{ ...pauses[0]!, projectId: 'a' }], '2026-12-10', 'b')).toBe(false);
    expect(localParts(at('2026-12-10T23:30:00Z'), 'Not/AZone')).toMatchObject({ hour: 23 });
  });
});

describe('windows in the routine (071)', () => {
  it('hands out tasks only inside an open window, within its limits, never on a paused day', async () => {
    const w = await workshop();
    const client = await agent(w.token);
    for (const p of w.projects)
      await tool(client, 'add_task', { projectId: p.id, title: `Tâche ${p.repo}` });
    const before = t.now.value;
    try {
      // No window yet: the routine of D-066, any time.
      t.now.value = at('2026-12-10T15:00:00Z');
      const set = (await tool(client, 'set_window', { preset: 'night', maxTasks: 1, reach: 'pr' }))
        .body;
      expect(set.windows).toEqual([
        expect.objectContaining({ kind: 'night', startHour: 23, endHour: 7, open: false }),
      ]);
      const closed = (await tool(client, 'next_task')).body;
      expect(closed.task).toBeNull();
      expect(closed.next).toContain('No work window is open');

      // 23 h: the window is open; one task, and the agent is told to stop at the pull request.
      t.now.value = at('2026-12-10T23:00:00Z');
      const first = (await tool(client, 'next_task')).body;
      expect(first.task).not.toBeNull();
      expect(first.window).toMatchObject({ name: 'Nuit', reach: 'pr' });
      expect(first.window.endsAt).toBe('2026-12-11T07:00:00.000Z');
      expect(first.next).toContain('pull request');
      // One task allowed in this window: the second project waits.
      const full = (await tool(client, 'next_task')).body;
      expect(full.task).toBeNull();
      expect(full.next).toContain('number of tasks');

      // « Pono, pause jeudi »: the next Thursday's night does not open.
      expect(
        (await tool(client, 'pause', { startsOn: '2026-12-17', note: 'jeudi' })).body.pause,
      ).toMatchObject({ startsOn: '2026-12-17', endsOn: '2026-12-17' });
      t.now.value = at('2026-12-17T23:00:00Z');
      await withOrganization(t.pool, w.org, (c) =>
        c.query('UPDATE task_runs SET claimed_at = NULL'),
      );
      expect((await tool(client, 'next_task')).body.next).toContain('paused');
      expect((await tool(client, 'pause', { startsOn: 'jeudi' })).isError).toBe(true);
    } finally {
      t.now.value = before;
    }
  });

  it('opens and closes on the hourly cycle, on the hour, and reports « Pendant ton absence »', async () => {
    const w = await workshop();
    const sent: { to: string[]; subject: string; text: string }[] = [];
    const deps = {
      ...t.deps,
      publicUrl: 'http://console.test',
      notifier: { id: 'mail', send: async (m: (typeof sent)[number]) => void sent.push(m) },
    };
    const before = t.now.value;
    try {
      t.now.value = at('2026-12-10T12:00:00Z');
      // A session lasts 30 days on the app's clock: open one at the test's moment.
      w.cookie = await signIn(t, w.login);
      const added = await call(t, w.cookie, '/v1/windows', {
        method: 'POST',
        body: { preset: 'custom', name: 'Soirée', days: [4], startHour: 20, endHour: 22 },
      });
      expect(added.status).toBe(201);
      const { id } = await added.json();
      const cycle = async (iso: string) => {
        t.now.value = at(iso);
        await runCycle(deps, [w.org]);
        const { windows } = await (await call(t, w.cookie, '/v1/windows')).json();
        return windows.find((x: { id: string }) => x.id === id);
      };
      expect(await cycle('2026-12-10T19:00:00Z')).toMatchObject({ open: false, openedAt: null });
      expect(await cycle('2026-12-10T20:00:00Z')).toMatchObject({
        open: true,
        openedAt: '2026-12-10T20:00:00.000Z',
      });
      // Something done while the window is open.
      await withOrganization(t.pool, w.org, (c) =>
        c.query(
          `INSERT INTO task_runs (organization_id, project_id, number, title, attempts, last_outcome, last_note, last_attempt_at, state)
           VALUES ($1, $2, 5, 'Pied de page', 1, 'done', 'Horaires ajoutés.', '2026-12-10T20:40:00Z', 'to_decide')`,
          [w.org, w.projects[0]!.id],
        ),
      );
      expect(await cycle('2026-12-10T21:00:00Z')).toMatchObject({ open: true });
      expect(sent).toHaveLength(0);
      expect(await cycle('2026-12-10T22:00:00Z')).toMatchObject({ open: false, openedAt: null });
      expect(sent).toHaveLength(1);
      expect(sent[0]!.subject).toContain('pendant ton absence');
      expect(sent[0]!.text).toContain('Fait pendant ton absence');
      expect(sent[0]!.text).toContain('Pied de page : Horaires ajoutés.');
      const journal = await (await call(t, w.cookie, '/v1/journal?limit=20')).json();
      const actions = journal.lines.map((e: { action: string }) => e.action);
      expect(actions).toEqual(expect.arrayContaining(['window.opened', 'window.closed']));

      // Turned off: it never opens again.
      await call(t, w.cookie, `/v1/windows/${id}`, { method: 'PATCH', body: { enabled: false } });
      expect(await cycle('2026-12-17T20:00:00Z')).toMatchObject({ open: false, enabled: false });
      expect((await call(t, w.cookie, `/v1/windows/${id}`, { method: 'DELETE' })).status).toBe(204);
    } finally {
      t.now.value = before;
    }
  });

  it('opens « now » at once and keeps another account out', async () => {
    const a = await workshop();
    const b = await workshop();
    const now = await call(t, a.cookie, '/v1/windows', { method: 'POST', body: { preset: 'now' } });
    const win = await now.json();
    expect(win).toMatchObject({ kind: 'now', open: true });
    expect(win.openedAt).not.toBeNull();
    expect(
      (await call(t, b.cookie, `/v1/windows/${win.id}`, { method: 'PATCH', body: { maxTasks: 9 } }))
        .status,
    ).toBe(404);
    expect((await (await call(t, b.cookie, '/v1/windows')).json()).windows).toEqual([]);
  });
});
