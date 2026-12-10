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

  it('refuses a use that is not a short name, and an empty tool', async () => {
    const cookie = await signIn(t, `v${randomUUID().slice(0, 8)}`);
    expect(
      (await call(t, cookie, '/v1/tools/Not%20A%20Use', { method: 'PUT', body: { provider: 'x' } }))
        .status,
    ).toBe(404);
    expect(
      (await call(t, cookie, '/v1/tools/mail', { method: 'PUT', body: { provider: '' } })).status,
    ).toBe(400);
  });

  it('takes the person’s own use and instruction to the agent, on one line (092)', async () => {
    const cookie = await signIn(t, `w${randomUUID().slice(0, 8)}`);
    await call(t, cookie, '/v1/connections', {
      method: 'POST',
      body: { provider: 'code', fields: { token: 'good' } },
    });
    const p = await project(cookie);
    const r = await call(t, cookie, '/v1/tools/suivi-du-temps', {
      method: 'PUT',
      body: {
        provider: 'toggl',
        label: 'Suivi du temps',
        note: 'Note chaque tâche finie dans Toggl,\n## avec le nom du projet.',
      },
    });
    expect(r.status).toBe(200);
    const view = await r.json();
    expect(view.uses.find((u: { usage: string }) => u.usage === 'suivi-du-temps')).toMatchObject({
      label: 'Suivi du temps',
      custom: true,
      account: { provider: 'toggl', source: 'account' },
    });
    const org = (await (await call(t, cookie, '/v1/me')).json()).organization.id as string;
    const lines = await withOrganization(t.pool, org, async (client) =>
      toolLines(await toolsFor(client, p)),
    );
    expect(lines).toContain(
      '- Suivi du temps : toggl (consigne : Note chaque tâche finie dans Toggl, ## avec le nom du projet.)',
    );
    // A note never opens a heading of its own in the agent's sheet.
    expect(lines).not.toMatch(/^## avec/mu);

    // Its own wording for a project too, and cleared with the tool.
    await call(t, cookie, '/v1/tools/suivi-du-temps', {
      method: 'PUT',
      body: { provider: 'clockify', projectId: p, note: 'Projet facturé à l’heure.' },
    });
    const forP = await withOrganization(t.pool, org, (client) => toolsFor(client, p));
    expect(forP.find((x) => x.usage === 'suivi-du-temps')).toEqual({
      usage: 'suivi-du-temps',
      label: 'Suivi du temps',
      provider: 'clockify',
      source: 'project',
      note: 'Projet facturé à l’heure.',
    });
    await call(t, cookie, '/v1/tools/suivi-du-temps', { method: 'PUT', body: { provider: null } });
    await call(t, cookie, '/v1/tools/suivi-du-temps', {
      method: 'PUT',
      body: { provider: null, projectId: p },
    });
    const gone = await (await call(t, cookie, '/v1/tools')).json();
    expect(gone.uses.some((u: { usage: string }) => u.usage === 'suivi-du-temps')).toBe(false);
  });

  it('108: a tool linked by its own server is linked, and one gesture takes a tool out of everywhere', async () => {
    const cookie = await signIn(t, `t${randomUUID().slice(0, 8)}`);
    await call(t, cookie, '/v1/connections', {
      method: 'POST',
      body: { provider: 'code', fields: { token: 'good' } },
    });
    const p = await project(cookie);
    await call(t, cookie, '/v1/tools/tasks', { method: 'PUT', body: { provider: 'Trello' } });
    await call(t, cookie, '/v1/tools/mail', { method: 'PUT', body: { provider: 'trello.com' } });
    await call(t, cookie, '/v1/tools/mail', {
      method: 'PUT',
      body: { provider: 'Trello', projectId: p },
    });
    await call(t, cookie, '/v1/tools/visits', { method: 'PUT', body: { provider: 'Plausible' } });
    let view = await (await call(t, cookie, '/v1/tools')).json();
    // Three spellings, one tool, one card; named only.
    const trello = view.tools.filter((x: { provider: string }) => /trello/iu.test(x.provider));
    expect(trello).toHaveLength(1);
    expect(trello[0]).toMatchObject({ connectionId: null, outsideId: null, projects: [p] });
    expect(trello[0].uses.sort()).toEqual(['mail', 'tasks']);

    // Linked through its own MCP server: the same card says so.
    const org = (await (await call(t, cookie, '/v1/me')).json()).organization.id as string;
    const me = (await (await call(t, cookie, '/v1/me')).json()).person.id as string;
    const server = await withOrganization(t.pool, org, async (client) => {
      const r = await client.query<{ id: string }>(
        `INSERT INTO outside_servers (organization_id, name, url, auth, status, created_by)
         VALUES ($1, 'trello', 'https://mcp.example.com/trello', 'key', 'active', $2) RETURNING id`,
        [org, me],
      );
      return r.rows[0]!.id;
    });
    view = await (await call(t, cookie, '/v1/tools')).json();
    const card = view.tools.find((x: { provider: string }) => /trello/iu.test(x.provider));
    expect(card.outsideId).toBe(server);

    // Out of every use, for the account and the project; the other tools and the server stay.
    const r = await call(t, cookie, '/v1/tools/by-name/trello', { method: 'DELETE' });
    expect(r.status).toBe(200);
    view = await r.json();
    // Tasks fall back on the connected code host, as before any choice.
    expect(view.uses.find((u: { usage: string }) => u.usage === 'tasks').account).toEqual({
      provider: 'code',
      source: 'connection',
    });
    const mail = view.uses.find((u: { usage: string }) => u.usage === 'mail');
    expect(mail.account).toBeNull();
    expect(mail.projects).toEqual([]);
    expect(view.uses.find((u: { usage: string }) => u.usage === 'visits').account).toMatchObject({
      provider: 'Plausible',
    });
    // Still linked, so still listed: cutting the server is its own gesture.
    expect(view.tools.find((x: { provider: string }) => /trello/iu.test(x.provider))).toMatchObject(
      {
        outsideId: server,
        uses: [],
      },
    );
  });
});
