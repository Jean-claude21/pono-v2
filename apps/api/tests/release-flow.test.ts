import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { isPonoRelease } from '../src/features/releases/index.js';
import { fromProviderError } from '../src/platform/errors.js';
import { fetchJson } from '../src/platform/http.js';
import { call, signIn, testApp, type TestApp } from './support/app.js';

// 034: what the first live tour found. A second release must ship like the first, a rollback must
// say what came back, a provider's refusal must say what to do.

let t: TestApp;
beforeAll(() => {
  t = testApp();
});
afterAll(async () => t.pool.end());

const sha = () => randomUUID().replace(/-/g, '').slice(0, 12);

/** A project with a site, connected code host and hosting, and an open proposal #n from dev. */
async function project(n = 7) {
  const cookie = await signIn(t, `f${randomUUID().slice(0, 8)}`);
  for (const provider of ['code', 'host'])
    await call(t, cookie, '/v1/connections', {
      method: 'POST',
      body: { provider, fields: { token: 'good' } },
    });
  const name = `flow-${randomUUID().slice(0, 6)}`;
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
  const open = (number: number) => {
    const head = sha();
    t.world.proposals.set(fullName, [
      { number, title: 'Release dev', headSha: head, branch: 'dev', url: `u/${number}` },
    ]);
    t.world.proposalFiles.set(`${fullName}#${number}`, [
      { path: 'src/content.ts', status: 'modified', binary: false, patch: '@@ -1 +1 @@\n+x' },
    ]);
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
  open(n);
  return { cookie, id: id as string, fullName, ref, open };
}

const evaluate = async (cookie: string, id: string) =>
  (await call(t, cookie, `/v1/projects/${id}/releases/evaluate`, { method: 'POST' })).json();

describe('two releases in a row (034)', () => {
  it('merges with a merge commit, brings dev to it, and ships the next release too', async () => {
    const p = await project(7);
    const first = (await evaluate(p.cookie, p.id)).releases[0];
    expect(
      (await call(t, p.cookie, `/v1/releases/${first.id}/approve`, { method: 'POST' })).status,
    ).toBe(204);
    // dev follows production to the merge commit: the next proposal starts from what is live.
    expect(t.world.fastForwards).toContain(`${p.fullName}:dev@merge-7`);

    p.open(8);
    const second = (await evaluate(p.cookie, p.id)).releases.find(
      (r: { number: number }) => r.number === 8,
    );
    expect(second).toMatchObject({ verdict: 'passed', status: 'waiting' });
    expect(
      (await call(t, p.cookie, `/v1/releases/${second.id}/approve`, { method: 'POST' })).status,
    ).toBe(204);
    const after = await (await call(t, p.cookie, `/v1/projects/${p.id}/releases`)).json();
    expect(after.releases.filter((r: { status: string }) => r.status === 'merged')).toHaveLength(2);
    expect(after.releases[0].live).toBe('checking');
  });

  it('brings dev back into production when only Pono releases differ (an older squash)', async () => {
    const p = await project(9);
    const first = (await evaluate(p.cookie, p.id)).releases[0];
    await call(t, p.cookie, `/v1/releases/${first.id}/approve`, { method: 'POST' });
    p.open(10);
    t.world.comparisons.set(p.fullName, {
      aheadBy: 2,
      behindBy: 1,
      filesChanged: 1,
      baseOnly: [{ sha: 'abc1234', message: 'Release dev (#9)' }],
    });
    const answer = await evaluate(p.cookie, p.id);
    expect(t.world.realigned).toContain(`${p.fullName}:dev->main`);
    expect(answer.proposal).not.toBeNull();
    const detail = await (await call(t, p.cookie, `/v1/projects/${p.id}`)).json();
    expect(detail.journal.map((j: { action: string }) => j.action)).toContain('dev.realigned');
  });

  it('140 (T4): merges for real the plan Pono put in production, so dev never undoes it', async () => {
    const p = await project(13);
    t.world.comparisons.set(p.fullName, {
      aheadBy: 1,
      behindBy: 1,
      filesChanged: 1,
      baseOnly: [{ sha: 'b6cf62b', message: 'chore: .pono/plan.yaml by Pono' }],
    });
    const answer = await evaluate(p.cookie, p.id);
    expect(t.world.branchMerges).toContain(`${p.fullName}:main->dev`);
    expect(t.world.realigned.some((x) => x.startsWith(p.fullName))).toBe(false);
    expect(answer.proposal).not.toBeNull();
  });

  it('refuses to realign over a change made outside Pono, and says so', async () => {
    const p = await project(11);
    t.world.comparisons.set(p.fullName, {
      aheadBy: 1,
      behindBy: 1,
      filesChanged: 1,
      baseOnly: [{ sha: 'def5678', message: 'hotfix by hand' }],
    });
    const r = await call(t, p.cookie, `/v1/projects/${p.id}/releases/evaluate`, { method: 'POST' });
    expect(r.status).toBe(409);
    expect((await r.json()).error.code).toBe('release.diverged');
    expect(t.world.realigned.some((x) => x.startsWith(p.fullName))).toBe(false);
  });

  it('opens nothing when dev holds the same files as production', async () => {
    const p = await project(12);
    t.world.proposals.set(p.fullName, []);
    t.world.comparisons.set(p.fullName, { aheadBy: 1, behindBy: 0, filesChanged: 0, baseOnly: [] });
    const answer = await evaluate(p.cookie, p.id);
    expect(answer.proposal).toBeNull();
    expect(t.world.proposals.get(p.fullName)).toEqual([]);
  });

  it('names a conflict instead of a bare « merge failed »', async () => {
    const p = await project(13);
    t.world.failingMerges.add(`${p.fullName}#13`);
    t.world.proposalStates.set(`${p.fullName}#13`, 'dirty');
    const first = (await evaluate(p.cookie, p.id)).releases[0];
    const r = await call(t, p.cookie, `/v1/releases/${first.id}/approve`, { method: 'POST' });
    expect(r.status).toBe(409);
    expect((await r.json()).error.code).toBe('release.conflict');
  });
});

describe('production after a release (034)', () => {
  it('marks a release live once production serves its merge commit', async () => {
    const p = await project(14);
    const first = (await evaluate(p.cookie, p.id)).releases[0];
    await call(t, p.cookie, `/v1/releases/${first.id}/approve`, { method: 'POST' });
    t.world.deployments.set(p.ref, [
      ...(t.world.deployments.get(p.ref) ?? []),
      {
        externalId: 'prod-14',
        environment: 'production',
        status: 'succeeded',
        url: null,
        commitSha: 'merge-14',
        createdAt: new Date(),
      },
    ]);
    const view = await (await call(t, p.cookie, `/v1/projects/${p.id}/releases`)).json();
    expect(view.releases[0].live).toBe('live');
    // 137: the project's versions show it at once, not at the next hourly reading.
    const versions = await (await call(t, p.cookie, `/v1/projects/${p.id}/versions`)).json();
    expect(versions.versions.find((v: { live: boolean }) => v.live)?.id).toBe('prod-14');
  });

  it('offers a rollback only when an earlier version exists, and says which came back', async () => {
    const p = await project(15);
    let view = await (await call(t, p.cookie, `/v1/projects/${p.id}/releases`)).json();
    expect(view.canRollBack).toBe(false);
    t.world.deployments.set(p.ref, [
      ...['a1', 'b2'].map((c) => ({
        externalId: `prod-${c}`,
        environment: 'production' as const,
        status: 'succeeded' as const,
        url: null,
        commitSha: c,
        createdAt: new Date(),
      })),
    ]);
    view = await (await call(t, p.cookie, `/v1/projects/${p.id}/releases`)).json();
    expect(view.canRollBack).toBe(true);
    const r = await call(t, p.cookie, `/v1/projects/${p.id}/rollback`, { method: 'POST' });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ commit: 'previou' });
  });

  it('answers « no previous version » instead of « internal »', async () => {
    const p = await project(16);
    t.world.noPrevious.add(p.ref);
    const r = await call(t, p.cookie, `/v1/projects/${p.id}/rollback`, { method: 'POST' });
    expect(r.status).toBe(409);
    expect((await r.json()).error.code).toBe('release.no_previous');
  });
});

describe('answers that say what to do (034)', () => {
  it('reads a success without a body as done, never as an error', async () => {
    const fake = (async () => new Response(null, { status: 204 })) as unknown as typeof fetch;
    await expect(fetchJson(fake, { provider: 'host', url: 'https://x.test' })).resolves.toBe(
      undefined,
    );
    const empty = (async () => new Response('', { status: 200 })) as unknown as typeof fetch;
    await expect(fetchJson(empty, { provider: 'host', url: 'https://x.test' })).resolves.toBe(
      undefined,
    );
  });

  it('turns a provider refusal into a code, the service, and the gesture', () => {
    const e = fromProviderError({ provider: 'github', status: 403 });
    expect(e.code).toBe('provider.permission');
    expect(e.detail).toMatchObject({ provider: 'github', status: 403, hint: 'permission' });
    expect(fromProviderError({ provider: 'netlify', status: null }).code).toBe(
      'provider.unreachable',
    );
  });

  it('recognises the commits Pono itself put on production', () => {
    const merged = new Set([7]);
    expect(isPonoRelease('Merge pull request #7 from jc/dev', merged)).toBe(true);
    expect(isPonoRelease('Release dev (#7)', merged)).toBe(true);
    expect(isPonoRelease('Release dev (#8)', merged)).toBe(false);
    expect(isPonoRelease('hotfix by hand', merged)).toBe(false);
  });
});

describe('the project flow: staging first, its CI awaited (105)', () => {
  it('ships dev into staging, proposes staging to production, and waits for a green CI there', async () => {
    const p = await project(30);
    // The proposal from dev goes into staging now.
    const proposals = t.world.proposals.get(p.fullName)!;
    t.world.proposals.set(p.fullName, [{ ...proposals[0]!, base: 'staging' }]);
    expect(
      (
        await call(t, p.cookie, `/v1/projects/${p.id}/release-branch`, {
          method: 'PUT',
          body: { branch: 'staging' },
        })
      ).status,
    ).toBe(204);
    await call(t, p.cookie, `/v1/projects/${p.id}/release-mode`, {
      method: 'PUT',
      body: { mode: 'auto' },
    });
    const view = await (await call(t, p.cookie, `/v1/projects/${p.id}/releases`)).json();
    expect(view).toMatchObject({ releaseBranch: 'staging', productionBranch: 'main' });

    // Auto: green guards ship into staging; no live check, and staging is proposed onward.
    t.world.branchHeads.set(`${p.fullName}@staging`, 'stag-head-1');
    await evaluate(p.cookie, p.id);
    expect(t.world.merged).toContain(`${p.fullName}#30@${proposals[0]!.headSha}`);
    const onward = t.world.proposals.get(p.fullName)!.find((x) => x.branch === 'staging')!;
    expect(onward).toMatchObject({ base: 'main' });
    let list = (await (await call(t, p.cookie, `/v1/projects/${p.id}/releases`)).json()).releases;
    expect(list.find((r: { number: number }) => r.number === 30).live).toBeNull();

    // Production: the project's CI still runs on staging's head → Pono waits.
    t.world.checks.set('stag-head-1', { state: 'pending', failing: [] });
    t.world.deployments.set(p.ref, [
      ...(t.world.deployments.get(p.ref) ?? []),
      {
        externalId: 'p-stag',
        environment: 'preview',
        status: 'succeeded',
        url: null,
        commitSha: 'stag-head-1',
        createdAt: new Date(),
      },
    ]);
    await evaluate(p.cookie, p.id);
    expect(t.world.merged.some((m) => m.includes(`#${onward.number}@`))).toBe(false);
    // Red: refused, the failing workflow named.
    t.world.checks.set('stag-head-1', { state: 'failed', failing: ['CI / test'] });
    list = (await evaluate(p.cookie, p.id)).releases;
    const red = list.find((r: { number: number }) => r.number === onward.number);
    expect(red.guards.find((g: { guard: string }) => g.guard === 'ci')).toMatchObject({
      passed: false,
      findings: [{ code: 'ci.failed', what: 'CI / test' }],
    });
  });

  it('reads the CI: none and green pass, running waits, red refuses', async () => {
    const { ciGuard, waitedForPreview } = await import('../src/features/releases/index.js');
    expect(ciGuard({ state: 'none', failing: [] }).passed).toBe(true);
    expect(ciGuard({ state: 'passed', failing: [] }).passed).toBe(true);
    const pending = ciGuard({ state: 'pending', failing: [] });
    expect(waitedForPreview({ verdict: 'refused', guards: [pending] })).toBe(true);
    const failed = ciGuard({ state: 'failed', failing: ['lint'] });
    expect(waitedForPreview({ verdict: 'refused', guards: [failed] })).toBe(false);
  });
});
