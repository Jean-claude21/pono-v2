import { randomUUID } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { validateBrief } from '../src/features/briefs/index.js';
import { systemActor } from '../src/platform/context.js';
import { call, signIn, testApp, type TestApp } from './support/app.js';

/** Framing an idea (129, D-134): five questions, a brief validated by the person, then the launch. */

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
  if (!created.token) console.log('AGENT', JSON.stringify(created));
  return { cookie, client: await agent(created.token as string) };
}

const FRAME = {
  idea: 'Un système de gestion pour mon pressing',
  who: 'La gérante et ses deux employés, au comptoir',
  uses: ['Enregistrer un dépôt de vêtements', 'Prévenir le client quand c’est prêt'],
  criteria: ['Un dépôt s’enregistre en moins d’une minute'],
  needs: ['emails', 'errors'],
  tone: 'Simple, gros boutons',
  lang: 'fr',
};

describe('framing an idea (129)', () => {
  it('keeps the framed idea as a draft, refuses to launch it, and launches it once validated', async () => {
    const { cookie, client } = await workshop();
    const framed = (await tool(client, 'launch_project', { frame: FRAME })).body;
    expect(framed.status).toBe('draft');
    expect(framed.link).toMatch(new RegExp(`/briefs/${framed.briefId}$`));

    // It waits in À décider, in the common format (127).
    const waiting = (await (await call(t, cookie, '/v1/decisions')).json()).decisions;
    const item = waiting.find((d: { kind: string }) => d.kind === 'brief_to_validate');
    expect(item.decision.gestures[0]).toMatchObject({ href: `/briefs/${framed.briefId}` });

    const name = `pressing-${randomUUID().slice(0, 6)}`;
    const early = await tool(client, 'launch_project', {
      template: 'blank',
      name,
      briefId: framed.briefId,
    });
    expect(early.body.error.code).toBe('brief.not_validated');

    // Only the person validates, in the console; a chat cannot.
    const me = await (await call(t, cookie, '/v1/me')).json();
    await expect(
      validateBrief(t.deps as never, systemActor(me.organization.id), framed.briefId),
    ).rejects.toMatchObject({ code: 'brief.person_only' });
    const corrected = await (
      await call(t, cookie, `/v1/briefs/${framed.briefId}`, {
        method: 'PATCH',
        body: { uses: [...FRAME.uses, 'Encaisser au retrait'], avoid: 'Les menus cachés' },
      })
    ).json();
    expect(corrected.uses).toHaveLength(3);
    // Only the fields given change: the criteria and the services stay.
    expect(corrected.criteria).toEqual(FRAME.criteria);
    expect(corrected.needs).toEqual(FRAME.needs);
    const ok = await call(t, cookie, `/v1/briefs/${framed.briefId}/validate`, { method: 'POST' });
    expect((await ok.json()).status).toBe('validated');
    expect(
      (await call(t, cookie, `/v1/briefs/${framed.briefId}`, { method: 'PATCH', body: { who: 'x' } }))
        .status,
    ).toBe(409);
  });

  it('writes the validated brief as PRODUCT.md at launch, and ties it to the project', async () => {
    const { cookie, client } = await workshop();
    const framed = (await tool(client, 'launch_project', { frame: FRAME })).body;
    await call(t, cookie, `/v1/briefs/${framed.briefId}/validate`, { method: 'POST' });
    const name = `pressing-${randomUUID().slice(0, 6)}`;
    const launched = (
      await tool(client, 'launch_project', { template: 'blank', name, briefId: framed.briefId })
    ).body;
    expect(launched.projectId).toBeTruthy();
    const files = t.world.files.get(`jc/${name}`) ?? {};
    const product = Object.entries(files).find(([k]) => k === 'PRODUCT.md')?.[1] ?? '';
    expect(product).toContain('## Ce qu’on doit pouvoir y faire');
    expect(product).toContain('1. Enregistrer un dépôt de vêtements');
    expect(product).toContain('Suivi des erreurs');
    const brief = await (await call(t, cookie, `/v1/briefs/${framed.briefId}`)).json();
    expect(brief.projectId).toBe(launched.projectId);
    const again = await tool(client, 'launch_project', {
      template: 'blank',
      name: `${name}-2`,
      briefId: framed.briefId,
    });
    expect(again.body.error.code).toBe('brief.used');
  });

  it('reframes a project already launched through a pull request on PRODUCT.md', async () => {
    const { cookie } = await workshop();
    const name = `salon-${randomUUID().slice(0, 6)}`;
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
    const created = await (
      await call(t, cookie, '/v1/agents', { method: 'POST', body: { name: 'Codex', scope: 'act' } })
    ).json();
    const mine = await agent(created.token as string);
    const framed = (await tool(mine, 'launch_project', { frame: { ...FRAME, projectId: id } })).body;
    const done = await (
      await call(t, cookie, `/v1/briefs/${framed.briefId}/validate`, { method: 'POST' })
    ).json();
    expect(done.pullRequest.number).toBe(99);
    expect(t.world.opened.get(`jc/${name}`)!.files['PRODUCT.md']).toContain(`# ${name}`);
    // A brief let go leaves À décider.
    const other = (await tool(mine, 'launch_project', { frame: FRAME })).body;
    await call(t, cookie, `/v1/briefs/${other.briefId}/drop`, { method: 'POST' });
    const waiting = (await (await call(t, cookie, '/v1/decisions')).json()).decisions;
    expect(waiting.some((d: { kind: string }) => d.kind === 'brief_to_validate')).toBe(false);
  });
});
