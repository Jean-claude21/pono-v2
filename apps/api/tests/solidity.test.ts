import { randomUUID } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { listsTools } from '../src/features/agents/mcp.js';
import { withOrganization } from '../src/platform/db.js';
import { bypassesPonoTools } from '../src/features/devloop/domain.js';
import { call, signIn, testApp, type TestApp } from './support/app.js';

// 040: an agent cannot work around Pono's way to look at the page, and the console says when a
// connector reads an old tool list.

let t: TestApp;
beforeAll(() => {
  t = testApp();
});
afterAll(async () => t.pool.end());

describe('no workaround for looking at the page (040)', () => {
  it('refuses a browser install, a screenshot or an image copied as text', () => {
    for (const c of [
      'mkdir -p /tmp/x && npm install --prefix /tmp/x playwright',
      'python3 -m pip install --user playwright',
      'npx playwright install chromium',
      'node -e "const { chromium } = require(\'playwright\'); chromium.launch()"',
      'base64 -w0 /tmp/shot/home.jpg | head -c 16000',
    ])
      expect(bypassesPonoTools(c), c).toBe(true);
  });

  it('lets the project’s own work run, end-to-end tests included', () => {
    for (const c of [
      'pnpm test',
      'npx --yes pnpm@10 typecheck && npx --yes pnpm@10 build',
      'pnpm exec playwright test',
      'curl -s http://localhost:3000/api/health',
    ])
      expect(bypassesPonoTools(c), c).toBe(false);
  });
});

describe('connectors that read an old tool list (040)', () => {
  it('recognises a request for the tool list, alone or in a batch', () => {
    expect(listsTools({ jsonrpc: '2.0', id: 1, method: 'tools/list' })).toBe(true);
    expect(listsTools([{ method: 'initialize' }, { method: 'tools/list' }])).toBe(true);
    expect(listsTools({ method: 'tools/call' })).toBe(false);
    expect(listsTools(null)).toBe(false);
  });

  it('notes when an agent reads the tools, and flags one that read them before a change', async () => {
    const cookie = await signIn(t, `s${randomUUID().slice(0, 8)}`);
    const created = await (
      await call(t, cookie, '/v1/agents', {
        method: 'POST',
        body: { name: 'ChatGPT', scope: 'act' },
      })
    ).json();
    const client = new Client({ name: 'test-agent', version: '1.0.0' });
    await client.connect(
      new StreamableHTTPClientTransport(new URL('http://pono.test/mcp'), {
        requestInit: { headers: { authorization: `Bearer ${created.token as string}` } },
        fetch: (url, init) =>
          Promise.resolve(
            t.app.request(String(url).replace('http://pono.test', ''), init as RequestInit),
          ),
      }),
    );
    await client.listTools();
    let list = await (await call(t, cookie, '/v1/agents')).json();
    let agent = list.agents.find((a: { id: string }) => a.id === created.id);
    expect(agent.toolsListedAt).not.toBeNull();
    expect(agent.staleTools).toBe(false);
    // Read long before the tools last changed: out of date.
    const me = await (await call(t, cookie, '/v1/me')).json();
    await withOrganization(t.pool, me.organization.id, (c) =>
      c.query("UPDATE agent_tokens SET tools_listed_at = '2026-01-01T00:00:00Z' WHERE id = $1", [
        created.id,
      ]),
    );
    list = await (await call(t, cookie, '/v1/agents')).json();
    agent = list.agents.find((a: { id: string }) => a.id === created.id);
    expect(agent.staleTools).toBe(true);
    expect(typeof list.toolsChangedAt).toBe('string');
  });
});
