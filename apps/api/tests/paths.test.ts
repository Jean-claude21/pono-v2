import { randomUUID } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loopCycle } from '../src/features/loops/index.js';
import { fires, maxLevelOf, runPaths } from '../src/features/measures/index.js';
import { raiseSignal, resolveSignal } from '../src/features/signals/index.js';
import { withOrganization } from '../src/platform/db.js';
import { call, signIn, testApp, type TestApp } from './support/app.js';

/** Measures, paths and their engine (121, D-126): a loop is data the person writes. */

let t: TestApp;
beforeAll(() => {
  t = testApp();
});
afterAll(async () => t.pool.end());

async function workshop() {
  const cookie = await signIn(t, `m${randomUUID().slice(0, 8)}`);
  await call(t, cookie, '/v1/connections', {
    method: 'POST',
    body: { provider: 'code', fields: { token: 'good' } },
  });
  const name = `path-${randomUUID().slice(0, 6)}`;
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
  return { cookie, id: id as string, repo, name, org: me.organization.id as string };
}
type W = Awaited<ReturnType<typeof workshop>>;

const flaw = (p: W, n = 1) =>
  withOrganization(t.pool, p.org, (client) =>
    raiseSignal(client, {
      organizationId: p.org,
      projectId: p.id,
      source: 'test',
      kind: 'dependency',
      fingerprint: `dep:${p.id}:${n}`,
      title: `${p.name}: lodash has a flaw`,
      level: 'bad',
    }),
  );
const create = (p: W, body: Record<string, unknown>) =>
  call(t, p.cookie, '/v1/loops/paths', { method: 'POST', body });
const flawsPath = {
  name: 'Failles ouvertes',
  measure: 'dependencies.flaws',
  op: 'gte',
  value: 1,
  windowDays: 7,
  rhythm: 'daily',
};
const loops = async (p: W) =>
  (await (await call(t, p.cookie, '/v1/loops')).json()).loops as {
    id: string;
    name: string | null;
    level: string;
    ceiling: string;
    open: number;
    builtin: boolean;
    path: Record<string, unknown>;
  }[];
const proposals = async (p: W) =>
  (
    (await (await call(t, p.cookie, '/v1/decisions')).json()).decisions as {
      kind: string;
      detail: Record<string, unknown>;
    }[]
  ).filter((d) => d.kind === 'loop_proposal');
const later = (days: number) => {
  t.now.value = new Date(t.now.value.getTime() + days * 86_400_000);
};

describe('the measures catalogue (121)', () => {
  it('says which measures this account can read, and through which tools', async () => {
    const p = await workshop();
    const { measures } = await (await call(t, p.cookie, '/v1/measures')).json();
    const by = (id: string) => measures.find((m: { id: string }) => m.id === id);
    expect(by('ci.failed')).toMatchObject({ source: 'code_host', available: true });
    expect(by('ci.failed').providers).toEqual(['code']);
    expect(by('sales.count')).toMatchObject({ source: 'sales', available: false, providers: [] });
    expect(by('tasks.to_decide')).toMatchObject({ source: 'pono', available: true });
    expect(JSON.stringify(measures)).not.toMatch(/agent37/iu);
  });

  it('reads an aggregator at « propose » at most, and compares plainly', () => {
    expect(maxLevelOf('aggregator', 'task')).toBe('propose');
    expect(maxLevelOf('api', 'task')).toBe('act_window');
    expect(maxLevelOf('mcp', 'rollback')).toBe('act_alone');
    expect([fires('eq', 0, 0), fires('lt', 1, 2), fires('gte', 2, 2), fires('gt', 2, 2)]).toEqual([
      true,
      true,
      true,
      false,
    ]);
  });
});

describe('writing a loop (121)', () => {
  it('refuses what Pono cannot read, and says which tool to connect', async () => {
    const p = await workshop();
    const sales = await create(p, { ...flawsPath, measure: 'sales.count', op: 'eq', value: 0 });
    expect(sales.status).toBe(409);
    expect((await sales.json()).error).toMatchObject({
      code: 'loops.measure_unavailable',
      detail: { measure: 'sales.count', source: 'sales' },
    });
    const unknown = await create(p, { ...flawsPath, measure: 'moon.phase' });
    expect((await unknown.json()).error.code).toBe('loops.measure_unknown');
    expect((await create(p, { ...flawsPath, op: 'near' })).status).toBe(400);
    expect((await create(p, { ...flawsPath, windowDays: 400 })).status).toBe(400);
    expect((await create(p, { ...flawsPath, projects: [randomUUID()] })).status).toBe(404);
    // Nothing was stored.
    expect((await loops(p)).filter((l) => !l.builtin)).toEqual([]);
  });

  it('stores a validated path as a loop, proposing by default', async () => {
    const p = await workshop();
    const made = await create(p, { ...flawsPath, projects: [p.id] });
    expect(made.status).toBe(201);
    const { id } = await made.json();
    const loop = (await loops(p)).find((l) => l.id === id)!;
    expect(loop).toMatchObject({
      name: { fr: 'Failles ouvertes', en: 'Failles ouvertes' },
      builtin: false,
      level: 'propose',
      ceiling: 'act_window',
      path: {
        measure: 'dependencies.flaws',
        condition: { kind: 'value', op: 'gte', value: 1 },
        projects: [p.id],
      },
    });
    const alone = await call(t, p.cookie, `/v1/loops/${id}`, {
      method: 'PUT',
      body: { level: 'act_alone' },
    });
    expect((await alone.json()).error.code).toBe('loops.not_reversible');
    const journal = JSON.stringify(await (await call(t, p.cookie, '/v1/journal')).json());
    expect(journal).toContain('loop.path_created');
    // 110: the plan counts the loops that watch this project (13 of Pono's since 124, and this one).
    const path = await (await call(t, p.cookie, `/v1/projects/${p.id}/path`)).json();
    expect(path.loops).toMatchObject({ count: 14 });
  });
});

describe('the paths engine (121)', () => {
  it('raises while the condition holds, proposes it, and closes it when it stops', async () => {
    const p = await workshop();
    const { id } = await (await create(p, flawsPath)).json();
    // Nothing to see yet: read, not fired.
    expect(await runPaths(t.deps as never, p.org)).toEqual({ read: 1, fired: 0 });
    later(1);
    await flaw(p);
    // Not due again within the hour.
    expect(await runPaths(t.deps as never, p.org)).toEqual({ read: 1, fired: 1 });
    expect(await runPaths(t.deps as never, p.org)).toEqual({ read: 0, fired: 0 });
    const [card] = await proposals(p);
    expect(card!.detail).toMatchObject({ loop: id, loopName: 'Failles ouvertes' });
    expect((await loops(p)).find((l) => l.id === id)!.open).toBe(1);
    // The flaw is fixed: the next day's read closes the loop's signal by itself.
    await withOrganization(t.pool, p.org, (c) => resolveSignal(c, `dep:${p.id}:1`));
    later(1);
    expect(await runPaths(t.deps as never, p.org)).toEqual({ read: 1, fired: 0 });
    expect(await proposals(p)).toEqual([]);
    expect((await loops(p)).find((l) => l.id === id)!.open).toBe(0);
  });

  it('acts in a window like any loop: one task, in the person’s words', async () => {
    const p = await workshop();
    await (
      await create(p, { ...flawsPath, level: 'act_window', criteria: ['No flaw left'] })
    ).json();
    await flaw(p);
    later(1);
    expect((await runPaths(t.deps as never, p.org)).fired).toBe(1);
    expect(await loopCycle(t.deps as never, p.org)).toBe(1);
    expect(await loopCycle(t.deps as never, p.org)).toBe(0);
    const issue = (t.world.issues.get(p.repo) ?? []).at(-1)!;
    expect(issue.title).toBe('Failles ouvertes');
    expect(issue.body).toContain('No flaw left');
  });

  it('removes a path, its level and its open signals', async () => {
    const p = await workshop();
    const { id } = await (await create(p, { ...flawsPath, level: 'observe' })).json();
    await flaw(p);
    later(1);
    await runPaths(t.deps as never, p.org);
    expect((await call(t, p.cookie, `/v1/loops/paths/${id}`, { method: 'DELETE' })).status).toBe(
      204,
    );
    expect((await loops(p)).some((l) => l.id === id)).toBe(false);
    const open = (await (await call(t, p.cookie, '/v1/signals?open=1')).json()).signals;
    expect(open.some((s: { kind: string }) => s.kind === `path:${id}`)).toBe(false);
    expect((await call(t, p.cookie, `/v1/loops/paths/${id}`, { method: 'DELETE' })).status).toBe(
      404,
    );
  });

  it('accepts the open kinds and still refuses malformed ones', async () => {
    const p = await workshop();
    const raise = (kind: string) =>
      withOrganization(t.pool, p.org, (client) =>
        raiseSignal(client, {
          organizationId: p.org,
          projectId: p.id,
          source: 'test',
          kind: kind as never,
          fingerprint: `k:${randomUUID()}`,
          title: 'x',
          level: 'info',
        }),
      );
    await expect(raise(`path:${randomUUID()}`)).resolves.toBeTruthy();
    await expect(raise('Bad Kind')).rejects.toThrow();
  });
});

describe('every condition kind (123)', () => {
  it('stores a change, an event and a compound condition, and refuses what cannot be read', async () => {
    const p = await workshop();
    const change = await create(p, {
      name: 'Failles en hausse',
      measure: 'dependencies.flaws',
      condition: { kind: 'change', direction: 'up', percent: 50, compare: 1, min: 0 },
      windowDays: 7,
      rhythm: 'daily',
    });
    expect(change.status).toBe(201);
    const event = await create(p, {
      name: 'CI rouge deux fois',
      measure: 'ci.failed',
      condition: { kind: 'event', signal: 'ci_failed', count: 2 },
      rhythm: 'hourly',
    });
    expect(event.status).toBe(201);
    const all = await create(p, {
      name: 'Failles et CI',
      measure: 'dependencies.flaws',
      condition: {
        kind: 'all',
        of: [
          { kind: 'value', op: 'gte', value: 1 },
          { kind: 'value', measure: 'ci.failed', op: 'gte', value: 1 },
        ],
      },
    });
    expect(all.status).toBe(201);
    const mine = (await loops(p)).filter((l) => !l.builtin);
    expect(mine.map((l) => (l.path.condition as { kind: string }).kind).sort()).toEqual([
      'all',
      'change',
      'event',
    ]);
    // An event loop waits for its source: no rhythm of its own.
    expect(
      mine.find((l) => (l.path.condition as { kind: string }).kind === 'event')!.path,
    ).toMatchObject({ rhythm: 'event', condition: { signal: 'ci_failed', count: 2 } });
    // An unknown event, or an event inside « all », is refused.
    expect(
      (
        await create(p, {
          name: 'x',
          measure: 'ci.failed',
          condition: { kind: 'event', signal: 'made_up', count: 1 },
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await create(p, {
          name: 'x',
          measure: 'ci.failed',
          condition: { kind: 'all', of: [{ kind: 'event', signal: 'ci_failed', count: 1 }] },
        })
      ).status,
    ).toBe(400);
  });

  it('lists the events a loop may watch, with the measure each one counts', async () => {
    const p = await workshop();
    const body = await (await call(t, p.cookie, '/v1/measures')).json();
    expect(body.events).toEqual(
      expect.arrayContaining([
        { signal: 'uptime', measure: 'site.down' },
        { signal: 'ci_failed', measure: 'ci.failed' },
      ]),
    );
  });
});

describe('writing a loop from the chat (122)', () => {
  it('checks the loop the assistant drew, links it filled in, and stores nothing', async () => {
    const p = await workshop();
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
      structuredContent?: Record<string, unknown> & {
        card: {
          title: string;
          lead?: string;
          sections: { title: string; items: { text: string; href?: string }[] }[];
          open?: { href: string };
        };
      };
    };
    const ask = async (propose: Record<string, unknown>) =>
      ((await client.callTool({ name: 'list_signals', arguments: { propose } })) as unknown as Out)
        .structuredContent!;

    // The measures come with the loops, for the assistant to choose from.
    const listed = (
      (await client.callTool({
        name: 'list_signals',
        arguments: { loops: true },
      })) as unknown as Out
    ).structuredContent!;
    expect((listed.measures as { id: string }[]).map((m) => m.id)).toContain('sales.count');

    const yes = await ask({
      name: 'Tâches en attente',
      measure: 'tasks.to_decide',
      op: 'gte',
      value: 1,
    });
    expect(yes.verdict).toBe('yes');
    expect(yes.card.title).toBe('Boucle proposée : Tâches en attente');
    expect(yes.card.sections[0]!.items[0]!.text).toBe('Quand « Tâches à valider » atteint 1');
    const link = new URL(yes.card.open!.href);
    expect(link.pathname).toBe('/loops');
    expect(Object.fromEntries(link.searchParams)).toMatchObject({
      new: '1',
      measure: 'tasks.to_decide',
      op: 'gte',
      value: '1',
      rhythm: 'daily',
    });

    const missing = await ask({
      name: 'Aucune vente',
      measure: 'sales.count',
      op: 'eq',
      value: 0,
      windowDays: 7,
    });
    expect(missing).toMatchObject({ verdict: 'missing_tool', source: 'sales' });
    expect(missing.card.lead).toMatch(/ton outil de paiement sera relié/);

    const no = await ask({ name: 'CI lente', measure: 'ci.duration', op: 'gt', value: 3 });
    expect(no.verdict).toBe('no');
    expect((no.closest as { id: string }[])[0]!.id).toBe('ci.failed');

    // Nothing was stored from the chat.
    expect((await loops(p)).filter((l) => !l.builtin)).toEqual([]);
    await client.close();
  });
});
