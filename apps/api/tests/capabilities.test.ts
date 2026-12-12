import { randomUUID } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { catalogLoops } from '../src/features/loops/index.js';
import { evaluate } from '../src/features/measures/index.js';
import { ownerSkill } from '../src/features/capabilities/index.js';
import { listSignals, raiseSignal, resolveSignal } from '../src/features/signals/index.js';
import { withOrganization } from '../src/platform/db.js';
import { call, signIn, testApp, type TestApp } from './support/app.js';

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
const tool = async (client: Client, name: string, args: Record<string, unknown> = {}) => {
  const r = (await client.callTool({ name, arguments: args })) as {
    content: { type: string; text: string }[];
    isError?: boolean;
  };
  return { body: JSON.parse(r.content.find((c) => c.type === 'text')!.text), isError: r.isError };
};

/** A person with the code host, a visits service, one project and an agent key. */
async function workshop() {
  const cookie = await signIn(t, `c${randomUUID().slice(0, 8)}`);
  for (const provider of ['code', 'umami'])
    await call(t, cookie, '/v1/connections', {
      method: 'POST',
      body: { provider, fields: { token: 'good' } },
    });
  const name = `site-${randomUUID().slice(0, 6)}`;
  t.world.repositories.push({
    fullName: `jc/${name}`,
    name,
    defaultBranch: 'main',
    url: '',
    private: true,
    pushedAt: null,
  });
  const project = await (
    await call(t, cookie, '/v1/projects', { method: 'POST', body: { repository: `jc/${name}` } })
  ).json();
  const connections = (await (await call(t, cookie, '/v1/connections')).json()).connections as {
    id: string;
    provider: string;
    uses: { guide: boolean; signal: boolean };
  }[];
  const umami = connections.find((c) => c.provider === 'umami')!;
  const key = await (
    await call(t, cookie, '/v1/agents', { method: 'POST', body: { name: 'Claude', scope: 'act' } })
  ).json();
  return {
    cookie,
    projectId: (project.project ?? project).id as string,
    umami,
    token: key.token as string,
  };
}

describe('activatable tools (052)', () => {
  it('guides by default, signals only when the person turns it on, with their words', async () => {
    const w = await workshop();
    expect(w.umami.uses).toEqual({ guide: true, signal: false });
    const set = await call(t, w.cookie, `/v1/connections/${w.umami.id}/uses`, {
      method: 'PUT',
      body: {
        signal: true,
        instructions: 'A drop on a sales page: propose a new headline, low priority.',
      },
    });
    expect(set.status).toBe(200);
    const caps = (
      await (await call(t, w.cookie, `/v1/projects/${w.projectId}/capabilities`)).json()
    ).capabilities;
    expect(caps).toEqual([
      expect.objectContaining({ provider: 'umami', guide: true, signal: true, overridden: false }),
    ]);
    expect(caps[0].instructions).toContain('new headline');
  });

  it('lets one project say otherwise, and forget it again', async () => {
    const w = await workshop();
    let caps = (
      await (
        await call(t, w.cookie, `/v1/projects/${w.projectId}/capabilities/umami`, {
          method: 'PUT',
          body: { guide: false },
        })
      ).json()
    ).capabilities;
    expect(caps[0]).toMatchObject({ guide: false, overridden: true });
    caps = (
      await (
        await call(t, w.cookie, `/v1/projects/${w.projectId}/capabilities/umami`, {
          method: 'PUT',
          body: { guide: null, signal: null, instructions: null },
        })
      ).json()
    ).capabilities;
    expect(caps[0]).toMatchObject({ guide: true, overridden: false });
  });

  it('gives the AI the capabilities and the instructions, never the right to change them', async () => {
    const w = await workshop();
    await call(t, w.cookie, `/v1/connections/${w.umami.id}/uses`, {
      method: 'PUT',
      body: { instructions: 'Never touch the pricing page.' },
    });
    const client = await agent(w.token);
    const got = (await tool(client, 'get_capabilities', { projectId: w.projectId })).body;
    expect(got.services[0]).toMatchObject({ provider: 'umami', guide: true });
    expect(got.instructions).toContain('Never touch the pricing page.');
    // Visits obey « guide »: off for this project, the AI may not read them.
    await call(t, w.cookie, `/v1/projects/${w.projectId}/capabilities/umami`, {
      method: 'PUT',
      body: { guide: false },
    });
    const org = (await (await call(t, w.cookie, '/v1/me')).json()).organization.id as string;
    await withOrganization(t.pool, org, (client) =>
      client.query(
        "UPDATE projects SET analytics_provider = 'umami', analytics_site = 's1' WHERE id = $1",
        [w.projectId],
      ),
    );
    const refused = await tool(client, 'read_site_metrics', { projectId: w.projectId });
    expect(refused.isError).toBe(true);
    expect(refused.body.error.code).toBe('capability.off');
    await client.close();
    // An agent key cannot set them: only the person, in the console.
    const asAgent = await t.app.request(`/v1/connections/${w.umami.id}/uses`, {
      method: 'PUT',
      headers: { authorization: `Bearer ${w.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ guide: false }),
    });
    // An agent key opens no console route at all (401); the MCP side has no such tool either.
    expect([401, 403]).toContain(asAgent.status);
  });

  it('writes the person’s instructions as a skill', () => {
    const skill = ownerSkill([
      {
        provider: 'umami',
        kind: 'analytics',
        guide: true,
        signal: false,
        instructions: 'Weekly only.',
      },
      {
        provider: 'netlify',
        kind: 'hosting',
        guide: false,
        signal: true,
        instructions: '',
      },
    ]);
    expect(skill).toContain('### umami (analytics)');
    expect(skill).toContain('Weekly only.');
    expect(skill).toContain('Guide: off. Do not read it');
  });
});

describe('signals (052)', () => {
  it('groups arrivals by fingerprint, only raises the level, and closes', async () => {
    const cookie = await signIn(t, `s${randomUUID().slice(0, 8)}`);
    const me = await (await call(t, cookie, '/v1/me')).json();
    const org = me.organization.id as string;
    const fp = `error:${randomUUID()}`;
    await withOrganization(t.pool, org, async (client) => {
      const base = {
        organizationId: org,
        projectId: null,
        source: 'glitchtip',
        kind: 'error' as const,
        fingerprint: fp,
        title: 'TypeError on /invoice',
      };
      await raiseSignal(client, { ...base, level: 'warn' });
      await raiseSignal(client, { ...base, level: 'info' });
      const third = await raiseSignal(client, { ...base, level: 'bad' });
      expect(third.occurrences).toBe(3);
      const [open] = await listSignals(client, { open: true });
      expect(open).toMatchObject({
        title: 'TypeError on /invoice',
        occurrences: 3,
        level: 'bad',
        resolved: false,
      });
      await resolveSignal(client, fp);
      expect(await listSignals(client, { open: true })).toEqual([]);
    });
    const listed = (await (await call(t, cookie, '/v1/signals')).json()).signals;
    expect(listed[0]).toMatchObject({ resolved: true });
  });

  it('calls a drop only above the noise floor (123: the visits loop is a path)', async () => {
    const loop = catalogLoops().find((l) => l.id === 'visits_drop')!;
    const run = (day: number, eight: number) =>
      evaluate(loop.condition, loop.measure, loop.windowDays, (_m, days) =>
        Promise.resolve(days === 1 ? day : eight),
      );
    // 7 days at 100 visitors, then 50: half lost.
    expect(await run(50, 750)).toMatchObject({ holds: true, figures: { change: 50 } });
    expect((await run(80, 780))!.holds).toBe(false);
    // A tiny site (5 a day) never signals.
    expect((await run(0, 35))!.holds).toBe(false);
  });
});
