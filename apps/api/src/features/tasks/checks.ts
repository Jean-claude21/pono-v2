import type { Criterion } from './states.js';

/**
 * The checks after an attempt (069). Pono verifies before it asks the person to decide: the
 * project's `verify` verdict taken during the attempt (build, types, tests, flaws, secrets, the
 * page), and the task's criteria ticked in the issue. A red check never reaches « À décider »: the
 * task goes back to the routine, or to the person once its attempts are spent.
 */
export type CheckStatus = 'passed' | 'failed' | 'warning' | 'skipped';

export interface CheckStep {
  step: string;
  status: CheckStatus;
  summary: string;
}

export interface Shot {
  device: string;
  image: string;
}

/** A `verify` verdict as the task keeps it: no command output, the captures when the page was seen. */
export interface VerifyOutcome {
  verdict: 'green' | 'red';
  steps: CheckStep[];
  shots?: Shot[] | undefined;
  at: string;
}

export interface TaskChecks {
  verdict: 'green' | 'red';
  steps: CheckStep[];
  shots: Shot[];
  at: string;
}

const SUMMARY_MAX = 400;

export function keepVerify(input: {
  verdict: 'green' | 'red';
  steps: { step: string; status: CheckStatus; summary: string }[];
  shots?: Shot[] | undefined;
  at: Date;
}): VerifyOutcome {
  return {
    verdict: input.verdict,
    steps: input.steps.map((s) => ({
      step: s.step,
      status: s.status,
      summary: s.summary.slice(0, SUMMARY_MAX),
    })),
    shots: input.shots,
    at: input.at.toISOString(),
  };
}

/** The criteria as a check: every box ticked passes; any left open fails, by name. */
export function criteriaStep(criteria: Criterion[]): CheckStep {
  if (criteria.length === 0)
    return { step: 'criteria', status: 'skipped', summary: 'No criteria in the task.' };
  const open = criteria.filter((c) => !c.done);
  return open.length
    ? {
        step: 'criteria',
        status: 'failed',
        summary: `${open.length} of ${criteria.length} criteria not met: ${open
          .map((c) => c.text)
          .join(' · ')}`.slice(0, SUMMARY_MAX),
      }
    : { step: 'criteria', status: 'passed', summary: `${criteria.length} criteria met.` };
}

/**
 * Pono's judgement of an attempt, or null while it still waits for a verdict: a project with a
 * sandbox must be verified; one without has nothing to build on, and says so plainly.
 */
export function judge(input: {
  verify: VerifyOutcome | null;
  criteria: Criterion[];
  hasServer: boolean;
  at: Date;
}): TaskChecks | null {
  if (!input.verify && input.hasServer) return null;
  const steps: CheckStep[] = input.verify
    ? [...input.verify.steps]
    : [
        {
          step: 'verify',
          status: 'skipped',
          summary: 'No sandbox for this project: build and tests were not run.',
        },
      ];
  steps.push(criteriaStep(input.criteria));
  return {
    verdict:
      steps.some((s) => s.status === 'failed') || input.verify?.verdict === 'red' ? 'red' : 'green',
    steps,
    shots: input.verify?.shots ?? [],
    at: input.at.toISOString(),
  };
}

/** What failed, in one line, for the task's history and the agent's next attempt. */
export function failedLine(checks: TaskChecks): string {
  return checks.steps
    .filter((s) => s.status === 'failed')
    .map((s) => `${s.step}: ${s.summary}`)
    .join(' — ')
    .slice(0, 1500);
}
