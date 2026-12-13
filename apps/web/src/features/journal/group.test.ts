import { describe, expect, it } from 'vitest';
import { groupLines, reasonOf } from './group';

const line = (id: string, action: string, over: Record<string, unknown> = {}) => ({
  id,
  projectId: 'p1',
  action,
  channel: 'system',
  origin: 'loop:ci_failed',
  createdAt: `2026-12-13T0${id}:00:00Z`,
  ...over,
});

describe('139: the journal folds the same gesture in a row', () => {
  it('shows a repeated reading once, with how many times and the oldest time', () => {
    const g = groupLines([
      line('3', 'signal.read'),
      line('2', 'signal.read'),
      line('1', 'signal.read'),
      line('0', 'task.added'),
    ]);
    expect(g.map((l) => [l.action, l.times])).toEqual([
      ['signal.read', 3],
      ['task.added', 1],
    ]);
    expect(g[0]!.oldest).toBe('2026-12-13T01:00:00Z');
  });

  it('keeps apart another project, another origin, or a gesture in between', () => {
    const g = groupLines([
      line('4', 'signal.read'),
      line('3', 'signal.read', { projectId: 'p2' }),
      line('2', 'signal.read', { origin: 'agent' }),
      line('1', 'task.added'),
      line('0', 'signal.read'),
    ]);
    expect(g.every((l) => l.times === 1)).toBe(true);
  });

  it('says why a release was refused and never folds two different reasons', () => {
    const a = line('2', 'release.refused', { detail: { failed: ['tests'] } });
    const b = line('1', 'release.refused', { detail: { failed: ['preview'] } });
    expect(reasonOf(a)).toEqual(['tests']);
    expect(reasonOf(line('0', 'release.evaluated', { detail: { failed: ['x'] } }))).toEqual([]);
    expect(groupLines([a, b])).toHaveLength(2);
  });
});
