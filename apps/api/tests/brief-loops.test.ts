import { randomUUID } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loopsForNeeds } from '../src/features/briefs/loops.js';
import type { NeedDef } from '../src/features/briefs/needs.js';
import type { LoopView } from '../src/features/loops/index.js';
import { call, signIn, testApp, type TestApp } from './support/app.js';

/** Loops proposed with the project (131, D-136; 133, D-138): derived from the tools catalogue. */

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
    isError?: boolean;
  };
  return { error: result.isError === true, body: JSON.parse(result.content[0]!.text) };
}

async function workshop() {
  const cookie = await signIn(t, `b${randomUUID().slice(0, 8)}`);
  await call(t, cookie, '/v1/connections', {
    method: 'POST',
    body: { provider: 'code', fields: { token: 'good' } },
  });
  const created = await (
    await call(t, cookie, '/v1/agents', { method: 'POST', body: { name: 'Claude', scope: 'act' } })
  ).json();
  return { cookie, client: await agent(created.token as string) };
}

describe('loops proposed with the project (131)', () => {
  it('derives the loops from the tools catalogue, never from a list of its own (133)', () => {
    const loop = (id: string, source: string) => ({ id, source }) as LoopView;
    const loops = [
      loop('error', 'errors'),
      loop('site_down', 'hosting'),
      loop('ci_failed', 'code_host'),
      loop('no_sales', 'sales'),
      loop('visits_drop', 'analytics'),
      // A tool declared in a file tomorrow: its kind and its loop, no code touched.
      loop('sms_failed', 'sms'),
    ];
    const catalog: NeedDef[] = [
      { id: 'tasks', kind: 'code_host', name: null, label: null },
      { id: 'deploys', kind: 'hosting', name: null, label: null },
      { id: 'errors', kind: 'errors', name: null, label: null },
      { id: 'payments', kind: 'sales', name: null, label: null },
      { id: 'mail', kind: null, name: null, label: null },
      { id: 'sms', kind: 'sms', name: null, label: null },
      { id: 'printer', kind: null, name: null, label: 'Imprimante de tickets' },
    ];
    const base = loopsForNeeds([], loops, catalog);
    expect(base.loops.map((l) => [l.id, l.why])).toEqual([
      ['ci_failed', 'always'],
      ['site_down', 'always'],
      ['error', 'always'],
    ]);
    const shop = loopsForNeeds(['payments', 'sms', 'emails', 'printer'], loops, catalog);
    expect(shop.loops.slice(3).map((l) => [l.id, l.why])).toEqual([
      ['no_sales', 'payments'],
      ['sms_failed', 'sms'],
    ]);
    // A former brief's « emails » is the mail use; no loop reads it, nor the printer: said plainly.
    expect(shop.uncovered).toEqual(['mail', 'printer']);
  });

  it('shows the brief’s loops with their level, lets the person turn one on, and names them at launch', async () => {
    const { cookie, client } = await workshop();
    const framed = (
      await tool(client, 'launch_project', {
        frame: {
          idea: 'Un pressing qui encaisse en ligne',
          who: 'La gérante',
          uses: ['Enregistrer un dépôt', 'Encaisser'],
          needs: ['payments', 'emails'],
          lang: 'fr',
        },
      })
    ).body;
    const read = async () =>
      (await (await call(t, cookie, `/v1/briefs/${framed.briefId}/loops`)).json()) as {
        loops: { id: string; why: string; level: string; providers: string[] }[];
        uncovered: string[];
      };
    const first = await read();
    const ids = first.loops.map((l) => l.id);
    for (const id of ['error', 'site_down', 'deploy_failed', 'ci_failed', 'no_sales', 'sales_drop'])
      expect(ids).toContain(id);
    expect(ids).not.toContain('visits_drop');
    expect(first.loops.find((l) => l.id === 'no_sales')?.why).toBe('payments');
    expect(first.uncovered).toEqual(['mail']);

    // Turning one on is the loops page's own gesture: account-wide, by the person.
    const before = first.loops.find((l) => l.id === 'sales_drop')!.level;
    const next = before === 'propose' ? 'observe' : 'propose';
    expect(
      (await call(t, cookie, '/v1/loops/sales_drop', { method: 'PUT', body: { level: next } }))
        .status,
    ).toBeLessThan(300);
    expect((await read()).loops.find((l) => l.id === 'sales_drop')?.level).toBe(next);

    await call(t, cookie, `/v1/briefs/${framed.briefId}/validate`, { method: 'POST' });
    const launched = (
      await tool(client, 'launch_project', {
        template: 'blank',
        name: `pressing-${randomUUID().slice(0, 6)}`,
        briefId: framed.briefId,
      })
    ).body;
    expect(launched.loops.proposed.map((l: { id: string }) => l.id)).toContain('no_sales');
    expect(launched.loops.uncovered).toEqual(['mail']);
    expect(launched.loops.link).toMatch(new RegExp(`/briefs/${framed.briefId}#loops$`));
  });
});
