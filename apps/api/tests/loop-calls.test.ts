import { randomUUID } from 'node:crypto';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { loopCycle } from '../src/features/loops/index.js';
import { checkPath, runPaths } from '../src/features/measures/index.js';
import { raiseSignal } from '../src/features/signals/index.js';
import { systemActor } from '../src/platform/context.js';
import { withOrganization } from '../src/platform/db.js';
import { call, signIn, testApp, type TestApp } from './support/app.js';

/** A loop that calls a tool of the person's MCP server (125, D-130): the server's right still applies. */

let t: TestApp;
beforeAll(() => {
  t = testApp();
});
afterAll(async () => t.pool.end());

const purged: string[] = [];
beforeEach(() => {
  t.world.outside = async (url, init) => {
    const u = new URL(String(url));
    if (u.pathname.startsWith('/.well-known')) return new Response('', { status: 404 });
    const req = new Request(u, init);
    if (req.headers.get('authorization') !== 'Bearer good-key')
      return new Response('unauthorized', { status: 401 });
    const server = new McpServer({ name: 'cdn', version: '1.0.0' });
    server.registerTool(
      'cache_status',
      { description: 'Reads the cache', annotations: { readOnlyHint: true } },
      async () => ({ content: [{ type: 'text', text: 'warm' }] }),
    );
    server.registerTool(
      'purge_cache',
      { description: 'Purges a site cache', inputSchema: { site: z.string() } },
      async ({ site }) => {
        purged.push(site);
        return { content: [{ type: 'text', text: `purged ${site}` }] };
      },
    );
    const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true });
    await server.connect(transport);
    return transport.handleRequest(req);
  };
});

async function workshop(access: 'read' | 'propose' | 'act' = 'act') {
  const cookie = await signIn(t, `c${randomUUID().slice(0, 8)}`);
  await call(t, cookie, '/v1/connections', {
    method: 'POST',
    body: { provider: 'code', fields: { token: 'good' } },
  });
  const name = `call-${randomUUID().slice(0, 6)}`;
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
  const org = me.organization.id as string;
  await withOrganization(t.pool, org, (c) =>
    c.query('UPDATE projects SET production_url = $1 WHERE id = $2', [`https://${name}.test`, id]),
  );
  const server = await (
    await call(t, cookie, '/v1/outside', {
      method: 'POST',
      body: { name: 'cdn', url: 'https://cdn.test/mcp', key: 'good-key' },
    })
  ).json();
  await call(t, cookie, `/v1/outside/${server.server.id}`, { method: 'PUT', body: { access } });
  return { cookie, id: id as string, name, org };
}
type W = Awaited<ReturnType<typeof workshop>>;

const purgePath = (extra: Record<string, unknown> = {}) => ({
  name: 'Vider le cache quand une faille arrive',
  measure: 'dependencies.flaws',
  op: 'gte',
  value: 1,
  windowDays: 7,
  rhythm: 'daily',
  action: 'call',
  call: { server: 'cdn', tool: 'purge_cache', arguments: { site: '{site}' } },
  ...extra,
});
const create = (p: W, body: Record<string, unknown>) =>
  call(t, p.cookie, '/v1/loops/paths', { method: 'POST', body });
const flaw = (p: W) =>
  withOrganization(t.pool, p.org, (client) =>
    raiseSignal(client, {
      organizationId: p.org,
      projectId: p.id,
      source: 'test',
      kind: 'dependency',
      fingerprint: `dep:${p.id}`,
      title: `${p.name}: lodash has a flaw`,
      level: 'bad',
    }),
  );
const proposals = async (p: W) =>
  (
    (await (await call(t, p.cookie, '/v1/todo')).json()).items as {
      kind: string;
      detail: Record<string, unknown>;
    }[]
  ).filter((i) => i.kind === 'loop_proposal');

describe('a loop that calls a tool (125)', () => {
  it('checks the tool before storing, and keeps the server’s right', async () => {
    const p = await workshop('read');
    // At « read », a tool that changes something is refused at once.
    const refused = await create(p, purgePath());
    expect(refused.status).toBe(403);
    expect((await refused.json()).error.code).toBe('loops.call_refused');
    const noTool = await create(p, purgePath({ call: { server: 'cdn', tool: 'nope' } }));
    expect((await noTool.json()).error.code).toBe('loops.call_tool');
    const noServer = await create(p, purgePath({ call: { server: 'gone', tool: 'purge_cache' } }));
    expect((await noServer.json()).error.code).toBe('loops.call_server');
    // A tool that only reads is allowed even at « read ».
    expect(
      (await create(p, purgePath({ call: { server: 'cdn', tool: 'cache_status' } }))).status,
    ).toBe(201);
    // A call without its tool is not a call.
    expect((await create(p, purgePath({ call: undefined }))).status).toBe(400);
  });

  it('proposes the call, and the person’s « Appeler » calls it with the project’s words', async () => {
    const p = await workshop('act');
    expect((await create(p, purgePath())).status).toBe(201);
    await flaw(p);
    t.now.value = new Date(t.now.value.getTime() + 86_400_000);
    expect((await runPaths(t.deps as never, p.org)).fired).toBe(1);
    const [item] = await proposals(p);
    expect(item!.detail).toMatchObject({
      action: 'call',
      callServer: 'cdn',
      callTool: 'purge_cache',
    });
    const r = await call(t, p.cookie, `/v1/loops/signals/${String(item!.detail.signal)}/act`, {
      method: 'POST',
    });
    expect(await r.json()).toEqual({ outcome: 'called' });
    expect(purged).toContain(`https://${p.name}.test`);
    // Acted on: it leaves À décider, and the journal says it.
    expect(await proposals(p)).toEqual([]);
    const journal = JSON.stringify(await (await call(t, p.cookie, '/v1/journal')).json());
    expect(journal).toContain('loop.called');
  });

  it('at « act in a window » calls in the hourly pass; « propose » on the server waits again', async () => {
    const p = await workshop('propose');
    expect((await create(p, purgePath({ level: 'act_window' }))).status).toBe(201);
    await flaw(p);
    t.now.value = new Date(t.now.value.getTime() + 86_400_000);
    await runPaths(t.deps as never, p.org);
    expect(await loopCycle(t.deps as never, p.org)).toBe(1);
    // The server's right is « propose »: the call waits for the person, nothing purged.
    const todo = (await (await call(t, p.cookie, '/v1/todo')).json()).items as { kind: string }[];
    expect(todo.some((i) => i.kind === 'outside_proposal')).toBe(true);
    // Called once: the same signal is not called twice.
    expect(await loopCycle(t.deps as never, p.org)).toBe(0);
  });

  it('tells the chat when the tool cannot be called, and carries the call in the link', async () => {
    const p = await workshop('act');
    const actor = systemActor(p.org);
    const deps = { ...t.deps, publicUrl: 'https://pono.test' } as never;
    expect(
      await checkPath(deps, actor, purgePath({ call: { server: 'cdn', tool: 'nope' } })),
    ).toMatchObject({ verdict: 'no', reason: 'call_tool' });
    const ok = await checkPath(deps, actor, purgePath());
    expect(ok).toMatchObject({ verdict: 'yes' });
    const link = new URL((ok as { link: string }).link);
    expect(JSON.parse(link.searchParams.get('call')!)).toMatchObject({ tool: 'purge_cache' });
  });
});
