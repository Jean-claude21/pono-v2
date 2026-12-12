import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  agentsFile,
  readBrief,
  readManifest,
  readPlan,
  starterPlan,
  writeManifest,
  writePlan,
} from '../src/features/manifest/index.js';
import { cappedByRepository } from '../src/features/releases/index.js';
import { call, signIn, testApp, type TestApp } from './support/app.js';

/** The project's files (115, D-119): the plan, the brief, AGENTS.md, and the rules that tighten. */

const PLAN = `version: 1
goal: Take bookings online
phases:
  - id: base
    title: The base
    milestone: 2027-01-15
    tasks:
      - id: auth
        title: Accounts
        criteria: [A customer signs up and signs in again]
        due: 2027-01-10
        issue: 42
      - id: booking
        title: Book a slot
        use_case: the customer books
        after: [auth]
`;

describe('the plan file', () => {
  it('reads a plan and writes it back the same', () => {
    const r = readPlan(PLAN);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.phases[0]!.tasks![1]!.after).toEqual(['auth']);
    const again = readPlan(writePlan(r.value));
    expect(again.ok && again.value).toEqual(r.value);
    expect(readPlan(writePlan(starterPlan('A goal'))).ok).toBe(true);
  });

  it('names what a schema cannot: twice the same id, an unknown task, a wait on itself', () => {
    const twice = readPlan(PLAN.replace('id: booking', 'id: auth'));
    expect(!twice.ok && twice.problems.some((p) => p.message.includes('twice'))).toBe(true);
    const unknown = readPlan(PLAN.replace('after: [auth]', 'after: [payments]'));
    expect(!unknown.ok && unknown.problems[0]!.message).toContain('payments');
    const loop = readPlan(
      PLAN.replace('        issue: 42', '        issue: 42\n        after: [booking]'),
    );
    expect(!loop.ok && loop.problems.some((p) => p.message.includes('waits for itself'))).toBe(
      true,
    );
    const dates = readPlan(
      PLAN.replace('due: 2027-01-10', 'due: 2027-01-10\n        not_before: 2027-01-12'),
    );
    expect(!dates.ok && dates.problems[0]!.message).toContain('Due before');
    expect(readPlan('phases: [').ok).toBe(false);
  });

  it('reads the brief by its headings', () => {
    const b = readBrief('# Salon\n\n> note\n\n## For whom\n\nHairdressers.\n\n## Never\n\n- Ads\n');
    expect(b.title).toBe('Salon');
    expect(b.sections).toEqual([
      { heading: 'For whom', body: 'Hairdressers.' },
      { heading: 'Never', body: '- Ads' },
    ]);
  });

  it('writes an AGENTS.md that points to the brief, the plan and how to run', () => {
    const text = agentsFile(
      {
        version: 1,
        name: 'salon',
        dev: { command: 'pnpm dev', port: 3000 },
        skills: { use: ['seo'] },
      },
      'salon',
    );
    expect(text).toContain('PRODUCT.md');
    expect(text).toContain('.pono/plan.yaml');
    expect(text).toContain('`pnpm dev` (port 3000)');
    expect(text).toContain('seo');
  });
});

describe('rules from the repository tighten, never loosen', () => {
  it('caps the mode Pono allows, and never raises it', () => {
    const m = (release?: 'ask' | 'auto') => ({
      version: 1 as const,
      name: 'x',
      ...(release ? { rules: { release } } : {}),
    });
    expect(cappedByRepository('auto', m('ask'))).toBe('ask');
    expect(cappedByRepository('bypass', m('auto'))).toBe('auto');
    expect(cappedByRepository('ask', m('auto'))).toBe('ask');
    expect(cappedByRepository('bypass', m())).toBe('bypass');
    expect(cappedByRepository('auto', null)).toBe('auto');
    // The repository cannot ask for « without approval »: the schema refuses it.
    expect(readManifest('version: 1\nname: x\nrules:\n  release: bypass\n').ok).toBe(false);
    expect(readManifest('version: 1\nname: x\nstack: next\n').ok).toBe(true);
  });
});

let t: TestApp;
beforeAll(() => {
  t = testApp();
});
afterAll(async () => t.pool.end());

describe('the files in the console (115)', () => {
  it('reads the four files, proposes the missing ones, refuses a plan that does not read', async () => {
    const cookie = await signIn(t, `f${randomUUID().slice(0, 8)}`);
    await call(t, cookie, '/v1/connections', {
      method: 'POST',
      body: { provider: 'code', fields: { token: 'good' } },
    });
    const name = `files-${randomUUID().slice(0, 6)}`;
    const fullName = `jc/${name}`;
    t.world.repositories.push({
      fullName,
      name,
      defaultBranch: 'main',
      url: '',
      private: true,
      pushedAt: null,
    });
    t.world.files.set(fullName, {
      'pono.yaml': writeManifest({ version: 1, name, stack: 'pono', rules: { release: 'ask' } }),
      'PRODUCT.md': '# Salon\n\n## For whom\n\nHairdressers.\n',
    });
    const { id } = await (
      await call(t, cookie, '/v1/projects', { method: 'POST', body: { repository: fullName } })
    ).json();
    const { files } = await (await call(t, cookie, `/v1/projects/${id}/files`)).json();
    const of = (kind: string) => files.find((f: { kind: string }) => f.kind === kind);
    expect(of('manifest').manifest.map((l: { key: string }) => l.key)).toEqual([
      'identity',
      'rules',
    ]);
    expect(of('brief').brief.sections[0].heading).toBe('For whom');
    expect(of('plan')).toMatchObject({ exists: false });
    expect(readPlan(of('plan').starter).ok).toBe(true);
    expect(of('agents').starter).toContain('PRODUCT.md');

    const bad = await call(t, cookie, `/v1/projects/${id}/files`, {
      method: 'POST',
      body: { path: '.pono/plan.yaml', content: PLAN.replace('after: [auth]', 'after: [nope]') },
    });
    expect(bad.status).toBe(422);
    expect((await bad.json()).error.detail.problems[0].message).toContain('nope');

    const good = await call(t, cookie, `/v1/projects/${id}/files`, {
      method: 'POST',
      body: { path: '.pono/plan.yaml', content: PLAN },
    });
    expect(good.status).toBe(201);
    expect(t.world.opened.get(fullName)).toMatchObject({
      branch: 'pono/files-pono-plan-yaml',
      files: { '.pono/plan.yaml': PLAN },
    });
    const schema = await t.app.request('/v1/schema/plan-1.json');
    expect(((await schema.json()) as { title: string }).title).toContain('plan');
  });
});
