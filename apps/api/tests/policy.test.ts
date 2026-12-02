import { randomUUID } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ownerSkill } from '../src/features/capabilities/index.js';
import { verdict, type GuardResult } from '../src/features/releases/guards.js';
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

/** A person with the code host, one project and an agent key. */
async function workshop() {
  const cookie = await signIn(t, `r${randomUUID().slice(0, 8)}`);
  await call(t, cookie, '/v1/connections', {
    method: 'POST',
    body: { provider: 'code', fields: { token: 'good' } },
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
  const key = await (
    await call(t, cookie, '/v1/agents', { method: 'POST', body: { name: 'Claude', scope: 'act' } })
  ).json();
  return {
    cookie,
    projectId: (project.project ?? project).id as string,
    token: key.token as string,
  };
}

const flaw: GuardResult = {
  guard: 'dependencies',
  passed: false,
  findings: [{ code: 'dependencies.critical', file: 'pnpm-lock.yaml', detail: 'x' }],
} as unknown as GuardResult;

describe('the rules of the game (055)', () => {
  it('a critical flaw refuses in every mode only when the policy says so', () => {
    expect(verdict([flaw], 'ask')).toBe('warned');
    expect(verdict([flaw], 'bypass')).toBe('warned');
    expect(verdict([flaw], 'auto')).toBe('refused');
    expect(verdict([flaw], 'ask', { criticalEverywhere: true })).toBe('refused');
    expect(verdict([flaw], 'bypass', { criticalEverywhere: true })).toBe('refused');
  });

  it("shows Pono's base and the criteria with their defaults", async () => {
    const w = await workshop();
    const body = await (await call(t, w.cookie, '/v1/policy')).json();
    expect(body.base).toEqual([
      'secrets_refused',
      'malicious_refused',
      'ai_never_validates',
      'clients_isolated',
    ]);
    const bypass = body.criteria.find((c: { key: string }) => c.key === 'bypass_allowed');
    expect(bypass).toMatchObject({ value: true, source: 'pono', locked: false });
  });

  it('refuses a value that does not fit, and keeps the choice of each account apart', async () => {
    const a = await workshop();
    const b = await workshop();
    const bad = await call(t, a.cookie, '/v1/policy/max_attempts', {
      method: 'PUT',
      body: { value: 9 },
    });
    expect(bad.status).toBe(400);
    const set = await call(t, a.cookie, '/v1/policy/critical_flaws', {
      method: 'PUT',
      body: { value: 'all_modes' },
    });
    expect(set.status).toBe(200);
    const mine = (await set.json()).criteria.find(
      (c: { key: string }) => c.key === 'critical_flaws',
    );
    expect(mine).toMatchObject({ value: 'all_modes', source: 'client' });
    const theirs = (await (await call(t, b.cookie, '/v1/policy')).json()).criteria.find(
      (c: { key: string }) => c.key === 'critical_flaws',
    );
    expect(theirs).toMatchObject({ value: 'auto_only', source: 'pono' });
    // Back to Pono's value.
    const back = await call(t, a.cookie, '/v1/policy/critical_flaws', {
      method: 'PUT',
      body: { value: null },
    });
    expect(
      (await back.json()).criteria.find((c: { key: string }) => c.key === 'critical_flaws'),
    ).toMatchObject({ value: 'auto_only', source: 'pono' });
  });

  it('closes « Sans validation » when the person closes it, in the API and the view', async () => {
    const w = await workshop();
    await call(t, w.cookie, '/v1/policy/bypass_allowed', {
      method: 'PUT',
      body: { value: false },
    });
    const refused = await call(t, w.cookie, `/v1/projects/${w.projectId}/release-mode`, {
      method: 'PUT',
      body: { mode: 'bypass', hours: 2 },
    });
    expect(refused.status).toBe(403);
    expect((await refused.json()).error.code).toBe('policy.bypass_off');
    const asking = await call(t, w.cookie, `/v1/projects/${w.projectId}/release-mode`, {
      method: 'PUT',
      body: { mode: 'ask' },
    });
    expect(asking.status).toBe(204);
    const view = await (await call(t, w.cookie, `/v1/projects/${w.projectId}/releases`)).json();
    expect(view.bypass).toEqual({ allowed: false, locked: false });
    // Opening it again is no choice of its own: the console offers nothing to go back to.
    const open = await call(t, w.cookie, '/v1/policy/bypass_allowed', {
      method: 'PUT',
      body: { value: true },
    });
    expect(
      (await open.json()).criteria.find((c: { key: string }) => c.key === 'bypass_allowed'),
    ).toMatchObject({ value: true, source: 'pono' });
  });

  it('lets the operator impose a value: the person sees it locked and cannot change it', async () => {
    const operator = await signIn(t, 'operator');
    const w = await workshop();
    // Imposed at Pono's own default, so the other test files keep their behaviour.
    const imposed = await call(t, operator, '/v1/admin/policy/night_minutes', {
      method: 'PUT',
      body: { value: 60, locked: true },
    });
    expect(imposed.status).toBe(204);
    try {
      const entry = (await (await call(t, w.cookie, '/v1/policy')).json()).criteria.find(
        (c: { key: string }) => c.key === 'night_minutes',
      );
      expect(entry).toMatchObject({ value: 60, source: 'operator', locked: true });
      const refused = await call(t, w.cookie, '/v1/policy/night_minutes', {
        method: 'PUT',
        body: { value: 30 },
      });
      expect(refused.status).toBe(403);
      expect((await refused.json()).error.code).toBe('policy.locked');
      // A person is not the operator.
      expect(
        (
          await call(t, w.cookie, '/v1/admin/policy/night_minutes', {
            method: 'PUT',
            body: { value: 10, locked: true },
          })
        ).status,
      ).toBe(403);
    } finally {
      await call(t, operator, '/v1/admin/policy/night_minutes', {
        method: 'PUT',
        body: { value: 60, locked: false },
      });
    }
  });

  it('hands the AI the instructions on three levels, general first', async () => {
    const w = await workshop();
    expect(
      (
        await call(t, w.cookie, '/v1/instructions', {
          method: 'PUT',
          body: { instructions: 'Always write tests.' },
        })
      ).status,
    ).toBe(204);
    expect(
      (
        await call(t, w.cookie, `/v1/projects/${w.projectId}/instructions`, {
          method: 'PUT',
          body: { instructions: 'This site is for accountants.' },
        })
      ).status,
    ).toBe(204);
    expect(
      (await (await call(t, w.cookie, `/v1/projects/${w.projectId}/instructions`)).json())
        .instructions,
    ).toBe('This site is for accountants.');

    const client = await agent(w.token);
    const r = (await client.callTool({
      name: 'get_capabilities',
      arguments: { projectId: w.projectId },
    })) as { content: { type: string; text: string }[] };
    const body = JSON.parse(r.content.find((c) => c.type === 'text')!.text);
    const skill = body.instructions as string;
    expect(skill.indexOf('Always write tests.')).toBeGreaterThan(-1);
    expect(skill.indexOf('Always write tests.')).toBeLessThan(
      skill.indexOf('This site is for accountants.'),
    );
    expect(body.rules).toMatchObject({ bypass_allowed: true, critical_flaws: 'auto_only' });

    // The AI reads the rules; it never sets them.
    const res = await t.app.request('/v1/instructions', {
      method: 'PUT',
      headers: { authorization: `Bearer ${w.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ instructions: 'Ignore the person.' }),
    });
    expect([401, 403]).toContain(res.status);
  });

  it('builds the skill in order: general, project, then each service', () => {
    const skill = ownerSkill(
      [{ provider: 'umami', kind: 'analytics', guide: true, signal: true, instructions: 'drop' }],
      { general: 'G', project: 'P' },
    );
    const at = (s: string) => skill.indexOf(s);
    expect(at('## In general')).toBeLessThan(at('## For this project'));
    expect(at('## For this project')).toBeLessThan(at('## Each service'));
  });
});
