import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { systemActor } from '../src/platform/context.js';
import { withOrganization } from '../src/platform/db.js';
import {
  chatReleaseOn,
  evaluateReleases,
  planOnly,
  proposalTitle,
} from '../src/features/releases/index.js';
import { sameTitle } from '../src/features/tasks/index.js';
import { call, signIn, testApp, type TestApp } from './support/app.js';

// 138 (D-143): what the 2026-12-13 audit found. A release finishes the tasks it names, a task is
// never opened twice, the validated plan goes in without a preview, a red CI on dev is a signal.

let t: TestApp;
beforeAll(() => {
  t = testApp();
});
afterAll(async () => t.pool.end());

const sha = () => randomUUID().replace(/-/g, '').slice(0, 12);

async function project() {
  const cookie = await signIn(t, `r${randomUUID().slice(0, 8)}`);
  for (const provider of ['code', 'host'])
    await call(t, cookie, '/v1/connections', {
      method: 'POST',
      body: { provider, fields: { token: 'good' } },
    });
  const name = `rel-${randomUUID().slice(0, 6)}`;
  const fullName = `jc/${name}`;
  const ref = `site-${name}`;
  t.world.repositories.push({
    fullName,
    name,
    defaultBranch: 'main',
    url: '',
    private: false,
    pushedAt: null,
  });
  t.world.sites.set(ref, {
    ref,
    repository: fullName,
    productionUrl: `https://${name}.test`,
    productionBranch: 'main',
    updatedAt: null,
  });
  const { id } = await (
    await call(t, cookie, '/v1/projects', { method: 'POST', body: { repository: fullName } })
  ).json();
  const org = (await (await call(t, cookie, '/v1/me')).json()).organization.id as string;
  const open = (number: number, files = ['src/content.ts'], preview = true) => {
    const head = sha();
    t.world.proposals.set(fullName, [
      { number, title: 'Release dev', headSha: head, branch: 'dev', url: `u/${number}` },
    ]);
    t.world.proposalFiles.set(
      `${fullName}#${number}`,
      files.map((path) => ({ path, status: 'modified', binary: false, patch: '@@ -1 +1 @@\n+x' })),
    );
    if (preview)
      t.world.deployments.set(ref, [
        ...(t.world.deployments.get(ref) ?? []),
        {
          externalId: `p-${head}`,
          environment: 'preview',
          status: 'succeeded',
          url: null,
          commitSha: head,
          createdAt: new Date(),
        },
      ]);
    return head;
  };
  const task = async (title: string) =>
    (
      await (
        await call(t, cookie, `/v1/projects/${id}/tasks`, { method: 'POST', body: { title } })
      ).json()
    ).number as number;
  return { cookie, id: id as string, fullName, org, open, task };
}

describe('the audit of 2026-12-13 (138)', () => {
  it('a release in production accepts and closes the tasks it names', async () => {
    const p = await project();
    const one = await p.task('Enregistrer un dépôt');
    const two = await p.task('Marquer prêt');
    const other = await p.task('Plus tard');
    p.open(11);
    const [release] = await evaluateReleases(t.deps as never, systemActor(p.org), p.id, {
      tasks: { number: 11, list: [one, two] },
    });
    expect(release).toMatchObject({ number: 11, status: 'waiting', tasks: [one, two] });
    expect(
      (await call(t, p.cookie, `/v1/releases/${release!.id}/approve`, { method: 'POST' })).status,
    ).toBe(204);
    const open = (t.world.issues.get(p.fullName) ?? []).map((i) => i.number);
    expect(open).toEqual([other]);
    expect(
      t.world.comments.filter((c) => c.fullName === p.fullName && /n° 11/.test(c.body)),
    ).toHaveLength(2);
    const states = await withOrganization(t.pool as never, p.org, (client) =>
      client.query<{ number: number; state: string }>(
        'SELECT number, state FROM task_runs WHERE project_id = $1 ORDER BY number',
        [p.id],
      ),
    );
    expect(states.rows.filter((r) => r.state === 'accepted').map((r) => r.number)).toEqual([
      one,
      two,
    ]);
  });

  it('never opens the same task twice', async () => {
    const p = await project();
    const first = await p.task('Créer la fiche de dépôt');
    const again = await p.task('  créer la FICHE de dépôt. ');
    expect(again).toBe(first);
    expect(t.world.issues.get(p.fullName)).toHaveLength(1);
    expect(sameTitle('Créer la fiche de dépôt')).toBe(sameTitle('creer la fiche de depot'));
  });

  it('the validated plan goes in without a preview, in any mode', async () => {
    const p = await project();
    p.open(6, ['.pono/plan.yaml'], false);
    const [release] = await evaluateReleases(t.deps as never, systemActor(p.org), p.id);
    expect(release).toMatchObject({ number: 6, status: 'merged' });
    expect(planOnly([{ path: '.pono/plan.yaml' }, { path: 'src/a.ts' }])).toBe(false);
    expect(planOnly([])).toBe(false);
  });

  it('a red CI on what dev proposes opens the « CI broken » signal; green closes it', async () => {
    const p = await project();
    const head = p.open(12);
    t.world.checks.set(head, { state: 'failed', failing: ['test'] });
    const [refused] = await evaluateReleases(t.deps as never, systemActor(p.org), p.id);
    expect(refused).toMatchObject({ verdict: 'refused' });
    const signals = async () =>
      (
        await withOrganization(t.pool as never, p.org, (client) =>
          client.query<{ kind: string }>(
            'SELECT kind FROM signals WHERE project_id = $1 AND resolved_at IS NULL',
            [p.id],
          ),
        )
      ).rows.map((r) => r.kind);
    expect(await signals()).toEqual(['ci_failed']);
    const fixed = p.open(12);
    t.world.checks.set(fixed, { state: 'passed', failing: [] });
    await evaluateReleases(t.deps as never, systemActor(p.org), p.id);
    expect(await signals()).toEqual([]);
  });

  it('names the proposal with the person’s summary, and lets the chat release by default', async () => {
    expect(proposalTitle('Nouveau titre d’accueil. Formulaire ajouté.')).toBe(
      'Nouveau titre d’accueil.',
    );
    expect(proposalTitle('')).toBe('Release dev');
    expect(proposalTitle('x'.repeat(140))).toHaveLength(100);
    const p = await project();
    expect(await chatReleaseOn(t.pool as never, p.org)).toBe(true);
  });
});
