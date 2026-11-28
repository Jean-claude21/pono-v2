import { randomUUID } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { designFindings, type PageFacts } from '../src/features/devloop/shot.js';
import { declaredDemo, demoGuard } from '../src/features/releases/guards.js';
import { readManifest } from '../src/features/manifest/domain.js';
import { call, signIn, testApp, type TestApp } from './support/app.js';

// 035: what makes a launched site the person's own, and keeps the template's demonstration offline.

let t: TestApp;
beforeAll(() => {
  t = testApp();
});
afterAll(async () => t.pool.end());

async function agent(token: string): Promise<Client> {
  const client = new Client({ name: 'test-agent', version: '1.0.0' });
  await client.connect(
    new StreamableHTTPClientTransport(new URL('http://pono.test/mcp'), {
      requestInit: { headers: { authorization: `Bearer ${token}` } },
      fetch: (url, init) =>
        Promise.resolve(
          t.app.request(String(url).replace('http://pono.test', ''), init as RequestInit),
        ),
    }),
  );
  return client;
}

async function tool(client: Client, name: string, args: Record<string, unknown> = {}) {
  const r = (await client.callTool({ name, arguments: args })) as {
    content: { type: string; text?: string }[];
    isError?: boolean;
  };
  const text = r.content.find((c) => c.type === 'text')?.text ?? '{}';
  return { error: r.isError === true, body: JSON.parse(text) };
}

async function workshop() {
  const cookie = await signIn(t, `v${randomUUID().slice(0, 8)}`);
  for (const provider of ['code', 'host'])
    await call(t, cookie, '/v1/connections', {
      method: 'POST',
      body: { provider, fields: { token: 'good' } },
    });
  const created = await (
    await call(t, cookie, '/v1/agents', { method: 'POST', body: { name: 'Claude', scope: 'act' } })
  ).json();
  return { cookie, client: await agent(created.token as string) };
}

const facts = (over: Partial<PageFacts> = {}): PageFacts => ({
  title: 'Cabinet Ama',
  description: 'Droit des affaires et de la famille.',
  lang: 'fr',
  h1Font: 'Fraunces, serif',
  bodyFont: 'Inter, sans-serif',
  fontsLoaded: ['Fraunces', 'Inter'],
  overflow: false,
  imagesWithoutAlt: 0,
  h1Count: 1,
  text: 'Cabinet Ama · Droit des affaires',
  ...over,
});

describe('the brief and the next steps at launch (035)', () => {
  it('writes PRODUCT.md from the conversation and declares the demonstration to replace', async () => {
    const w = await workshop();
    const name = `cab-${randomUUID().slice(0, 6)}`;
    const launched = await tool(w.client, 'launch_project', {
      template: 'site',
      name,
      brief: '## For whom\nA law firm: business and family law.\n\n## Tone\nSober, reassuring.',
    });
    expect(launched.error).toBe(false);
    const files = t.world.files.get(`jc/${name}`)!;
    expect(files['PRODUCT.md']).toContain('A law firm: business and family law.');
    const manifest = readManifest(files['pono.yaml']!);
    expect(manifest.ok && manifest.manifest.release?.demo?.markers).toContain('Atelier Lumière');
    expect(launched.body.next.join(' ')).toMatch(/PRODUCT\.md/);
    expect(launched.body.next.join(' ')).toMatch(/review_design/);
  });

  it('asks for a brief when none was given', async () => {
    const w = await workshop();
    const launched = await tool(w.client, 'launch_project', {
      template: 'site',
      name: `nob-${randomUUID().slice(0, 6)}`,
    });
    expect(launched.body.next[0]).toMatch(/No brief was given/);
  });
});

describe('the template’s demonstration never goes live (035)', () => {
  it('finds a marker in a declared file, names the file and line', () => {
    const r = demoGuard(
      [
        {
          path: 'src/content.ts',
          content: "export const site = {\n  name: 'Atelier Lumière',\n};",
        },
      ],
      ['Atelier Lumière', '4,9/5'],
    );
    expect(r).toMatchObject({ guard: 'demo', passed: false });
    expect(r.findings[0]).toMatchObject({
      file: 'src/content.ts',
      line: 2,
      what: 'Atelier Lumière',
    });
    expect(
      demoGuard([{ path: 'src/content.ts', content: "name: 'Cabinet Ama'" }], ['Atelier Lumière']),
    ).toMatchObject({ passed: true });
  });

  it('reads the demonstration a manifest declares', () => {
    expect(
      declaredDemo(
        'version: 1\nname: x\nrelease:\n  demo:\n    files: [src/content.ts]\n    markers: [Atelier Lumière]\n',
      ),
    ).toEqual({ files: ['src/content.ts'], markers: ['Atelier Lumière'] });
    expect(declaredDemo(null)).toBeNull();
  });
});

describe('a look at the page as the person sees it (035)', () => {
  it('reports the browser defaults, a page wider than the phone and the demonstration left', () => {
    const codes = designFindings(
      [
        { device: 'desktop', facts: facts({ fontsLoaded: [], text: 'Atelier Lumière 4,9/5' }) },
        { device: 'mobile', facts: facts({ overflow: true }) },
      ],
      ['Atelier Lumière', '4,9/5'],
    ).map((f) => f.code);
    expect(codes).toEqual(
      expect.arrayContaining(['design.system_fonts', 'design.overflow', 'design.demo_left']),
    );
  });

  it('finds nothing to say about a finished page', () => {
    expect(designFindings([{ device: 'desktop', facts: facts() }], ['Atelier Lumière'])).toEqual(
      [],
    );
  });
});

describe('what is missing, and tools that forgive a format (035)', () => {
  it('names the email key a contact form needs, to ask with request_variable', async () => {
    const w = await workshop();
    const name = `mail-${randomUUID().slice(0, 6)}`;
    const launched = await tool(w.client, 'launch_project', { template: 'site', name });
    const missing = await tool(w.client, 'what_is_missing', {
      projectId: launched.body.projectId,
    });
    expect(missing.body.goals).toEqual(expect.arrayContaining(['publish', 'emails']));
    const key = missing.body.missing.find((m: { kind: string }) => m.kind === 'variable');
    expect(key.variable.anyOf).toContain('RESEND_API_KEY');
    expect(missing.body.say).toMatch(/request_variable/);
  });

  it('refuses an edit without a change in plain words', async () => {
    const w = await workshop();
    const r = await tool(w.client, 'edit_file', { projectId: randomUUID(), path: 'a.ts' });
    expect(r.error).toBe(true);
    expect(r.body.error.code).toBe('request.invalid');
  });

  it('refuses a forged shared link without saying more', async () => {
    const r = await t.app.request('/s/not-a-real-link');
    expect(r.status).toBe(404);
    expect(((await r.json()) as { error: { code: string } }).error.code).toBe('share.invalid');
  });
});
