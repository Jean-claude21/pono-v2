import { randomUUID } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { decisionsCard, type Card } from '../src/features/agents/cards.js';
import { call, signIn, testApp, type TestApp } from './support/app.js';

/** Every gesture in every chat (086, D-092): the same facts as a card and as text. */

let t: TestApp;
beforeAll(() => {
  t = testApp();
});
afterAll(async () => t.pool.end());

async function agent(token: string): Promise<Client> {
  const client = new Client({ name: 'any-assistant', version: '1.0.0' });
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

async function workshop() {
  const cookie = await signIn(t, `c${randomUUID().slice(0, 8)}`);
  await call(t, cookie, '/v1/connections', {
    method: 'POST',
    body: { provider: 'code', fields: { token: 'good' } },
  });
  const name = `cards-${randomUUID().slice(0, 6)}`;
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
  await call(t, cookie, '/v1/windows', { method: 'POST', body: { preset: 'night' } });
  const created = await (
    await call(t, cookie, '/v1/agents', { method: 'POST', body: { name: 'Cursor', scope: 'act' } })
  ).json();
  return { cookie, id: id as string, name, client: await agent(created.token) };
}

type Result = {
  structuredContent?: { card: Card };
  content: { text: string }[];
  isError?: boolean;
};

describe('cards in the chat (086)', () => {
  it('declares one card view, in both resource types', async () => {
    const w = await workshop();
    const { tools } = await w.client.listTools();
    for (const name of ['show_desk', 'show_planning', 'whats_waiting', 'show_task']) {
      const tool = tools.find((x) => x.name === name)!;
      expect(tool._meta).toMatchObject({
        'ui/resourceUri': 'ui://pono/card.html',
        'openai/outputTemplate': 'ui://pono/card.skybridge.html',
      });
    }
    const view = await w.client.readResource({ uri: 'ui://pono/card.html' });
    expect(view.contents[0]!.mimeType).toBe('text/html;profile=mcp-app');
    expect(JSON.stringify(view.contents[0])).toContain('tools/call');
    const openai = await w.client.readResource({ uri: 'ui://pono/card.skybridge.html' });
    expect(openai.contents[0]!.mimeType).toBe('text/html+skybridge');
  });

  it('gives the desk and the plan as a card and as the same text', async () => {
    const w = await workshop();
    const desk = (await w.client.callTool({
      name: 'show_desk',
      arguments: {},
    })) as unknown as Result;
    expect(desk.isError).toBeFalsy();
    const text = JSON.parse(desk.content[0]!.text);
    expect(text.projects.map((p: { name: string }) => p.name)).toContain(w.name);
    expect(text.autonomy).toMatchObject({ sandbox: false, window: true, tools: 0 });
    const card = desk.structuredContent!.card;
    expect(card.title).toBe('Bureau');
    expect(card.sections.map((s) => s.title)).toEqual([
      'À décider',
      'Pendant ton absence',
      'Projets',
      'Pour que ça avance sans toi',
    ]);
    expect(card.open!.href).toBe('http://console.test/');

    const plan = (await w.client.callTool({
      name: 'show_planning',
      arguments: {},
    })) as unknown as Result;
    expect(plan.isError).toBeFalsy();
    const planCard = plan.structuredContent!.card;
    expect(planCard.sections.find((s) => s.title === 'Créneaux')!.items).toHaveLength(1);
    expect(JSON.parse(plan.content[0]!.text).windows).toHaveLength(1);

    const waiting = (await w.client.callTool({
      name: 'whats_waiting',
      arguments: {},
    })) as unknown as Result;
    expect(waiting.structuredContent!.card.title).toBe('À décider');
    expect(JSON.parse(waiting.content[0]!.text)).toHaveProperty('summary');
  });

  it('puts Accept and Later on a task to decide, calling decide_task', () => {
    const card = decisionsCard(
      [
        {
          kind: 'task_to_decide',
          projectId: 'p-1',
          projectName: 'mihoney',
          detail: { number: 9, title: 'Contact form' },
          href: '/decide',
        },
        {
          kind: 'release_waiting',
          projectId: 'p-1',
          projectName: 'mihoney',
          detail: { number: 4 },
          href: '/decide',
        },
      ],
      'http://console.test',
    );
    const [task, release] = card.sections[0]!.items;
    expect(task!.actions).toEqual([
      {
        label: 'Accepter',
        tool: 'decide_task',
        args: { projectId: 'p-1', number: 9, verdict: 'accept' },
      },
      {
        label: 'Plus tard',
        tool: 'decide_task',
        args: { projectId: 'p-1', number: 9, verdict: 'later' },
      },
    ]);
    // A release is validated in the console only (087 opens it to the chat on the person's word).
    expect(release!.actions).toBeUndefined();
    expect(release!.href).toBe('http://console.test/decide');
    // 087: once the person opens releasing from a chat, the release gets its two buttons.
    const opened = decisionsCard(
      [
        {
          kind: 'release_waiting',
          projectId: 'p-1',
          projectName: 'mihoney',
          detail: { number: 4 },
          href: '/decide',
        },
      ],
      'http://console.test',
      true,
    );
    expect(opened.sections[0]!.items[0]!.actions).toEqual([
      {
        label: 'Mettre en ligne',
        tool: 'decide_release',
        args: { projectId: 'p-1', number: 4, verdict: 'approve' },
      },
      {
        label: 'Refuser',
        tool: 'decide_release',
        args: { projectId: 'p-1', number: 4, verdict: 'decline' },
      },
    ]);
  });
});

describe('the journal says which chat (088)', () => {
  it('names the assistant on what it does, and filters by origin and project', async () => {
    const w = await workshop();
    const added = (await w.client.callTool({
      name: 'add_task',
      arguments: { projectId: w.id, title: 'Page Tarifs' },
    })) as unknown as Result;
    expect(added.isError).toBeFalsy();
    const chat = await (await call(t, w.cookie, `/v1/journal?from=chat&project=${w.id}`)).json();
    const line = chat.lines.find((l: { action: string }) => l.action === 'task.added');
    expect(line).toMatchObject({ channel: 'mcp', origin: 'chat:Cursor', from: 'chat' });
    // The console's own gestures are not in the chat filter, and are in the console one.
    const console = await (await call(t, w.cookie, '/v1/journal?from=console')).json();
    expect(console.lines.length).toBeGreaterThan(0);
    expect(console.lines.every((l: { from: string }) => l.from === 'console')).toBe(true);
    expect(chat.lines.every((l: { from: string }) => l.from === 'chat')).toBe(true);
    // Paging: the lines before the last one shown.
    const all = await (await call(t, w.cookie, '/v1/journal?limit=2')).json();
    const next = await (
      await call(t, w.cookie, `/v1/journal?limit=2&before=${all.lines[1].id as string}`)
    ).json();
    expect(Number(next.lines[0].id)).toBeLessThan(Number(all.lines[1].id));
    await w.client.close();
  });
});

describe('a skill in the chat (114)', () => {
  it('shows one skill, in French, with its files and the way to open it in Pono', async () => {
    const { client } = await workshop();
    const one = (await client.callTool({
      name: 'get_skill',
      arguments: { name: 'impeccable' },
    })) as unknown as Result;
    const card = one.structuredContent!.card;
    expect(card.title).toBe('impeccable');
    expect(card.lead).toMatch(/^Concevoir un site/);
    expect(card.sections[0]!.items[0]!.text).toBe('SKILL.md');
    expect(card.open?.href).toMatch(/\/skills\/impeccable$/);
    // Every other assistant reads the instructions in the text, as before.
    expect(JSON.parse(one.content[0]!.text).body).toContain('Impeccable');
    const all = (await client.callTool({ name: 'get_skill', arguments: {} })) as unknown as Result;
    const families = all.structuredContent!.card.sections.map((s) => s.title);
    expect(families).toEqual(expect.arrayContaining(['Sûreté', 'Design']));
  });
});
