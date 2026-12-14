import { describe, expect, it } from 'vitest';
import { openTasksHint } from '../src/features/tasks/index.js';

// 141: what the real tests on production found (2026-12-13).

describe('141 (P1): a release that names no plan task', () => {
  it('lists the open tasks to the assistant, and says nothing when all are accepted', () => {
    const hint = openTasksHint([
      { number: 1, title: "Page d'accueil", state: 'ready' },
      { number: 2, title: 'Formulaire', state: 'to_decide' },
      { number: 3, title: 'Mentions légales', state: 'accepted' },
    ]);
    expect(hint).toContain("#1 Page d'accueil · #2 Formulaire");
    expect(hint).not.toContain('#3');
    expect(hint).toMatch(/call propose_release again with tasks/);
    expect(openTasksHint([{ number: 3, title: 'x', state: 'accepted' }])).toBeNull();
  });
});
