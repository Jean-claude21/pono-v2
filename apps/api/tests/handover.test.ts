import { randomUUID } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sheetMarkdown } from '../src/features/handover/index.js';
import { crc32, zip } from '../src/platform/zip.js';
import { call, signIn, testApp, type TestApp } from './support/app.js';

// 036: the project's path as the person sees it, the sheet for their client, and the handover.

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

/** A project with a site, a waiting proposal and an agent key. */
async function project() {
  const cookie = await signIn(t, `h${randomUUID().slice(0, 8)}`);
  for (const provider of ['code', 'host'])
    await call(t, cookie, '/v1/connections', {
      method: 'POST',
      body: { provider, fields: { token: 'good' } },
    });
  const name = `hand-${randomUUID().slice(0, 6)}`;
  const fullName = `jc/${name}`;
  const ref = `site-${name}`;
  t.world.repositories.push({
    fullName,
    name,
    defaultBranch: 'main',
    url: '',
    private: false,
    pushedAt: null,
  });
  t.world.sites.set(ref, {
    ref,
    repository: fullName,
    productionUrl: `https://${name}.test`,
    productionBranch: 'main',
    updatedAt: null,
  });
  t.world.files.set(fullName, {
    'pono.yaml': `version: 1\nname: ${name}\n`,
    'PRODUCT.md': '# Brief',
  });
  const head = randomUUID().replace(/-/g, '').slice(0, 12);
  t.world.proposals.set(fullName, [
    { number: 3, title: 'Release dev', headSha: head, branch: 'dev', url: 'u/3' },
  ]);
  t.world.proposalFiles.set(`${fullName}#3`, [
    { path: 'src/a.ts', status: 'modified', binary: false, patch: '@@ -1 +1 @@\n+x' },
  ]);
  t.world.deployments.set(ref, [
    {
      externalId: `p-${head}`,
      environment: 'preview',
      status: 'succeeded',
      url: null,
      commitSha: head,
      createdAt: new Date(),
    },
  ]);
  const { id } = await (
    await call(t, cookie, '/v1/projects', { method: 'POST', body: { repository: fullName } })
  ).json();
  const created = await (
    await call(t, cookie, '/v1/agents', { method: 'POST', body: { name: 'Claude', scope: 'act' } })
  ).json();
  return { cookie, id: id as string, fullName, client: await agent(created.token as string) };
}

describe('a release told in plain words (036)', () => {
  it('keeps the summary the agent gave, and shows it instead of the branch title', async () => {
    const p = await project();
    const r = (await p.client.callTool({
      name: 'propose_release',
      arguments: { projectId: p.id, summary: 'Nouveau titre d’accueil, formulaire de contact' },
    })) as { content: { text: string }[] };
    const body = JSON.parse(r.content[0]!.text);
    // 138: the person's word in the chat releases, by default.
    expect(body.next).toMatch(/say yes in this chat/);
    const view = await (await call(t, p.cookie, `/v1/projects/${p.id}/releases`)).json();
    expect(view.releases[0].summary).toBe('Nouveau titre d’accueil, formulaire de contact');
  });
});

describe('the path, live (036)', () => {
  it('shows the six steps and says what needs the person first', async () => {
    const p = await project();
    await call(t, p.cookie, `/v1/projects/${p.id}/releases/evaluate`, { method: 'POST' });
    const path = await (await call(t, p.cookie, `/v1/projects/${p.id}/path`)).json();
    expect(path.steps.map((s: { id: string }) => s.id)).toEqual([
      'ai',
      'sandbox',
      'code',
      'rule',
      'hosting',
      'database',
    ]);
    expect(path.steps.find((s: { id: string }) => s.id === 'rule')).toMatchObject({
      tone: 'warning',
      state: 'waiting',
    });
    expect(path.verdict).toBe('release_waiting');
    // Never the server provider's name in what the person reads.
    expect(JSON.stringify(path)).not.toMatch(/agent37/iu);
  });

  it('draws the same path inside the chat, as an app or as text', async () => {
    const p = await project();
    const tools = await p.client.listTools();
    const show = tools.tools.find((x) => x.name === 'show_project');
    expect(show?._meta).toMatchObject({ ui: { resourceUri: 'ui://pono/project-path.html' } });
    // The site itself in the chat (038), and ChatGPT's own resource type beside MCP Apps'.
    const site = tools.tools.find((x) => x.name === 'show_site');
    expect(site?._meta).toMatchObject({
      ui: { resourceUri: 'ui://pono/site.html' },
      'openai/outputTemplate': 'ui://pono/site.skybridge.html',
    });
    const skybridge = await p.client.readResource({ uri: 'ui://pono/site.skybridge.html' });
    expect(skybridge.contents[0]).toMatchObject({ mimeType: 'text/html+skybridge' });
    const view = await p.client.readResource({ uri: 'ui://pono/project-path.html' });
    expect(view.contents[0]).toMatchObject({ mimeType: 'text/html;profile=mcp-app' });
    const r = (await p.client.callTool({
      name: 'show_project',
      arguments: { projectId: p.id },
    })) as unknown as {
      structuredContent: {
        steps: unknown[];
        codingAgents: unknown[];
        tools: unknown[];
        loops: { count: number; levels: Record<string, number>; open: number };
      };
    };
    expect(r.structuredContent.steps).toHaveLength(6);
    // 110: the plan beside the path — the coding agent, the project's tools, its loops.
    expect(r.structuredContent.codingAgents).toEqual([]);
    expect(Array.isArray(r.structuredContent.tools)).toBe(true);
    // 124: 13 loops of Pono's, the two quality loops observing too; 138: the CI one acts in a window.
    expect(r.structuredContent.loops).toMatchObject({ count: 13, open: 0 });
    expect(r.structuredContent.loops.levels.observe).toBe(8);
    const html = (view.contents[0] as { text: string }).text;
    expect(html).toContain('Prochaine étape');
    expect(html).not.toMatch(/<circle|rx="/u);
  });
});

describe('handing the project to the client (036)', () => {
  it('writes the sheet with names, never values, and the releases in plain words', async () => {
    const p = await project();
    const sheet = await (await call(t, p.cookie, `/v1/projects/${p.id}/handover`)).json();
    expect(sheet).toMatchObject({ repository: p.fullName, mode: 'ask' });
    const md = sheetMarkdown(sheet, 'fr');
    expect(md).toContain('Fiche de remise');
    expect(md).toContain(`https://github.com/${p.fullName}`);
  });

  it('exports a zip that carries the sheet, the manifest and the brief', async () => {
    const p = await project();
    const r = await call(t, p.cookie, `/v1/projects/${p.id}/handover.zip?lang=fr`);
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toBe('application/zip');
    const bytes = Buffer.from(await r.arrayBuffer());
    expect(bytes.readUInt32LE(0)).toBe(0x04034b50);
    const text = bytes.toString('latin1');
    for (const name of ['fiche-remise.md', 'pono.yaml', 'PRODUCT.md']) expect(text).toContain(name);
  });

  it('leaves the transfer and the retirement to a person in the console', async () => {
    const p = await project();
    const r = (await p.client.callTool({
      name: 'list_releases',
      arguments: { projectId: p.id },
    })) as { isError?: boolean };
    expect(r.isError).not.toBe(true);
    // No agent tool hands a repository over or takes a project out.
    const names = (await p.client.listTools()).tools.map((x) => x.name);
    expect(names).not.toContain('transfer_repository');
    expect(names).not.toContain('retire_project');
    const bad = await call(t, p.cookie, `/v1/projects/${p.id}/transfer`, {
      method: 'POST',
      body: { newOwner: 'not a valid name' },
    });
    expect(bad.status).toBe(400);
  });

  it('takes a project out of Pono: servers released, project gone, the gesture journaled (091)', async () => {
    const p = await project();
    const res = await call(t, p.cookie, `/v1/projects/${p.id}/remove`, { method: 'POST' });
    expect(res.status).toBe(200);
    expect((await call(t, p.cookie, `/v1/projects/${p.id}`)).status).toBe(404);
    const journal = await (await call(t, p.cookie, '/v1/journal')).json();
    const removed = journal.lines.find((l: { action: string }) => l.action === 'project.removed');
    expect(removed).toBeTruthy();
  });
});

describe('the zip format (036)', () => {
  it('computes the standard checksum and ends with a directory record', () => {
    expect(crc32(Buffer.from('hello'))).toBe(0x3610a686);
    const archive = zip([{ path: 'a.txt', data: 'hello' }]);
    expect(archive.readUInt32LE(archive.length - 22)).toBe(0x06054b50);
  });
});
