import { describe, expect, it } from 'vitest';
import { withMet } from '../src/features/tasks/index.js';
import { readReport } from '../src/features/jobs/index.js';

// 142: what the real tests on production found (2026-12-13, night). The agent did the task alone and
// Pono pushed it, but the check said « 4 of 4 criteria not met »: no agent can tick an issue's boxes.

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64');

describe('142: the criteria the agent checked count as met', () => {
  it('marks met what the agent named, word for word but for case, accents and punctuation', () => {
    const criteria = [
      { text: 'La section Tarifs affiche « Retouche de veste » à 25 €', done: false },
      { text: 'Les tarifs existants restent inchangés', done: false },
      { text: 'Lisible sur téléphone', done: true },
    ];
    const merged = withMet(criteria, [
      'la section tarifs affiche "Retouche de veste" a 25 €',
      'Un critère qui n’existe pas',
    ]);
    expect(merged.map((c) => c.done)).toEqual([true, false, true]);
    expect(withMet(criteria, null)).toEqual(criteria);
  });

  it('reads met from the report the launched agent leaves', () => {
    expect(readReport(b64({ outcome: 'done', note: 'Fait.', met: ['A', 'B'] }))).toMatchObject({
      outcome: 'done',
      met: ['A', 'B'],
    });
  });
});

describe('142: one broken CI on dev is one signal', () => {
  it('gives the hook and the release evaluation the same fingerprint for a working branch', async () => {
    const { ciBranchFingerprint } = await import('../src/features/signals/index.js');
    expect(ciBranchFingerprint('p1', 'dev')).toBe('ci_failed:p1:branch:dev');
  });
});
