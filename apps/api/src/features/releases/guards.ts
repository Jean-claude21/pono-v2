import { parse as parseYaml } from 'yaml';

/**
 * The release guards (D-006): secrets, migrations, preview, and the template's demonstration (035). Pure: they read a change, they never
 * keep a secret's value. A guard answers passed or failed, with findings that name file and line.
 */

import { declaredFiles, readManifest } from '../manifest/domain.js';

export interface ChangedFile {
  path: string;
  status: 'added' | 'modified' | 'removed' | 'renamed';
  /** The unified diff, or null when the code host could not show it (too large, binary). */
  patch: string | null;
  binary: boolean;
}

export interface Finding {
  code: string;
  file?: string;
  line?: number;
  /** The kind of secret, or the destructive operation; never a value. */
  what?: string;
}

export type GuardName = 'secrets' | 'migrations' | 'preview' | 'demo' | 'dependencies' | 'ci';

export interface GuardResult {
  guard: GuardName;
  passed: boolean;
  findings: Finding[];
}

/** The lines a change adds, with their line numbers in the new file. */
export function addedLines(patch: string): { line: number; text: string }[] {
  const out: { line: number; text: string }[] = [];
  let line = 0;
  for (const raw of patch.split('\n')) {
    const hunk = raw.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
    if (hunk) {
      line = Number(hunk[1]);
      continue;
    }
    if (raw.startsWith('+++')) continue;
    if (raw.startsWith('+')) out.push({ line: line++, text: raw.slice(1) });
    else if (!raw.startsWith('-')) line++;
  }
  return out;
}

// The shapes of keys; the value itself is never kept (from the first Pono's guard).
const SECRET_PATTERNS: [string, RegExp][] = [
  ['code_host_token', /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/],
  ['code_host_token', /\bgithub_pat_[A-Za-z0-9_]{20,}\b/],
  ['chat_bot_token', /\b\d{6,}:[A-Za-z0-9_-]{30,}/],
  ['cloud_access_key', /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/],
  ['payment_key', /\b(?:sk|rk)_live_[0-9A-Za-z]{16,}\b/],
  ['chat_workspace_token', /\bxox[abprs]-[0-9A-Za-z-]{10,}\b/],
  ['ai_api_key', /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{24,}\b/],
  ['hosting_token', /\bnfp_[A-Za-z0-9]{20,}\b/],
  ['server_key', /\bsk_live_[A-Za-z0-9]{20,}\b/],
  ['private_key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  // From Gitleaks' rules (MIT), the common keys with a recognisable shape (051).
  ['private_key', /-----BEGIN PGP PRIVATE KEY BLOCK-----/],
  ['cloud_api_key', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['code_host_token', /\bglpat-[A-Za-z0-9_-]{20,}\b/],
  ['email_api_key', /\bSG\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}\b/],
  // A real key mixes capitals and digits: a snake_case name (re_validate_user…) never matches.
  [
    'email_api_key',
    /\bre_[A-Za-z0-9]{8}_(?=[A-Za-z0-9]*\d)(?=[A-Za-z0-9]*[A-Z])[A-Za-z0-9]{20,}\b/,
  ],
  ['email_api_key', /\bkey-[0-9a-f]{32}\b/],
  ['sms_api_key', /\bSK[0-9a-f]{32}\b/],
  ['package_registry_token', /\bnpm_[A-Za-z0-9]{36}\b/],
  ['ai_api_key', /\bhf_[A-Za-z0-9]{34}\b/],
  ['commerce_token', /\bshp(?:at|ss|ca|pa)_[a-fA-F0-9]{32}\b/],
  ['payment_key', /\bsq0(?:atp|csp)-[0-9A-Za-z_-]{22,43}\b/],
  ['payment_key', /\bFLWSECK-[0-9a-f]{32}-X\b/],
  ['chat_webhook', /https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9_/]{20,}/],
  [
    'chat_webhook',
    /https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[A-Za-z0-9_-]{20,}/,
  ],
  [
    'database_url_password',
    /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\/[^\s:/@]+:[^\s@/]{3,}@/,
  ],
];
const ASSIGNED =
  /[\w.-]*(?:password|passwd|secret|token|api[_-]?key|private[_-]?key)["']?\s*[:=]\s*["']([^"'\s]{8,})["']/i;
const PLACEHOLDER =
  /^(?:x+|\*+|\.+|changeme|change-me|placeholder|example.*|your[-_].*|<.*>|\$\{.*\}|process\.env.*|env\(.*\)|todo|none|null|undefined|test.*|dummy.*|fake.*)$/i;
const BINARY =
  /\.(png|jpe?g|gif|webp|ico|bmp|avif|pdf|zip|gz|tgz|woff2?|ttf|otf|eot|mp[34]|webm|mov|wasm|jar)$/i;

function isEnvFile(path: string): boolean {
  const name = path.split('/').pop() ?? '';
  return (
    (name === '.env' || name.startsWith('.env.')) && !/\.(example|sample|template|dist)$/.test(name)
  );
}

/** No key enters production (always blocking, in every mode). */
export function secretsGuard(files: ChangedFile[]): GuardResult {
  const findings: Finding[] = [];
  for (const file of files) {
    if (file.status === 'removed') continue;
    if (isEnvFile(file.path)) {
      findings.push({ code: 'secrets.env_file', file: file.path });
      continue;
    }
    if (file.binary || BINARY.test(file.path)) continue;
    if (file.patch === null) {
      findings.push({ code: 'secrets.unreadable', file: file.path });
      continue;
    }
    for (const { line, text } of addedLines(file.patch)) {
      const kind = SECRET_PATTERNS.find(([, pattern]) => pattern.test(text))?.[0];
      if (kind) {
        findings.push({ code: 'secrets.found', file: file.path, line, what: kind });
        continue;
      }
      const assigned = text.match(ASSIGNED);
      if (assigned && !PLACEHOLDER.test(assigned[1]!))
        findings.push({ code: 'secrets.found', file: file.path, line, what: 'assigned_secret' });
    }
  }
  return { guard: 'secrets', passed: findings.length === 0, findings };
}

const DESTRUCTIVE: [string, RegExp][] = [
  ['drop_table', /\bDROP\s+TABLE\b/i],
  ['drop_column', /\bDROP\s+COLUMN\b/i],
  ['alter_drop', /\bALTER\s+TABLE\b[^;]*\bDROP\b(?!\s+(?:DEFAULT|NOT\s+NULL|CONSTRAINT))/i],
  ['truncate', /\bTRUNCATE\b/i],
  ['drop_schema', /\bDROP\s+(?:SCHEMA|DATABASE)\b/i],
  ['alter_type', /\bALTER\s+(?:TABLE\b[^;]*\bALTER\s+)?COLUMN\b[^;]*\bTYPE\b/i],
  ['delete_all', /\bDELETE\s+FROM\s+[\w."]+\s*(?:;|$)/i],
];
const MIGRATION =
  /(^|\/)(migrations?|drizzle|prisma\/migrations|supabase\/migrations)\/.*\.sql$|\.sql$/i;

/**
 * Migrations stay additive (safe-migrations skill). A destruction declared in `pono.yaml`
 * (`declared_destructions`, by file) passes, and only alone in its change.
 */
export function migrationsGuard(files: ChangedFile[], declared: string[]): GuardResult {
  const findings: Finding[] = [];
  const migrations = files.filter((f) => f.status !== 'removed' && MIGRATION.test(f.path));
  for (const file of migrations) {
    if (file.patch === null) {
      findings.push({ code: 'migrations.unreadable', file: file.path });
      continue;
    }
    const added = addedLines(file.patch);
    const sql = added.map((l) => l.text).join('\n');
    for (const [what, pattern] of DESTRUCTIVE) {
      if (!pattern.test(sql)) continue;
      const line = added.find((l) => pattern.test(l.text))?.line;
      if (declared.includes(file.path)) {
        if (files.length > 2)
          findings.push({ code: 'migrations.declared_not_alone', file: file.path, what });
      } else
        findings.push({
          code: 'migrations.destructive',
          file: file.path,
          ...(line ? { line } : {}),
          what,
        });
    }
  }
  return { guard: 'migrations', passed: findings.length === 0, findings };
}

/**
 * 138: a change that touches only Pono's own files (`.pono/`: the plan, the roadmap) changes
 * nothing the site serves. It needs no preview, and it is the plan the person already validated.
 */
export function planOnly(files: readonly Pick<ChangedFile, 'path'>[]): boolean {
  return files.length > 0 && files.every((f) => f.path.startsWith('.pono/'));
}

/** The preview of this exact commit answers (without a preview, the guard blocks). */
export function previewGuard(
  preview: { status: 'succeeded' | 'failed' | 'building' | 'cancelled' } | null,
  files: readonly Pick<ChangedFile, 'path'>[] = [],
): GuardResult {
  if (planOnly(files)) return { guard: 'preview', passed: true, findings: [] };
  if (!preview) return { guard: 'preview', passed: false, findings: [{ code: 'preview.missing' }] };
  if (preview.status !== 'succeeded')
    return { guard: 'preview', passed: false, findings: [{ code: `preview.${preview.status}` }] };
  return { guard: 'preview', passed: true, findings: [] };
}

/**
 * The project's own checks on the code host (105): its CI must be green before Pono merges. Still
 * running waits, like a preview being built; red refuses and names what failed. No CI passes.
 */
export function ciGuard(
  checks: { state: 'passed' | 'pending' | 'failed' | 'none'; failing: string[] } | null,
): GuardResult {
  if (!checks || checks.state === 'passed' || checks.state === 'none')
    return { guard: 'ci', passed: true, findings: [] };
  if (checks.state === 'pending')
    return { guard: 'ci', passed: false, findings: [{ code: 'ci.pending' }] };
  return {
    guard: 'ci',
    passed: false,
    findings: (checks.failing.length ? checks.failing : ['?'])
      .slice(0, 5)
      .map((what) => ({ code: 'ci.failed', what })),
  };
}

/**
 * Whether an evaluation was refused only because the preview was not built yet (D-039): the
 * hosting builds it a minute after the push, so that head is evaluated again, not refused for good.
 */
export function waitedForPreview(evaluation: { verdict: string; guards: GuardResult[] }): boolean {
  const failed = evaluation.guards.filter((g) => !g.passed);
  return (
    evaluation.verdict === 'refused' &&
    failed.length > 0 &&
    failed.every(
      (g) =>
        (g.guard === 'preview' &&
          g.findings.every((f) => f.code === 'preview.missing' || f.code === 'preview.building')) ||
        // 105: the project's CI still running waits the same way.
        (g.guard === 'ci' && g.findings.every((f) => f.code === 'ci.pending')),
    )
  );
}

/**
 * The destructions declared in `pono.yaml` (`release.declared_destructions`). A file that does not
 * read as a manifest declares nothing: the guard then refuses every destruction.
 */
export function declaredDestructions(manifest: string | null): string[] {
  if (!manifest) return [];
  const reading = readManifest(manifest);
  return reading.ok ? declaredFiles(reading.manifest) : [];
}

export type ReleaseMode = 'ask' | 'auto' | 'bypass';
export type Verdict = 'passed' | 'warned' | 'refused';

/**
 * The verdict, by mode (D-006): a secret refuses in every mode; in `bypass` the other guards only
 * warn; otherwise any failed guard refuses.
 */
/**
 * The template's demonstration still on the page (035): its name, its invented figures. A site
 * that goes live with them says something untrue about the person's client. Reads the files the
 * template declares, at the proposal's head; a marker found names its file, never more.
 */
export function demoGuard(
  files: { path: string; content: string | null }[],
  markers: string[],
): GuardResult {
  const findings: Finding[] = [];
  for (const f of files) {
    if (!f.content) continue;
    const lines = f.content.split('\n');
    for (const marker of markers) {
      const at = lines.findIndex((l) => l.includes(marker));
      if (at >= 0)
        findings.push({ code: 'demo.content', file: f.path, line: at + 1, what: marker });
    }
  }
  return { guard: 'demo', passed: findings.length === 0, findings };
}

/** The demonstration a launched project declares in its manifest (035), or null. */
export function declaredDemo(
  manifest: string | null,
): { files: string[]; markers: string[] } | null {
  if (!manifest) return null;
  const read = readManifest(manifest);
  return read.ok ? (read.manifest.release?.demo ?? null) : null;
}

export function verdict(
  results: GuardResult[],
  mode: ReleaseMode,
  options: { criticalEverywhere?: boolean } = {},
): Verdict {
  const failed = results.filter((r) => !r.passed);
  if (failed.length === 0) return 'passed';
  if (failed.some((r) => r.guard === 'secrets')) return 'refused';
  // A package known to be malicious refuses in every mode, like a secret (051).
  if (failed.some((r) => r.findings.some((f) => f.code === 'dependencies.malicious')))
    return 'refused';
  if (failed.some((r) => r.guard !== 'dependencies'))
    return mode === 'bypass' ? 'warned' : 'refused';
  // Only a critical flaw in a dependency (051): it refuses where nobody looks (Auto), and warns
  // where the person decides (Ask, and the time-boxed bypass).
  return mode === 'auto' || options.criticalEverywhere ? 'refused' : 'warned';
}

/** What happens to a change that is not refused: wait for a person, or ship. */
export function nextStep(v: Verdict, mode: ReleaseMode): 'refused' | 'waiting' | 'ship' {
  if (v === 'refused') return 'refused';
  if (mode === 'ask') return 'waiting';
  if (mode === 'auto') return v === 'passed' ? 'ship' : 'waiting';
  return 'ship';
}

// --- Dependencies (051): known flaws in what the project installs ------------------------------

export interface LockedPackage {
  name: string;
  version: string;
  /** Installed only for development (a build tool, a test runner): it never ships with the site. */
  dev?: boolean;
}

export interface Advisory extends LockedPackage {
  id: string;
  severity: 'critical' | 'high' | 'moderate' | 'low' | 'unknown';
  /** A package known to be malicious (a « MAL- » record): it refuses in every mode, like a secret. */
  malicious?: boolean;
}

/** A database of known flaws, behind a port (D-003): it answers the flaws of the packages given. */
export interface VulnerabilityDatabase {
  readonly id: string;
  check(packages: LockedPackage[]): Promise<Advisory[]>;
}

/** The lockfiles read, in this order, at the proposal's head. */
export const LOCKFILES = ['pnpm-lock.yaml', 'package-lock.json', 'yarn.lock'] as const;

/**
 * What production installs from a pnpm lockfile (v6 to v9): every package reachable from the
 * importers' dependencies and optional dependencies, never from their dev dependencies only. As
 * `name@version` keys; null when the file does not read (then nothing is taken for development).
 */
export function pnpmProductionKeys(content: string): Set<string> | null {
  type Deps = Record<string, string | { version?: string }>;
  type Node = { dependencies?: Deps; optionalDependencies?: Deps } | null;
  let lock: {
    importers?: Record<string, Node>;
    packages?: Record<string, Node>;
    snapshots?: Record<string, Node>;
    dependencies?: Deps;
    optionalDependencies?: Deps;
  } | null;
  try {
    lock = parseYaml(content) as typeof lock;
  } catch {
    return null;
  }
  if (!lock || typeof lock !== 'object') return null;
  // No root to start from: nothing can be told apart, nothing is taken for development.
  if (
    !lock.importers &&
    !lock.dependencies &&
    !lock.optionalDependencies &&
    !('devDependencies' in lock)
  )
    return null;
  const graph = lock.snapshots ?? lock.packages ?? {};
  // `/name@1.0.0(peer@2)` → `name@1.0.0`
  const bare = (key: string) => key.replace(/^\//, '').replace(/\(.*$/, '');
  const child = (name: string, spec: string | { version?: string }): string | null => {
    const v = typeof spec === 'string' ? spec : (spec?.version ?? '');
    if (!v || v.startsWith('link:') || v.startsWith('file:')) return null;
    const key = v.startsWith('npm:') ? v.slice(4) : `${name}@${v}`;
    return key in graph ? key : `/${key}` in graph ? `/${key}` : key;
  };
  const prod = new Set<string>();
  const queue: string[] = [];
  const visit = (deps: Deps | undefined) => {
    for (const [name, spec] of Object.entries(deps ?? {})) {
      const key = child(name, spec);
      if (key && !prod.has(bare(key))) {
        prod.add(bare(key));
        queue.push(key);
      }
    }
  };
  const importers: Record<string, Node> = lock.importers ?? { '.': lock };
  for (const imp of Object.values(importers)) {
    visit(imp?.dependencies);
    visit(imp?.optionalDependencies);
  }
  while (queue.length) {
    const node = graph[queue.pop()!];
    visit(node?.dependencies);
    visit(node?.optionalDependencies);
  }
  return prod;
}

/** The exact packages a lockfile installs (npm v1 to v3, pnpm v6 to v9, yarn v1), without duplicates. */
export function lockedPackages(path: string, content: string): LockedPackage[] {
  const seen = new Map<string, LockedPackage>();
  const add = (name: string, version: string, dev = false) => {
    if (!name || !/^\d/.test(version)) return;
    // Development only when every place that lists it says so.
    const key = `${name}@${version}`;
    const prev = seen.get(key);
    const both = dev && (!prev || prev.dev === true);
    seen.set(key, { name, version, ...(both ? { dev: true } : {}) });
  };
  if (path.endsWith('package-lock.json')) {
    try {
      const lock = JSON.parse(content) as {
        packages?: Record<string, { version?: string; link?: boolean; dev?: boolean }>;
        dependencies?: Record<string, { version?: string; dependencies?: unknown }>;
      };
      for (const [key, value] of Object.entries(lock.packages ?? {})) {
        if (!key || value.link || !value.version) continue;
        add(
          key.slice(key.lastIndexOf('node_modules/') + 'node_modules/'.length),
          value.version,
          value.dev === true,
        );
      }
      type V1 = Record<string, { version?: string; dev?: boolean; dependencies?: unknown }>;
      const walk = (deps: V1 = {}) => {
        for (const [name, value] of Object.entries(deps)) {
          if (value.version) add(name, value.version, value.dev === true);
          walk(value.dependencies as typeof deps);
        }
      };
      walk(lock.dependencies);
    } catch {
      return [];
    }
  } else if (path.endsWith('pnpm-lock.yaml')) {
    const block = /^(?:packages|snapshots):\s*$/m.exec(content);
    if (!block) return [];
    for (const m of content
      .slice(block.index)
      .matchAll(/^ {2}'?\/?((?:@[^@/\s']+\/)?[^@/\s'(]+)@([^(:'\s]+)/gm))
      add(m[1]!, m[2]!);
    const prod = pnpmProductionKeys(content);
    if (prod) for (const p of seen.values()) if (!prod.has(`${p.name}@${p.version}`)) p.dev = true;
  } else if (path.endsWith('yarn.lock')) {
    for (const m of content.matchAll(
      /^"?((?:@[^@\s"/]+\/)?[^@\s",]+)@[^\n]*:\n\s+version:? "?([^"\n]+)"?/gm,
    ))
      add(m[1]!, m[2]!.trim());
  }
  return [...seen.values()];
}

/**
 * Known flaws in the packages the proposal installs (051). A critical flaw in what production
 * installs fails the guard (it refuses in Auto, warns elsewhere, see `verdict`); in a development
 * tool only, it is shown without failing (061, D-071): it never ships with the site. A malicious
 * package fails everywhere, development included: it runs during the build, near the keys. A high
 * flaw is shown without failing. When the database cannot be reached, the guard passes and says it
 * did not check: an outage never blocks.
 */
export function dependenciesGuard(
  lockfile: string | null,
  advisories: Advisory[] | null,
  packages: LockedPackage[] = [],
): GuardResult {
  if (!lockfile) return { guard: 'dependencies', passed: true, findings: [] };
  if (!advisories)
    return {
      guard: 'dependencies',
      passed: true,
      findings: [{ code: 'dependencies.unchecked', file: lockfile }],
    };
  const devOnly = new Set(packages.filter((p) => p.dev).map((p) => `${p.name}@${p.version}`));
  const isDev = (a: Advisory) => a.dev === true || devOnly.has(`${a.name}@${a.version}`);
  const malicious = advisories.filter((a) => a.malicious);
  const flaws = advisories.filter((a) => !a.malicious);
  const critical = flaws.filter((a) => a.severity === 'critical' && !isDev(a));
  const criticalDev = flaws.filter((a) => a.severity === 'critical' && isDev(a));
  const high = flaws.filter((a) => a.severity === 'high');
  const line = (a: Advisory) =>
    `${a.name}@${a.version} (${a.id})${isDev(a) ? ' · development only' : ''}`;
  return {
    guard: 'dependencies',
    passed: critical.length === 0 && malicious.length === 0,
    findings: [
      ...malicious
        .slice(0, 10)
        .map((a) => ({ code: 'dependencies.malicious', file: lockfile, what: line(a) })),
      ...critical
        .slice(0, 10)
        .map((a) => ({ code: 'dependencies.critical', file: lockfile, what: line(a) })),
      ...criticalDev
        .slice(0, 10)
        .map((a) => ({ code: 'dependencies.critical_dev', file: lockfile, what: line(a) })),
      ...high
        .slice(0, 10)
        .map((a) => ({ code: 'dependencies.high', file: lockfile, what: line(a) })),
    ],
  };
}
