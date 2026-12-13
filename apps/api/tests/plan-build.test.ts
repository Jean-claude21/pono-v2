import { randomUUID } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { validatePlan } from '../src/features/plan-build/index.js';
import { systemActor } from '../src/platform/context.js';
import { call, signIn, testApp, type TestApp } from './support/app.js';

/** A plan proposed from the brief, validated, then built (130, D-135). */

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
  };
  return JSON.parse(result.content[0]!.text);
}

const USES = [
  'Enregistrer un dépôt de vêtements',
  'Prévenir le client quand c’est prêt',
  'Encaisser au retrait',
];

/** A project launched from a validated brief (129), as the chat does it. */
async function launched() {
  const cookie = await signIn(t, `p${randomUUID().slice(0, 8)}`);
  await call(t, cookie, '/v1/connections', {
    method: 'POST',
    body: { provider: 'code', fields: { token: 'good' } },
  });
  const created = await (
    await call(t, cookie, '/v1/agents', { method: 'POST', body: { name: 'Claude', scope: 'act' } })
  ).json();
  const client = await agent(created.token as string);
  const framed = await tool(client, 'launch_project', {
    frame: { idea: 'Gestion de pressing', who: 'La gérante', uses: USES, lang: 'fr' },
  });
  await call(t, cookie, `/v1/briefs/${framed.briefId}/validate`, { method: 'POST' });
  const name = `pressing-${randomUUID().slice(0, 6)}`;
  const project = await tool(client, 'launch_project', {
    template: 'blank',
    name,
    briefId: framed.briefId,
  });
  const me = await (await call(t, cookie, '/v1/me')).json();
  return { cookie, client, name, id: project.projectId as string, org: me.organization.id };
}

const PLAN = {
  goal: 'Le comptoir tourne sans papier',
  phases: [
    {
      id: 'comptoir',
      title: 'Le comptoir',
      tasks: [
        {
          id: 'depot',
          title: 'Saisir un dépôt',
          use_case: '1',
          criteria: ['Un dépôt en une minute'],
        },
        {
          id: 'retrait',
          title: 'Encaisser au retrait',
          use_case: 'Encaisser au retrait',
          criteria: ['Le paiement est noté'],
          after: ['depot'],
        },
      ],
    },
    {
      id: 'clients',
      title: 'Les clients',
      tasks: [
        {
          id: 'pret',
          title: 'Email « c’est prêt »',
          use_case: '2',
          criteria: ['Le client reçoit un email'],
          after: ['depot'],
        },
      ],
    },
  ],
};

describe('a plan from the brief, then the build (130, 132)', () => {
  it('says what a plan leaves out instead of refusing it', async () => {
    const p = await launched();
    const short = await tool(p.client, 'add_task', {
      projectId: p.id,
      plan: { phases: [{ id: 'a', title: 'A', tasks: [PLAN.phases[0]!.tasks[0]] }] },
    });
    expect(short.status).toBe('draft');
    expect(short.gaps.uncovered).toEqual([USES[1], USES[2]]);
    const stranger = await tool(p.client, 'add_task', {
      projectId: p.id,
      plan: {
        phases: [
          ...PLAN.phases,
          { id: 'x', title: 'X', tasks: [{ id: 'y', title: 'Livraison', use_case: 'Livrer' }] },
        ],
      },
    });
    expect(stranger.gaps.unknown).toEqual(['Livrer']);
    expect(stranger.gaps.withoutCriteria).toEqual(['y']);
  });

  it('starts the first phase on the person’s word, then the next one when they say so', async () => {
    const p = await launched();
    const proposed = await tool(p.client, 'add_task', { projectId: p.id, plan: PLAN });
    expect(proposed.status).toBe('draft');
    expect(proposed.link).toMatch(new RegExp(`/plans/${proposed.planId}$`));
    expect(t.world.issues.get(`jc/${p.name}`) ?? []).toHaveLength(0);

    const waiting = (await (await call(t, p.cookie, '/v1/decisions')).json()).decisions;
    expect(waiting.find((d: { kind: string }) => d.kind === 'plan_to_validate')).toBeTruthy();

    // The chat relays the person's yes (132): no channel is refused. The cashing waits.
    const done = await validatePlan(t.deps as never, systemActor(p.org), proposed.planId, {
      keep: ['depot', 'pret'],
    });
    expect(done.status).toBe('validated');
    expect(done.current).toBe('comptoir');
    // One phase at a time: only the counter's task is opened.
    let issues = t.world.issues.get(`jc/${p.name}`)!;
    expect(issues.map((i) => i.title)).toEqual(['Saisir un dépôt']);
    const file = t.world.opened.get(`jc/${p.name}`)!.files['.pono/plan.yaml']!;
    expect(file).toContain('current: comptoir');
    expect(file).toContain('use_case: Enregistrer un dépôt de vêtements');
    expect(file).toContain(`issue: ${issues[0]!.number}`);
    expect(file).not.toContain('Encaisser');

    let build = (await (await call(t, p.cookie, `/v1/projects/${p.id}/build`)).json()).build;
    expect(build.phases.map((x: { state: string }) => x.state)).toEqual(['running', 'planned']);
    expect(build.next).toBeNull();

    // The counter's task is closed: the phase is done, the next one is named.
    t.world.issues.set(`jc/${p.name}`, []);
    build = (await (await call(t, p.cookie, `/v1/projects/${p.id}/build`)).json()).build;
    expect(build.phases[0].state).toBe('done');
    expect(build.next).toBe('clients');

    // On the person's word, the chat starts it.
    const next = await tool(p.client, 'add_task', { projectId: p.id, phase: 'clients' });
    expect(next.error).toBeUndefined();
    expect(next.build.current).toBe('clients');
    issues = t.world.issues.get(`jc/${p.name}`)!;
    expect(issues.map((i) => i.title)).toEqual(['Email « c’est prêt »']);
    expect(issues[0]!.body).toContain("Cas d'usage : Prévenir le client quand c’est prêt");
  });

  it('starts a phase even when the code host does not list the new tasks yet (134)', async () => {
    const p = await launched();
    const proposed = await tool(p.client, 'add_task', { projectId: p.id, plan: PLAN });
    t.world.listLag = true;
    try {
      const done = await validatePlan(t.deps as never, systemActor(p.org), proposed.planId, {});
      expect(done.status).toBe('validated');
      const issues = t.world.issues.get(`jc/${p.name}`)!;
      expect(issues.map((i) => i.title)).toEqual(['Saisir un dépôt', 'Encaisser au retrait']);
    } finally {
      t.world.listLag = false;
    }
  });

  it('starts the proposed plan on the person’s word in the chat, as Pono tells the assistant (134)', async () => {
    const p = await launched();
    const proposed = await tool(p.client, 'add_task', { projectId: p.id, plan: PLAN });
    expect(proposed.next).toContain('phase');
    const latest = await tool(p.client, 'add_task', { projectId: p.id, plan: PLAN });
    const started = await tool(p.client, 'add_task', {
      projectId: p.id,
      plan: PLAN,
      phase: 'comptoir',
    });
    // The plan that runs is the last one proposed; the first proposal stops waiting.
    const first = await (await call(t, p.cookie, `/v1/plans/${proposed.planId}`)).json();
    expect(first.status).toBe('dropped');
    const last = await (await call(t, p.cookie, `/v1/plans/${latest.planId}`)).json();
    expect(last.status).toBe('validated');
    expect(started.error).toBeUndefined();
    expect(started.build.current).toBe('comptoir');
    expect(t.world.issues.get(`jc/${p.name}`)!.map((i) => i.title)).toEqual([
      'Saisir un dépôt',
      'Encaisser au retrait',
    ]);
    const waiting = (await (await call(t, p.cookie, '/v1/decisions')).json()).decisions;
    expect(waiting.find((d: { kind: string }) => d.kind === 'plan_to_validate')).toBeFalsy();
  });
});
