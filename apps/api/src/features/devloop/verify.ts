import { readFileSync } from 'node:fs';
import type { Actor } from '../../platform/context.js';
import { AppError } from '../../platform/errors.js';
import { LOCKFILES, lockedPackages } from '../releases/guards.js';
import { recordVerify } from '../tasks/index.js';
import { checkSecrets } from '../variables/index.js';
import { LIMITS, readRun, runCommand } from './code.js';
import { q, redact, touchedPages, workdir } from './domain.js';
import {
  changedFiles,
  devStatus,
  journal,
  lastChangedFiles,
  liveShot,
  reviewDesign,
  target,
  type DevLoopDeps,
  type Target,
} from './index.js';

/**
 * `verify` (049): one call, one verdict. On the project's sandbox, in the background, a small runner
 * installs when needed and runs the type check, the lint, the build and the tests, then audits the
 * dependencies; Pono adds the secrets guard on what changed and a look at the page. A chat that has
 * few tool calls per message loops on this verdict instead of saying « done » without checking.
 */
export const VERIFY = readFileSync(new URL('./verify.cjs', import.meta.url), 'utf8');

export type StepStatus = 'passed' | 'failed' | 'warning' | 'skipped';

export interface VerifyStep {
  step: string;
  status: StepStatus;
  summary: string;
  seconds?: number | undefined;
  /** The end of a failing step's output, without any development value. */
  output?: string | undefined;
}

export interface VerifyResult {
  verdict: 'green' | 'red' | 'running';
  steps: VerifyStep[];
  /** What the AI does next, in order. */
  next: string[];
  /** One sentence the AI can say to the person, in their language. */
  say: string;
  /** Tasks this verdict moved (069): to the person when green, back to the routine when red. */
  tasks?: { number: number; state: string }[];
}

interface RunnerStep {
  step: string;
  command?: string;
  exit: number | null;
  seconds?: number;
  tail?: string;
  skipped?: string;
}

interface RunnerReport {
  done?: boolean;
  pm?: string | null;
  steps?: RunnerStep[];
  audit?: {
    critical?: number;
    high?: number;
    moderate?: number;
    low?: number;
    top?: { name: string; severity: string; fix?: boolean; title?: string; fixedIn?: string }[];
    skipped?: string;
    error?: string;
  } | null;
  noPackage?: boolean;
  badPackage?: boolean;
  crash?: string;
}

/** Verifications in flight, by project: a second call waits for the first instead of restarting. */
const running = new Map<string, { job: string; startedAt: number }>();
/** A run older than this is considered lost (the runner's own budget is shorter). */
const STALE_MS = (LIMITS.seconds + 120) * 1000;
const POLL_MS = 4000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The runner's report as it stands, or an empty one. */
async function readReport(deps: DevLoopDeps, externalId: string, repository: string) {
  const out = await deps.serverHost.run(
    externalId,
    `cd "${workdir(repository)}" 2>/dev/null || { echo '<<<not_ready>>>'; exit 0; }; cat .pono/verify/report.json 2>/dev/null || echo '{}'`,
  );
  if (out.stdout.includes('<<<not_ready>>>'))
    throw new AppError(
      'dev.not_ready',
      409,
      'The repository is not on the server yet: call start_dev first.',
    );
  const line =
    out.stdout
      .trim()
      .split('\n')
      .reverse()
      .find((l) => l.startsWith('{')) ?? '{}';
  try {
    return JSON.parse(line) as RunnerReport;
  } catch {
    return {} as RunnerReport;
  }
}

/** The background command that runs the runner in the repository (the live proof uses it too). */
export function verifyCommand(repository: string): string {
  const input = Buffer.from(JSON.stringify({ tail: 1500, budget: LIMITS.seconds - 60 })).toString(
    'base64',
  );
  const command = `rm -f .pono/verify/report.json; PONO_IN=${q(input)} node -e ${q(VERIFY)}`;
  return runCommand(repository, command, LIMITS.seconds, true);
}

async function start(deps: DevLoopDeps, externalId: string, repository: string): Promise<string> {
  const out = await deps.serverHost.run(externalId, verifyCommand(repository), {
    timeoutMs: 30_000,
  });
  const result = readRun(out.stdout);
  if (!result.ready || !result.job)
    throw new AppError(
      'dev.not_ready',
      409,
      'The repository is not on the server yet: call start_dev first.',
    );
  return result.job;
}

/** Packages known to be malicious in the repository's lockfile, read on the sandbox; [] when unsure. */
async function maliciousInLockfile(deps: DevLoopDeps, t: Target): Promise<string[]> {
  const db = deps.adapters.vulnerabilities;
  if (!db) return [];
  try {
    const out = await deps.serverHost.run(
      t.externalId,
      `cd "${workdir(t.repository)}" 2>/dev/null || exit 0; for f in ${LOCKFILES.join(' ')}; do if [ -f "$f" ]; then echo "<<<lock>>>$f"; cat "$f"; exit 0; fi; done`,
      { timeoutMs: 30_000 },
    );
    const at = out.stdout.indexOf('<<<lock>>>');
    if (at < 0) return [];
    const rest = out.stdout.slice(at + '<<<lock>>>'.length);
    const nl = rest.indexOf('\n');
    const advisories = await db.check(lockedPackages(rest.slice(0, nl).trim(), rest.slice(nl + 1)));
    return [
      ...new Set(
        advisories.filter((a) => a.malicious).map((a) => `${a.name}@${a.version} (${a.id})`),
      ),
    ];
  } catch {
    return [];
  }
}
/** The first line of an output that says what went wrong, for the next step's wording. */
function firstProblem(output: string): string {
  const line = output
    .split('\n')
    .map((l) => l.trim())
    .find((l) => /error|failed|cannot|not found|expected|✗|×/i.test(l));
  return (line ?? output.trim().split('\n').at(-1) ?? '').slice(0, 200);
}

/** The runner's steps, read as verdicts. */
export function readSteps(report: RunnerReport, values: string[]): VerifyStep[] {
  if (report.noPackage)
    return [
      {
        step: 'project',
        status: 'skipped',
        summary:
          'No package.json: no build, tests or audit to run. Secrets and design are still checked.',
      },
    ];
  const steps: VerifyStep[] = (report.steps ?? []).map((s) => {
    if (s.exit === null)
      return { step: s.step, status: 'skipped', summary: s.skipped ?? 'skipped' };
    if (s.exit === 0)
      return {
        step: s.step,
        status: 'passed',
        summary: `${s.command ?? s.step} passed`,
        seconds: s.seconds,
      };
    const output = redact(s.tail ?? '', values);
    const why =
      s.exit === 124 ? 'ran out of time' : s.exit === 127 ? 'command not found' : `exit ${s.exit}`;
    return {
      step: s.step,
      status: 'failed',
      summary: `${s.command ?? s.step} failed (${why}): ${firstProblem(output)}`,
      seconds: s.seconds,
      output,
    };
  });
  const a = report.audit;
  if (a && !a.skipped && !a.error) {
    const worst = (a.top ?? [])
      .slice(0, 5)
      .map((t) => `${t.name} (${t.severity}${t.fix || t.fixedIn ? ', a fix exists' : ''})`)
      .join(', ');
    const counts = `critical ${a.critical ?? 0}, high ${a.high ?? 0}, moderate ${a.moderate ?? 0}, low ${a.low ?? 0}`;
    steps.push({
      step: 'audit',
      status: (a.critical ?? 0) > 0 ? 'failed' : (a.high ?? 0) > 0 ? 'warning' : 'passed',
      summary: `Known flaws in production dependencies: ${counts}${worst ? `. Worst: ${worst}` : ''}`,
    });
  } else if (a) {
    steps.push({
      step: 'audit',
      status: 'skipped',
      summary: a.skipped ?? 'The audit answer could not be read.',
    });
  }
  if (report.crash)
    steps.push({
      step: 'runner',
      status: 'failed',
      summary: `The runner stopped: ${report.crash}`,
    });
  return steps;
}

/** What to do next, from the steps: fix what failed, consider what warns, then go on. */
export function nextSteps(steps: VerifyStep[]): {
  next: string[];
  say: string;
  verdict: 'green' | 'red';
} {
  const failed = steps.filter((s) => s.status === 'failed');
  const warned = steps.filter((s) => s.status === 'warning');
  const next = [
    ...failed.map((s) =>
      s.step === 'secrets'
        ? `Remove the secret from the files named (${s.summary}); keys go in the console, never in the code.`
        : s.step === 'audit'
          ? 'Update the dependencies with a critical flaw to a fixed version, then verify again.'
          : `Fix ${s.step}: ${s.summary}`,
    ),
    ...warned.map((s) => `Then consider ${s.step}: ${s.summary}`),
  ];
  if (failed.length)
    next.push(
      'Call verify again after fixing: do not tell the person it is done before a green verdict.',
    );
  else
    next.push(
      'Everything required passed: push_changes, then propose_release when the person wants it online.',
    );
  // Say only what was checked: a project without tests is not « tested ».
  const passed = steps.filter((s) => s.status === 'passed').map((s) => s.step);
  const skipped = steps.filter((s) => s.status === 'skipped').map((s) => s.step);
  const notChecked = skipped.length ? ` Not checked: ${skipped.join(', ')}.` : '';
  const say = failed.length
    ? `${failed.length} check${failed.length > 1 ? 's' : ''} failed (${failed.map((s) => s.step).join(', ')}); I am fixing ${failed.length > 1 ? 'them' : 'it'}.`
    : `Passed: ${passed.join(', ') || 'nothing to run'}.${warned.length ? ` To improve: ${warned.map((s) => s.step).join(', ')}.` : ''}${notChecked}`;
  return { next, say, verdict: failed.length ? 'red' : 'green' };
}

/**
 * Starts the verification, or follows the one in flight, for at most `wait` seconds. A long build
 * answers « running »: the AI calls verify again, it never restarts what is already running.
 */
export async function verifyProject(
  deps: DevLoopDeps,
  actor: Actor,
  projectId: string,
  options: { path?: string; wait?: number } = {},
): Promise<VerifyResult> {
  const t = await target(deps, actor, projectId);
  const wait = Math.min(Math.max(options.wait ?? 45, 5), 100) * 1000;
  const current = running.get(projectId);
  if (!current || Date.now() - current.startedAt > STALE_MS) {
    // Before anything is installed: a package known to be malicious stops everything (051).
    const malicious = await maliciousInLockfile(deps, t);
    if (malicious.length)
      return {
        verdict: 'red',
        steps: [
          {
            step: 'malware',
            status: 'failed',
            summary: `Known malicious package in the lockfile, nothing was installed: ${malicious.join(', ')}`,
          },
        ],
        next: [
          `Remove ${malicious.join(', ')} from the dependencies and the lockfile, never install it, then verify again.`,
        ],
        say: 'A known malicious package is in the project: I installed nothing and I am removing it.',
      };
    running.set(projectId, {
      job: await start(deps, t.externalId, t.repository),
      startedAt: Date.now(),
    });
  }

  const deadline = Date.now() + wait;
  let report: RunnerReport = {};
  for (;;) {
    report = await readReport(deps, t.externalId, t.repository);
    if (report.done || Date.now() >= deadline) break;
    await sleep(POLL_MS);
  }
  const steps = readSteps(report, t.values);
  if (!report.done)
    return {
      verdict: 'running',
      steps,
      next: [
        'The verification is still running: call verify again in a moment. Do not start another command meanwhile.',
      ],
      say: 'I am checking the project: build, tests and security.',
    };
  running.delete(projectId);

  // Pono's own checks, after the runner: the secrets guard on what changed, and a look at the page.
  let shots: { device: string; image: string }[] | undefined;
  try {
    const result = checkSecrets(await changedFiles(deps, actor, projectId));
    steps.push(
      result.clean
        ? { step: 'secrets', status: 'passed', summary: 'No secret in the changes.' }
        : {
            step: 'secrets',
            status: 'failed',
            summary: result.findings
              .map((f) => `${f.file ?? '?'}${f.line ? `:${f.line}` : ''}`)
              .slice(0, 10)
              .join(', '),
          },
    );
  } catch {
    steps.push({ step: 'secrets', status: 'skipped', summary: 'The changes could not be read.' });
  }
  try {
    const dev = await devStatus(deps, actor, projectId, 5);
    if (dev.phase !== 'running') {
      steps.push({
        step: 'design',
        status: 'skipped',
        summary:
          'The dev server is not running: call start_dev, then verify again to include the page.',
      });
    } else {
      // 104: the page the change touched, after on the preview and before as it is online.
      const path =
        options.path ??
        touchedPages(await lastChangedFiles(deps, actor, projectId).catch(() => []))[0] ??
        '/';
      const review = await reviewDesign(deps, actor, projectId, path);
      const before = await liveShot(deps, actor, projectId, path).catch(() => null);
      shots = [
        ...(before ? [{ device: 'before', image: before.image }] : []),
        ...review.shots.map((s) => ({ device: s.device, image: s.image })),
      ];
      const errors = review.shots.flatMap((s) => s.errors).length;
      steps.push(
        review.findings.length || errors
          ? {
              step: 'design',
              status: 'warning',
              summary: [
                ...review.findings.map((f) => f.what),
                ...(errors ? [`${errors} console error(s) on the page`] : []),
              ]
                .slice(0, 6)
                .join(' · '),
            }
          : {
              step: 'design',
              status: 'passed',
              summary: 'The page looks right on desktop and mobile.',
            },
      );
    }
  } catch {
    steps.push({ step: 'design', status: 'skipped', summary: 'The page could not be looked at.' });
  }

  const { next, say, verdict } = nextSteps(steps);
  await journal(deps, actor, projectId, 'code.verified', {
    verdict,
    failed: steps.filter((s) => s.status === 'failed').map((s) => s.step),
    steps: steps.map((s) => ({ step: s.step, status: s.status, summary: s.summary.slice(0, 400) })),
  });
  // 069: the verdict follows the task under way; a task waiting in « Vérification » moves on.
  const tasks = await recordVerify(deps, actor, projectId, { verdict, steps, shots }).catch(() => ({
    settled: [],
  }));
  return {
    verdict,
    steps,
    next,
    say,
    ...(tasks.settled.length ? { tasks: tasks.settled } : {}),
  };
}
