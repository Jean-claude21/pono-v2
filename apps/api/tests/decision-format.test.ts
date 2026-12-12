import { describe, expect, it } from 'vitest';
import { decisionsCard } from '../src/features/agents/cards.js';
import { decisionOf, sentenceOf } from '../src/features/todo/decision.js';
import type { TodoItem, TodoKind } from '../src/features/todo/index.js';

const DETAIL: Record<TodoKind, Record<string, string | number | null>> = {
  release_waiting: { number: 4, before: null, after: null },
  release_not_live: { number: 3 },
  rollback_requested: { reason: 'errors' },
  production_rolled_back: { reason: 'down' },
  agent_stale: { agent: 'Claude' },
  key_missing: { need: 'emails', example: 'RESEND_API_KEY' },
  task_handed_back: { number: 7, title: 'Contact', note: 'blocked on a key' },
  task_to_decide: { number: 9, title: 'Pricing page', note: 'done', doubts: null },
  launch_paused: { failures: 3 },
  minutes_warning: { used: 80, limit: 100, month: '2026-12' },
  minutes_reached: { used: 100, limit: 100, month: '2026-12' },
  task_due_soon: { number: 2, title: 'Launch', due: '2026-12-14' },
  outside_proposal: {
    proposal: 'x1',
    server: 'cloudflare',
    tool: 'purge_cache',
    task: null,
    arguments: '{}',
  },
  loop_proposal: {
    signal: 's1',
    loop: 'site_slow',
    loopName: 'Site lent',
    action: 'task',
    title: 'Site slow',
    said: 'Le site est lent',
    saidEn: 'The site is slow',
    occurrences: 2,
  },
  business_proposal: { proposal: 'b1', kind: 'sales_drop', percent: 30, count: 7, previous: 10 },
  note_proposal: { note: 'n1', number: 9, text: 'Use pnpm' },
  brief_to_validate: { brief: 'b-1', idea: 'Gestion de pressing', uses: 4 },
  plan_to_validate: { plan: 'p-1', tasks: 7, uses: 4 },
  quota_warning: {
    alert: 'q',
    provider: 'neon',
    meter: 'database.storage',
    subject: 'firmo',
    ratio: 0.85,
  },
};

const item = (kind: TodoKind): TodoItem => ({
  kind,
  projectId: 'p-1',
  projectName: 'firmo',
  detail: DETAIL[kind],
  href: '/decide',
});

describe('one format for every decision (127)', () => {
  it('gives every kind a line, a kind, a reason and a gesture the console can make, in both languages', () => {
    for (const kind of Object.keys(DETAIL) as TodoKind[]) {
      const d = decisionOf(item(kind));
      for (const words of [d.kind, d.title, d.why]) {
        expect(words.fr, kind).not.toBe('');
        expect(words.en, kind).not.toBe('');
        expect(words.fr).not.toMatch(/undefined|null/);
        expect(words.en).not.toMatch(/undefined|null/);
      }
      expect(d.gestures.length, kind).toBeGreaterThan(0);
      for (const g of d.gestures)
        expect(Boolean(g.post) || Boolean(g.href), `${kind}.${g.id}`).toBe(true);
      expect(sentenceOf(item(kind))).toContain(d.title.en);
    }
  });

  it('says what a loop said, the tool it calls, and what a free tier is at', () => {
    expect(decisionOf(item('loop_proposal')).title).toEqual({
      fr: 'firmo : Le site est lent',
      en: 'firmo: The site is slow',
    });
    const call = decisionOf({
      ...item('loop_proposal'),
      detail: {
        ...DETAIL.loop_proposal,
        action: 'call',
        callServer: 'cloudflare',
        callTool: 'purge_cache',
      },
    });
    expect(call.tool).toBe('cloudflare');
    expect(call.gestures[0]).toMatchObject({ id: 'act', post: '/v1/loops/signals/s1/act' });
    expect(decisionOf(item('quota_warning')).title.fr).toBe(
      'Neon · firmo : stockage à 85 % du palier gratuit',
    );
    expect(decisionOf(item('key_missing')).tool).toBe('resend');
  });

  it('gives the chat the same lines and only the gestures a chat may make', () => {
    const card = decisionsCard([item('task_to_decide'), item('release_waiting')], 'http://c.test');
    const [task, release] = card.sections[0]!.items;
    expect(task!.text).toBe(decisionOf(item('task_to_decide')).title.fr);
    expect(task!.actions?.map((a) => a.label)).toEqual(['Accepter', 'Plus tard']);
    expect(release!.actions).toBeUndefined();
  });
});
