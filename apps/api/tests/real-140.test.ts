import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { systemActor } from '../src/platform/context.js';
import { withOrganization } from '../src/platform/db.js';
import { releaseStale, STALE_MS } from '../src/features/tasks/index.js';
import { launchCommand } from '../src/features/devloop/agent.js';
import { EXPIRY_SLACK_MS, launchCycle } from '../src/features/jobs/index.js';
import { alertWhich } from '../src/features/operations/index.js';
import { summaryText, type NightReport } from '../src/features/night/index.js';
import { call, signIn, testApp, type TestApp } from './support/app.js';

// 140: what the real tests of 2026-12-13 found. A task a chat took and never reported on stayed
// « in progress » for good, and every task depending on it could never start.

let t: TestApp;
beforeAll(() => {
  t = testApp();
});
afterAll(async () => t.pool.end());

describe('140: a forgotten task goes back to the queue', () => {
  it('gives back what a chat left running for hours, never what Pono is working on', async () => {
    const cookie = await signIn(t, `s${randomUUID().slice(0, 8)}`);
    const org = (await (await call(t, cookie, '/v1/me')).json()).organization.id as string;
    const actor = systemActor(org);
    const now = new Date();
    const old = new Date(now.getTime() - STALE_MS - 60_000);
    const released = await withOrganization(t.pool as never, org, async (client) => {
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO projects (organization_id, name, repository, default_branch, hosting_status, database_status, link_status, state, state_reason)
         VALUES ($1, 'oubli', $2, 'main', 'missing', 'missing', 'missing', 'idle', 'no_recent_activity') RETURNING id`,
        [org, `jc/oubli-${randomUUID().slice(0, 6)}`],
      );
      const project = rows[0]!.id;
      // #1 left running by a chat long ago, #2 scheduled long ago, #3 running but recent,
      // #4 running long ago with a job of Pono's still on it.
      for (const [number, state] of [
        [1, 'running'],
        [2, 'scheduled'],
        [3, 'running'],
        [4, 'running'],
      ] as const)
        await client.query(
          `INSERT INTO task_runs (organization_id, project_id, number, state, claimed_at) VALUES ($1, $2, $3, $4, $5)`,
          [org, project, number, state, number === 3 ? now : old],
        );
      await client.query(
        `INSERT INTO jobs (organization_id, project_id, number, status, expires_at) VALUES ($1, $2, 4, 'running', $3)`,
        [org, project, new Date(now.getTime() + 3_600_000)],
      );
      const back = await releaseStale(client, actor, project, now);
      const states = (
        await client.query<{ number: number; state: string; attempts: number }>(
          'SELECT number, state, attempts FROM task_runs WHERE project_id = $1 ORDER BY number',
          [project],
        )
      ).rows;
      const journal = (
        await client.query<{ action: string }>(
          "SELECT action FROM journal WHERE project_id = $1 AND action = 'task.released'",
          [project],
        )
      ).rows;
      return { back, states, journal };
    });
    expect(released.back.sort()).toEqual([1, 2]);
    expect(released.states.map((s) => [s.number, s.state, s.attempts])).toEqual([
      [1, 'ready', 0],
      [2, 'ready', 0],
      [3, 'running', 0],
      [4, 'running', 0],
    ]);
    expect(released.journal).toHaveLength(2);
  });
});

describe('140: a launch on a sandbox made without an agent', () => {
  it('installs Claude Code or Codex first when the sandbox lacks it', () => {
    for (const [agent, pkg, bin] of [
      ['claude-code', '@anthropic-ai/claude-code', 'claude'],
      ['codex', '@openai/codex', 'codex'],
    ] as const) {
      const command = launchCommand({
        repository: 'jc/site',
        agent,
        files: {},
        minutes: 45,
        hook: { url: 'https://pono.test/hooks/jobs/x', token: 't' },
      });
      expect(command).toContain(`command -v ${bin} >/dev/null 2>&1 || npm install -g --prefix`);
      expect(command).toContain(pkg);
      // Before timeout: timeout cannot start a builtin, and the agent must keep its time limit.
      expect(command.indexOf(`command -v ${bin}`)).toBeLessThan(command.indexOf('timeout 2700'));
      expect(command).not.toMatch(/timeout \d+ command -v/);
    }
  });
});

describe('140: the hourly cycle closes a job ending just after it', () => {
  it('expires a job whose end falls within the slack, and leaves a later one running', async () => {
    const cookie = await signIn(t, `e${randomUUID().slice(0, 8)}`);
    const org = (await (await call(t, cookie, '/v1/me')).json()).organization.id as string;
    const now = t.now.value;
    const project = await withOrganization(t.pool as never, org, async (client) => {
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO projects (organization_id, name, repository, default_branch, hosting_status, database_status, link_status, state, state_reason)
         VALUES ($1, 'expire', $2, 'main', 'missing', 'missing', 'missing', 'idle', 'no_recent_activity') RETURNING id`,
        [org, `jc/expire-${randomUUID().slice(0, 6)}`],
      );
      const id = rows[0]!.id;
      for (const [number, ms] of [
        [1, EXPIRY_SLACK_MS - 60_000],
        [2, EXPIRY_SLACK_MS + 60_000],
      ] as const)
        await client.query(
          `INSERT INTO jobs (organization_id, project_id, number, status, expires_at) VALUES ($1, $2, $3, 'running', $4)`,
          [org, id, number, new Date(now.getTime() + ms)],
        );
      return id;
    });
    const r = await launchCycle(t.deps as never, org);
    expect(r.expired).toBe(1);
    const left = await withOrganization(
      t.pool as never,
      org,
      async (client) =>
        (
          await client.query<{ number: number; status: string }>(
            'SELECT number, status FROM jobs WHERE project_id = $1 ORDER BY number',
            [project],
          )
        ).rows,
    );
    expect(left).toEqual([
      { number: 1, status: 'expired' },
      { number: 2, status: 'running' },
    ]);
  });
});

describe('140 (T2): the emails say what to look at', () => {
  it('names the service and how full it is, or the project and what it asks for', () => {
    expect(
      alertWhich(
        {
          kind: 'quota',
          project: null,
          detail: { provider: 'neon', subject: 'firmo', ratio: 0.83 },
        },
        'fr',
      ),
    ).toBe('Neon · firmo 83 %');
    expect(
      alertWhich(
        { kind: 'server', project: 'carnet', detail: { projectId: 'x', name: 'RESEND_API_KEY' } },
        'fr',
      ),
    ).toBe('carnet demande RESEND_API_KEY');
    expect(alertWhich({ kind: 'release', project: null, detail: {} }, 'en')).toBeNull();
  });

  it('says a signal in its own words, in each language, with its project', () => {
    const report: NightReport = {
      since: new Date().toISOString(),
      done: [],
      tried: [],
      handedBack: [],
      waiting: [],
      signals: [
        {
          projectId: 'p',
          title: 'undefined: the CI fails on dev',
          level: 'bad',
          occurrences: 2,
          project: 'cahier',
          said: { fr: 'La CI échoue sur dev', en: 'The CI fails on dev' },
        },
      ],
    };
    const { text } = summaryText(report, 0, 'https://pono.test');
    expect(text).toContain('• cahier : La CI échoue sur dev (×2)');
    expect(text).toContain('• cahier : The CI fails on dev (×2)');
    expect(text).not.toContain('undefined');
  });
});

describe('140 (T1): an agent whose account refuses the work', () => {
  it('reads the refusal from the run, and nothing from an ordinary error', async () => {
    const { agentRefused } = await import('../src/features/devloop/agent.js');
    const refused = JSON.stringify({
      type: 'result',
      is_error: true,
      api_error_status: 403,
      api_error_code: 'oauth_not_allowed_for_organization',
      result:
        'Your organization has disabled Claude subscription access for Claude Code · Use an Anthropic API key instead, or ask your admin to enable access',
    });
    expect(agentRefused(`noise\n${refused}\n`)).toMatch(/disabled Claude subscription access/);
    expect(
      agentRefused(JSON.stringify({ type: 'result', is_error: true, api_error_status: 500 })),
    ).toBeNull();
    expect(agentRefused('{"type":"result","is_err')).toBeNull();
  });
});
