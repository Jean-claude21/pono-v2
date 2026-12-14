import { describe, expect, it } from 'vitest';
import {
  canMove,
  criteriaSection,
  move,
  readCriteria,
  TASK_STATES,
  TaskMoveRefused,
  type TaskMove,
  type TaskState,
} from '../src/features/tasks/states.js';

// 068: the task's states and the only moves between them, written once and checked exhaustively.

const ALLOWED: Record<TaskState, Partial<Record<TaskMove, TaskState>>> = {
  // 141: the person's word accepts from any open state but running.
  ready: { claim: 'scheduled', later: 'later', start: 'running', accept: 'accepted' },
  scheduled: { start: 'running', unclaim: 'ready', later: 'later', accept: 'accepted' },
  running: { report_done: 'verifying', report_failed: 'ready', report_blocked: 'handed_back' },
  verifying: { checks_green: 'to_decide', checks_red: 'ready', accept: 'accepted' },
  to_decide: { accept: 'accepted', return: 'returned', later: 'later' },
  returned: { claim: 'scheduled', start: 'running', later: 'later', accept: 'accepted' },
  handed_back: { retry: 'ready', later: 'later', accept: 'accepted' },
  later: { resume: 'ready', accept: 'accepted' },
  accepted: {},
};
const MOVES: TaskMove[] = [
  'claim',
  'unclaim',
  'start',
  'report_done',
  'report_failed',
  'report_blocked',
  'checks_green',
  'checks_red',
  'accept',
  'return',
  'later',
  'resume',
  'retry',
];

describe('task states (068)', () => {
  it('allows exactly the written moves, from every state', () => {
    for (const from of TASK_STATES)
      for (const how of MOVES) {
        const expected = ALLOWED[from][how];
        expect(canMove(from, how), `${from} ${how}`).toBe(expected !== undefined);
        if (expected) expect(move(from, how, { used: 0, max: 3 })).toBe(expected);
        else expect(() => move(from, how)).toThrow(TaskMoveRefused);
      }
  });

  it('hands a task back once its attempts are used up', () => {
    expect(move('running', 'report_failed', { used: 2, max: 3 })).toBe('ready');
    expect(move('running', 'report_failed', { used: 3, max: 3 })).toBe('handed_back');
    expect(move('verifying', 'checks_red', { used: 3, max: 3 })).toBe('handed_back');
  });

  it('reads the criteria of an issue and writes them for a new one', () => {
    const body = [
      'Une page Tarifs.',
      '',
      '## Critères',
      '- [x] Trois offres affichées',
      '- [ ] Prix en francs CFA et en euros',
      '* [X] Lien depuis le menu',
      '',
      '## Notes',
      '- [ ] pas un critère',
    ].join('\n');
    expect(readCriteria(body)).toEqual([
      { text: 'Trois offres affichées', done: true },
      { text: 'Prix en francs CFA et en euros', done: false },
      { text: 'Lien depuis le menu', done: true },
    ]);
    expect(readCriteria('## Criteria\n- [ ] works')).toEqual([{ text: 'works', done: false }]);
    expect(readCriteria('no section')).toEqual([]);
    expect(criteriaSection(['a', 'b'])).toBe('## Critères\n\n- [ ] a\n- [ ] b');
    expect(criteriaSection([])).toBe('');
  });
});
