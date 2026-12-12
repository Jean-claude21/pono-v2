import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  accountsCommand,
  loginFailure,
  readAccounts,
  readLogin,
  taskCommand,
  taskPrompt,
} from '../src/features/devloop/agent.js';
import { call, signIn, testApp, type TestApp } from './support/app.js';

/** A made-up long-lived token, shaped like `claude setup-token`'s. */
const TOKEN = `sk-ant-oat01-${'A1b2_C3d4-'.repeat(8)}`;

/** What the agents printed on a real server (2026-12-03), codes and states replaced. */
const CLAUDE_OUT = `<<<claude>>>{  "loggedIn": true,  "authMethod": "claude.ai",  "apiProvider": "firstParty"}
<<<codex>>>
Not logged in
<<<end>>>`;
const CLAUDE_LOGIN = `<<<login>>>
Opening browser to sign in…
If the browser didn't open, visit: https://claude.com/cai/oauth/authorize?code=true&client_id=x&response_type=code&state=s
Paste code here if prompted > `;
const CODEX_LOGIN = `<<<login>>>
Welcome to Codex [v\u001b[90m0.172.0\u001b[0m]
1. Open this link in your browser and sign in to your account
   \u001b[94mhttps://auth.openai.com/codex/device\u001b[0m
2. Enter this one-time code \u001b[90m(expires in 15 minutes)\u001b[0m
   \u001b[94mABCD-12345\u001b[0m
`;

describe("the person's coding agent, read from the server (063)", () => {
  it('reads who is signed in', () => {
    expect(readAccounts(CLAUDE_OUT)).toEqual({
      'claude-code': { connected: true, method: 'claude.ai' },
      codex: { connected: false, method: null },
      'gemini-cli': { connected: false, method: null },
      'copilot-cli': { connected: false, method: null },
    });
    expect(
      readAccounts(
        '<<<claude>>>{"loggedIn":false,"authMethod":"none"}\n<<<codex>>>\nLogged in using ChatGPT\n<<<end>>>',
      ),
    ).toEqual({
      'claude-code': { connected: false, method: null },
      codex: { connected: true, method: 'ChatGPT' },
      'gemini-cli': { connected: false, method: null },
      'copilot-cli': { connected: false, method: null },
    });
    // What Codex 0.172 printed on a real server: the key's end never goes further.
    const withKey = readAccounts(
      '<<<claude>>>\n<<<codex>>>\nAPI key configured - sk-proj-***AbCdE\n<<<end>>>',
    );
    expect(withKey.codex).toEqual({ connected: true, method: 'API key' });
    expect(JSON.stringify(withKey)).not.toContain('AbCdE');
    expect(readAccounts('')).toEqual({
      'claude-code': { connected: false, method: null },
      codex: { connected: false, method: null },
      'gemini-cli': { connected: false, method: null },
      'copilot-cli': { connected: false, method: null },
    });
  });

  it('reads the sign-in page each agent gives', () => {
    expect(readLogin('claude-code', CLAUDE_LOGIN)).toEqual({
      agent: 'claude-code',
      url: 'https://claude.com/cai/oauth/authorize?code=true&client_id=x&response_type=code&state=s',
      code: null,
      needsCode: true,
    });
    expect(readLogin('codex', CODEX_LOGIN)).toEqual({
      agent: 'codex',
      url: 'https://auth.openai.com/codex/device',
      code: 'ABCD-12345',
      needsCode: false,
    });
    expect(readLogin('codex', '<<<login>>>\nerror: no network')).toBeNull();
    expect(
      loginFailure(
        "<<<log>>>\nPaste code here if prompted > Login failed: That code wasn't accepted.\n<<<claude>>>{}",
      ),
    ).toBe("Login failed: That code wasn't accepted.");
  });

  it("asks the agent for tests and no commit, and never lets it use a host's model proxy", () => {
    const prompt = taskPrompt('Add a contact page');
    expect(prompt).toMatch(/^Add a contact page/);
    expect(prompt).toContain('Do not commit, push or change branches');
    const cmd = taskCommand('jc/site', 'claude-code', "it's a task", 30);
    expect(cmd).toContain('timeout 1800');
    expect(cmd).toContain('env -u ANTHROPIC_BASE_URL');
    expect(cmd).toContain('--dangerously-skip-permissions');
    expect(taskCommand('jc/site', 'codex', 'x', 5)).toContain(
      'codex exec --dangerously-bypass-approvals-and-sandbox',
    );
    expect(accountsCommand()).toContain('claude auth status');
  });

  it('hands the task to the agent through a file, whatever its quotes (a real shell)', () => {
    if (process.platform === 'win32') return;
    const dir = mkdtempSync(join(tmpdir(), 'pono-agent-'));
    const cmd = taskCommand('jc/site', 'codex', `it's "quoted" $HOME \`x\``, 5)
      .replace(/cd "[^"]+"/, `cd "${dir}"`)
      .replace(/\(PONO_TASK=.*?&\)/, 'true');
    const out = execFileSync('sh', ['-c', cmd], { encoding: 'utf8' });
    const job = /<<<job>>>(\d+)/.exec(out)![1]!;
    const task = execFileSync('cat', [join(dir, '.pono', 'jobs', `${job}.task`)], {
      encoding: 'utf8',
    });
    expect(task.startsWith(`it's "quoted" $HOME \`x\``)).toBe(true);
  });
});

let t: TestApp;
beforeAll(() => {
  t = testApp();
});
afterAll(async () => t.pool.end());

async function mcp(token: string): Promise<Client> {
  const client = new Client({ name: 'test-agent', version: '1.0.0' });
  await client.connect(
    new StreamableHTTPClientTransport(new URL('http://pono.test/mcp'), {
      requestInit: { headers: { authorization: `Bearer ${token}` } },
      fetch: (url, init) =>
        Promise.resolve(
          t.app.request(String(url).replace('http://pono.test', ''), init as RequestInit),
        ),
    }),
  );
  return client;
}

async function tool(client: Client, name: string, args: Record<string, unknown>) {
  const result = (await client.callTool({ name, arguments: args })) as {
    content: { text: string }[];
    isError?: boolean;
  };
  return { error: result.isError === true, body: JSON.parse(result.content[0]!.text) };
}

async function project() {
  const cookie = await signIn(t, `a${randomUUID().slice(0, 8)}`);
  await call(t, cookie, '/v1/connections', {
    method: 'POST',
    body: { provider: 'code', fields: { token: 'good' } },
  });
  const name = `agent-${randomUUID().slice(0, 6)}`;
  const fullName = `jc/${name}`;
  t.world.repositories.push({
    fullName,
    name,
    defaultBranch: 'main',
    url: '',
    private: true,
    pushedAt: null,
  });
  t.world.files.set(fullName, { 'pono.yaml': `version: 1\nname: ${name}\n` });
  const { id } = await (
    await call(t, cookie, '/v1/projects', { method: 'POST', body: { repository: fullName } })
  ).json();
  const { server } = await (
    await call(t, cookie, `/v1/projects/${id}/server`, {
      method: 'POST',
      body: { agent: 'claude-code' },
    })
  ).json();
  const act = (
    await (
      await call(t, cookie, '/v1/agents', { method: 'POST', body: { name: 'chat', scope: 'act' } })
    ).json()
  ).token as string;
  return { cookie, id: id as string, act, serverId: server.id as string };
}

describe("connecting the person's coding agent, in the console only (063, D-073)", () => {
  it('starts the sign-in, passes the code once, and says who is signed in', async () => {
    const p = await project();
    let signedIn = false;
    t.world.shell = (command) => {
      if (command.includes('claude setup-token'))
        return { exitCode: 0, stdout: CLAUDE_LOGIN, stderr: '' };
      if (command.includes('> login.in')) {
        signedIn = command.includes("'good-code#state'");
        // 100: the long-lived token is printed, never left on the sandbox (not signed in there).
        return {
          exitCode: 0,
          stdout: signedIn
            ? `<<<log>>>\nYour OAuth token: ${TOKEN}\nStore this token securely.\n<<<claude>>>{"loggedIn":false}<<<codex>>>\n<<<end>>>`
            : `<<<log>>>\nLogin failed: That code wasn't accepted.\n<<<claude>>>{}<<<codex>>>\n<<<end>>>`,
          stderr: '',
        };
      }
      return { exitCode: 0, stdout: '', stderr: '' };
    };

    const before = await (await call(t, p.cookie, `/v1/projects/${p.id}/agent`)).json();
    expect(before.accounts['claude-code'].connected).toBe(false);

    const started = await call(t, p.cookie, `/v1/projects/${p.id}/agent/login`, {
      method: 'POST',
      body: { agent: 'claude-code' },
    });
    expect(await started.json()).toMatchObject({ needsCode: true, url: expect.any(String) });

    const wrong = await call(t, p.cookie, `/v1/projects/${p.id}/agent/code`, {
      method: 'POST',
      body: { code: 'wrong-code#state' },
    });
    expect(await wrong.json()).toMatchObject({
      failure: "Login failed: That code wasn't accepted.",
    });
    const bad = await call(t, p.cookie, `/v1/projects/${p.id}/agent/code`, {
      method: 'POST',
      body: { code: "x'; rm -rf ~" },
    });
    expect(bad.status).toBe(400);

    const good = await call(t, p.cookie, `/v1/projects/${p.id}/agent/code`, {
      method: 'POST',
      body: { code: 'good-code#state' },
    });
    const answer = await good.text();
    expect(JSON.parse(answer)).toMatchObject({
      failure: null,
      accounts: { 'claude-code': { connected: true, shared: true } },
    });
    expect(answer).not.toContain(TOKEN);
    const kept = await (await call(t, p.cookie, '/v1/agent-accounts')).text();
    expect(JSON.parse(kept).accounts).toEqual([
      { agent: 'claude-code', method: 'claude.ai', since: expect.any(String), isDefault: false },
    ]);
    expect(kept).not.toContain(TOKEN);

    const journal = JSON.stringify(await (await call(t, p.cookie, `/v1/projects/${p.id}`)).json());
    expect(journal).toContain('agent.connected');
    expect(journal).toContain('agent.shared');
    expect(journal).not.toContain('good-code');
    expect(journal).not.toContain(TOKEN);
  });

  it('gives Codex its page and one-time code', async () => {
    const p = await project();
    t.world.shell = (command) =>
      command.includes('codex login --device-auth')
        ? { exitCode: 0, stdout: CODEX_LOGIN, stderr: '' }
        : { exitCode: 0, stdout: '', stderr: '' };
    const res = await call(t, p.cookie, `/v1/projects/${p.id}/agent/login`, {
      method: 'POST',
      body: { agent: 'codex' },
    });
    expect(await res.json()).toMatchObject({ code: 'ABCD-12345', needsCode: false });
  });

  it('signs in from anywhere: Pono picks a sandbox and wakes it (109)', async () => {
    const lonely = await signIn(t, `n${randomUUID().slice(0, 8)}`);
    const none = await call(t, lonely, '/v1/agent-accounts/login', {
      method: 'POST',
      body: { agent: 'codex' },
    });
    expect(none.status).toBe(409);
    expect((await none.json()).error.code).toBe('agent.no_sandbox');

    const p = await project();
    await call(t, p.cookie, `/v1/servers/${p.serverId}/sleep`, { method: 'POST' });
    t.world.shell = (command) =>
      command.includes('codex login --device-auth')
        ? { exitCode: 0, stdout: CODEX_LOGIN, stderr: '' }
        : { exitCode: 0, stdout: '', stderr: '' };
    const res = await call(t, p.cookie, '/v1/agent-accounts/login', {
      method: 'POST',
      body: { agent: 'codex' },
    });
    expect(await res.json()).toMatchObject({ code: 'ABCD-12345', projectId: p.id });
    const after = JSON.stringify(await (await call(t, p.cookie, `/v1/projects/${p.id}`)).json());
    expect(after).toContain('server.woken');

    const fromChat = await t.app.request('/v1/agent-accounts/login', {
      method: 'POST',
      headers: { authorization: `Bearer ${p.act}`, 'content-type': 'application/json' },
      body: JSON.stringify({ agent: 'codex' }),
    });
    expect(fromChat.status).toBe(401);
  });

  it('never lets an agent connect itself through Pono', async () => {
    const p = await project();
    const res = await t.app.request(`/v1/projects/${p.id}/agent/login`, {
      method: 'POST',
      headers: { authorization: `Bearer ${p.act}`, 'content-type': 'application/json' },
      body: JSON.stringify({ agent: 'claude-code' }),
    });
    expect(res.status).toBe(401);
    const tools = (await (await mcp(p.act)).listTools()).tools.map((x) => x.name);
    expect(tools).toContain('hand_task');
    expect(tools.some((n) => /login|agent_account/.test(n))).toBe(false);
  });
});

describe('a task handed to the agent from any chat (063)', () => {
  it('sends the person to the console when no agent is signed in', async () => {
    const p = await project();
    t.world.shell = () => ({ exitCode: 0, stdout: '', stderr: '' });
    const client = await mcp(p.act);
    const res = await tool(client, 'hand_task', {
      projectId: p.id,
      task: 'Add a contact page with a form',
    });
    expect(res).toMatchObject({
      error: true,
      body: { error: { code: 'agent.not_connected' } },
    });
    expect(JSON.stringify(res.body)).toContain(`/projects/${p.id}`);
  });

  it('runs it in the background, keeps the server awake, and gives the usual time back at its end', async () => {
    const p = await project();
    let finished = false;
    t.world.shell = (command) => {
      if (command.includes('claude auth status'))
        return { exitCode: 0, stdout: CLAUDE_OUT, stderr: '' };
      if (command.includes('claude -p'))
        return { exitCode: 0, stdout: '<<<job>>>1764780000123456', stderr: '' };
      if (command.includes('.pono/jobs/1764780000123456'))
        return {
          exitCode: 0,
          stdout: finished
            ? '<<<agent>>>\nAdded the page. Tests pass.\n<<<exit>>>0\n'
            : '<<<agent>>>\nworking\u001b[0m',
          stderr: '',
        };
      return { exitCode: 0, stdout: '', stderr: '' };
    };
    const client = await mcp(p.act);
    const handed = await tool(client, 'hand_task', {
      projectId: p.id,
      task: 'Add a contact page with a form',
      minutes: 30,
    });
    expect(handed).toMatchObject({
      error: false,
      body: { job: '1764780000123456', agent: 'claude-code', minutes: 30 },
    });
    const server = t.world.commands.at(-1)!.id;
    expect(t.world.idle.get(server)).toBe(30 * 60 + 900);

    const running = await tool(client, 'command_output', {
      projectId: p.id,
      job: '1764780000123456',
    });
    expect(running.body).toMatchObject({ done: false, output: 'working' });
    expect(t.world.idle.get(server)).toBe(30 * 60 + 900);

    finished = true;
    const done = await tool(client, 'command_output', { projectId: p.id, job: '1764780000123456' });
    expect(done.body).toMatchObject({ done: true, exitCode: 0 });
    expect(t.world.idle.get(server)).toBe(1800);

    const journal = JSON.stringify(await (await call(t, p.cookie, `/v1/projects/${p.id}`)).json());
    expect(journal).toContain('agent.task');
  });
});
