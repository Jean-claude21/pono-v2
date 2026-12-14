import { createHmac, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { loopCycle } from '../src/features/loops/index.js';
import { nextTask } from '../src/features/tasks/index.js';
import { listSignals } from '../src/features/signals/index.js';
import { systemActor } from '../src/platform/context.js';
import { withOrganization } from '../src/platform/db.js';
import { hashToken } from '../src/platform/secrets.js';
import { call, signIn, testApp, type TestApp } from './support/app.js';

/** Incidents and deployments (082, D-088): an error or a broken CI becomes a ready task. */

const SECRET = 'a-webhook-secret-of-test';
let t: TestApp;
let h: TestApp;
beforeAll(() => {
  t = testApp();
  h = { ...t, app: createApp({ ...t.deps, webhookSecret: SECRET }) };
});
afterAll(async () => t.pool.end());

async function workshop() {
  const cookie = await signIn(h, `i${randomUUID().slice(0, 8)}`);
  await call(h, cookie, '/v1/connections', {
    method: 'POST',
    body: { provider: 'code', fields: { token: 'good' } },
  });
  const name = `inc-${randomUUID().slice(0, 6)}`;
  const repo = `jc/${name}`;
  t.world.repositories.push({
    fullName: repo,
    name,
    defaultBranch: 'main',
    url: '',
    private: true,
    pushedAt: null,
  });
  const { id } = await (
    await call(h, cookie, '/v1/projects', { method: 'POST', body: { repository: repo } })
  ).json();
  const me = await (await call(h, cookie, '/v1/me')).json();
  return { cookie, id: id as string, repo, name, org: me.organization.id as string };
}
type W = Awaited<ReturnType<typeof workshop>>;

const event = (kind: string, payload: unknown, secret = SECRET) => {
  const body = JSON.stringify(payload);
  return h.app.request('/hooks/code', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-github-event': kind,
      'x-hub-signature-256': `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`,
    },
    body,
  });
};
const run = (p: W, conclusion: string, branch = 'main') => ({
  action: 'completed',
  workflow_run: {
    name: 'CI',
    conclusion,
    head_branch: branch,
    head_sha: 'abcdef1234567',
    html_url: `https://code.test/${p.repo}/actions/runs/7`,
  },
  repository: { full_name: p.repo },
});
const open = (p: W) => withOrganization(t.pool, p.org, (c) => listSignals(c, { open: true }));

describe('incidents and deployments (082)', () => {
  it('sets Pono’s signed webhook on the repository, from the console', async () => {
    const p = await workshop();
    let view = await (await call(h, p.cookie, `/v1/projects/${p.id}/incidents`)).json();
    expect(view).toEqual({ hook: null, available: true });
    const set = await call(h, p.cookie, `/v1/projects/${p.id}/incidents/hook`, { method: 'POST' });
    expect(set.status).toBe(201);
    expect(t.world.hooks).toContain(`events:${p.repo}:http://console.test/hooks/code`);
    view = await (await call(h, p.cookie, `/v1/projects/${p.id}/incidents`)).json();
    expect(view.hook).not.toBeNull();
    // Without Pono's secret, the button says so instead of setting a hook that cannot be read.
    expect(
      (await call(t, p.cookie, `/v1/projects/${p.id}/incidents/hook`, { method: 'POST' })).status,
    ).toBe(503);
  });

  it('a project Pono launches sends its events from the first day (137)', async () => {
    const live = {
      ...t,
      app: createApp({ ...t.deps, webhookSecret: SECRET, publicUrl: 'https://pono.test' }),
    };
    const launch = async (app: TestApp) => {
      const cookie = await signIn(app, `l${randomUUID().slice(0, 8)}`);
      await call(app, cookie, '/v1/connections', {
        method: 'POST',
        body: { provider: 'code', fields: { token: 'good' } },
      });
      const name = `lan-${randomUUID().slice(0, 6)}`;
      const res = await call(app, cookie, '/v1/launch', {
        method: 'POST',
        body: { template: 'blank', name },
      });
      expect(res.status).toBe(201);
      const { projectId } = await res.json();
      return { cookie, name, id: projectId as string };
    };
    const p = await launch(live);
    expect(
      t.world.hooks.some(
        (h) => h.startsWith('events:') && h.endsWith(`${p.name}:https://pono.test/hooks/code`),
      ),
    ).toBe(true);
    const view = await (await call(live, p.cookie, `/v1/projects/${p.id}/incidents`)).json();
    expect(view.hook).not.toBeNull();
    // A local Pono (no https address) sets none: the code host could not reach it.
    const local = await launch(h);
    expect(t.world.hooks.some((x) => x.includes(local.name) && x.startsWith('events:'))).toBe(
      false,
    );
  });

  it('a failed workflow on the default branch becomes a repair task, with its trace', async () => {
    const p = await workshop();
    await call(h, p.cookie, '/v1/loops/ci_failed', {
      method: 'PUT',
      body: { level: 'act_window' },
    });
    expect((await event('workflow_run', run(p, 'failure', 'feature-x'))).status).toBe(200);
    expect(await open(p)).toEqual([]);
    expect(await (await event('workflow_run', run(p, 'failure'))).json()).toEqual({ signals: 1 });
    expect((await open(p))[0]).toMatchObject({ kind: 'ci_failed', projectId: p.id });

    expect(await loopCycle(t.deps as never, p.org)).toBe(1);
    const issue = (t.world.issues.get(p.repo) ?? []).at(-1)!;
    expect(issue.title).toBe('Le contrôle « CI » échoue sur main');
    expect(issue.body).toContain(`https://code.test/${p.repo}/actions/runs/7`);
    expect(issue.body).toContain('The workflow passes again on the branch where it failed');
    const next = await nextTask(t.deps as never, systemActor(p.org), { only: [p.id] });
    expect(next.task?.title).toBe(issue.title);

    // Green again: the signal closes.
    await event('workflow_run', run(p, 'success'));
    expect(await open(p)).toEqual([]);
  });

  it('138: a failed workflow on dev is a task by default, without any setting', async () => {
    const p = await workshop();
    expect(await (await event('workflow_run', run(p, 'failure', 'dev'))).json()).toEqual({
      signals: 1,
    });
    expect(await loopCycle(t.deps as never, p.org)).toBe(1);
    const issue = (t.world.issues.get(p.repo) ?? []).at(-1)!;
    expect(issue.title).toBe('Le contrôle « CI » échoue sur dev');
    // Green on dev closes it; another branch still says nothing.
    await event('workflow_run', run(p, 'success', 'dev'));
    expect(await open(p)).toEqual([]);
    // 143: nobody worked on its task yet: the next cycle closes it, with the reason on the issue.
    await loopCycle(t.deps as never, p.org);
    expect(
      t.world.comments.some(
        (c) => c.fullName === p.repo && c.number === issue.number && /réglé tout seul/.test(c.body),
      ),
    ).toBe(true);
    expect((t.world.issues.get(p.repo) ?? []).some((i) => i.number === issue.number)).toBe(false);
    expect(await (await event('workflow_run', run(p, 'failure', 'feature-y'))).json()).toEqual({
      signals: 0,
    });
  });

  it('a failed production deployment is the deploy loop’s signal; a success closes it', async () => {
    const p = await workshop();
    const status = (state: string, environment = 'Production') => ({
      deployment_status: { state, log_url: `https://host.test/${p.name}/deploys/3` },
      deployment: { environment, sha: '1234567890' },
      repository: { full_name: p.repo },
    });
    await event('deployment_status', status('failure', 'Preview'));
    expect(await open(p)).toEqual([]);
    await event('deployment_status', status('failure'));
    expect((await open(p)).map((s) => s.kind)).toEqual(['deploy_failed']);
    await event('deployment_status', status('success'));
    expect(await open(p)).toEqual([]);
  });

  it('an error past its threshold becomes a task the next hour', async () => {
    const p = await workshop();
    const token = `tok_${randomUUID().replace(/-/g, '')}`;
    const me = await (await call(h, p.cookie, '/v1/me')).json();
    await withOrganization(t.pool, p.org, async (client) => {
      await client.query(
        `INSERT INTO connections (organization_id, provider, kind, account, status, sealed_credential, created_by, signal, hook_hash)
         VALUES ($1, 'glitchtip', 'errors', 'team', 'active', 'sealed', $2, true, $3)`,
        [p.org, me.person.id, hashToken(token)],
      );
      await client.query(
        "UPDATE projects SET errors_provider = 'glitchtip', errors_project = $2 WHERE id = $1",
        [p.id, p.name],
      );
    });
    await call(h, p.cookie, '/v1/loops/error', {
      method: 'PUT',
      body: { level: 'act_window', threshold: 2 },
    });
    const alert = {
      text: 'GlitchTip Alert',
      attachments: [
        {
          title: 'TypeError on /cart',
          title_link: 'https://errors.test/issues/9',
          fields: [{ title: 'Project', value: p.name }],
        },
      ],
    };
    const post = () =>
      h.app.request(`/hooks/errors/${token}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(alert),
      });
    await post();
    expect(await loopCycle(t.deps as never, p.org)).toBe(0);
    await post();
    expect(await loopCycle(t.deps as never, p.org)).toBe(1);
    const issue = (t.world.issues.get(p.repo) ?? []).at(-1)!;
    expect(issue.title).toBe('TypeError on /cart');
    expect(issue.body).toContain('https://errors.test/issues/9');
  });

  it('refuses an unsigned event', async () => {
    const p = await workshop();
    expect((await event('workflow_run', run(p, 'failure'), 'not-the-secret-at-all')).status).toBe(
      401,
    );
    expect(await open(p)).toEqual([]);
  });
});
