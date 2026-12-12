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

describe('a plan from the brief, then the build (130)', () => {
  it('refuses a plan that leaves a use without a task, or serves a use the brief does not name', async () => {
    const p = await launched();
    const short = await tool(p.client, 'add_task', {
      projectId: p.id,
      plan: { phases: [{ id: 'a', title: 'A', tasks: [PLAN.phases[0]!.tasks[0]] }] },
    });
    expect(short.error.code).toBe('plan.uses_uncovered');
    expect(short.error.detail.missing).toEqual([USES[1], USES[2]]);
    const stranger = await tool(p.client, 'add_task', {
      projectId: p.id,
      plan: {
        phases: [
          ...PLAN.phases,
          {
            id: 'x',
            title: 'X',
            tasks: [{ id: 'y', title: 'Livraison', use_case: 'Livrer', criteria: ['ok'] }],
          },
        ],
      },
    });
    expect(stranger.error.code).toBe('plan.unknown_use');
  });

  it('keeps the plan for the person, then adds the kept tasks in order and writes the plan in a pull request', async () => {
    const p = await launched();
    const proposed = await tool(p.client, 'add_task', { projectId: p.id, plan: PLAN });
    expect(proposed.status).toBe('draft');
    expect(proposed.link).toMatch(new RegExp(`/plans/${proposed.planId}$`));
    expect(t.world.issues.get(`jc/${p.name}`) ?? []).toHaveLength(0);

    const waiting = (await (await call(t, p.cookie, '/v1/decisions')).json()).decisions;
    expect(waiting.find((d: { kind: string }) => d.kind === 'plan_to_validate')).toBeTruthy();

    // A chat never validates.
    await expect(
      validatePlan(t.deps as never, systemActor(p.org), proposed.planId, {}),
    ).rejects.toMatchObject({ code: 'plan.person_only' });

    // The person keeps the deposit and the email; the cashing waits.
    const done = await (
      await call(t, p.cookie, `/v1/plans/${proposed.planId}/validate`, {
        method: 'POST',
        body: { keep: ['depot', 'pret'] },
      })
    ).json();
    expect(done.status).toBe('validated');
    const issues = t.world.issues.get(`jc/${p.name}`)!;
    expect(issues.map((i) => i.title)).toEqual(['Saisir un dépôt', 'Email « c’est prêt »']);
    expect(issues[1]!.body).toContain("Cas d'usage : Prévenir le client quand c’est prêt");
    const file = t.world.opened.get(`jc/${p.name}`)!.files['.pono/plan.yaml']!;
    expect(file).toContain('use_case: Enregistrer un dépôt de vêtements');
    expect(file).toContain(`issue: ${issues[0]!.number}`);
    expect(file).not.toContain('Encaisser');

    // The email waits for the deposit.
    const tasks = (await (await call(t, p.cookie, `/v1/projects/${p.id}/tasks`)).json()).tasks;
    const email = tasks.find((x: { number: number }) => x.number === issues[1]!.number);
    expect(email.plan.after).toEqual([issues[0]!.number]);

    // Read by use: nothing done yet; a closed task counts as done.
    const by = (u: { use: string }[], use: string) =>
      u.find((x) => x.use === use) as never as {
        done: number;
        tasks: { state: string | null }[];
      };
    let build = (await (await call(t, p.cookie, `/v1/projects/${p.id}/build`)).json()).build;
    expect(by(build.uses, USES[0]!).done).toBe(0);
    t.world.issues.set(
      `jc/${p.name}`,
      issues.filter((i) => i.number !== issues[0]!.number),
    );
    build = (await (await call(t, p.cookie, `/v1/projects/${p.id}/build`)).json()).build;
    expect(by(build.uses, USES[0]!).done).toBe(1);
    expect(by(build.uses, USES[2]!).tasks).toHaveLength(0);
  });
});
