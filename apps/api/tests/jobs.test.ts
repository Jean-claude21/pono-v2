import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, inject } from 'vitest';
import { launchCycle, readReport, type JobsDeps } from '../src/features/jobs/index.js';
import { agentLimit, readLive } from '../src/features/devloop/agent.js';
import { createPool, withOrganization } from '../src/platform/db.js';
import { tellTaskReady, whenTaskReady } from '../src/features/tasks/index.js';
import { call, signIn, testApp, type TestApp } from './support/app.js';

/** Pono launches the work (072, D-078): inside a window, on the hour, with a single-use webhook. */

let t: TestApp;
beforeAll(() => {
  t = testApp();
});
afterAll(async () => t.pool.end());

const deps = () => t.deps as unknown as JobsDeps;
const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64');

/** A project with a sandbox, a task with ticked criteria, and an agent logged in on the sandbox. */
async function project(opts: { loggedIn?: boolean; files?: boolean } = {}) {
  const cookie = await signIn(t, `j${randomUUID().slice(0, 8)}`);
  await call(t, cookie, '/v1/connections', {
    method: 'POST',
    body: { provider: 'code', fields: { token: 'good' } },
  });
  const name = `job-${randomUUID().slice(0, 6)}`;
  const repo = `jc/${name}`;
  t.world.repositories.push({
    fullName: repo,
    name,
    defaultBranch: 'main',
    url: '',
    private: true,
    pushedAt: null,
  });
  t.world.files.set(repo, { 'pono.yaml': `version: 1\nname: ${name}\n` });
  const { id } = await (
    await call(t, cookie, '/v1/projects', { method: 'POST', body: { repository: repo } })
  ).json();
  await call(t, cookie, `/v1/projects/${id}/server`, {
    method: 'POST',
    body: { agent: 'claude-code' },
  });
  t.world.issues.set(repo, [
    {
      number: 3,
      title: 'Page des tarifs',
      body: '## Critères\n\n- [x] Trois offres affichées',
      url: 'https://code.test/i/3',
      labels: ['pono'],
      due: null,
      createdAt: new Date(2026, 0, 3),
    } as never,
  ]);
  const org = (await (await call(t, cookie, '/v1/me')).json()).organization.id as string;
  await call(t, cookie, '/v1/summary', { method: 'PUT', body: { timezone: 'UTC' } });
  const loggedIn = opts.loggedIn ?? true;
  const files = opts.files ?? true;
  t.world.shell = (command) => {
    if (command.includes('<<<claude>>>'))
      return {
        exitCode: 0,
        stdout: `<<<claude>>>${JSON.stringify({ loggedIn })}\n<<<codex>>>\nNot logged in\n<<<end>>>\n`,
        stderr: '',
      };
    if (command.includes('PONO_HOOK_TOKEN'))
      return { exitCode: 0, stdout: '<<<job>>>123\n', stderr: '' };
    if (command.includes('git diff --cached'))
      return {
        exitCode: 0,
        stdout: files
          ? `${JSON.stringify({ path: 'tarifs.html', content: '<h1>Tarifs</h1>' })}\n`
          : '',
        stderr: '',
      };
    if (command.includes('git commit')) return { exitCode: 0, stdout: 'abc1234\n', stderr: '' };
    return { exitCode: 0, stdout: '', stderr: '' };
  };
  return { cookie, id: id as string, repo, org };
}

/** The last launch's id and token, as Pono sent them to the sandbox. */
function lastLaunch(): { id: string; token: string } {
  const sent = [...t.world.commands].reverse().find((c) => c.command.includes('PONO_HOOK_TOKEN'))!;
  return {
    id: /\/hooks\/jobs\/([0-9a-f-]{36})/.exec(sent.command)![1]!,
    token: /PONO_HOOK_TOKEN='([^']+)'/.exec(sent.command)![1]!,
  };
}

const hook = (id: string, token: string, body: unknown) =>
  t.app.request(`/hooks/jobs/${id}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

const jobs = (org: string, projectId: string) =>
  withOrganization(
    t.pool,
    org,
    async (c) =>
      (
        await c.query<{ status: string; attempt: number; token_hash: string | null }>(
          'SELECT status, attempt, token_hash FROM jobs WHERE project_id = $1 ORDER BY started_at',
          [projectId],
        )
      ).rows,
  );

const taskState = (org: string, projectId: string) =>
  withOrganization(
    t.pool,
    org,
    async (c) =>
      (
        await c.query<{ state: string; attempts: number }>(
          'SELECT state, attempts FROM task_runs WHERE project_id = $1 AND number = 3',
          [projectId],
        )
      ).rows[0],
  );

describe('the launch by Pono (072)', () => {
  it('reads what the agent left, and nothing from a broken file', () => {
    expect(readReport(b64({ outcome: 'done', note: 'Fait.', doubts: 'Le menu' }))).toEqual({
      outcome: 'done',
      note: 'Fait.',
      doubts: 'Le menu',
    });
    expect(readReport('pas du base64 !')).toEqual({});
    expect(readReport(b64({ outcome: 'maybe' }))).toEqual({});
    expect(readReport(undefined)).toEqual({});
  });

  it('launches nothing outside a window', async () => {
    const p = await project();
    t.now.value = new Date();
    const before = t.world.commands.length;
    await launchCycle(deps(), p.org);
    expect(t.world.commands.slice(before).some((c) => c.command.includes('PONO_HOOK_TOKEN'))).toBe(
      false,
    );
    expect(await jobs(p.org, p.id)).toEqual([]);
  });

  it('launches inside the window, then the webhook answers once and the work is pushed', async () => {
    const p = await project();
    t.now.value = new Date();
    await call(t, p.cookie, '/v1/windows', { method: 'POST', body: { preset: 'now' } });
    const out = await launchCycle(deps(), p.org);
    expect(out.started).toBe(1);
    const { id, token } = lastLaunch();
    expect(await jobs(p.org, p.id)).toMatchObject([{ status: 'running', attempt: 1 }]);
    expect(await taskState(p.org, p.id)).toMatchObject({ state: 'running' });
    // The context the agent reads: the task and how far it may go.
    const sent = t.world.commands.find((c) => c.command.includes(id))!.command;
    const tache = /printf %s '([^']+)' \| base64 -d > '\.pono\/tache\.md'/.exec(sent)![1]!;
    expect(Buffer.from(tache, 'base64').toString()).toContain('Page des tarifs');
    // A second cycle in the same hour does not launch twice on the project.
    expect((await launchCycle(deps(), p.org)).started).toBe(0);

    const wrong = await hook(id, 'not-the-token', { exit: 0 });
    expect(wrong.status).toBe(410);
    const ended = await hook(id, token, {
      exit: 0,
      report64: b64({ outcome: 'done', note: 'Tarifs ajoutés.', doubts: 'Les prix' }),
      // 074: Claude Code's last event, with what it spent.
      usage64: Buffer.from(
        JSON.stringify({ type: 'result', usage: { input_tokens: 900, output_tokens: 1400 } }),
      ).toString('base64'),
    });
    expect(ended.status).toBe(200);
    expect(await ended.json()).toEqual({ state: 'verifying' });
    // Single use: the token is spent.
    expect((await hook(id, token, { exit: 0 })).status).toBe(410);
    expect(await jobs(p.org, p.id)).toMatchObject([{ status: 'done', token_hash: null }]);
    expect(t.world.commands.some((c) => c.command.includes("-m 'Closes #3'"))).toBe(true);
    const spent = await withOrganization(
      t.pool,
      p.org,
      async (c) =>
        (
          await c.query(
            'SELECT tokens_in, tokens_out FROM task_runs WHERE project_id = $1 AND number = 3',
            [p.id],
          )
        ).rows[0],
    );
    expect(spent).toEqual({ tokens_in: '900', tokens_out: '1400' });
    expect((await (await call(t, p.cookie, '/v1/minutes')).json()).tokens).toMatchObject({
      input: 900,
      output: 1400,
    });
    const journal = await (await call(t, p.cookie, `/v1/journal?project=${p.id}`)).json();
    expect(journal.lines.map((l: { action: string }) => l.action)).toContain('launch.started');
  });

  it('141 (P2): an agent that found nothing to change sends the task to verification, not to failure', async () => {
    const p = await project({ files: false });
    t.now.value = new Date();
    await call(t, p.cookie, '/v1/windows', { method: 'POST', body: { preset: 'now' } });
    expect((await launchCycle(deps(), p.org)).started).toBe(1);
    const { id, token } = lastLaunch();
    const ended = await hook(id, token, {
      exit: 0,
      report64: b64({ outcome: 'done', note: 'La page des tarifs était déjà en ligne.' }),
    });
    expect(await ended.json()).toEqual({ state: 'verifying' });
    expect(await taskState(p.org, p.id)).toMatchObject({ state: 'verifying' });
  });

  it('puts the project skills on the sandbox before the agent, and names them in its prompt (106)', async () => {
    const p = await project();
    t.now.value = new Date();
    await call(t, p.cookie, '/v1/windows', { method: 'POST', body: { preset: 'now' } });
    // The sandbox's toolbox answers the skills it wrote.
    const shell = t.world.shell;
    t.world.shell = (command) =>
      [...command.matchAll(/[A-Za-z0-9+/=]{200,}/g)].some((m) =>
        Buffer.from(m[0], 'base64').toString().includes('"op":"skills"'),
      )
        ? { exitCode: 0, stdout: '{"installed":[".claude/skills/no-secrets"]}', stderr: '' }
        : shell(command);
    const before = t.world.commands.length;
    await launchCycle(deps(), p.org);
    t.world.shell = shell;
    const sent = t.world.commands.slice(before).map((c) => c.command);
    const launch = sent.findIndex((c) => c.includes('PONO_HOOK_TOKEN'));
    // The skills are written first (an adopted project keeps the safety skills on).
    const decoded = sent
      .slice(0, launch)
      .flatMap((c) =>
        [...c.matchAll(/[A-Za-z0-9+/=]{200,}/g)].map((m) => Buffer.from(m[0], 'base64').toString()),
      );
    expect(decoded.some((d) => d.includes('"op":"skills"') && d.includes('no-secrets'))).toBe(true);
    const prompt = /printf %s '([^']+)' \| base64 -d > '\.pono\/prompt\.md'/.exec(
      sent[launch]!,
    )![1]!;
    expect(Buffer.from(prompt, 'base64').toString()).toContain('no-secrets');
  });

  it('turns « done without any change » into a failed attempt, and tries once more', async () => {
    const p = await project({ files: false });
    t.now.value = new Date();
    await call(t, p.cookie, '/v1/windows', { method: 'POST', body: { preset: 'now' } });
    await launchCycle(deps(), p.org);
    const first = lastLaunch();
    const ended = await hook(first.id, first.token, { exit: 0 });
    expect(await ended.json()).toEqual({ state: 'ready' });
    // The second attempt starts in the background, in the same window.
    await expect.poll(async () => (await jobs(p.org, p.id)).length).toBe(2);
    expect(await jobs(p.org, p.id)).toMatchObject([
      { status: 'failed', attempt: 1 },
      { status: 'running', attempt: 2 },
    ]);
    expect(lastLaunch().id).not.toBe(first.id);
  });

  it('a subscription limit puts the task back in the queue, without counting it or retrying (102)', async () => {
    const p = await project({ files: false });
    t.now.value = new Date();
    await call(t, p.cookie, '/v1/windows', { method: 'POST', body: { preset: 'now' } });
    await launchCycle(deps(), p.org);
    const { id, token } = lastLaunch();
    // Claude Code's real words (2026-12-10), with a clean exit and no report.
    const said = JSON.stringify({
      type: 'result',
      result: "You've hit your 5-hour limit · resets 2am (UTC)",
    });
    const ended = await hook(id, token, {
      exit: 0,
      usage64: Buffer.from(said).toString('base64'),
    });
    expect(await ended.json()).toEqual({ state: 'ready' });
    expect(await taskState(p.org, p.id)).toMatchObject({ state: 'ready', attempts: 0 });
    expect(await jobs(p.org, p.id)).toMatchObject([{ status: 'failed', attempt: 1 }]);
    const note = await withOrganization(
      t.pool,
      p.org,
      async (c) =>
        (
          await c.query('SELECT last_note FROM task_runs WHERE project_id = $1 AND number = 3', [
            p.id,
          ])
        ).rows[0].last_note as string,
    );
    expect(note).toContain('reprise : 2am (UTC)');
    // No second attempt now: the limit is still there.
    await new Promise((r) => setTimeout(r, 200));
    expect((await jobs(p.org, p.id)).length).toBe(1);
    expect(agentLimit('Codex: usage limit reached, try again later')).toBe('');
    expect(agentLimit('All good.')).toBeNull();
  });

  it('blocks the task when no coding agent is connected on the sandbox', async () => {
    const p = await project({ loggedIn: false });
    t.now.value = new Date();
    await call(t, p.cookie, '/v1/windows', { method: 'POST', body: { preset: 'now' } });
    expect((await launchCycle(deps(), p.org)).started).toBe(0);
    expect(await taskState(p.org, p.id)).toMatchObject({ state: 'handed_back' });
  });

  it('expires a silent job, and three failures in a row pause the launches', async () => {
    const p = await project();
    const start = new Date();
    t.now.value = start;
    await call(t, p.cookie, '/v1/windows', { method: 'POST', body: { preset: 'now' } });
    await launchCycle(deps(), p.org);
    // Past the deadline (45 min of work and 15 of margin): the job expires.
    t.now.value = new Date(start.getTime() + 61 * 60_000);
    const out = await launchCycle(deps(), p.org);
    expect(out.expired).toBe(1);
    expect((await jobs(p.org, p.id))[0]).toMatchObject({ status: 'expired', token_hash: null });
    // Two more failures: the breaker takes the project out of the windows.
    for (let i = 0; i < 2; i++) {
      await withOrganization(t.pool, p.org, (c) =>
        c.query(
          "UPDATE task_runs SET state = 'ready', attempts = 0, handed_back = false WHERE project_id = $1",
          [p.id],
        ),
      );
      if (!(await jobs(p.org, p.id)).some((j) => j.status === 'running'))
        await launchCycle(deps(), p.org);
      const { id, token } = lastLaunch();
      await hook(id, token, { exit: 1 });
      await new Promise((r) => setTimeout(r, 50));
    }
    const paused = await withOrganization(
      t.pool,
      p.org,
      async (c) =>
        (await c.query('SELECT launch_paused_at FROM projects WHERE id = $1', [p.id])).rows[0],
    );
    expect(paused.launch_paused_at).not.toBeNull();
    const todo = await (await call(t, p.cookie, '/v1/todo')).json();
    expect(todo.items.map((i: { kind: string }) => i.kind)).toContain('launch_paused');
    // Nothing launches while paused, and the person resumes.
    const before = t.world.commands.length;
    await withOrganization(t.pool, p.org, (c) =>
      c.query("UPDATE jobs SET status = 'failed' WHERE project_id = $1 AND status = 'running'", [
        p.id,
      ]),
    );
    expect((await launchCycle(deps(), p.org)).started).toBe(0);
    expect(t.world.commands.length).toBe(before);
    const resumed = await call(t, p.cookie, `/v1/projects/${p.id}/launch/resume`, {
      method: 'POST',
    });
    expect(resumed.status).toBe(204);
    const after = await (await call(t, p.cookie, '/v1/todo')).json();
    expect(after.items.map((i: { kind: string }) => i.kind)).not.toContain('launch_paused');
  });
});

const stream = [
  '{"type":"system","subtype":"init"}',
  JSON.stringify({
    type: 'assistant',
    message: { content: [{ type: 'text', text: 'Je lis la tâche.' }] },
  }),
  JSON.stringify({
    type: 'assistant',
    message: { content: [{ type: 'tool_use', name: 'Edit', input: { file_path: 'tarifs.html' } }] },
  }),
  'npm test: 12 passed',
].join('\n');

describe('the live view and Stop (073)', () => {
  it('reads Claude Code events and plain output, and drops a line cut by tail', () => {
    const live = readLive(`<<<cut>>>\nype":"assistant"}\n${stream}\n<<<alive>>>\nyes\n`);
    expect(live.alive).toBe(true);
    expect(live.lines).toEqual([
      { kind: 'say', text: 'Je lis la tâche.' },
      { kind: 'tool', text: 'Edit · tarifs.html' },
      { kind: 'out', text: 'npm test: 12 passed' },
    ]);
    expect(readLive('<<<gone>>>\n')).toMatchObject({ gone: true, lines: [] });
    expect(readLive('fini\n<<<alive>>>\nno\n').alive).toBe(false);
  });

  it('follows the agent from the sandbox, then stops it: the task comes back to the person', async () => {
    const p = await project();
    t.now.value = new Date();
    await call(t, p.cookie, '/v1/windows', { method: 'POST', body: { preset: 'now' } });
    await launchCycle(deps(), p.org);
    const { id, token } = lastLaunch();
    const base = t.world.shell;
    t.world.shell = (command) =>
      command.includes('<<<alive>>>')
        ? { exitCode: 0, stdout: `${stream}\n<<<alive>>>\nyes\n`, stderr: '' }
        : base(command);
    const running = await (await call(t, p.cookie, '/v1/jobs')).json();
    expect(running.jobs).toEqual([expect.objectContaining({ projectId: p.id, number: 3 })]);
    const live = await (await call(t, p.cookie, `/v1/projects/${p.id}/tasks/3/live`)).json();
    expect(live).toMatchObject({ running: true, agent: 'claude-code', alive: true });
    expect(live.lines.map((l: { kind: string }) => l.kind)).toEqual(['say', 'tool', 'out']);
    // The feed is read from the sandbox, never written to the database.
    const stored = await withOrganization(
      t.pool,
      p.org,
      async (c) =>
        (await c.query("SELECT count(*)::int AS n FROM journal WHERE detail::text LIKE '%Je lis%'"))
          .rows[0],
    );
    expect(stored.n).toBe(0);

    const stopped = await call(t, p.cookie, `/v1/projects/${p.id}/tasks/3/stop`, {
      method: 'POST',
    });
    expect(await stopped.json()).toEqual({ state: 'handed_back' });
    const halt = t.world.commands.at(-1)!.command;
    expect(t.world.commands.some((c) => c.command.includes('pkill -TERM -s "$P"'))).toBe(true);
    expect(halt).toBeDefined();
    // A late call from the sandbox finds the token spent.
    expect((await hook(id, token, { exit: 143 })).status).toBe(410);
    expect(await jobs(p.org, p.id)).toMatchObject([{ status: 'failed', token_hash: null }]);
    const again = await call(t, p.cookie, `/v1/projects/${p.id}/tasks/3/stop`, { method: 'POST' });
    expect(again.status).toBe(409);
    expect(
      await (await call(t, p.cookie, `/v1/projects/${p.id}/tasks/3/live`)).json(),
    ).toMatchObject({
      running: false,
      lines: [],
    });
  });
});

/** The launch, live and stop commands in a real shell, with a stand-in agent and curl (Linux). */
describe.skipIf(process.platform === 'win32')('the launch commands in a real shell', () => {
  it('launches, follows, calls back once with the report and the tokens; stop ends it all', async () => {
    const { mkdtempSync, mkdirSync, writeFileSync, existsSync, readFileSync, chmodSync } =
      await import('node:fs');
    const { join } = await import('node:path');
    const { tmpdir } = await import('node:os');
    const { execFileSync } = await import('node:child_process');
    const { launchCommand, liveCommand, haltCommand } =
      await import('../src/features/devloop/agent.js');
    const root = mkdtempSync(join(tmpdir(), 'pono-launch-'));
    const home = join(root, 'home');
    const bin = join(root, 'bin');
    const repository = 'jc/site';
    mkdirSync(join(home, 'work', 'site'), { recursive: true });
    mkdirSync(bin);
    // The stand-in agent: two steps, its report, its result event; SLOW makes it wait.
    writeFileSync(
      join(bin, 'claude'),
      [
        '#!/bin/sh',
        'echo \'{"type":"assistant","message":{"content":[{"type":"text","text":"Je commence."}]}}\'',
        'echo \'{"type":"assistant","message":{"content":[{"type":"tool_use","name":"Edit","input":{"file_path":"index.html"}}]}}\'',
        '[ -n "$SLOW" ] && sleep 30',
        'echo \'{"outcome":"done","note":"Fait."}\' > .pono/report.json',
        'echo \'{"type":"result","result":"Fait.","usage":{"input_tokens":10,"output_tokens":20}}\'',
      ].join('\n'),
    );
    writeFileSync(join(bin, 'curl'), `#!/bin/sh\nprintf '%s\n' "$@" >> "${root}/curl.$PONO_JOB"\n`);
    chmodSync(join(bin, 'claude'), 0o755);
    chmodSync(join(bin, 'curl'), 0o755);
    const sh = (command: string, extra: Record<string, string> = {}) =>
      execFileSync('sh', ['-c', command], {
        env: { ...process.env, HOME: home, PATH: `${bin}:${process.env.PATH}`, ...extra },
        encoding: 'utf8',
      });
    const launch = (extra: Record<string, string> = {}) => {
      const out = sh(
        launchCommand({
          repository,
          agent: 'claude-code',
          files: { '.pono/tache.md': '# Tâche\n', '.pono/prompt.md': 'Fais-le.' },
          minutes: 1,
          hook: { url: 'https://pono.test/hooks/jobs/x', token: 'tok' },
        }),
        extra,
      );
      return /<<<job>>>(\d+)/.exec(out)![1]!;
    };
    const waitFor = async (check: () => boolean) => {
      for (let i = 0; i < 100 && !check(); i++) await new Promise((r) => setTimeout(r, 50));
      return check();
    };

    const job = launch();
    const dir = join(home, 'work', 'site', '.pono', 'jobs');
    expect(await waitFor(() => existsSync(join(root, `curl.${job}`)))).toBe(true);
    expect(existsSync(join(dir, `${job}.pid`))).toBe(true);
    const sent = readFileSync(join(root, `curl.${job}`), 'utf8');
    const data = JSON.parse(sent.split('\n')[sent.split('\n').indexOf('--data') + 1]!);
    expect(data.exit).toBe(0);
    expect(readReport(data.report64)).toMatchObject({ outcome: 'done', note: 'Fait.' });
    const { readTokens } = await import('../src/features/minutes/index.js');
    expect(readTokens(Buffer.from(data.usage64, 'base64').toString())).toEqual({
      input: 10,
      output: 20,
    });
    expect(sent).toContain('authorization: Bearer tok');
    const done = readLive(sh(liveCommand(repository, job)));
    expect(done.alive).toBe(false);
    expect(done.lines.slice(0, 2)).toEqual([
      { kind: 'say', text: 'Je commence.' },
      { kind: 'tool', text: 'Edit · index.html' },
    ]);

    // A slow agent, stopped: its process group ends and the sandbox never calls back.
    const slow = launch({ SLOW: '1' });
    expect(
      await waitFor(() => readLive(sh(liveCommand(repository, slow))).lines.length === 2),
    ).toBe(true);
    expect(readLive(sh(liveCommand(repository, slow))).alive).toBe(true);
    expect(sh(haltCommand(repository, slow)).trim()).toBe('stopped');
    expect(await waitFor(() => !readLive(sh(liveCommand(repository, slow))).alive)).toBe(true);
    // Nothing of the session is left: not the agent under timeout, not its sleep.
    const sid = readFileSync(join(dir, `${slow}.pid`), 'utf8').trim();
    expect(await waitFor(() => sh(`pgrep -s ${sid} || true`).trim() === '')).toBe(true);
    await new Promise((r) => setTimeout(r, 300));
    expect(existsSync(join(root, `curl.${slow}`))).toBe(false);
  }, 20_000);
});

describe('a task that waits for the person (104)', () => {
  it('is told at once by email, with the way to decide and the preview; not in the quiet hours', async () => {
    const p = await project();
    const owner = createPool(inject('ownerUrl'));
    await owner.query(
      `UPDATE people SET email = 'ada@example.com' WHERE id IN (SELECT person_id FROM members WHERE organization_id = $1)`,
      [p.org],
    );
    await owner.end();
    await withOrganization(t.pool, p.org, (c) =>
      c.query(
        `INSERT INTO task_runs (organization_id, project_id, number, title, state, last_note)
         VALUES ($1, $2, 3, 'Page des tarifs', 'to_decide', 'Tarifs ajoutés.')
         ON CONFLICT (project_id, number) DO UPDATE SET state = 'to_decide', title = 'Page des tarifs'`,
        [p.org, p.id],
      ),
    );
    const sent: { to: string[]; subject: string; text: string }[] = [];
    const told = {
      ...deps(),
      publicUrl: 'https://pono.test',
      notifier: { send: async (m: (typeof sent)[number]) => void sent.push(m) },
    };
    t.now.value = new Date('2026-12-10T12:00:00Z');
    expect(await tellTaskReady(told, p.org, p.id, 3)).toBe(true);
    expect(sent[0]!.to).toEqual(['ada@example.com']);
    expect(sent[0]!.text).toContain('Page des tarifs');
    expect(sent[0]!.text).toContain('https://pono.test/decide');
    expect(sent[0]!.text).toContain(`https://pono.test/v1/projects/${p.id}/preview`);
    // 23 h: quiet hours, the morning summary will say it.
    t.now.value = new Date('2026-12-10T23:00:00Z');
    expect(await tellTaskReady(told, p.org, p.id, 3)).toBe(false);
    expect(sent).toHaveLength(1);
  });

  it('with « accept when green », Pono accepts the task by the rule and says so (104)', async () => {
    const p = await project();
    const owner = createPool(inject('ownerUrl'));
    await owner.query(
      `UPDATE people SET email = 'ada@example.com' WHERE id IN (SELECT person_id FROM members WHERE organization_id = $1)`,
      [p.org],
    );
    await owner.end();
    const set = await call(t, p.cookie, '/v1/policy/auto_accept', {
      method: 'PUT',
      body: { value: true },
    });
    expect(set.status).toBe(200);
    await withOrganization(t.pool, p.org, (c) =>
      c.query(
        `INSERT INTO task_runs (organization_id, project_id, number, title, state)
         VALUES ($1, $2, 3, 'Page des tarifs', 'to_decide')
         ON CONFLICT (project_id, number) DO UPDATE SET state = 'to_decide'`,
        [p.org, p.id],
      ),
    );
    const sent: { to: string[]; subject: string; text: string }[] = [];
    t.now.value = new Date('2026-12-10T12:00:00Z');
    await whenTaskReady(
      {
        ...deps(),
        publicUrl: 'https://pono.test',
        notifier: { send: async (m: (typeof sent)[number]) => void sent.push(m) },
      },
      p.org,
      p.id,
      3,
    );
    expect(await taskState(p.org, p.id)).toMatchObject({ state: 'accepted' });
    expect(sent[0]!.subject).toContain('acceptée');
    const journal = await (await call(t, p.cookie, `/v1/journal?project=${p.id}`)).json();
    expect(journal.lines.map((l: { action: string }) => l.action)).toContain('task.accepted');
  });
});
