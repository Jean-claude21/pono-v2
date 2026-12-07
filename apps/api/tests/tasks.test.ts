import { randomUUID } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { listSignals } from '../src/features/signals/index.js';
import { byPriority, dependencySignals, recordVerify } from '../src/features/tasks/index.js';
import { judge, keepVerify } from '../src/features/tasks/checks.js';
import { systemActor } from '../src/platform/context.js';
import { withOrganization } from '../src/platform/db.js';
import { call, signIn, testApp, type TestApp } from './support/app.js';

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
const tool = async (client: Client, name: string, args: Record<string, unknown> = {}) => {
  const r = (await client.callTool({ name, arguments: args })) as {
    content: { type: string; text: string }[];
    isError?: boolean;
  };
  const text = r.content.find((c) => c.type === 'text')!.text;
  return {
    body: JSON.parse(text.startsWith('{') || text.startsWith('[') ? text : '{}'),
    text,
    isError: r.isError,
  };
};

/** A person with the code host, `count` projects, and an agent key that may act. */
async function workshop(count = 1) {
  const login = `t${randomUUID().slice(0, 8)}`;
  const cookie = await signIn(t, login);
  await call(t, cookie, '/v1/connections', {
    method: 'POST',
    body: { provider: 'code', fields: { token: 'good' } },
  });
  const projects: { id: string; repo: string }[] = [];
  for (let i = 0; i < count; i++) {
    const name = `site-${randomUUID().slice(0, 6)}`;
    t.world.repositories.push({
      fullName: `jc/${name}`,
      name,
      defaultBranch: 'main',
      url: '',
      private: true,
      pushedAt: null,
    });
    const project = await (
      await call(t, cookie, '/v1/projects', { method: 'POST', body: { repository: `jc/${name}` } })
    ).json();
    projects.push({ id: (project.project ?? project).id as string, repo: `jc/${name}` });
  }
  const key = await (
    await call(t, cookie, '/v1/agents', { method: 'POST', body: { name: 'Claude', scope: 'act' } })
  ).json();
  return { cookie, projects, token: key.token as string };
}

const issue = (number: number, title: string, due: string | null, labels = ['pono']) => ({
  number,
  title,
  body: '',
  url: `https://code.test/i/${number}`,
  labels,
  due: due ? new Date(due) : null,
  createdAt: new Date(2026, 0, number),
});

describe('tasks and the night routine (056)', () => {
  it('orders by due date, then age', () => {
    const list = [issue(3, 'c', null), issue(2, 'b', '2026-12-20'), issue(1, 'a', null)];
    expect(list.sort(byPriority).map((i) => i.number)).toEqual([2, 1, 3]);
  });

  it('the person adds a task: an issue labelled « pono », ready for the routine', async () => {
    const w = await workshop();
    const p = w.projects[0]!;
    const added = await call(t, w.cookie, `/v1/projects/${p.id}/tasks`, {
      method: 'POST',
      body: { title: 'Ajouter la page Tarifs', detail: 'Trois offres.' },
    });
    expect(added.status).toBe(201);
    expect(t.world.issues.get(p.repo)?.[0]).toMatchObject({
      title: 'Ajouter la page Tarifs',
      labels: ['pono'],
    });
    const tasks = (await (await call(t, w.cookie, `/v1/projects/${p.id}/tasks`)).json()).tasks;
    expect(tasks).toEqual([
      expect.objectContaining({ number: 1, state: 'ready', source: 'person', attempts: 0 }),
    ]);
  });

  it('gives one task per project per night, the earliest due first, then stops', async () => {
    const w = await workshop(2);
    const [a, b] = w.projects as [{ id: string; repo: string }, { id: string; repo: string }];
    t.world.issues.set(a.repo, [
      issue(1, 'later', null),
      issue(2, 'urgent', '2026-12-03'),
      issue(3, 'not a task', null, ['bug']),
    ]);
    t.world.issues.set(b.repo, [issue(7, 'only one', null)]);
    const client = await agent(w.token);
    const first = (await tool(client, 'next_task')).body;
    const second = (await tool(client, 'next_task')).body;
    const third = (await tool(client, 'next_task')).body;
    const taken = [first.task, second.task].map((x: { projectId: string; number: number }) => [
      x.projectId,
      x.number,
    ]);
    expect(taken).toEqual(
      expect.arrayContaining([
        [a.id, 2],
        [b.id, 7],
      ]),
    );
    expect(third.task).toBeNull();
    expect(first.attemptsLeft).toBe(3);
  });

  it('a failed task is tried again up to the limit, then handed back with a signal; the person gives it back', async () => {
    const w = await workshop();
    const p = w.projects[0]!;
    t.world.issues.set(p.repo, [issue(4, 'Formulaire de contact', null)]);
    const client = await agent(w.token);
    for (let i = 1; i <= 3; i++) {
      const r = (
        await tool(client, 'report_attempt', {
          projectId: p.id,
          number: 4,
          outcome: 'failed',
          note: `Le test du formulaire échoue encore (${i}).`,
        })
      ).body;
      expect(r.handedBack).toBe(i === 3);
    }
    expect(t.world.comments.filter((c) => c.fullName === p.repo)).toHaveLength(3);
    expect(t.world.comments.at(-1)!.body).toContain('Handed back');
    const tasks = (await (await call(t, w.cookie, `/v1/projects/${p.id}/tasks`)).json()).tasks;
    expect(tasks[0]).toMatchObject({ state: 'handed_back', attempts: 3 });
    const signals = async () =>
      (await (await call(t, w.cookie, `/v1/signals?open=1&projectId=${p.id}`)).json()).signals;
    expect(await signals()).toEqual([expect.objectContaining({ kind: 'task', level: 'warn' })]);

    // The AI cannot give it back; the person can.
    const retry = await call(t, w.cookie, `/v1/projects/${p.id}/tasks/4/retry`, { method: 'POST' });
    expect(retry.status).toBe(204);
    expect(
      (await (await call(t, w.cookie, `/v1/projects/${p.id}/tasks`)).json()).tasks[0],
    ).toMatchObject({ state: 'ready', attempts: 0 });
    expect(await signals()).toEqual([]);
  });

  it('a blocked task goes back at once; a done one is not offered again', async () => {
    const w = await workshop();
    const p = w.projects[0]!;
    t.world.issues.set(p.repo, [issue(1, 'Clé de paiement', null), issue(2, 'Titre', null)]);
    const client = await agent(w.token);
    const blocked = (
      await tool(client, 'report_attempt', {
        projectId: p.id,
        number: 1,
        outcome: 'blocked',
        note: 'Il faut ta clé de paiement.',
      })
    ).body;
    expect(blocked.handedBack).toBe(true);
    await tool(client, 'report_attempt', {
      projectId: p.id,
      number: 2,
      outcome: 'done',
      note: 'Nouveau titre proposé.',
    });
    expect((await tool(client, 'next_task')).body.task).toBeNull();
  });

  it('takes tasks and signals from other sources only when the rules allow it', async () => {
    const w = await workshop();
    const p = w.projects[0]!;
    const client = await agent(w.token);
    const added = await tool(client, 'add_task', {
      projectId: p.id,
      title: 'Corriger le lien du pied de page',
      source: 'linear',
      reference: 'ENG-12',
    });
    expect(added.isError).toBeFalsy();
    expect(t.world.issues.get(p.repo)?.at(-1)?.body).toContain('source: linear (ENG-12)');
    const signal = await tool(client, 'add_signal', {
      projectId: p.id,
      title: 'Un client signale un paiement refusé',
      source: 'email',
    });
    expect(signal.isError).toBeFalsy();

    await call(t, w.cookie, '/v1/policy/external_sources', {
      method: 'PUT',
      body: { value: false },
    });
    const refused = await tool(client, 'add_task', {
      projectId: p.id,
      title: 'Autre tâche',
      source: 'notion',
    });
    expect(refused.isError).toBe(true);
    expect(refused.text).toContain('policy.external_off');
    // What the person asks in the chat always goes through.
    expect(
      (await tool(client, 'add_task', { projectId: p.id, title: 'Depuis le chat', source: 'chat' }))
        .isError,
    ).toBeFalsy();
  });

  it("raises the code host's serious dependency alerts once, and closes them when fixed", async () => {
    const w = await workshop();
    const p = w.projects[0]!;
    t.world.alerts.set(p.repo, [
      { number: 1, package: 'next', severity: 'critical', summary: 'RCE', url: 'u1' },
      { number: 2, package: 'tiny', severity: 'low', summary: 'meh', url: 'u2' },
    ]);
    const org = (await (await call(t, w.cookie, '/v1/me')).json()).organization.id as string;
    const actor = systemActor(org);
    expect(await dependencySignals(t.deps, actor)).toBe(1);
    expect(await dependencySignals(t.deps, actor)).toBe(0);
    const open = () =>
      withOrganization(t.pool, actor.organizationId, (client) =>
        listSignals(client, { projectId: p.id, open: true }),
      );
    expect(await open()).toEqual([expect.objectContaining({ kind: 'dependency', level: 'bad' })]);
    t.world.alerts.set(p.repo, []);
    await dependencySignals(t.deps, actor);
    expect(await open()).toEqual([]);
  });

  it('turns a signal into one task, never two (059)', async () => {
    const w = await workshop();
    const p = w.projects[0]!;
    const client = await agent(w.token);
    const signal = (
      await tool(client, 'add_signal', {
        projectId: p.id,
        title: 'Le formulaire de contact renvoie une erreur',
        source: 'email',
      })
    ).body.signal as { id: string };
    const added = await tool(client, 'add_task', {
      projectId: p.id,
      title: 'Réparer le formulaire de contact',
      signalId: signal.id,
    });
    expect(added.isError).toBeFalsy();
    expect(added.body).toMatchObject({ source: 'signal' });
    expect(t.world.issues.get(p.repo)?.at(-1)?.body).toContain(`source: signal (${signal.id})`);
    const listed = (await tool(client, 'list_signals', { projectId: p.id })).body.signals;
    expect(listed[0].detail.task).toBe(added.body.number);
    const twice = await tool(client, 'add_task', {
      projectId: p.id,
      title: 'Encore',
      signalId: signal.id,
    });
    expect(twice.isError).toBe(true);
    expect(twice.text).toContain('task.exists');

    // A signal from Pono's own watch needs no open external sources.
    await call(t, w.cookie, '/v1/policy/external_sources', {
      method: 'PUT',
      body: { value: false },
    });
    const org = (await (await call(t, w.cookie, '/v1/me')).json()).organization.id as string;
    const other = await withOrganization(
      t.pool,
      org,
      async (c) =>
        (
          await c.query<{ id: string }>(
            `INSERT INTO signals (organization_id, project_id, source, kind, fingerprint, title, level)
           VALUES ($1, $2, 'host', 'uptime', $3, 'down', 'bad') RETURNING id`,
            [org, p.id, `uptime:${p.id}`],
          )
        ).rows[0]!.id,
    );
    const fromWatch = await tool(client, 'add_task', {
      projectId: p.id,
      title: 'Remettre en ligne',
      signalId: other,
    });
    expect(fromWatch.isError).toBeFalsy();
  });

  it('the person closes a signal they dealt with; an AI cannot (060)', async () => {
    const w = await workshop();
    const p = w.projects[0]!;
    const client = await agent(w.token);
    const signal = (
      await tool(client, 'add_signal', {
        projectId: p.id,
        title: 'Un client signale une page lente',
        source: 'email',
      })
    ).body.signal as { id: string };
    const asAgent = await t.app.request(`/v1/signals/${signal.id}/resolve`, {
      method: 'POST',
      headers: { authorization: `Bearer ${w.token}` },
    });
    expect([401, 403]).toContain(asAgent.status);
    const open = async () =>
      (await (await call(t, w.cookie, `/v1/signals?open=1&projectId=${p.id}`)).json()).signals;
    expect(await open()).toHaveLength(1);
    expect(
      (await call(t, w.cookie, `/v1/signals/${signal.id}/resolve`, { method: 'POST' })).status,
    ).toBe(204);
    expect(await open()).toEqual([]);
    expect(
      (await call(t, w.cookie, `/v1/signals/${signal.id}/resolve`, { method: 'POST' })).status,
    ).toBe(404);
  });
});

describe('the task model (068)', () => {
  it('walks a real issue through every state, with its history', async () => {
    const w = await workshop();
    const p = w.projects[0]!;
    const client = await agent(w.token);
    const added = (
      await tool(client, 'add_task', {
        projectId: p.id,
        title: 'Page Tarifs',
        detail: 'Trois offres.',
        criteria: ['Trois offres affichées', 'Lien depuis le menu'],
      })
    ).body;
    expect(t.world.issues.get(p.repo)!.at(-1)!.body).toContain(
      '## Critères\n\n- [ ] Trois offres affichées\n- [ ] Lien depuis le menu',
    );
    const n = added.number as number;
    const task = async () =>
      (await (await call(t, w.cookie, `/v1/projects/${p.id}/tasks`)).json()).tasks.find(
        (x: { number: number }) => x.number === n,
      );
    expect(await task()).toMatchObject({
      state: 'ready',
      criteria: [
        { text: 'Trois offres affichées', done: false },
        { text: 'Lien depuis le menu', done: false },
      ],
    });

    // The routine takes it: ready → scheduled → running.
    expect((await tool(client, 'next_task')).body.task).toMatchObject({
      number: n,
      state: 'running',
    });
    // The person cannot accept a task still running.
    const early = await call(t, w.cookie, `/v1/projects/${p.id}/tasks/${n}/decide`, {
      method: 'POST',
      body: { verdict: 'accept' },
    });
    expect(early.status).toBe(409);

    // The agent ticks the criteria in the issue (069 checks them).
    const ticked = t.world.issues.get(p.repo)!.find((i) => i.number === n)!;
    ticked.body = ticked.body.replaceAll('- [ ]', '- [x]');
    // Done, with its report: running → verifying → to_decide.
    const done = (
      await tool(client, 'report_attempt', {
        projectId: p.id,
        number: n,
        outcome: 'done',
        note: 'Page ajoutée.',
        done: 'Trois offres, lien dans le menu.',
        doubts: 'Le prix annuel est-il juste ?',
        notDone: 'Pas de traduction anglaise.',
        durationSeconds: 840,
        commit: 'abc1234',
      })
    ).body;
    expect(done).toMatchObject({ state: 'to_decide', handedBack: false });
    expect(await task()).toMatchObject({
      state: 'to_decide',
      report: {
        done: 'Trois offres, lien dans le menu.',
        doubts: 'Le prix annuel est-il juste ?',
        notDone: 'Pas de traduction anglaise.',
      },
      durationSeconds: 840,
      commit: 'abc1234',
    });
    expect(t.world.comments.at(-1)!.body).toContain('**Doutes / Doubts** : Le prix annuel');
    const decisions = (await (await call(t, w.cookie, '/v1/decisions')).json()).decisions;
    expect(decisions[0]).toMatchObject({ kind: 'task_to_decide', detail: { number: n } });

    // Sent back without a word: refused. With one: returned, then taken again.
    expect(
      (
        await call(t, w.cookie, `/v1/projects/${p.id}/tasks/${n}/decide`, {
          method: 'POST',
          body: { verdict: 'return' },
        })
      ).status,
    ).toBe(400);
    const back = await call(t, w.cookie, `/v1/projects/${p.id}/tasks/${n}/decide`, {
      method: 'POST',
      body: { verdict: 'return', note: 'Mets le prix annuel à 10 mois.' },
    });
    expect(await back.json()).toEqual({ state: 'returned' });
    expect(await task()).toMatchObject({
      state: 'returned',
      returnNote: 'Mets le prix annuel à 10 mois.',
      attempts: 0,
    });
    expect(t.world.comments.at(-1)!.body).toContain('Mets le prix annuel à 10 mois.');
    await withOrganization(
      t.pool,
      (await (await call(t, w.cookie, '/v1/me')).json()).organization.id,
      (c) => c.query('UPDATE task_runs SET claimed_at = NULL WHERE project_id = $1', [p.id]),
    );
    expect((await tool(client, 'next_task')).body.task).toMatchObject({
      number: n,
      state: 'running',
    });
    await tool(client, 'report_attempt', {
      projectId: p.id,
      number: n,
      outcome: 'done',
      note: 'Prix corrigé.',
    });

    // Later, back, then accepted through the chat; nothing moves an accepted task.
    for (const verdict of ['later', 'resume'] as const)
      await call(t, w.cookie, `/v1/projects/${p.id}/tasks/${n}/decide`, {
        method: 'POST',
        body: { verdict },
      });
    expect((await task()).state).toBe('ready');
    await tool(client, 'next_task');
    await tool(client, 'report_attempt', {
      projectId: p.id,
      number: n,
      outcome: 'done',
      note: 'Prêt.',
    });
    const accepted = (
      await tool(client, 'decide_task', { projectId: p.id, number: n, verdict: 'accept' })
    ).body;
    expect(accepted).toEqual({ state: 'accepted' });
    const again = await tool(client, 'decide_task', {
      projectId: p.id,
      number: n,
      verdict: 'accept',
    });
    expect(again.isError).toBe(true);

    const { events } = await (
      await call(t, w.cookie, `/v1/projects/${p.id}/tasks/${n}/history`)
    ).json();
    expect(events.map((e: { to: string }) => e.to)).toEqual([
      'scheduled',
      'running',
      'verifying',
      'to_decide',
      'returned',
      'scheduled',
      'running',
      'verifying',
      'to_decide',
      'later',
      'ready',
      'scheduled',
      'running',
      'verifying',
      'to_decide',
      'accepted',
    ]);
    expect(events[4]).toMatchObject({
      move: 'return',
      channel: 'console',
      note: 'Mets le prix annuel à 10 mois.',
    });
    expect(events.at(-1)).toMatchObject({ move: 'accept', channel: 'mcp' });
  });
});

describe('the checks after the task (069)', () => {
  const addWithCriteria = async (client: Awaited<ReturnType<typeof agent>>, projectId: string) =>
    (
      await tool(client, 'add_task', {
        projectId,
        title: 'Formulaire de contact',
        detail: 'Un formulaire.',
        criteria: ['Envoi testé'],
      })
    ).body.number as number;

  it('sends an attempt with an open criterion back, never to the person', async () => {
    const w = await workshop();
    const p = w.projects[0]!;
    const client = await agent(w.token);
    const n = await addWithCriteria(client, p.id);
    await tool(client, 'next_task');
    const done = (
      await tool(client, 'report_attempt', {
        projectId: p.id,
        number: n,
        outcome: 'done',
        note: 'Fait.',
      })
    ).body;
    expect(done).toMatchObject({
      state: 'ready',
      checks: {
        verdict: 'red',
        steps: expect.arrayContaining([
          expect.objectContaining({ step: 'criteria', status: 'failed' }),
        ]),
      },
    });
    expect(done.next).toContain('Envoi testé');
    expect(t.world.comments.at(-1)!.body).toContain('les contrôles ont échoué');
    const decisions = (await (await call(t, w.cookie, '/v1/decisions')).json()).decisions;
    expect(decisions.some((d: { kind: string }) => d.kind === 'task_to_decide')).toBe(false);
    const view = (await (await call(t, w.cookie, `/v1/projects/${p.id}/tasks`)).json()).tasks.find(
      (x: { number: number }) => x.number === n,
    );
    expect(view.checks).toMatchObject({ verdict: 'red', shots: 0 });
  });

  it('waits in « Vérification » on a project with a sandbox, then follows the verdict', async () => {
    const w = await workshop();
    const p = w.projects[0]!;
    const server = await call(t, w.cookie, `/v1/projects/${p.id}/server`, {
      method: 'POST',
      body: { agent: 'claude-code' },
    });
    expect(server.status).toBeLessThan(300);
    const client = await agent(w.token);
    const n = await addWithCriteria(client, p.id);
    const issue = t.world.issues.get(p.repo)!.find((i) => i.number === n)!;
    issue.body = issue.body.replaceAll('- [ ]', '- [x]');
    const org = (await (await call(t, w.cookie, '/v1/me')).json()).organization.id as string;
    const actor = systemActor(org);

    // Reported without a verdict: it waits, and the agent is told to verify.
    await tool(client, 'next_task');
    const waiting = (
      await tool(client, 'report_attempt', {
        projectId: p.id,
        number: n,
        outcome: 'done',
        note: 'Fait.',
      })
    ).body;
    expect(waiting).toMatchObject({ state: 'verifying', checks: null });
    expect(waiting.next).toContain('verify');

    // A red verdict sends it back to the routine, with what failed.
    const red = await recordVerify(t.deps, actor, p.id, {
      verdict: 'red',
      steps: [{ step: 'typecheck', status: 'failed', summary: 'tsc failed: TS2322 in page.tsx' }],
    });
    expect(red.settled).toEqual([{ number: n, state: 'ready' }]);

    // Next attempt: verified green while it runs, with the two captures; it reaches the person.
    await withOrganization(t.pool, org, (c) =>
      c.query('UPDATE task_runs SET claimed_at = NULL WHERE project_id = $1', [p.id]),
    );
    await tool(client, 'next_task');
    await recordVerify(t.deps, actor, p.id, {
      verdict: 'green',
      steps: [{ step: 'build', status: 'passed', summary: 'npm run build passed' }],
      shots: [
        { device: 'desktop', image: 'data:image/png;base64,AAAA' },
        { device: 'mobile', image: 'data:image/png;base64,BBBB' },
      ],
    });
    const green = (
      await tool(client, 'report_attempt', {
        projectId: p.id,
        number: n,
        outcome: 'done',
        note: 'Corrigé.',
      })
    ).body;
    expect(green).toMatchObject({ state: 'to_decide', checks: { verdict: 'green' } });
    const { shots } = await (
      await call(t, w.cookie, `/v1/projects/${p.id}/tasks/${n}/shots`)
    ).json();
    expect(shots.map((s: { device: string }) => s.device)).toEqual(['desktop', 'mobile']);
    const { events } = await (
      await call(t, w.cookie, `/v1/projects/${p.id}/tasks/${n}/history`)
    ).json();
    expect(events.map((e: { move: string }) => e.move)).toEqual([
      'claim',
      'start',
      'report_done',
      'checks_red',
      'claim',
      'start',
      'report_done',
      'checks_green',
    ]);
  });

  it('judges a verdict and the criteria together', () => {
    const at = new Date('2026-12-07T20:00:00Z');
    const criteria = [
      { text: 'A', done: true },
      { text: 'B', done: false },
    ];
    expect(judge({ verify: null, criteria, hasServer: true, at })).toBeNull();
    expect(judge({ verify: null, criteria: [criteria[0]!], hasServer: false, at })).toMatchObject({
      verdict: 'green',
      steps: [
        { step: 'verify', status: 'skipped' },
        { step: 'criteria', status: 'passed' },
      ],
    });
    expect(judge({ verify: null, criteria, hasServer: false, at })!.verdict).toBe('red');
    const verify = keepVerify({
      verdict: 'red',
      steps: [{ step: 'test', status: 'failed', summary: 'x' }],
      at,
    });
    expect(judge({ verify, criteria: [], hasServer: true, at })!.verdict).toBe('red');
  });
});

describe('the task in full (070)', () => {
  it('shows a task, what its commit changed and its history, in the console and the chat', async () => {
    const w = await workshop();
    const p = w.projects[0]!;
    const client = await agent(w.token);
    const n = (await tool(client, 'add_task', { projectId: p.id, title: 'Bouton plus visible' }))
      .body.number as number;
    t.world.proposalFiles.set(`${p.repo}@c0ffee1`, [
      {
        path: 'src/Button.tsx',
        status: 'modified',
        patch: `@@ -1 +1 @@\n-old\n+${'x'.repeat(25_000)}`,
        binary: false,
      },
    ]);
    await tool(client, 'next_task');
    await tool(client, 'report_attempt', {
      projectId: p.id,
      number: n,
      outcome: 'done',
      note: 'Bouton agrandi.',
      doubts: 'La couleur au survol.',
      commit: 'c0ffee1',
    });

    const detail = await (await call(t, w.cookie, `/v1/projects/${p.id}/tasks/${n}`)).json();
    expect(detail.task).toMatchObject({ number: n, state: 'to_decide', commit: 'c0ffee1' });
    expect(detail.changes).toHaveLength(1);
    expect(detail.changes[0].path).toBe('src/Button.tsx');
    expect(detail.changes[0].patch.length).toBeLessThan(20_100);
    expect(detail.events.map((e: { to: string }) => e.to)).toContain('to_decide');
    expect((await call(t, w.cookie, `/v1/projects/${p.id}/tasks/9999`)).status).toBe(404);

    const shown = (await tool(client, 'show_task', { projectId: p.id, number: n })).body;
    expect(shown.task).toMatchObject({
      state: 'to_decide',
      report: { doubts: 'La couleur au survol.' },
    });
    expect(shown.changes[0].patch.length).toBeLessThanOrEqual(4000);
    expect(shown.next).toContain('accept');
  });

  it('keeps the decision when the code host cannot take the word', async () => {
    const w = await workshop();
    const p = w.projects[0]!;
    const client = await agent(w.token);
    const n = (await tool(client, 'add_task', { projectId: p.id, title: 'Pied de page' })).body
      .number as number;
    await tool(client, 'next_task');
    await tool(client, 'report_attempt', {
      projectId: p.id,
      number: n,
      outcome: 'done',
      note: 'Fait.',
    });
    const connections = (await (await call(t, w.cookie, '/v1/connections')).json()).connections;
    const code = connections.find((c: { kind: string }) => c.kind === 'code_host');
    expect(
      (await call(t, w.cookie, `/v1/connections/${code.id}`, { method: 'DELETE' })).status,
    ).toBeLessThan(300);
    const res = await call(t, w.cookie, `/v1/projects/${p.id}/tasks/${n}/decide`, {
      method: 'POST',
      body: { verdict: 'accept' },
    });
    expect(await res.json()).toEqual({ state: 'accepted' });
  });
});
