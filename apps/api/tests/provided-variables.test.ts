import { randomUUID } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { recognize } from '../src/features/agents/recognize.js';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runCommand } from '../src/features/devloop/code.js';
import { envFileCommand, LOAD_ENV } from '../src/features/devloop/domain.js';
import { linkTools, type RoadmapPhase } from '../src/features/roadmap/index.js';
import { call, signIn, testApp, type TestApp } from './support/app.js';

/**
 * What the full real test found (136, D-141): the person was asked for « the database address » and
 * « the key that protects sign-ins ». Pono now makes them; the work done in the chat moves the plan's
 * tasks; the roadmap's file is the plan Pono holds; a sleeping preview wakes; « le cahier du
 * pressing » finds cahier-de-pressing.
 */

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
  return { text: result.content[0]!.text, json: JSON.parse(result.content[0]!.text) };
}

const connect = (cookie: string, provider: string) =>
  call(t, cookie, '/v1/connections', {
    method: 'POST',
    body: { provider, fields: { token: 'good' } },
  });

/** A person with code, hosting and a database tool linked, and their assistant. */
async function person() {
  const cookie = await signIn(t, `v${randomUUID().slice(0, 8)}`);
  for (const provider of ['code', 'host', 'db']) await connect(cookie, provider);
  const created = await (
    await call(t, cookie, '/v1/agents', { method: 'POST', body: { name: 'Codex', scope: 'act' } })
  ).json();
  return { cookie, client: await agent(created.token as string) };
}

const variables = async (cookie: string, id: string) =>
  (await (await call(t, cookie, `/v1/projects/${id}/variables`)).json()).variables as {
    name: string;
    set: boolean;
    origin: string;
  }[];

describe('variables Pono fills itself (136)', () => {
  it('gives a project that keeps data its own database at launch, without asking anyone', async () => {
    const p = await person();
    const name = `cahier-${randomUUID().slice(0, 6)}`;
    const launched = await tool(p.client, 'launch_project', {
      draft: {
        lang: 'fr',
        idea: 'Un cahier de pressing partagé sur deux téléphones',
        who: 'La gérante et son employée',
        uses: ['Enregistrer un dépôt', 'Voir ce qui est prêt'],
        needs: ['database'],
      },
      conversation: '« Awa doit voir la même chose sur son téléphone »',
    });
    const project = await tool(p.client, 'launch_project', {
      briefId: launched.json.briefId,
      template: 'blank',
      name,
    });
    expect(project.json.database).toMatchObject({ provided: 'DATABASE_URL', provider: 'db' });
    expect(t.world.provisioned).toContain(name);
    // Values never come back: not in the answer, not in the list.
    expect(project.text).not.toMatch(/secret@/u);
    const list = await variables(p.cookie, project.json.projectId);
    expect(list).toContainEqual(
      expect.objectContaining({ name: 'DATABASE_URL', set: true, origin: 'database' }),
    );
    const detail = await (await call(t, p.cookie, `/v1/projects/${project.json.projectId}`)).json();
    expect(JSON.stringify(detail)).not.toMatch(/secret@/u);
  });

  it('sends the values again before a release when the hosting refused them (137)', async () => {
    const p = await person();
    const name = `renvoi-${randomUUID().slice(0, 6)}`;
    const id = (await tool(p.client, 'launch_project', { template: 'blank', name })).json
      .projectId as string;
    await tool(p.client, 'request_variable', {
      projectId: id,
      name: 'BETTER_AUTH_SECRET',
      reason: 'Protège les connexions',
      from: 'generated',
    });
    t.world.variablesRefused = true;
    try {
      expect((await tool(p.client, 'put_online', { projectId: id })).json.created).toBe(true);
      const site = () => [...t.world.siteVariables.entries()].find(([ref]) => ref.startsWith(name));
      expect(site()).toBeUndefined();
      const refused = await tool(p.client, 'propose_release', { projectId: id });
      expect(refused.json.variables).toMatch(/refused/u);
      t.world.variablesRefused = false;
      const sent = await tool(p.client, 'propose_release', { projectId: id });
      expect(sent.json.variables).toBeUndefined();
      expect(site()![1].map((v) => v.name)).toEqual(['BETTER_AUTH_SECRET']);
    } finally {
      t.world.variablesRefused = false;
    }
  });

  it('generates a secret, never asks for it, and sends both values to the site when it is made', async () => {
    const p = await person();
    const name = `essai-${randomUUID().slice(0, 6)}`;
    const id = (await tool(p.client, 'launch_project', { template: 'blank', name })).json
      .projectId as string;
    const secret = await tool(p.client, 'request_variable', {
      projectId: id,
      name: 'BETTER_AUTH_SECRET',
      reason: 'Protège les connexions',
      from: 'generated',
    });
    expect(secret.json).toMatchObject({ provided: 'BETTER_AUTH_SECRET', from: 'generated' });
    expect(secret.json.next).toMatch(/start_dev/u);
    const db = await tool(p.client, 'request_variable', {
      projectId: id,
      name: 'DATABASE_URL',
      reason: 'Les dépôts partagés',
      from: 'database',
    });
    expect(db.json).toMatchObject({ provided: 'DATABASE_URL', from: 'database', hosting: false });
    // Nothing waits for the person: no request shows in the console.
    expect((await variables(p.cookie, id)).every((v) => v.set)).toBe(true);

    const online = await tool(p.client, 'put_online', { projectId: id });
    expect(online.json.created).toBe(true);
    const held = [...t.world.siteVariables.entries()].find(([ref]) => ref.startsWith(name));
    expect(held).toBeDefined();
    const byName = new Map(held![1].map((v) => [v.name, v]));
    expect(byName.get('DATABASE_URL')).toMatchObject({
      production: `postgres://owner:prod-secret@main.${name}.db.test/app`,
      development: `postgres://owner:dev-secret@dev.${name}.db.test/app`,
    });
    const auth = byName.get('BETTER_AUTH_SECRET')!;
    expect(auth.production).not.toBe(auth.development);
    expect(auth.production.length).toBeGreaterThan(30);

    // Made again later (a person replaces it in the console): development only, never production.
    await call(t, p.cookie, `/v1/projects/${id}/variables/BETTER_AUTH_SECRET`, {
      method: 'PUT',
      body: { value: 'typed-by-the-person' },
    });
    expect(
      (await variables(p.cookie, id)).find((v) => v.name === 'BETTER_AUTH_SECRET')!.origin,
    ).toBe('person');
  });

  it('says what to link when no database tool can make a database', async () => {
    const cookie = await signIn(t, `w${randomUUID().slice(0, 8)}`);
    await connect(cookie, 'code');
    const created = await (
      await call(t, cookie, '/v1/agents', { method: 'POST', body: { name: 'C', scope: 'act' } })
    ).json();
    const client = await agent(created.token as string);
    const id = (
      await tool(client, 'launch_project', {
        template: 'blank',
        name: `nodb-${randomUUID().slice(0, 6)}`,
      })
    ).json.projectId as string;
    const refused = await tool(client, 'request_variable', {
      projectId: id,
      name: 'DATABASE_URL',
      reason: 'x',
      from: 'database',
    });
    expect(refused.json.error.code).toBe('database.not_connected');
  });
});

describe('the work done in the chat moves the plan (136)', () => {
  it('starts the tasks a push advances, and leaves a task further along where it is', async () => {
    const p = await person();
    const id = (
      await tool(p.client, 'launch_project', {
        template: 'blank',
        name: `taches-${randomUUID().slice(0, 6)}`,
      })
    ).json.projectId as string;
    const a = (await tool(p.client, 'add_task', { projectId: id, title: 'Saisir un dépôt' })).json;
    // The project's sandbox (made at launch) has one changed file, and pushes it.
    t.world.shell = (command) =>
      command.includes('git diff --cached')
        ? { exitCode: 0, stdout: '{"path":"src/a.ts","content":"export {}"}\n', stderr: '' }
        : { exitCode: 0, stdout: 'abc1234\n', stderr: '' };
    const pushed = await tool(p.client, 'push_changes', {
      projectId: id,
      message: 'Saisie des dépôts',
      tasks: [a.number, 999],
    });
    t.world.shell = () => ({ exitCode: 0, stdout: '', stderr: '' });
    expect(pushed.json.pushed).toBe(true);
    expect(pushed.json.tasks).toEqual([
      { number: a.number, state: 'running' },
      { number: 999, state: null },
    ]);
    const tasks = (await tool(p.client, 'show_task', { projectId: id, number: a.number })).json;
    expect(tasks.state ?? tasks.task?.state).toBe('running');
  });
});

describe('the roadmap and the resume say the same plan (136)', () => {
  it('names the tool linked for each use a phase needs, and keeps the names it does not know', () => {
    const phases = [
      {
        tools: [
          { name: 'Base de données' },
          { name: 'Hébergement' },
          { name: 'Neon' },
          { name: 'Carnet papier' },
        ],
      },
    ];
    const linked = linkTools(phases as unknown as RoadmapPhase[], [
      { usage: 'database', provider: 'neon' },
      { usage: 'deploys', provider: 'netlify' },
    ]);
    expect(linked[0]!.tools).toEqual([
      { name: 'Base de données', provider: 'neon' },
      { name: 'Hébergement', provider: 'netlify' },
      { name: 'Neon', provider: 'Neon' },
      { name: 'Carnet papier' },
    ]);
    const none = linkTools(phases as unknown as RoadmapPhase[], []);
    expect(none[0]!.tools[0]).toEqual({ name: 'Base de données', provider: null });
  });

  it('finds the project the person names in their own words', () => {
    const projects = [
      {
        id: '1',
        name: 'cahier-de-pressing',
        repository: 'jc/cahier-de-pressing',
        lastActivity: null,
      },
      { id: '2', name: 'mon-pressing', repository: 'jc/mon-pressing', lastActivity: null },
    ];
    const found = recognize(projects, { query: 'le cahier du pressing' });
    expect(found).toMatchObject({ kind: 'found', project: { id: '1' } });
    expect(recognize(projects, { query: 'pressing' }).kind).toBe('ambiguous');
  });
});

describe('a value set after the server was made reaches the app (136)', () => {
  it('writes the values to a private file the dev server and the commands read', () => {
    const home = mkdtempSync(join(tmpdir(), 'pono-env-'));
    const sh = (command: string) =>
      execFileSync('sh', ['-c', command], {
        env: { ...process.env, HOME: home },
        encoding: 'utf8',
      });
    sh(
      envFileCommand([
        ['DATABASE_URL', "postgres://u:p's@db.test/app?ssl=1"],
        ['BETTER_AUTH_SECRET', 'a b $HOME \`x\`'],
        ['bad name', 'ignored'],
      ]),
    );
    expect(sh(`${LOAD_ENV}; printf %s "$DATABASE_URL|$BETTER_AUTH_SECRET"`)).toBe(
      "postgres://u:p's@db.test/app?ssl=1|a b $HOME \`x\`",
    );
    if (process.platform !== 'win32')
      expect(statSync(join(home, '.pono-env')).mode & 0o077).toBe(0);
    expect(runCommand('o/r', 'npm test', 10, false)).toContain(LOAD_ENV);
  });
});
