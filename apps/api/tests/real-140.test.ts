import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { systemActor } from '../src/platform/context.js';
import { withOrganization } from '../src/platform/db.js';
import { releaseStale, STALE_MS } from '../src/features/tasks/index.js';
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
