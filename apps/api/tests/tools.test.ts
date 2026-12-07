import { randomUUID } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { toolLines, toolsFor } from '../src/features/tools/index.js';
import { withOrganization } from '../src/platform/db.js';
import { call, signIn, testApp, type TestApp } from './support/app.js';

/** « For …, I use … » (077, D-083). */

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

async function project(cookie: string) {
  const name = `tl-${randomUUID().slice(0, 6)}`;
  t.world.repositories.push({
    fullName: `jc/${name}`,
    name,
    defaultBranch: 'main',
    url: '',
    private: true,
    pushedAt: null,
  });
  const p = await (
    await call(t, cookie, '/v1/projects', { method: 'POST', body: { repository: `jc/${name}` } })
  ).json();
  return (p.project ?? p).id as string;
}

describe('tools by use (077)', () => {
  it('takes over today’s connections, then the account, then a project’s exception', async () => {
    const cookie = await signIn(t, `t${randomUUID().slice(0, 8)}`);
    await call(t, cookie, '/v1/connections', {
      method: 'POST',
      body: { provider: 'code', fields: { token: 'good' } },
    });
    const a = await project(cookie);
    const b = await project(cookie);
    let view = await (await call(t, cookie, '/v1/tools')).json();
    expect(view.uses.find((u: { usage: string }) => u.usage === 'tasks').account).toEqual({
      provider: 'code',
      source: 'connection',
    });
    expect(view.uses.find((u: { usage: string }) => u.usage === 'mail').account).toBeNull();

    await call(t, cookie, '/v1/tools/mail', { method: 'PUT', body: { provider: 'resend' } });
    const r = await call(t, cookie, '/v1/tools/mail', {
      method: 'PUT',
      body: { provider: 'postmark', projectId: b },
    });
    expect(r.status).toBe(200);
    view = await r.json();
    const mail = view.uses.find((u: { usage: string }) => u.usage === 'mail');
    expect(mail.account).toEqual({ provider: 'resend', source: 'account' });
    expect(mail.projects).toEqual([{ projectId: b, provider: 'postmark' }]);
    const postmark = view.tools.find((x: { provider: string }) => x.provider === 'postmark');
    expect(postmark).toMatchObject({ connectionId: null, projects: [b], uses: ['mail'] });
    // Choosing a tool is not using it.
    expect(postmark.lastUsedAt).toBeNull();
    const resend = view.tools.find((x: { provider: string }) => x.provider === 'resend');
    expect(resend.projects).toEqual([a]);

    const org = (await (await call(t, cookie, '/v1/me')).json()).organization.id as string;
    const lines = await withOrganization(t.pool, org, async (client) => ({
      a: toolLines(await toolsFor(client, a)),
      b: toolLines(await toolsFor(client, b)),
    }));
    expect(lines.a).toContain('- Mails : resend');
    expect(lines.b).toContain('- Mails : postmark');
    expect(lines.b).toContain('- Tâches : code');

    // Clearing the exception sends the project back to the account.
    await call(t, cookie, '/v1/tools/mail', {
      method: 'PUT',
      body: { provider: null, projectId: b },
    });
    const back = await withOrganization(t.pool, org, (client) => toolsFor(client, b));
    expect(back.find((x) => x.usage === 'mail')).toEqual({
      usage: 'mail',
      provider: 'resend',
      source: 'account',
    });
  });

  it('changes what the agent sees, with no other gesture', async () => {
    const cookie = await signIn(t, `u${randomUUID().slice(0, 8)}`);
    await call(t, cookie, '/v1/connections', {
      method: 'POST',
      body: { provider: 'code', fields: { token: 'good' } },
    });
    const p = await project(cookie);
    const key = await (
      await call(t, cookie, '/v1/agents', {
        method: 'POST',
        body: { name: 'Claude', scope: 'act' },
      })
    ).json();
    const client = await agent(key.token as string);
    const read = async () =>
      JSON.parse(
        (
          (await client.callTool({ name: 'get_capabilities', arguments: { projectId: p } })) as {
            content: { type: string; text: string }[];
          }
        ).content[0]!.text,
      );
    await call(t, cookie, '/v1/tools/mail', { method: 'PUT', body: { provider: 'resend' } });
    expect((await read()).instructions).toContain('- Mails : resend');
    await call(t, cookie, '/v1/tools/mail', {
      method: 'PUT',
      body: { provider: 'brevo', projectId: p },
    });
    const got = await read();
    expect(got.instructions).toContain('- Mails : brevo');
    expect(got.instructions).not.toContain('- Mails : resend');
    expect(got.tools).toContainEqual({ usage: 'mail', provider: 'brevo', source: 'project' });
  });

  it('refuses an unknown use, and the chat cannot choose', async () => {
    const cookie = await signIn(t, `v${randomUUID().slice(0, 8)}`);
    expect(
      (await call(t, cookie, '/v1/tools/fax', { method: 'PUT', body: { provider: 'x' } })).status,
    ).toBe(404);
    expect(
      (await call(t, cookie, '/v1/tools/mail', { method: 'PUT', body: { provider: '' } })).status,
    ).toBe(400);
  });
});
