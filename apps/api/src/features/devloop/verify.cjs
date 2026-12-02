// Pono's verify runner (049). Runs on the project's sandbox, in the repository, in the background:
// finds the package manager and the scripts, installs when needed, runs the type check, the lint,
// the build and the tests, then the dependency audit. It writes .pono/verify/report.json after every
// step, so the server can read progress at any time. Input: PONO_IN, base64 JSON { tail, budget }.
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const DIR = path.join('.pono', 'verify');
fs.mkdirSync(DIR, { recursive: true });
const cfg = Object.assign(
  { tail: 1500, budget: 540 },
  JSON.parse(Buffer.from(process.env.PONO_IN || 'e30=', 'base64').toString('utf8')),
);
const t0 = Date.now();
const report = {
  startedAt: new Date().toISOString(),
  done: false,
  pm: null,
  steps: [],
  audit: null,
};
const save = () => fs.writeFileSync(path.join(DIR, 'report.json'), JSON.stringify(report));
// eslint-disable-next-line no-control-regex
const clean = (s) => s.replace(/\u001b\[[0-9;]*[A-Za-z]/g, '');
const exists = (f) => fs.existsSync(f);

function packageManager() {
  if (exists('pnpm-lock.yaml')) return 'pnpm';
  if (exists('bun.lock') || exists('bun.lockb')) return 'bun';
  if (exists('yarn.lock')) return 'yarn';
  return 'npm';
}

/**
 * How to call the package manager, as the dev loop does (domain.ts): npm as it is, pnpm and yarn
 * through npx at the version the project pins (pnpm 10 and yarn 1 otherwise), bun as it is.
 */
function managerOf(pm, pkg) {
  if (pm === 'npm' || pm === 'bun') return { bin: pm, pre: [] };
  const pinned = String(pkg.packageManager || '').match(/^(pnpm|yarn)@([\w.-]+)/);
  const version = pinned && pinned[1] === pm ? pinned[2] : pm === 'pnpm' ? '10' : '1';
  return { bin: 'npx', pre: ['--yes', pm + '@' + version] };
}

function spawn(cmd, args, seconds) {
  const r = spawnSync(cmd, args, {
    encoding: 'utf8',
    timeout: seconds * 1000,
    maxBuffer: 64 * 1024 * 1024,
    // npm and pnpm are .cmd files on Windows (a developer's machine); the sandbox is Linux.
    shell: process.platform === 'win32',
    env: Object.assign({}, process.env, { CI: '1', FORCE_COLOR: '0', NO_COLOR: '1' }),
  });
  const out = clean((r.stdout || '') + (r.stderr || ''));
  const exit = r.error && r.error.code === 'ETIMEDOUT' ? 124 : r.status === null ? 1 : r.status;
  return { exit, out, missing: Boolean(r.error && r.error.code === 'ENOENT') };
}

function step(name, cmd, args, seconds) {
  if ((Date.now() - t0) / 1000 > cfg.budget) {
    report.steps.push({ step: name, exit: null, skipped: 'time' });
    save();
    return null;
  }
  const started = Date.now();
  const r = spawn(cmd, args, seconds);
  fs.writeFileSync(path.join(DIR, `${name}.log`), r.out);
  report.steps.push({
    step: name,
    command: [cmd, ...args].join(' '),
    exit: r.missing ? 127 : r.exit,
    seconds: Math.round((Date.now() - started) / 1000),
    tail: r.exit === 0 ? '' : r.out.slice(-cfg.tail),
  });
  save();
  return r.exit;
}

function skip(name, why) {
  report.steps.push({ step: name, exit: null, skipped: why });
  save();
}

/** The audit, reduced to counts and the worst packages, whatever the package manager says. */
function audit(pm, m) {
  const args =
    pm === 'pnpm'
      ? ['audit', '--json', '--prod']
      : pm === 'npm'
        ? ['audit', '--json', '--omit=dev']
        : null;
  if (!args) {
    report.audit = { skipped: `no audit for ${pm} yet` };
    return save();
  }
  const r = spawn(m.bin, [...m.pre, ...args], 120);
  try {
    const j = JSON.parse(r.out.slice(r.out.indexOf('{')));
    const v = (j.metadata && j.metadata.vulnerabilities) || {};
    const top = [];
    if (j.vulnerabilities)
      for (const [name, x] of Object.entries(j.vulnerabilities))
        if (x.severity === 'critical' || x.severity === 'high')
          top.push({ name, severity: x.severity, fix: Boolean(x.fixAvailable) });
    if (j.advisories)
      for (const x of Object.values(j.advisories))
        if (x.severity === 'critical' || x.severity === 'high')
          top.push({
            name: x.module_name,
            severity: x.severity,
            title: x.title,
            fixedIn: x.patched_versions,
          });
    report.audit = {
      critical: v.critical || 0,
      high: v.high || 0,
      moderate: v.moderate || 0,
      low: v.low || 0,
      top: top.slice(0, 10),
    };
  } catch {
    report.audit = { error: 'unreadable', tail: r.out.slice(-400) };
  }
  save();
}

function main() {
  if (!exists('package.json')) {
    report.noPackage = true;
    report.done = true;
    return save();
  }
  let pkg = {};
  try {
    pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
  } catch {
    report.badPackage = true;
  }
  const scripts = pkg.scripts || {};
  const pm = packageManager();
  report.pm = pm;
  save();
  const m = managerOf(pm, pkg);
  const run = (script) => [...m.pre, 'run', script];
  const install =
    pm === 'npm'
      ? ['install', '--no-audit', '--no-fund']
      : pm === 'pnpm'
        ? [...m.pre, 'install', '--config.confirmModulesPurge=false']
        : [...m.pre, 'install'];

  if (!exists('node_modules')) {
    if (step('install', m.bin, install, 300) !== 0) {
      for (const s of ['build', 'typecheck', 'lint', 'test']) skip(s, 'install failed');
      report.done = true;
      return save();
    }
  }

  // The build first: it writes the generated files (a router's route tree) the type check reads.
  if (scripts.build) step('build', m.bin, run('build'), 420);
  else skip('build', 'no build script');

  const typecheck = ['typecheck', 'type-check', 'check-types', 'tsc'].find((s) => scripts[s]);
  if (typecheck) step('typecheck', m.bin, run(typecheck), 240);
  else if (exists('tsconfig.json') && exists(path.join('node_modules', '.bin', 'tsc')))
    step('typecheck', path.join('node_modules', '.bin', 'tsc'), ['--noEmit'], 240);
  else skip('typecheck', 'no type check in this project');

  if (scripts.lint) step('lint', m.bin, run('lint'), 240);
  else skip('lint', 'no lint script');

  if (scripts.test && !/no test specified/i.test(scripts.test))
    step('test', m.bin, run('test'), 420);
  else skip('test', 'no tests in this project');

  audit(pm, m);
  report.done = true;
  report.seconds = Math.round((Date.now() - t0) / 1000);
  save();
}

try {
  main();
} catch (error) {
  report.done = true;
  report.crash = String((error && error.message) || error).slice(0, 300);
  save();
}
