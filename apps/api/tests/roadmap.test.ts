import { randomUUID } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { validatePlan } from '../src/features/plan-build/index.js';
import { readRoadmap, roadmapCalendar } from '../src/features/roadmap/index.js';
import type { TaskView } from '../src/features/tasks/index.js';
import { systemActor } from '../src/platform/context.js';
import { call, signIn, testApp, type TestApp } from './support/app.js';

/** A project's roadmap (134, D-139): the plan read four ways, and a calendar to subscribe to. */

const PHASES = [
  {
    id: 'base',
    title: 'La base',
    milestone: '2027-01-08',
    outcome: 'Le comptoir tourne',
    exit: ['Un dépôt en une minute'],
    tasks: [
      { id: 'a', title: 'Saisir un dépôt', due: '2027-01-05' },
      { id: 'b', title: 'Imprimer le ticket', after: ['a'] },
      { id: 'c', title: 'Choisir le tarif' },
    ],
  },
  {
    id: 'money',
    title: 'L’argent',
    milestone: '2027-02-01',
    tasks: [{ id: 'd', title: 'Encaisser' }],
  },
];

const open = (rows: [number, TaskView['state']][]) =>
  rows.map(([number, state]) => ({
    number,
    state,
    plan: null,
    due: null,
  })) as unknown as TaskView[];

describe('the roadmap read from the plan (pure)', () => {
  it('places each task on the board and says « phase n of m »', () => {
    const road = readRoadmap(
      { goal: 'Sans papier', current: 'base', phases: PHASES as never },
      { a: 11, b: 12, c: 13 },
      open([
        [12, 'running'],
        [13, 'to_decide'],
      ]),
      'plan',
    );
    expect(road.position).toEqual({ n: 1, of: 2 });
    expect(road.phases[0]!.tasks.map((t) => t.column)).toEqual(['done', 'running', 'decide']);
    expect(road.phases[0]!.state).toBe('running');
    expect(road.phases[1]!.state).toBe('planned');
    // A phase not started yet has no column: its tasks are not issues yet.
    expect(road.phases[1]!.tasks[0]!.column).toBeNull();
    expect(road.waiting).toEqual({ number: 13, title: 'Choisir le tarif' });
    expect(road.phases[0]!.tasks[1]!.after).toEqual(['a']);
    expect(road.next).toBeNull();
  });

  it('names the next phase once every task of the current one is closed', () => {
    const road = readRoadmap(
      { current: 'base', phases: PHASES as never },
      { a: 11, b: 12, c: 13 },
      [],
      'plan',
    );
    expect(road.phases[0]!.state).toBe('done');
    expect(road.next).toBe('money');
    expect(road.waiting).toBeNull();
  });

  it('says « none » without a plan', () => {
    expect(readRoadmap(null, {}, [], 'file').source).toBe('none');
  });

  it('writes milestones and open due dates as all-day events', () => {
    const road = readRoadmap(
      { current: 'base', phases: PHASES as never },
      { a: 11 },
      open([[11, 'ready']]),
      'plan',
    );
    const ics = roadmapCalendar('pressing', road, 'https://pono.test/projects/x#roadmap');
    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
    expect(ics).toContain('DTSTART;VALUE=DATE:20270108');
    expect(ics).toContain('DTEND;VALUE=DATE:20270109');
    expect(ics).toContain('SUMMARY:pressing · La base');
    expect(ics).toContain('SUMMARY:pressing · #11 Saisir un dépôt');
    expect(ics).toContain('DTSTART;VALUE=DATE:20270201');
    expect(ics.match(/BEGIN:VEVENT/gu)).toHaveLength(3);
    // A closed task leaves the calendar.
    const done = readRoadmap({ current: 'base', phases: PHASES as never }, { a: 11 }, [], 'plan');
    expect(roadmapCalendar('pressing', done, 'u').match(/BEGIN:VEVENT/gu)).toHaveLength(2);
  });
});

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

async function tool(client: Client, name: string, args: Record<string, unknown> = {}) {
  const result = (await client.callTool({ name, arguments: args })) as {
    content: { text: string }[];
  };
  return JSON.parse(result.content[0]!.text);
}

describe('the roadmap of a project (134)', () => {
  it('reads the validated plan, then serves a private calendar the person can renew', async () => {
    const cookie = await signIn(t, `r${randomUUID().slice(0, 8)}`);
    await call(t, cookie, '/v1/connections', {
      method: 'POST',
      body: { provider: 'code', fields: { token: 'good' } },
    });
    const created = await (
      await call(t, cookie, '/v1/agents', {
        method: 'POST',
        body: { name: 'Claude', scope: 'act' },
      })
    ).json();
    const client = await agent(created.token as string);
    const name = `pressing-${randomUUID().slice(0, 6)}`;
    const project = await tool(client, 'launch_project', { template: 'blank', name });
    const id = project.projectId as string;
    const me = await (await call(t, cookie, '/v1/me')).json();

    // Before any plan agreed in the chat, the repository's starter file is read.
    const starter = await (await call(t, cookie, `/v1/projects/${id}/roadmap`)).json();
    expect(starter.source).toBe('file');

    const proposed = await tool(client, 'add_task', {
      projectId: id,
      plan: { goal: 'Sans papier', phases: PHASES },
    });
    await validatePlan(t.deps as never, systemActor(me.organization.id), proposed.planId, {});
    const plan = t.world.opened.get(`jc/${name}`)!.files['.pono/plan.yaml']!;
    expect(plan).toContain('milestone: 2027-01-08');
    expect(plan).toContain('due: 2027-01-05');

    const road = await (await call(t, cookie, `/v1/projects/${id}/roadmap`)).json();
    expect(road.source).toBe('plan');
    expect(road.position).toEqual({ n: 1, of: 2 });
    expect(road.phases[0].milestone).toBe('2027-01-08');
    expect(road.phases[0].tasks.map((x: { column: string }) => x.column)).toEqual([
      'todo',
      'todo',
      'todo',
    ]);
    expect(road.phases[0].tasks[0].due).toBe('2027-01-05');

    const first = await (
      await call(t, cookie, `/v1/projects/${id}/calendar`, { method: 'POST' })
    ).json();
    const path = new URL(first.url as string).pathname;
    expect(path).toMatch(/^\/cal\/[A-Za-z0-9_-]+\.ics$/u);
    const feed = await t.app.request(path);
    expect(feed.status).toBe(200);
    expect(feed.headers.get('content-type')).toContain('text/calendar');
    const ics = await feed.text();
    expect(ics).toContain(`X-WR-CALNAME:${name}`);
    expect(ics).toContain('DTSTART;VALUE=DATE:20270108');

    // A new address turns the old one off.
    const second = await (
      await call(t, cookie, `/v1/projects/${id}/calendar`, { method: 'POST' })
    ).json();
    expect((await t.app.request(path)).status).toBe(404);
    expect((await t.app.request(new URL(second.url as string).pathname)).status).toBe(200);
    expect((await t.app.request('/cal/not-a-token.ics')).status).toBe(404);
  });

  it('does not let another person read or renew the roadmap', async () => {
    const owner = await signIn(t, `o${randomUUID().slice(0, 8)}`);
    await call(t, owner, '/v1/connections', {
      method: 'POST',
      body: { provider: 'code', fields: { token: 'good' } },
    });
    const created = await (
      await call(t, owner, '/v1/agents', { method: 'POST', body: { name: 'Claude', scope: 'act' } })
    ).json();
    const client = await agent(created.token as string);
    const project = await tool(client, 'launch_project', {
      template: 'blank',
      name: `x-${randomUUID().slice(0, 6)}`,
    });
    const other = await signIn(t, `s${randomUUID().slice(0, 8)}`);
    const renew = await call(t, other, `/v1/projects/${project.projectId}/calendar`, {
      method: 'POST',
    });
    expect(renew.status).toBe(404);
  });
});
