import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  businessWeek,
  lastWeek,
  type SalesPeriod,
  type SalesReader,
} from '../src/features/business/index.js';
import { systemActor } from '../src/platform/context.js';
import { loopCycle } from '../src/features/loops/index.js';
import { runLoops } from '../src/features/measures/index.js';
import { reportAttempt } from '../src/features/tasks/index.js';
import { chariowSales, stripeSales } from '../src/infrastructure/providers/sales.js';
import { call, signIn, testApp, type TestApp } from './support/app.js';

/** Business and learning (084, D-090). */

let t: TestApp;
/** Sales by the Monday that starts the week asked. */
const weeks = new Map<string, SalesPeriod>();
const reads: string[] = [];
const shop: SalesReader = {
  id: 'shop',
  async sales(credential, range) {
    reads.push(credential);
    return weeks.get(range.from.toISOString().slice(0, 10)) ?? { count: 0, totals: [] };
  },
};
beforeAll(() => {
  t = testApp();
});
afterAll(async () => t.pool.end());

// Monday 2026-11-16, 6 UTC: the week read is 2026-11-09 to 2026-11-16.
const MONDAY = new Date('2026-11-16T06:00:00Z');
const weekly = (org: string) => businessWeek({ ...t.deps, now: () => MONDAY, sales: [shop] }, org);

async function workshop(projects = 1) {
  const cookie = await signIn(t, `b${randomUUID().slice(0, 8)}`);
  for (const provider of ['code', 'shop'])
    await call(t, cookie, '/v1/connections', {
      method: 'POST',
      body: { provider, fields: { token: 'good' } },
    });
  const ids: string[] = [];
  for (let i = 0; i < projects; i++) {
    const name = `biz-${randomUUID().slice(0, 6)}`;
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
    ids.push(id);
  }
  const me = await (await call(t, cookie, '/v1/me')).json();
  return { cookie, ids, org: me.organization.id as string };
}

describe('the week’s business summary (084)', () => {
  it('takes the week just ended, Monday to Monday', () => {
    expect(lastWeek(MONDAY)).toEqual({
      from: new Date('2026-11-09T00:00:00Z'),
      to: new Date('2026-11-16T00:00:00Z'),
    });
    expect(lastWeek(new Date('2026-11-18T10:00:00Z')).from.toISOString()).toBe(
      '2026-11-09T00:00:00.000Z',
    );
  });

  it('reads the payment tool’s sales once a week, and writes the week’s summary once', async () => {
    const w = await workshop();
    weeks.set('2026-11-09', { count: 2, totals: [{ currency: 'EUR', amount: 58 }] });
    weeks.set('2026-11-02', { count: 8, totals: [{ currency: 'EUR', amount: 232 }] });
    expect(await weekly(w.org)).toBe(1);
    expect(await weekly(w.org)).toBe(0);
    const business = await (await call(t, w.cookie, `/v1/projects/${w.ids[0]}/business`)).json();
    expect(business.summary.sales).toMatchObject({
      state: 'measured',
      provider: 'shop',
      week: { count: 2 },
      previous: { count: 8 },
    });
    // 123: the summary proposes nothing itself; the weekly loops do, in the engine.
    expect(business.proposals).toEqual([]);
  });

  it('does not count an account’s sales twice across projects', async () => {
    const w = await workshop(2);
    weeks.set('2026-11-09', { count: 4, totals: [] });
    // Neither project gets the account's sales, and nothing else was measured: no summary.
    expect(await weekly(w.org)).toBe(0);
    expect(
      (await (await call(t, w.cookie, `/v1/projects/${w.ids[0]}/business`)).json()).summary,
    ).toBeNull();
  });
});

describe('the weekly loops, as paths (120, 123)', () => {
  const level = (cookie: string, loop: string, body: unknown) =>
    call(t, cookie, `/v1/loops/${loop}`, { method: 'PUT', body });
  // The engine reads the 7 days before Monday 6 UTC, and the 14 days for the week before.
  const engine = (org: string) => runLoops({ ...t.deps, now: () => MONDAY, sales: [shop] }, org);
  const sales = (week: number, before: number) => {
    weeks.set('2026-11-09', { count: week, totals: [] });
    weeks.set('2026-11-02', { count: week + before, totals: [] });
  };
  const proposals = async (cookie: string) =>
    (
      (await (await call(t, cookie, '/v1/todo')).json()).items as {
        kind: string;
        detail: Record<string, unknown>;
      }[]
    ).filter((i) => i.kind === 'loop_proposal');

  it('proposes at its default level, in its own words, and the person makes the task', async () => {
    const w = await workshop();
    sales(2, 8);
    expect((await engine(w.org)).fired).toBeGreaterThanOrEqual(1);
    const [item] = await proposals(w.cookie);
    expect(item!.detail).toMatchObject({
      loop: 'sales_drop',
      loopName: 'Ventes en baisse',
      title: 'Find why sales dropped 75 % last week',
      // 123: the console shows it in the person's language.
      said: 'Trouver pourquoi les ventes ont baissé de 75 % la semaine dernière',
      saidEn: 'Find why sales dropped 75 % last week',
    });
    // Nothing launched alone: no task yet.
    expect(t.world.issues.get(`jc/${w.ids[0]}`) ?? []).toHaveLength(0);
    const made = await call(t, w.cookie, `/v1/loops/signals/${String(item!.detail.signal)}/task`, {
      method: 'POST',
    });
    expect(made.status).toBe(201);
    const issue = (t.world.issues.values().next().value ?? []).at(-1);
    expect(issue).toBeDefined();
    const loops = (await (await call(t, w.cookie, '/v1/loops')).json()).loops;
    const drop = loops.find((l: { id: string }) => l.id === 'sales_drop');
    expect(drop).toMatchObject({ source: 'sales', providers: ['shop'], builtin: true });
    expect(drop.history[0]).toMatchObject({ projectId: w.ids[0] });
    expect(drop.month).toEqual({ fired: 1, projects: 1 });
  });

  it('stays quiet at « observe », and makes the task at once at « act in a window »', async () => {
    const w = await workshop();
    expect((await level(w.cookie, 'sales_drop', { level: 'act_window' })).status).toBe(204);
    expect((await level(w.cookie, 'sales_drop', { level: 'act_alone' })).status).toBe(409);
    sales(2, 8);
    await engine(w.org);
    expect(await loopCycle(t.deps as never, w.org)).toBe(1);
    const tasks = (await (await call(t, w.cookie, `/v1/projects/${w.ids[0]}/tasks`)).json()).tasks;
    expect(tasks.map((x: { title: string }) => x.title)).toContain(
      // 140: a loop's task reads in French first (D-061).
      'Trouver pourquoi les ventes ont baissé de 75 % la semaine dernière',
    );
    expect(await proposals(w.cookie)).toEqual([]);

    const quiet = await workshop();
    await level(quiet.cookie, 'sales_drop', { level: 'observe' });
    await engine(quiet.org);
    expect(await proposals(quiet.cookie)).toEqual([]);
  });

  it('moves with its threshold, and reads only once a week', async () => {
    const w = await workshop();
    sales(6, 8);
    // 25 % down: under the 30 % of the file, nothing.
    await engine(w.org);
    expect(await proposals(w.cookie)).toEqual([]);
    // The person moves it to 20 %; the next Monday it fires.
    await level(w.cookie, 'sales_drop', { level: 'propose', threshold: 20 });
    expect((await engine(w.org)).read).toBe(0);
    const next = new Date(MONDAY.getTime() + 7 * 86_400_000);
    weeks.set('2026-11-16', { count: 6, totals: [] });
    weeks.set('2026-11-09', { count: 14, totals: [] });
    await runLoops({ ...t.deps, now: () => next, sales: [shop] }, w.org);
    expect((await proposals(w.cookie)).map((p) => p.detail.loop)).toEqual(['sales_drop']);
  });

  it('« Toujours faire ça » makes the task and lets the loop act from now on', async () => {
    const w = await workshop();
    sales(1, 9);
    await engine(w.org);
    const [item] = await proposals(w.cookie);
    const r = await call(t, w.cookie, `/v1/loops/signals/${String(item!.detail.signal)}/always`, {
      method: 'POST',
    });
    expect(r.status).toBe(201);
    const loops = (await (await call(t, w.cookie, '/v1/loops')).json()).loops;
    expect(loops.find((l: { id: string }) => l.id === 'sales_drop').level).toBe('act_window');
  });
});

describe('a note for the project’s instructions (084)', () => {
  it('comes from the agent’s report, waits for the person, and joins the instructions', async () => {
    const w = await workshop();
    const actor = systemActor(w.org);
    const added = await call(t, w.cookie, `/v1/projects/${w.ids[0]}/tasks`, {
      method: 'POST',
      body: { title: 'Add the contact form' },
    });
    const { number } = await added.json();
    await reportAttempt(t.deps, actor, w.ids[0]!, {
      number,
      outcome: 'failed',
      note: 'The build needs pnpm 11.',
      lesson: 'Use  pnpm 11: the lockfile is v9.',
    });
    const todo = await (await call(t, w.cookie, '/v1/todo')).json();
    const item = todo.items.find((i: { kind: string }) => i.kind === 'note_proposal');
    expect(item.detail).toMatchObject({ number, text: 'Use pnpm 11: the lockfile is v9.' });

    const ok = await call(t, w.cookie, `/v1/notes/${item.detail.note}/accept`, { method: 'POST' });
    expect(ok.status).toBe(204);
    const own = await (await call(t, w.cookie, `/v1/projects/${w.ids[0]}/instructions`)).json();
    expect(own.instructions).toContain('- Use pnpm 11: the lockfile is v9.');
    expect(
      (await call(t, w.cookie, `/v1/notes/${item.detail.note}/accept`, { method: 'POST' })).status,
    ).toBe(404);
  });
});

describe('the sales readers (084)', () => {
  const range = { from: new Date('2026-11-09T00:00:00Z'), to: new Date('2026-11-16T00:00:00Z') };
  const answer = (body: unknown) =>
    new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });

  it('Stripe: succeeded charges net of refunds, by currency, all pages', async () => {
    const asked: string[] = [];
    const reader = stripeSales(async (url) => {
      asked.push(String(url));
      return String(url).includes('starting_after')
        ? answer({
            has_more: false,
            data: [
              {
                id: 'ch_3',
                amount: 5000,
                amount_refunded: 0,
                currency: 'xof',
                status: 'succeeded',
                paid: true,
              },
            ],
          })
        : answer({
            has_more: true,
            data: [
              {
                id: 'ch_1',
                amount: 2900,
                amount_refunded: 0,
                currency: 'eur',
                status: 'succeeded',
                paid: true,
              },
              {
                id: 'ch_2',
                amount: 2900,
                amount_refunded: 2900,
                currency: 'eur',
                status: 'succeeded',
                paid: true,
              },
              {
                id: 'ch_f',
                amount: 900,
                amount_refunded: 0,
                currency: 'eur',
                status: 'failed',
                paid: false,
              },
            ],
          });
    });
    expect(await reader.sales('rk_test', range)).toEqual({
      count: 2,
      totals: [
        { currency: 'EUR', amount: 29 },
        { currency: 'XOF', amount: 5000 },
      ],
    });
    expect(asked[0]).toContain('created%5Bgte%5D=1794182400');
    expect(asked[1]).toContain('starting_after=ch_f');
  });

  it('Chariow: completed and settled sales, the last day of the week included', async () => {
    const asked: string[] = [];
    const reader = chariowSales(async (url) => {
      asked.push(String(url));
      return answer({
        data: [
          { status: 'completed', amount: { value: 79.2, currency: 'USD' } },
          { status: 'settled', amount: { value: 20, currency: 'USD' } },
          { status: 'abandoned', amount: { value: 50, currency: 'USD' } },
        ],
        pagination: { next_cursor: null, has_more_pages: false },
      });
    });
    expect(await reader.sales('key', range)).toEqual({
      count: 2,
      totals: [{ currency: 'USD', amount: 99.2 }],
    });
    expect(asked[0]).toContain('from=2026-11-09&to=2026-11-15');
  });
});
