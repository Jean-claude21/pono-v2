/**
 * `verify` for real (049), on a throwaway Agent37 server built from Pono's template: Pono's starter
 * site is cloned, the runner starts in the background exactly as the MCP tool starts it, its report
 * is read until done; then a type error is planted and the verdict must turn red. The server is
 * released at the end. Prints what it sees, never a key.
 *
 *   node --env-file=../../../.secrets/.admin.env --import tsx scripts/verify-live.ts
 */
import { readRun } from '../src/features/devloop/code.js';
import { workdir } from '../src/features/devloop/domain.js';
import { nextSteps, readSteps, verifyCommand } from '../src/features/devloop/verify.js';
import { agent37Host } from '../src/infrastructure/providers/agent37.js';

const key = process.env.AGENT37_API_KEY;
if (!key) throw new Error('AGENT37_API_KEY is required.');
const host = agent37Host({
  apiKey: key,
  fetch,
  ponoTemplate: process.env.PONO_SERVER_TEMPLATE ?? 'pono-web-6',
});
const REPO = 'kete-africa/pono-starter-site';
const t0 = Date.now();
const log = (step: string, detail: unknown = '') =>
  console.log(
    `${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}s  ${step}`,
    typeof detail === 'string' ? detail : JSON.stringify(detail, null, 1),
  );
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const check = (ok: boolean, what: string) => {
  if (!ok) throw new Error(`FAILED: ${what}`);
  log(`ok  ${what}`);
};

async function verifyOnce(id: string, label: string) {
  const started = readRun((await host.run(id, verifyCommand(REPO), { timeoutMs: 30_000 })).stdout);
  check(Boolean(started.ready && started.job), `${label}: the runner starts in the background`);
  for (let i = 0; i < 150; i++) {
    await sleep(5000);
    const out = await host.run(
      id,
      `cd "${workdir(REPO)}" && cat .pono/verify/report.json 2>/dev/null || echo '{}'`,
    );
    const line =
      out.stdout
        .trim()
        .split('\n')
        .reverse()
        .find((l) => l.startsWith('{')) ?? '{}';
    const report = JSON.parse(line);
    if (report.done) {
      const steps = readSteps(report, []);
      const verdict = nextSteps(steps);
      log(`${label}: ${report.seconds ?? '?'} s, package manager ${report.pm}`);
      for (const s of steps) log(`  ${s.status.padEnd(8)} ${s.step}`, s.summary.slice(0, 160));
      log(`${label}: verdict ${verdict.verdict}`, verdict.say);
      return verdict.verdict;
    }
  }
  throw new Error(`${label}: the runner did not finish in time`);
}

const server = await host.create({
  name: 'pono-verify-probe',
  agent: 'none',
  env: {},
  metadata: { probe: 'verify' },
  budgetMicros: 500_000,
  idleSeconds: 900,
});
const id = server.externalId;
log('server', { status: server.status });
try {
  for (let i = 0; i < 60 && (await host.get(id))?.status !== 'running'; i++) await sleep(3000);
  check((await host.get(id))?.status === 'running', 'the server runs');
  const cloned = await host.run(
    id,
    `mkdir -p "$HOME/work" && git clone --depth 1 https://github.com/${REPO} "${workdir(REPO)}" 2>&1 | tail -n 2`,
    { timeoutMs: 120_000 },
  );
  check(cloned.exitCode === 0, 'the starter site is cloned');

  check((await verifyOnce(id, 'clean starter')) === 'green', 'the clean starter is green');

  await host.run(
    id,
    `cd "${workdir(REPO)}" && f=$(ls src/routes/*.tsx | head -n 1) && printf '\\nexport const broken: number = "not a number";\\n' >> "$f" && echo "$f"`,
  );
  log('a type error is planted');
  check((await verifyOnce(id, 'broken starter')) === 'red', 'the planted error turns it red');
} finally {
  await host.destroy(id).catch(() => undefined);
  log('server released');
}
