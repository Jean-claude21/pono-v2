import { randomUUID } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loopsForNeeds, uncoveredNeeds } from '../src/features/briefs/loops.js';
import { call, signIn, testApp, type TestApp } from './support/app.js';

/** Loops proposed with the project (131, D-136): read from the brief, turned on by the person. */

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
  it('reads the loops from the brief: always the base ones, then one set per need', () => {
    expect(loopsForNeeds([]).map((l) => l.id)).toEqual([
      'error',
      'site_down',
      'deploy_failed',
      'ci_failed',
      'post_release',
    ]);
    const shop = loopsForNeeds(['payments', 'visits', 'errors']);
    expect(shop.slice(5)).toEqual([
      { id: 'no_sales', why: 'payments' },
      { id: 'sales_drop', why: 'payments' },
      { id: 'visits_drop', why: 'visits' },
      { id: 'visits_week', why: 'visits' },
    ]);
    // Emails and accounts have no loop: said, never hidden; errors are always watched.
    expect(uncoveredNeeds(['emails', 'accounts', 'errors', 'payments'])).toEqual([
      'emails',
      'accounts',
    ]);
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
    expect(first.loops.map((l) => l.id)).toEqual([
      'error',
      'site_down',
      'deploy_failed',
      'ci_failed',
      'post_release',
      'no_sales',
      'sales_drop',
    ]);
    expect(first.loops.find((l) => l.id === 'no_sales')?.why).toBe('payments');
    expect(first.uncovered).toEqual(['emails']);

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
    expect(launched.loops.uncovered).toEqual(['emails']);
    expect(launched.loops.link).toMatch(new RegExp(`/briefs/${framed.briefId}#loops$`));
  });
});
