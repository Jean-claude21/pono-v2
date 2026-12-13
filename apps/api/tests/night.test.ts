import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  isQuiet,
  localHour,
  morningSummary,
  summaryText,
  type NightReport,
} from '../src/features/night/index.js';
import { withOrganization } from '../src/platform/db.js';
import { call, signIn, testApp, type TestApp } from './support/app.js';

let t: TestApp;
beforeAll(() => {
  t = testApp();
});
afterAll(async () => t.pool.end());

const settings = (hour: number, timezone: string | null, summary = true) => ({
  summary,
  summaryHour: hour,
  timezone,
  lastSummaryAt: null,
});

describe('the night and the morning (057)', () => {
  it('reads the hour in the person’s time zone, and keeps quiet from 22 h to the summary', () => {
    const at = new Date('2026-12-02T21:30:00Z');
    expect(localHour(at, 'UTC')).toBe(21);
    expect(localHour(at, 'Europe/Paris')).toBe(22);
    expect(localHour(at, 'Not/AZone')).toBe(21);
    expect(isQuiet(settings(8, 'Europe/Paris'), at)).toBe(true);
    expect(isQuiet(settings(8, 'UTC'), at)).toBe(false);
    expect(isQuiet(settings(8, 'UTC'), new Date('2026-12-02T07:59:00Z'))).toBe(true);
    expect(isQuiet(settings(8, 'UTC'), new Date('2026-12-02T08:00:00Z'))).toBe(false);
    // No summary wanted: nothing waits for it, alerts leave at once.
    expect(isQuiet(settings(8, 'UTC', false), new Date('2026-12-02T03:00:00Z'))).toBe(false);
  });

  it('writes the summary in French then in English, what to validate first', () => {
    const r: NightReport = {
      since: '',
      done: [
        {
          projectId: 'p',
          project: 'site',
          number: 4,
          title: 'Page Tarifs',
          outcome: 'done',
          note: 'Trois offres ajoutées.',
          handedBack: false,
          at: '',
        },
      ],
      tried: [],
      handedBack: [],
      waiting: [{ projectId: 'p', project: 'site', number: 12, title: 'Page Tarifs' }],
      signals: [],
    };
    const { subject, text } = summaryText(r, 0, 'https://pono.test');
    expect(subject).toContain('1 à valider');
    expect(text.indexOf('À valider')).toBeLessThan(text.indexOf('Fait cette nuit'));
    expect(text).toContain('site #4 Page Tarifs : Trois offres ajoutées.');
    expect(text).toContain('In English');
  });

  it('sends the morning summary once, at the person’s hour, only with something to say', async () => {
    const cookie = await signIn(t, `n${randomUUID().slice(0, 8)}`);
    const org = (await (await call(t, cookie, '/v1/me')).json()).organization.id as string;
    const sent: { to: string[]; subject: string; text: string }[] = [];
    const deps = {
      ...t.deps,
      publicUrl: 'http://console.test',
      notifier: { id: 'mail', send: async (m: (typeof sent)[number]) => void sent.push(m) },
    };
    const hour = localHour(t.now.value, 'UTC');
    expect(
      (
        await call(t, cookie, '/v1/summary', {
          method: 'PUT',
          body: { summaryHour: hour, timezone: 'UTC' },
        })
      ).status,
    ).toBe(204);
    expect(
      (
        await call(t, cookie, '/v1/summary', {
          method: 'PUT',
          body: { timezone: 'Not/AZone' },
        })
      ).status,
    ).toBe(400);

    // Nothing happened: no email, but the morning is counted.
    expect(await morningSummary(deps, org)).toBe(false);
    expect(sent).toHaveLength(0);

    // A task done in the night, a day later.
    const project = await withOrganization(t.pool, org, async (client) => {
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO projects (organization_id, name, repository, default_branch, hosting_status, database_status, link_status, state, state_reason)
         VALUES ($1, 'site-nuit', $2, 'main', 'missing', 'missing', 'missing', 'idle', 'no_recent_activity') RETURNING id`,
        [org, `jc/nuit-${randomUUID().slice(0, 6)}`],
      );
      await client.query(
        `INSERT INTO task_runs (organization_id, project_id, number, title, attempts, last_outcome, last_note, last_attempt_at, state)
         VALUES ($1, $2, 3, 'Formulaire', 1, 'done', 'Formulaire ajouté.', $3, 'to_decide'),
                ($1, $2, 4, 'Paiement', 1, 'done', 'Paiement ajouté.', $3, 'ready')`,
        [org, rows[0]!.id, t.now.value],
      );
      return rows[0]!.id;
    });
    const before = t.now.value;
    t.now.value = new Date(before.getTime() + 24 * 3_600_000);
    try {
      expect(await morningSummary(deps, org)).toBe(true);
      expect(sent[0]!.text).toContain('site-nuit #3 Formulaire : Formulaire ajouté.');
      // Once a day.
      expect(await morningSummary(deps, org)).toBe(false);
      const night = await (await call(t, cookie, '/v1/night')).json();
      expect(night.done).toEqual([
        expect.objectContaining({ projectId: project, number: 3, title: 'Formulaire' }),
      ]);
      // 139 (T4): called done by the agent, then sent back by red checks: a try, not done.
      expect(night.tried).toEqual([
        expect.objectContaining({ projectId: project, number: 4, outcome: 'failed' }),
      ]);
      const settingsView = await (await call(t, cookie, '/v1/summary')).json();
      expect(settingsView).toMatchObject({ summary: true, summaryHour: hour, timezone: 'UTC' });
    } finally {
      t.now.value = before;
    }
  });
});
