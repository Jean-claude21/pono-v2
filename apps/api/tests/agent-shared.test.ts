import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  installCodexCommand,
  loginCommand,
  loginFailure,
  pasteCodeCommand,
  plain,
  readClaudeToken,
  readCodexAuth,
  readCodexAuthCommand,
  readLogin,
  removeSharedCodexCommand,
} from '../src/features/devloop/agent.js';
import { call, signIn, testApp, type TestApp } from './support/app.js';

/** The coding agent connected once for every project (100, D-106). */

/** The terminal's escape character. */
const ESC = '\u001b';
const TOKEN = `sk-ant-oat01-${'Zz9_yY8-xX'.repeat(8)}`;
const codexFile = (refreshed: string, tag = 'a') =>
  JSON.stringify({
    OPENAI_API_KEY: null,
    tokens: { id_token: `id-${tag}`, access_token: `at-${tag}`, refresh_token: `rt-${tag}` },
    last_refresh: refreshed,
  });
const b64 = (s: string) => Buffer.from(s).toString('base64');

describe('the shared sign-in, on the sandbox (100)', () => {
  it('gives the long-lived token its own terminal, and Enter as a terminal sends it', () => {
    const login = loginCommand('claude-code', 'subscription');
    expect(login).toContain('claude setup-token');
    expect(login).toContain('script -qfec');
    expect(login).toContain('echo setup-token > login.mode');
    expect(loginCommand('claude-code', 'console')).toContain('claude auth login --console');
    expect(loginCommand('claude-code', 'console')).not.toContain('echo setup-token');
    const paste = pasteCodeCommand('abc#def');
    // Sent with the code, Enter was taken as part of the paste and the page waited (2026-12-10).
    expect(paste).toContain("printf '%s' 'abc#def' > login.in; sleep 1; printf '\\r' > login.in");
    expect(paste).toContain('rm -f login.log');
  });

  it('replays the page on a grid: a cell drawn earlier stays in the token (real shape, 2026-12-10)', () => {
    const rest = TOKEN.slice('sk-ant-o'.length);
    // First drawn whole, then redrawn with only the cells that changed: the « o » is skipped.
    const out = `<<<log>>>\r${ESC}[1Csk-ant-oa\r${ESC}[1C${ESC}[2B${ESC}[2Ask-ant-${ESC}[10G${rest}${ESC}[K\r\n${ESC}[2GStore${ESC}[8Gthis.\n<<<claude>>>{}`;
    expect(readClaudeToken(out)).toBe(TOKEN);
    expect(plain(`a${ESC}[3Gb${ESC}[1Cc\rX`)).toBe('X b c');
  });

  it('reads the whole page address from the terminal link, where the screen wraps it', () => {
    const url = 'https://claude.com/cai/oauth/authorize?code=true&client_id=9d1c&state=long';
    const raw = `<<<login>>>\u001b[1mWelcome\u001b[0m\nBrowser didn't open? Use the url below\n\u001b]8;id=1ai;${url}\u0007${url.slice(0, 30)}\u001b]8;;\u0007\n`;
    expect(readLogin('claude-code', raw)).toEqual({
      agent: 'claude-code',
      url,
      code: null,
      needsCode: true,
    });
  });

  it("gives back the terminal page's spaces, drawn as cursor moves (real output, 2026-12-09)", () => {
    const out = `<<<log>>>${ESC}[31merror:${ESC}[1CThat${ESC}[1Ccode${ESC}[1Cwasn't${ESC}[1Caccepted.${ESC}[1CIt${ESC}[1Cmaybeincomplete.${ESC}[1CPress${ESC}[1CEnter${ESC}[1Cto${ESC}[1Cretry.${ESC}[0m
<<<claude>>>{}`;
    expect(loginFailure(out)).toBe("error: That code wasn't accepted.");
  });

  it('reads the token once, and never lets it into a message', () => {
    const out = `<<<log>>>\u001b[32m✓\u001b[0m Long-lived token created:\n\n${TOKEN}\n\nStore it.\n<<<claude>>>{}`;
    expect(readClaudeToken(out)).toBe(TOKEN);
    expect(readClaudeToken('<<<log>>>\nLogin failed\n<<<claude>>>{}')).toBeNull();
    expect(loginFailure(`<<<log>>>\nError: bad ${TOKEN}\n<<<claude>>>`)).toBe(
      'Error: bad sk-ant-…',
    );
  });

  it("puts Codex's file where Codex reads it, readable by its user only, and takes it away", () => {
    const home = mkdtempSync(join(tmpdir(), 'pono-codex-'));
    const sh = (cmd: string) =>
      execFileSync('sh', ['-c', cmd], { encoding: 'utf8', env: { ...process.env, HOME: home } });
    const file = codexFile('2026-12-01T10:00:00Z');
    expect(readCodexAuth(sh(readCodexAuthCommand()))).toEqual({ auth: null, shared: false });
    expect(sh(installCodexCommand(file))).toContain('installed');
    expect(readFileSync(join(home, '.codex', 'auth.json'), 'utf8')).toBe(file);
    if (process.platform !== 'win32')
      expect(statSync(join(home, '.codex', 'auth.json')).mode & 0o077).toBe(0);
    expect(readCodexAuth(sh(readCodexAuthCommand()))).toEqual({ auth: file, shared: true });
    sh(removeSharedCodexCommand());
    expect(readCodexAuth(sh(readCodexAuthCommand()))).toEqual({ auth: null, shared: false });
  });

  it('only takes a ChatGPT sign-in, never an API key file', () => {
    const out = `<<<auth>>>${b64(JSON.stringify({ OPENAI_API_KEY: 'sk-x' }))}\n<<<mark>>>\n<<<end>>>`;
    expect(readCodexAuth(out)).toEqual({ auth: null, shared: false });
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

async function handTask(act: string, projectId: string, agent?: string) {
  const result = (await (
    await mcp(act)
  ).callTool({
    name: 'hand_task',
    arguments: { projectId, task: 'Add a pricing page', ...(agent ? { agent } : {}) },
  })) as { content: { text: string }[]; isError?: boolean };
  return { error: result.isError === true, body: JSON.parse(result.content[0]!.text) };
}

/** One person, `count` projects, each with its own sandbox. */
async function person(count: number) {
  const cookie = await signIn(t, `s${randomUUID().slice(0, 8)}`);
  await call(t, cookie, '/v1/connections', {
    method: 'POST',
    body: { provider: 'code', fields: { token: 'good' } },
  });
  // One sandbox per project: a plan with room for them all.
  const org = (await (await call(t, cookie, '/v1/me')).json()).organization.id as string;
  await t.pool.query('SELECT set_organization_plan($1, $2, null)', [org, 'pro']);
  const ids: string[] = [];
  for (let i = 0; i < count; i++) {
    const name = `shared-${randomUUID().slice(0, 6)}`;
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
    await call(t, cookie, `/v1/projects/${id}/server`, {
      method: 'POST',
      body: { agent: 'claude-code' },
    });
    ids.push(id as string);
  }
  const act = (
    await (
      await call(t, cookie, '/v1/agents', { method: 'POST', body: { name: 'chat', scope: 'act' } })
    ).json()
  ).token as string;
  return { cookie, ids, act };
}

/** A fake sandbox per server id: its Codex file and mark, and nobody signed in on its own. */
function sandboxes() {
  const disks = new Map<string, { auth: string | null; mark: boolean }>();
  const disk = (id: string) => {
    if (!disks.has(id)) disks.set(id, { auth: null, mark: false });
    return disks.get(id)!;
  };
  t.world.shell = (command) => {
    const id = t.world.commands.at(-1)!.id;
    const d = disk(id);
    if (command.includes('<<<auth>>>'))
      return {
        exitCode: 0,
        stdout: `<<<auth>>>${d.auth ? b64(d.auth) : ''}\n<<<mark>>>\n${d.mark ? 'yes\n' : ''}<<<end>>>`,
        stderr: '',
      };
    if (command.includes('echo installed')) {
      const data = /printf %s '([^']+)' \| base64 -d/.exec(command)![1]!;
      d.auth = Buffer.from(data, 'base64').toString('utf8');
      d.mark = true;
      return { exitCode: 0, stdout: 'installed', stderr: '' };
    }
    if (command.includes('echo removed')) {
      if (d.mark) d.auth = null;
      d.mark = false;
      return { exitCode: 0, stdout: 'removed', stderr: '' };
    }
    if (command.includes('echo marked')) {
      d.mark = d.auth !== null;
      return { exitCode: 0, stdout: 'marked', stderr: '' };
    }
    if (command.includes('<<<claude>>>'))
      return {
        exitCode: 0,
        stdout: `<<<claude>>>{"loggedIn":false}\n<<<codex>>>\n${d.auth ? 'Logged in using ChatGPT' : 'Not logged in'}\n<<<end>>>`,
        stderr: '',
      };
    if (command.includes('PONO_TASK=')) return { exitCode: 0, stdout: '<<<job>>>42', stderr: '' };
    return { exitCode: 0, stdout: '', stderr: '' };
  };
  return disk;
}

/** The server id of a project's sandbox, as the fake host knows it. */
async function serverOf(cookie: string, projectId: string): Promise<string> {
  await call(t, cookie, `/v1/projects/${projectId}/agent`);
  return t.world.commands.at(-1)!.id;
}

describe('Claude Code, connected once, works on every project (100)', () => {
  it('takes a pasted token, gives it to the agent of any project, and never shows it', async () => {
    const p = await person(2);
    sandboxes();
    const bad = await call(t, p.cookie, '/v1/agent-accounts/claude-code', {
      method: 'POST',
      body: { token: 'sk-ant-api03-not-this-one' },
    });
    expect(bad.status).toBe(400);
    const ok = await call(t, p.cookie, '/v1/agent-accounts/claude-code', {
      method: 'POST',
      body: { token: `  ${TOKEN}\n` },
    });
    const okText = await ok.text();
    expect(JSON.parse(okText).accounts).toEqual([
      { agent: 'claude-code', method: 'claude.ai', since: expect.any(String), isDefault: false },
    ]);
    expect(okText).not.toContain(TOKEN);

    for (const id of p.ids) {
      const view = await (await call(t, p.cookie, `/v1/projects/${id}/agent`)).json();
      expect(view.accounts['claude-code']).toEqual({
        connected: true,
        method: 'claude.ai',
        shared: true,
      });
      const handed = await handTask(p.act, id);
      expect(handed).toMatchObject({ error: false, body: { agent: 'claude-code', job: '42' } });
      const sent = t.world.commands.at(-1)!.command;
      expect(sent).toContain(`CLAUDE_CODE_OAUTH_TOKEN='${TOKEN}'`);
      expect(JSON.stringify(handed)).not.toContain(TOKEN);
    }
    const journal = JSON.stringify(
      await (await call(t, p.cookie, `/v1/projects/${p.ids[0]}`)).json(),
    );
    expect(journal).not.toContain(TOKEN);
  });

  it('never lets an agent read, set or forget it', async () => {
    const p = await person(1);
    const headers = { authorization: `Bearer ${p.act}`, 'content-type': 'application/json' };
    const set = await t.app.request('/v1/agent-accounts/claude-code', {
      method: 'POST',
      headers,
      body: JSON.stringify({ token: TOKEN }),
    });
    expect([401, 403]).toContain(set.status);
    const forget = await t.app.request('/v1/agent-accounts/claude-code', {
      method: 'DELETE',
      headers,
    });
    expect([401, 403]).toContain(forget.status);
  });

  it('forgets it: no project gets it any more', async () => {
    const p = await person(1);
    sandboxes();
    await call(t, p.cookie, '/v1/agent-accounts/claude-code', {
      method: 'POST',
      body: { token: TOKEN },
    });
    const gone = await call(t, p.cookie, '/v1/agent-accounts/claude-code', { method: 'DELETE' });
    expect((await gone.json()).accounts).toEqual([]);
    const handed = await handTask(p.act, p.ids[0]!);
    expect(handed).toMatchObject({ error: true, body: { error: { code: 'agent.not_connected' } } });
    const journal = JSON.stringify(
      await (await call(t, p.cookie, '/v1/journal?limit=50')).json().catch(() => ({})),
    );
    expect(journal).not.toContain(TOKEN);
  });
});

describe('Codex, signed in on one sandbox, works on every project (100)', () => {
  it('keeps the first sign-in, puts it on the other sandboxes, and keeps the newest refresh', async () => {
    const p = await person(3);
    const disk = sandboxes();
    const [a, b, c] = p.ids as [string, string, string];
    const first = await serverOf(p.cookie, a);
    // The person signed Codex in on the first sandbox (device code, as in 063).
    disk(first).auth = codexFile('2026-12-01T10:00:00Z', 'first');

    const view = await (await call(t, p.cookie, `/v1/projects/${a}/agent`)).json();
    expect(view.accounts.codex).toEqual({ connected: true, method: 'ChatGPT', shared: true });
    expect(disk(first).mark).toBe(true);
    const kept = await (await call(t, p.cookie, '/v1/agent-accounts')).text();
    expect(JSON.parse(kept).accounts).toEqual([
      { agent: 'codex', method: 'ChatGPT', since: expect.any(String), isDefault: false },
    ]);
    expect(kept).not.toContain('rt-first');

    // Another project: the chat hands a task to Codex, which never signed in there.
    const handed = await handTask(p.act, b, 'codex');
    expect(handed).toMatchObject({ error: false, body: { agent: 'codex' } });
    const second = await serverOf(p.cookie, b);
    expect(disk(second)).toEqual({ auth: codexFile('2026-12-01T10:00:00Z', 'first'), mark: true });
    const task = [...t.world.commands].reverse().find((x) => x.command.includes('PONO_TASK='))!;
    expect(task.command).toContain('codex exec');
    expect(task.command).not.toContain('CLAUDE_CODE_OAUTH_TOKEN');

    // Codex refreshed its sign-in on the second sandbox: that copy becomes the one.
    disk(second).auth = codexFile('2026-12-09T10:00:00Z', 'fresh');
    await call(t, p.cookie, `/v1/projects/${b}/agent`);
    await handTask(p.act, c, 'codex');
    const third = await serverOf(p.cookie, c);
    expect(disk(third).auth).toBe(codexFile('2026-12-09T10:00:00Z', 'fresh'));
    // An older copy is replaced, never taken back.
    await call(t, p.cookie, `/v1/projects/${a}/agent`);
    expect(disk(first).auth).toBe(codexFile('2026-12-09T10:00:00Z', 'fresh'));
  });

  it('forgets it: the copies Pono put there go, a sandbox of its own stays', async () => {
    const p = await person(2);
    const disk = sandboxes();
    const [a, b] = p.ids as [string, string];
    const first = await serverOf(p.cookie, a);
    disk(first).auth = codexFile('2026-12-01T10:00:00Z');
    await call(t, p.cookie, `/v1/projects/${a}/agent`);
    await handTask(p.act, b, 'codex');
    const second = await serverOf(p.cookie, b);
    expect(disk(second).mark).toBe(true);

    await call(t, p.cookie, '/v1/agent-accounts/codex', { method: 'DELETE' });
    const view = await (await call(t, p.cookie, `/v1/projects/${b}/agent`)).json();
    expect(view.accounts.codex).toEqual({ connected: false, method: null });
    expect(disk(second)).toEqual({ auth: null, mark: false });
  });
});

describe('which agent gets the tasks (111)', () => {
  it('the exception, else the default, else the first connected, and never one forgotten', async () => {
    const p = await person(2);
    const disk = sandboxes();
    const [a, b] = p.ids as [string, string];
    // Both connected: Claude Code by its token, Codex signed in on a's sandbox.
    await call(t, p.cookie, '/v1/agent-accounts/claude-code', {
      method: 'POST',
      body: { token: TOKEN },
    });
    disk(await serverOf(p.cookie, a)).auth = codexFile('2026-12-01T00:00:00Z');
    await call(t, p.cookie, `/v1/projects/${a}/agent`);
    // No choice yet: the first connected, as before.
    expect((await handTask(p.act, a)).body.agent).toBe('claude-code');

    const unknown = await call(t, p.cookie, '/v1/agent-accounts/default', {
      method: 'PUT',
      body: { agent: 'nobody' },
    });
    expect(unknown.status).toBe(400);
    const def = await call(t, p.cookie, '/v1/agent-accounts/default', {
      method: 'PUT',
      body: { agent: 'codex' },
    });
    expect((await def.json()).accounts).toEqual([
      expect.objectContaining({ agent: 'claude-code', isDefault: false }),
      expect.objectContaining({ agent: 'codex', isDefault: true }),
    ]);
    expect((await handTask(p.act, a)).body.agent).toBe('codex');
    expect((await handTask(p.act, b)).body.agent).toBe('codex');

    // b keeps Claude Code: its exception wins over the default, a still follows the default.
    const ex = await call(t, p.cookie, `/v1/projects/${b}/coding-agent`, {
      method: 'PUT',
      body: { agent: 'claude-code' },
    });
    expect((await ex.json()).exceptions).toEqual([
      { projectId: b, name: expect.any(String), agent: 'claude-code' },
    ]);
    expect((await handTask(p.act, b)).body.agent).toBe('claude-code');
    expect((await handTask(p.act, a)).body.agent).toBe('codex');
    const listed = await (await call(t, p.cookie, '/v1/agent-accounts')).json();
    expect(listed.exceptions).toHaveLength(1);

    // Claude Code forgotten: b's exception is passed over, the default works, nothing blocks.
    await call(t, p.cookie, '/v1/agent-accounts/claude-code', { method: 'DELETE' });
    expect((await handTask(p.act, b)).body.agent).toBe('codex');

    // Back to the default, and an agent's token can neither choose nor name one.
    await call(t, p.cookie, `/v1/projects/${b}/coding-agent`, {
      method: 'PUT',
      body: { agent: null },
    });
    expect((await (await call(t, p.cookie, '/v1/agent-accounts')).json()).exceptions).toEqual([]);
    const headers = { authorization: `Bearer ${p.act}`, 'content-type': 'application/json' };
    for (const [path, agent] of [
      ['/v1/agent-accounts/default', 'codex'],
      [`/v1/projects/${a}/coding-agent`, 'codex'],
    ] as const) {
      const r = await t.app.request(path, {
        method: 'PUT',
        headers,
        body: JSON.stringify({ agent }),
      });
      expect([401, 403]).toContain(r.status);
    }
  });

  it('refuses to make an agent the default before it is connected', async () => {
    const p = await person(1);
    const r = await call(t, p.cookie, '/v1/agent-accounts/default', {
      method: 'PUT',
      body: { agent: 'codex' },
    });
    expect(r.status).toBe(409);
    expect((await r.json()).error.code).toBe('agent.not_connected');
  });
});

describe('Gemini CLI and Copilot CLI, with a key pasted once (112)', () => {
  const GEMINI = `AIza${'Sy9_xX-'.repeat(5)}`;
  const COPILOT = `github_pat_${'11ABCDEFG0'.repeat(6)}`;

  it('checks the key, keeps it sealed, and gives it to that agent only, never shown', async () => {
    const p = await person(1);
    sandboxes();
    const [a] = p.ids as [string];
    for (const [agent, bad] of [
      ['gemini-cli', 'sk-not-a-gemini-key'],
      ['copilot-cli', 'ghp_classic_tokens_are_refused_here_0123456789'],
    ] as const) {
      const r = await call(t, p.cookie, `/v1/agent-accounts/${agent}`, {
        method: 'POST',
        body: { token: bad },
      });
      expect(r.status).toBe(400);
      expect((await r.json()).error.code).toBe('agent.bad_key');
    }
    const g = await call(t, p.cookie, '/v1/agent-accounts/gemini-cli', {
      method: 'POST',
      body: { token: ` ${GEMINI}\n` },
    });
    const c = await call(t, p.cookie, '/v1/agent-accounts/copilot-cli', {
      method: 'POST',
      body: { token: COPILOT },
    });
    const text = (await g.text()) + (await c.text());
    expect(text).not.toContain(GEMINI);
    expect(text).not.toContain(COPILOT);
    const listed = (await (await call(t, p.cookie, '/v1/agent-accounts')).json()).accounts;
    expect(listed.map((x: { agent: string; method: string }) => [x.agent, x.method])).toEqual([
      ['gemini-cli', 'Gemini API'],
      ['copilot-cli', 'GitHub'],
    ]);

    // Named in the request: each agent runs with its own key, never the other one's.
    const gem = await handTask(p.act, a, 'gemini-cli');
    expect(gem).toMatchObject({ error: false, body: { agent: 'gemini-cli', job: '42' } });
    let sent = t.world.commands.at(-1)!.command;
    expect(sent).toContain(`GEMINI_API_KEY='${GEMINI}'`);
    expect(sent).not.toContain(COPILOT);
    expect(sent).toContain('@google/gemini-cli');
    expect(sent).toContain('gemini --yolo -p');
    const cop = await handTask(p.act, a, 'copilot-cli');
    expect(cop).toMatchObject({ error: false, body: { agent: 'copilot-cli' } });
    sent = t.world.commands.at(-1)!.command;
    expect(sent).toContain(`COPILOT_GITHUB_TOKEN='${COPILOT}'`);
    expect(sent).not.toContain(GEMINI);
    expect(sent).toContain('copilot --yolo --no-color -p');
    expect(JSON.stringify([gem, cop])).not.toMatch(/AIza|github_pat_/);

    // Not named: the first connected in Pono's order, then the default the person chose.
    expect((await handTask(p.act, a)).body.agent).toBe('gemini-cli');
    await call(t, p.cookie, '/v1/agent-accounts/default', {
      method: 'PUT',
      body: { agent: 'copilot-cli' },
    });
    expect((await handTask(p.act, a)).body.agent).toBe('copilot-cli');

    // An agent's token can never paste a key.
    const r = await t.app.request('/v1/agent-accounts/gemini-cli', {
      method: 'POST',
      headers: { authorization: `Bearer ${p.act}`, 'content-type': 'application/json' },
      body: JSON.stringify({ token: GEMINI }),
    });
    expect([401, 403]).toContain(r.status);
  });
});
