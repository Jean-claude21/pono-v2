import { randomUUID } from 'node:crypto';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { measureOf } from '../src/features/measures/catalog.js';
import { readMeasure, runLoops } from '../src/features/measures/index.js';
import { declareTool, readDeclared } from '../src/features/measures/tools.js';
import { withOrganization } from '../src/platform/db.js';
import { call, signIn, testApp, type TestApp } from './support/app.js';

/** Tools as data (124, D-129): a tool is a file; PageSpeed is the first, read with the person's key. */

let t: TestApp;
beforeAll(() => {
  t = testApp();
});
afterAll(async () => t.pool.end());

const json = (body: unknown, status = 200) =>
  Promise.resolve(
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }),
  );

/** Google's answer: one audit, both scores. */
const audit = (speed: number, accessibility: number) => ({
  lighthouseResult: {
    categories: { performance: { score: speed }, accessibility: { score: accessibility } },
  },
});

async function workshop(site: string | null = 'https://shop.example') {
  const cookie = await signIn(t, `t${randomUUID().slice(0, 8)}`);
  await call(t, cookie, '/v1/connections', {
    method: 'POST',
    body: { provider: 'code', fields: { token: 'good' } },
  });
  const name = `tool-${randomUUID().slice(0, 6)}`;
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
  if (site)
    await withOrganization(t.pool, org, (c) =>
      c.query('UPDATE projects SET production_url = $1 WHERE id = $2', [site, id]),
    );
  return { cookie, id: id as string, org };
}

describe('a tool declared as a file (124)', () => {
  it('connects with the person’s own key, checked at the tool, and refuses a bad one', async () => {
    const p = await workshop();
    const asked: string[] = [];
    t.world.tool = (url) => {
      asked.push(url);
      return url.includes('key=good') ? json(audit(0.9, 0.95)) : json({ error: 'bad key' }, 400);
    };
    const bad = await call(t, p.cookie, '/v1/connections', {
      method: 'POST',
      body: { provider: 'pagespeed', fields: { apiKey: 'nope' } },
    });
    expect(bad.status).toBeGreaterThanOrEqual(400);
    const good = await call(t, p.cookie, '/v1/connections', {
      method: 'POST',
      body: { provider: 'pagespeed', fields: { apiKey: 'good' } },
    });
    expect(good.status).toBe(201);
    expect(asked[0]).toContain('pagespeedonline');
    // The console shows it without knowing it: name, role, kind and mark come from the file.
    const listed = await (await call(t, p.cookie, '/v1/connections')).json();
    const tool = listed.available.find((a: { provider: string }) => a.provider === 'pagespeed');
    expect(tool).toMatchObject({
      kind: 'quality',
      fields: ['apiKey'],
      about: { name: 'PageSpeed Insights', kindName: { fr: 'Qualité du site' } },
    });
    expect(tool.about.mark.d.length).toBeGreaterThan(100);
  });

  it('brings its measures to the catalogue, readable once it is connected', async () => {
    const p = await workshop();
    const before = await (await call(t, p.cookie, '/v1/measures')).json();
    const speed = before.measures.find((m: { id: string }) => m.id === 'site.speed');
    expect(speed).toMatchObject({ source: 'quality', available: false, unit: 'score' });
    expect(before.tools).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: 'pagespeed', kind: 'quality' })]),
    );
    t.world.tool = () => json(audit(0.9, 0.95));
    await call(t, p.cookie, '/v1/connections', {
      method: 'POST',
      body: { provider: 'pagespeed', fields: { apiKey: 'good' } },
    });
    const after = await (await call(t, p.cookie, '/v1/measures')).json();
    expect(after.measures.find((m: { id: string }) => m.id === 'site.speed')).toMatchObject({
      available: true,
      providers: ['pagespeed'],
    });
  });

  it('reads both scores from one audit, and the slow-site loop proposes in the person’s words', async () => {
    const p = await workshop();
    let audits = 0;
    t.world.tool = (url) => {
      if (url.includes('example.com')) return json(audit(0.9, 0.95));
      audits++;
      expect(url).toContain(encodeURIComponent('https://shop.example'));
      return json(audit(0.42, 0.97));
    };
    await call(t, p.cookie, '/v1/connections', {
      method: 'POST',
      body: { provider: 'pagespeed', fields: { apiKey: 'good' } },
    });
    // The quality loops read at 5 UTC.
    t.now.value = new Date('2026-11-20T05:00:00Z');
    await runLoops(t.deps as never, p.org);
    expect(audits).toBe(1);
    const signals = await withOrganization(
      t.pool,
      p.org,
      async (c) =>
        (
          await c.query<{ kind: string; detail: Record<string, unknown> }>(
            'SELECT kind, detail FROM signals WHERE resolved_at IS NULL',
          )
        ).rows,
    );
    const slow = signals.find((s) => s.kind === 'path:site_slow');
    expect(slow?.detail).toMatchObject({
      measured: 42,
      said: {
        fr: 'Rendre le site plus rapide : vitesse mobile 42 sur 100',
        en: 'Make the site faster: mobile speed 42 out of 100',
      },
    });
    // 97 out of 100: accessible enough, nothing raised.
    expect(signals.some((s) => s.kind === 'path:accessibility_low')).toBe(false);
  });

  it('reads nothing for a project without a production address', async () => {
    const p = await workshop(null);
    t.world.tool = () => json(audit(0.9, 0.95));
    await call(t, p.cookie, '/v1/connections', {
      method: 'POST',
      body: { provider: 'pagespeed', fields: { apiKey: 'good' } },
    });
    expect(await readMeasure(t.deps as never, p.org, measureOf('site.speed')!, p.id, 1)).toBeNull();
  });

  it('reads through a tool’s own MCP server as well as over HTTP', async () => {
    const tool = declareTool({
      id: 'mcp-meter',
      kind: 'meter',
      name: 'Meter',
      role: { fr: 'Un compteur', en: 'A meter' },
      kind_name: { fr: 'Compteur', en: 'Meter' },
      why: { fr: 'Pour compter.', en: 'To count.' },
      fields: ['token'],
      verify: {
        mcp: { url: 'https://meter.test/mcp', tool: 'ping', token: '{token}' },
        account: 'Meter',
      },
      measures: [
        {
          id: 'meter.count',
          name: { fr: 'Compte', en: 'Count' },
          unit: 'count',
          read: {
            mcp: {
              url: 'https://meter.test/mcp',
              tool: 'count',
              arguments: { site: '{site}' },
              token: '{token}',
            },
            path: 'result.value',
          },
        },
      ],
    });
    let auth = '';
    const serve = async (url: string, init?: RequestInit) => {
      auth = new Headers(init?.headers).get('authorization') ?? auth;
      const server = new McpServer({ name: 'meter', version: '1' });
      server.registerTool('count', { inputSchema: {} }, () => ({
        content: [{ type: 'text', text: JSON.stringify({ result: { value: 7 } }) }],
      }));
      const transport = new WebStandardStreamableHTTPServerTransport({
        enableJsonResponse: true,
      });
      await server.connect(transport);
      return transport.handleRequest(new Request(url, init));
    };
    const n = await readDeclared(
      tool.id,
      tool.measures[0]!.read,
      { token: 'secret', site: 'https://shop.example' },
      serve as typeof fetch,
    );
    expect(n).toBe(7);
    expect(auth).toBe('Bearer secret');
  });
});
