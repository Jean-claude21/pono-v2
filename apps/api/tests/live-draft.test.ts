import { randomUUID } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { coverage } from '../src/features/briefs/coverage.js';
import { call, signIn, testApp, type TestApp } from './support/app.js';

/** The plan lives in the conversation (132, D-137): a live draft, gaps said, launched on the word. */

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
  const text = result.content[0]!.text;
  if (text.startsWith('MCP error')) throw new Error(text);
  return JSON.parse(text);
}

async function workshop() {
  const cookie = await signIn(t, `d${randomUUID().slice(0, 8)}`);
  await call(t, cookie, '/v1/connections', {
    method: 'POST',
    body: { provider: 'code', fields: { token: 'good' } },
  });
  const created = await (
    await call(t, cookie, '/v1/agents', { method: 'POST', body: { name: 'Claude', scope: 'act' } })
  ).json();
  return { cookie, client: await agent(created.token as string) };
}

const PLAN = {
  goal: 'Le comptoir tourne sans cahier',
  phases: [
    {
      id: 'parcours',
      title: 'Parcours complet simple',
      outcome: 'Un vêtement va du dépôt au retrait, payé, sans papier',
      features: ['Quand un client dépose, alors l’app crée un ticket numéroté'],
      exit: ['Une commande de 3 articles va du dépôt au retrait sans erreur'],
      tools: ['SMS'],
      tasks: [
        {
          id: 'depot',
          title: 'Saisir un dépôt',
          use_case: '1',
          criteria: ['En moins d’une minute'],
        },
        {
          id: 'sms',
          title: 'SMS « c’est prêt »',
          use_case: '2',
          criteria: ['Le client reçoit le SMS'],
          after: ['depot'],
        },
      ],
    },
    {
      id: 'comptoir',
      title: 'En service au comptoir',
      exit: ['Une semaine réelle sans cahier'],
      tasks: [{ id: 'hors-ligne', title: 'Le comptoir marche sans internet', use_case: '1' }],
    },
  ],
};

describe('the live draft (132)', () => {
  it('reads what a draft covers and lacks, a quick one asking less', () => {
    const empty = coverage({ track: 'complete' }, null);
    expect(empty.covered).toEqual([]);
    expect(empty.missing.map((g) => g.field)).toEqual([
      'who',
      'uses',
      'criteria',
      'problem',
      'never',
      'plan',
    ]);
    expect(
      coverage({ who: 'x', uses: ['a'], criteria: ['b'] }, null).missing.map((g) => g.field),
    ).toEqual(['plan']);
  });

  it('keeps the draft on every call, then launches it on the person’s word, phase 1 only', async () => {
    const { cookie, client } = await workshop();
    const first = await tool(client, 'launch_project', {
      draft: { idea: 'Une app pour mon pressing', track: 'complete', lang: 'fr' },
      conversation: 'La gérante : je perds les tickets papier, les clients appellent sans cesse.',
    });
    expect(first.status).toBe('draft');
    expect(first.missing.map((g: { field: string }) => g.field)).toContain('problem');

    const second = await tool(client, 'launch_project', {
      briefId: first.briefId,
      draft: {
        idea: 'Une app pour mon pressing',
        problem: 'Les tickets papier se perdent, les clients appellent pour savoir',
        who: 'La gérante et deux employés, au comptoir',
        uses: ['Enregistrer un dépôt', 'Prévenir le client quand c’est prêt'],
        criteria: ['Plus aucun ticket papier en un mois'],
        never: ['Un programme de fidélité'],
        assumptions: ['Le client a un téléphone qui reçoit les SMS'],
        plan: PLAN,
      },
    });
    expect(second.briefId).toBe(first.briefId);
    expect(second.missing).toEqual([]);
    expect(second.assumptions).toEqual(['Le client a un téléphone qui reçoit les SMS']);

    // Taken up from another chat: the draft comes back whole, conversation kept in Pono.
    const again = await tool(client, 'launch_project', { briefId: first.briefId });
    expect(again.draft.plan.phases).toHaveLength(2);
    // 134, real test: the conversation comes back too, and the assistant hears what it forgot.
    expect(again.conversation).toContain('je perds les tickets papier');
    expect(again.keep.join(' ')).toContain('needs is empty');
    const fresh = await tool(client, 'launch_project', {
      draft: { idea: 'Un site pour mon pressing', track: 'quick', lang: 'fr', needs: ['sms'] },
    });
    expect(fresh.keep).toHaveLength(1);
    expect(fresh.keep[0]).toContain('conversation');

    // « Enregistre et lance »: no console click.
    const name = `pressing-${randomUUID().slice(0, 6)}`;
    const launched = await tool(client, 'launch_project', {
      briefId: first.briefId,
      template: 'blank',
      name,
    });
    expect(launched.projectId).toBeTruthy();
    expect(launched.plan.current).toBe('parcours');
    const product = (t.world.files.get(`jc/${name}`) ?? {})['PRODUCT.md'] ?? '';
    expect(product).toContain('## Le problème');
    expect(product).toContain('- Un programme de fidélité');
    expect(product).toContain('## Suppositions à confirmer');
    const issues = t.world.issues.get(`jc/${name}`)!;
    expect(issues.map((i) => i.title)).toEqual(['Saisir un dépôt', 'SMS « c’est prêt »']);
    const file = t.world.opened.get(`jc/${name}`)!.files['.pono/plan.yaml']!;
    expect(file).toContain('current: parcours');
    expect(file).toContain('outcome: Un vêtement va du dépôt au retrait, payé, sans papier');
    expect(file).toContain('Une semaine réelle sans cahier');

    const brief = await (await call(t, cookie, `/v1/briefs/${first.briefId}`)).json();
    expect(brief.status).toBe('validated');
    const project = await tool(client, 'show_project', { projectId: launched.projectId });
    expect(project.build.current).toBe('parcours');
    expect(project.build.phases[1].state).toBe('planned');
  });
});
