import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { nextSteps, readSteps, VERIFY } from '../src/features/devloop/verify.js';

/** Runs the sandbox runner for real, in a throwaway project, and reads its report. */
function runIn(pkg: Record<string, unknown> | null) {
  const dir = mkdtempSync(join(tmpdir(), 'pono-verify-'));
  if (pkg) {
    writeFileSync(join(dir, 'package.json'), JSON.stringify(pkg));
    mkdirSync(join(dir, 'node_modules')); // installed already: the runner must not install
  }
  execFileSync(process.execPath, ['-e', VERIFY], {
    cwd: dir,
    env: { ...process.env, PONO_IN: Buffer.from(JSON.stringify({ tail: 500 })).toString('base64') },
  });
  return JSON.parse(readFileSync(join(dir, '.pono', 'verify', 'report.json'), 'utf8'));
}

describe('the verify runner on the sandbox (049)', { timeout: 120_000 }, () => {
  it('runs each script it finds, keeps a failing step’s output, and finishes', () => {
    const report = runIn({
      scripts: {
        build: 'node -e "process.exit(0)"',
        test: 'node -e "console.error(\'Error: expected 2, got 3\'); process.exit(1)"',
      },
    });
    expect(report.done).toBe(true);
    expect(report.pm).toBe('npm');
    const by = Object.fromEntries(report.steps.map((s: { step: string }) => [s.step, s]));
    expect(by.build.exit).toBe(0);
    expect(by.test.exit).toBe(1);
    expect(by.test.tail).toContain('expected 2, got 3');
    expect(by.lint.skipped).toBe('no lint script');
    expect(by.install).toBeUndefined();
  });

  it('skips the default npm test placeholder', () => {
    const report = runIn({ scripts: { test: 'echo "Error: no test specified" && exit 1' } });
    const test = report.steps.find((s: { step: string }) => s.step === 'test');
    expect(test.skipped).toBe('no tests in this project');
  });

  it('says so when there is no package.json', () => {
    expect(runIn(null)).toMatchObject({ done: true, noPackage: true });
  });
});

describe('reading the verdict (049)', () => {
  it('fails on a failed step, hides development values, and says what to fix', () => {
    const steps = readSteps(
      {
        done: true,
        steps: [
          { step: 'build', command: 'npm run build', exit: 0, seconds: 4 },
          {
            step: 'test',
            command: 'npm run test',
            exit: 1,
            tail: 'Error: token sk_live_abc refused',
          },
          { step: 'lint', exit: null, skipped: 'no lint script' },
        ],
        audit: {
          critical: 0,
          high: 1,
          moderate: 2,
          low: 0,
          top: [{ name: 'left-pad', severity: 'high', fix: true }],
        },
      },
      ['sk_live_abc'],
    );
    const test = steps.find((s) => s.step === 'test')!;
    expect(test.status).toBe('failed');
    expect(test.output).not.toContain('sk_live_abc');
    expect(steps.find((s) => s.step === 'audit')).toMatchObject({ status: 'warning' });
    const { verdict, next, say } = nextSteps(steps);
    expect(verdict).toBe('red');
    expect(next[0]).toContain('Fix test');
    expect(next.at(-1)).toContain('verify again');
    expect(say).toContain('1 check failed');
  });

  it('is green with warnings only, and says to push then propose', () => {
    const steps = readSteps(
      {
        done: true,
        steps: [{ step: 'build', command: 'pnpm run build', exit: 0 }],
        audit: { critical: 0, high: 2 },
      },
      [],
    );
    const { verdict, next, say } = nextSteps([
      ...steps,
      { step: 'test', status: 'skipped', summary: 'no tests in this project' },
    ]);
    expect(verdict).toBe('green');
    expect(next.at(-1)).toContain('push_changes');
    // Honest: a project without tests is never called « tested ».
    expect(say).toBe('Passed: build. To improve: audit. Not checked: test.');
  });

  it('turns a critical flaw red', () => {
    const steps = readSteps({ done: true, steps: [], audit: { critical: 1, high: 0 } }, []);
    expect(nextSteps(steps).verdict).toBe('red');
  });
});
