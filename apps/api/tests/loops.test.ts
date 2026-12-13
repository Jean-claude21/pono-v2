import { randomUUID } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loopCycle, loopThreshold, setLoop } from '../src/features/loops/index.js';
import { raiseSignal, type NewSignal } from '../src/features/signals/index.js';
import { withOrganization } from '../src/platform/db.js';
import { call, signIn, testApp, type TestApp } from './support/app.js';

/** The loop engine (081, D-087). */

let t: TestApp;
beforeAll(() => {
  t = testApp();
});
afterAll(async () => t.pool.end());

async function workshop() {
  const cookie = await signIn(t, `l${randomUUID().slice(0, 8)}`);
  await call(t, cookie, '/v1/connections', {
    method: 'POST',
    body: { provider: 'code', fields: { token: 'good' } },
  });
  const name = `loop-${randomUUID().slice(0, 6)}`;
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

type W = Awaited<ReturnType<typeof workshop>>;
const raise = (p: W, s: Partial<NewSignal> & Pick<NewSignal, 'kind' | 'fingerprint'>) =>
  withOrganization(t.pool, p.org, (client) =>
    raiseSignal(client, {
      organizationId: p.org,
      projectId: p.id,
      source: 'test',
      title: `${s.kind} on the project`,
      level: 'bad',
      ...s,
    }),
  );
const decisions = async (p: W) =>
  (
    (await (await call(t, p.cookie, '/v1/decisions')).json()).decisions as {
      kind: string;
      detail: Record<string, unknown>;
    }[]
  ).filter((d) => d.kind === 'loop_proposal');
const level = (p: W, loop: string, body: unknown) =>
  call(t, p.cookie, `/v1/loops/${loop}`, { method: 'PUT', body });

describe('loop engine (081)', () => {
  it('lists today’s signals as loops, observing by default: nothing changes', async () => {
    const p = await workshop();
    const loops = (await (await call(t, p.cookie, '/v1/loops')).json()).loops as {
      id: string;
      level: string;
      threshold: { value: number; unit: string } | null;
    }[];
    expect(loops.map((l) => l.id)).toEqual([
      'site_down',
      'deploy_failed',
      'dependency',
      'visits_drop',
      'error',
      'ci_failed',
      'post_release',
      'no_sales',
      'sales_drop',
      'sales_up',
      'visits_week',
      // 124: the quality loops, read through a declared tool.
      'site_slow',
      'accessibility_low',
    ]);
    // 138: a broken CI is a task in the next window by default; the others observe.
    expect(loops.find((l) => l.id === 'ci_failed')!.level).toBe('act_window');
    expect(loops.slice(0, 7).every((l) => l.id === 'ci_failed' || l.level === 'observe')).toBe(
      true,
    );
    // 120: the weekly business loops propose, as the weekly pass did before them.
    expect(loops.slice(7, 11).every((l) => l.level === 'propose')).toBe(true);
    // 124: the quality loops observe until the person raises them.
    expect(loops.slice(11).every((l) => l.level === 'observe')).toBe(true);
    expect(loops.find((l) => l.id === 'visits_drop')!.threshold).toMatchObject({
      value: 40,
      unit: 'percent',
    });
    await raise(p, { kind: 'uptime', fingerprint: `uptime:${p.id}` });
    expect(await decisions(p)).toEqual([]);
    expect(await loopCycle(t.deps as never, p.org)).toBe(0);
    expect(t.world.issues.get(p.repo) ?? []).toEqual([]);
    const signals = (await (await call(t, p.cookie, '/v1/signals?open=1')).json()).signals;
    expect(signals.some((s: { kind: string }) => s.kind === 'uptime')).toBe(true);
  });

  it('proposes past the threshold; the person makes a task or dismisses', async () => {
    const p = await workshop();
    expect((await level(p, 'error', { level: 'propose', threshold: 3 })).status).toBe(204);
    const fp = `err:${p.id}:1`;
    await raise(p, { kind: 'error', fingerprint: fp, title: 'TypeError in checkout' });
    await raise(p, { kind: 'error', fingerprint: fp, title: 'TypeError in checkout' });
    expect(await decisions(p)).toEqual([]);
    const third = await raise(p, {
      kind: 'error',
      fingerprint: fp,
      title: 'TypeError in checkout',
    });
    const [card] = await decisions(p);
    expect(card!.detail).toMatchObject({ loop: 'error', occurrences: 3, signal: third.id });

    const made = await call(t, p.cookie, `/v1/loops/signals/${third.id}/task`, { method: 'POST' });
    expect(made.status).toBe(201);
    const issue = (t.world.issues.get(p.repo) ?? []).at(-1)!;
    expect(issue.title).toBe('TypeError in checkout');
    expect(issue.body).toContain('A test covers it');
    expect(await decisions(p)).toEqual([]);

    const other = await raise(p, { kind: 'error', fingerprint: `err:${p.id}:2` });
    for (let i = 0; i < 2; i++) await raise(p, { kind: 'error', fingerprint: `err:${p.id}:2` });
    expect((await decisions(p)).map((d) => d.detail.signal)).toEqual([other.id]);
    expect(
      (await call(t, p.cookie, `/v1/loops/signals/${other.id}/dismiss`, { method: 'POST' })).status,
    ).toBe(204);
    expect(await decisions(p)).toEqual([]);
  });

  it('acts in a window: the hourly pass makes one ready task, once', async () => {
    const p = await workshop();
    await level(p, 'site_down', { level: 'act_window' });
    await raise(p, { kind: 'uptime', fingerprint: `uptime:${p.id}`, title: 'Site down' });
    expect(await loopCycle(t.deps as never, p.org)).toBe(1);
    expect(await loopCycle(t.deps as never, p.org)).toBe(0);
    const issues = t.world.issues.get(p.repo) ?? [];
    expect(issues.map((i) => i.title)).toEqual(['Site down']);
    const tasks = (await (await call(t, p.cookie, `/v1/projects/${p.id}/tasks`)).json()).tasks;
    expect(tasks[0]).toMatchObject({ title: 'Site down', state: 'ready', source: 'signal' });
    const journal = JSON.stringify(await (await call(t, p.cookie, '/v1/journal')).json());
    expect(journal).toContain('loop.acted');
    expect(journal).toContain('loop.set');
    // 088: the task it made and its line say which loop did it.
    const byLoop = (await (await call(t, p.cookie, '/v1/journal?from=loop')).json()).lines;
    expect(byLoop.map((l: { action: string }) => l.action)).toEqual(
      expect.arrayContaining(['loop.acted', 'task.added']),
    );
    expect(byLoop.every((l: { origin: string }) => l.origin === 'loop:site_down')).toBe(true);
  });

  it('refuses to act alone where nothing can be undone, and bounds the thresholds', async () => {
    const p = await workshop();
    const alone = await level(p, 'deploy_failed', { level: 'act_alone' });
    expect(alone.status).toBe(409);
    expect((await alone.json()).error.code).toBe('loops.not_reversible');
    expect((await level(p, 'visits_drop', { level: 'observe', threshold: 99 })).status).toBe(400);
    expect((await level(p, 'site_down', { level: 'observe', threshold: 5 })).status).toBe(400);
    expect((await level(p, 'nothing', { level: 'observe' })).status).toBe(404);
    await level(p, 'visits_drop', { level: 'observe', threshold: 25 });
    expect(await withOrganization(t.pool, p.org, (c) => loopThreshold(c, 'visits_drop'))).toBe(25);
    await expect(
      setLoop(
        t.deps as never,
        { organizationId: p.org, personId: p.person, channel: 'mcp' } as never,
        'error',
        { level: 'propose' },
      ),
    ).rejects.toMatchObject({ code: 'loops.person_only' });
  });
});

describe('the loops map (119)', () => {
  it('says which tool each loop reads, its last runs and its last 30 days', async () => {
    const p = await workshop();
    const first = await (await call(t, p.cookie, '/v1/loops')).json();
    expect(first.projects).toBe(1);
    expect(first.rhythm).toEqual({ floorMinutes: 60, webhooksFirst: true });
    const ci = first.loops.find((l: { id: string }) => l.id === 'ci_failed');
    // The code host is linked in the workshop; analytics is not.
    expect(ci.providers.length).toBe(1);
    expect(first.loops.find((l: { id: string }) => l.id === 'visits_drop').providers).toEqual([]);
    expect(ci.history).toEqual([]);
    expect(ci.month).toEqual({ fired: 0, projects: 0 });
    await raise(p, { kind: 'ci_failed', fingerprint: `ci:${p.id}:1`, title: 'Tests fail on main' });
    await raise(p, { kind: 'ci_failed', fingerprint: `ci:${p.id}:1`, title: 'Tests fail on main' });
    const after = (await (await call(t, p.cookie, '/v1/loops')).json()).loops.find(
      (l: { id: string }) => l.id === 'ci_failed',
    );
    expect(after.history).toHaveLength(1);
    expect(after.history[0]).toMatchObject({
      projectId: p.id,
      title: 'Tests fail on main',
      occurrences: 2,
      resolved: false,
      task: null,
    });
    expect(after.month).toEqual({ fired: 1, projects: 1 });
  });

  it('shows the loops in the chat as sentences, and one loop as its circuit', async () => {
    const p = await workshop();
    await raise(p, { kind: 'uptime', fingerprint: `uptime:${p.id}`, title: 'Site down' });
    const created = await (
      await call(t, p.cookie, '/v1/agents', {
        method: 'POST',
        body: { name: 'Codex', scope: 'read' },
      })
    ).json();
    const client = new Client({ name: 'any-assistant', version: '1.0.0' });
    await client.connect(
      new StreamableHTTPClientTransport(new URL('http://pono.test/mcp'), {
        requestInit: { headers: { authorization: `Bearer ${created.token as string}` } },
        fetch: (url, init) =>
          Promise.resolve(
            t.app.request(String(url).replace('http://pono.test', ''), init as RequestInit),
          ),
      }),
    );
    type Out = {
      structuredContent?: {
        card: {
          title: string;
          lead?: string;
          sections: { title: string; items: { text: string; sub?: string; tone?: string }[] }[];
        };
      };
      isError?: boolean;
    };
    const all = (await client.callTool({
      name: 'list_signals',
      arguments: { loops: true },
    })) as unknown as Out;
    const card = all.structuredContent!.card;
    expect(card.title).toBe('Boucles');
    expect(card.sections[0]!.items).toHaveLength(13);
    expect(card.sections[1]!.items.map((i) => i.text)).toContain('Ventes à zéro');
    expect(card.sections[0]!.items[0]!.sub).toMatch(
      /^Quand .+ dit que la production ne répond plus, alors Pono le note/,
    );
    const one = (await client.callTool({
      name: 'list_signals',
      arguments: { loop: 'site_down' },
    })) as unknown as Out;
    const circuit = one.structuredContent!.card;
    expect(circuit.title).toBe('Boucle : Site en panne');
    expect(circuit.sections[0]!.title).toMatch(/dernier passage/);
    expect(circuit.sections[0]!.items.map((i) => i.text.split(' :')[0])).toEqual([
      'Source',
      'Test',
      'Action',
      'Toi',
      'Effet mesuré',
    ]);
    expect(circuit.sections[1]!.items[0]!.text).toBe('Déclenchée 1 fois sur 1 projet(s)');
    const none = (await client.callTool({
      name: 'list_signals',
      arguments: { loop: 'nothing' },
    })) as unknown as Out;
    expect(none.isError).toBe(true);
    await client.close();
  });
});

describe('loop templates (120)', () => {
  it('lists files, says nothing changes twice, applies one as the person', async () => {
    const p = await workshop();
    const { templates } = await (await call(t, p.cookie, '/v1/loops/templates')).json();
    expect(templates.map((x: { id: string }) => x.id)).toEqual([
      'observer',
      'reparer-la-nuit',
      'tout-proposer',
      'ventes-a-zero',
    ]);
    const night = await call(t, p.cookie, '/v1/loops/templates/reparer-la-nuit/apply', {
      method: 'POST',
    });
    expect(await night.json()).toEqual({ applied: 5 });
    const loops = (await (await call(t, p.cookie, '/v1/loops')).json()).loops as {
      id: string;
      level: string;
      threshold: { value: number } | null;
    }[];
    const by = Object.fromEntries(loops.map((l) => [l.id, l]));
    expect(by.site_down!.level).toBe('act_window');
    expect(by.error).toMatchObject({ level: 'act_window', threshold: { value: 3 } });
    expect(by.post_release!.level).toBe('propose');
    const journal = JSON.stringify(await (await call(t, p.cookie, '/v1/journal')).json());
    expect(journal).toContain('loop.template_applied');
    expect(
      (await call(t, p.cookie, '/v1/loops/templates/nothing/apply', { method: 'POST' })).status,
    ).toBe(404);
  });

  it('exports the account as a file and imports one, refusing what a person could not set', async () => {
    const p = await workshop();
    await level(p, 'visits_drop', { level: 'propose', threshold: 25 });
    const file = await (await call(t, p.cookie, '/v1/loops/export')).text();
    expect(file).toContain('visits_drop:\n    level: propose\n    threshold: 25');
    expect(file).toContain('no_sales: propose');
    const other = await workshop();
    const imported = await call(t, other.cookie, '/v1/loops/import', {
      method: 'POST',
      body: { text: file },
    });
    expect(await imported.json()).toEqual({ applied: 13 });
    const back = (await (await call(t, other.cookie, '/v1/loops')).json()).loops.find(
      (l: { id: string }) => l.id === 'visits_drop',
    );
    expect(back).toMatchObject({ level: 'propose', threshold: { value: 25 } });
    const bad = (text: string) =>
      call(t, other.cookie, '/v1/loops/import', { method: 'POST', body: { text } });
    const head = 'name: { fr: x, en: x }\ndescription: { fr: x, en: x }\n';
    expect((await bad(`${head}loops:\n  nowhere: propose\n`)).status).toBe(400);
    expect((await bad(`${head}loops:\n  site_down: act_alone\n`)).status).toBe(409);
    expect((await bad(`${head}loops:\n  error: { level: propose, threshold: 0 }\n`)).status).toBe(
      400,
    );
    expect((await bad('{ not yaml')).status).toBe(400);
  });

  it('« Toujours faire ça » on a loop proposal: the task now, the loop acts next time', async () => {
    const p = await workshop();
    await level(p, 'ci_failed', { level: 'propose' });
    const s = await raise(p, { kind: 'ci_failed', fingerprint: `ci:${p.id}`, title: 'CI red' });
    const r = await call(t, p.cookie, `/v1/loops/signals/${s.id}/always`, { method: 'POST' });
    expect(r.status).toBe(201);
    expect(await r.json()).toMatchObject({ loop: 'ci_failed', level: 'act_window' });
    expect((t.world.issues.get(p.repo) ?? []).map((i) => i.title)).toEqual(['CI red']);
    const loops = (await (await call(t, p.cookie, '/v1/loops')).json()).loops;
    expect(loops.find((l: { id: string }) => l.id === 'ci_failed').level).toBe('act_window');
  });
});
