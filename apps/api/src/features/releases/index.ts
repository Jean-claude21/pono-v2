import { policyOf } from '../policy/index.js';
import { Hono } from 'hono';
import { z } from 'zod';
import type { Actor, AppEnv } from '../../platform/context.js';
import { withOrganization, type Client, type Pool } from '../../platform/db.js';
import { AppError } from '../../platform/errors.js';
import { activeCredentials } from '../connections/index.js';
import { record } from '../journal/index.js';
import { loopSettings } from '../loops/index.js';
import { ciBranchFingerprint, raiseSignal, resolveSignal } from '../signals/index.js';
import { windowGate } from '../windows/index.js';
import { shipTasks } from '../tasks/index.js';
import { refreshProject, type ProjectsDeps } from '../projects/application.js';
import { reportError } from '../../platform/monitor.js';
import type { CodeHost, Hosting } from '../projects/ports.js';
import type { Manifest } from '../manifest/domain.js';
import {
  declaredDemo,
  declaredDestructions,
  demoGuard,
  dependenciesGuard,
  LOCKFILES,
  lockedPackages,
  migrationsGuard,
  nextStep,
  planOnly,
  previewGuard,
  ciGuard,
  secretsGuard,
  verdict,
  waitedForPreview,
  type GuardResult,
  type ReleaseMode,
} from './guards.js';

export * from './guards.js';

interface ProjectRow {
  id: string;
  name: string;
  repository: string;
  default_branch: string;
  hosting_provider: string | null;
  hosting_ref: string | null;
  release_mode: ReleaseMode;
  release_mode_until: Date | null;
  /** 105: where Pono's proposals from dev go first (staging); production when null. */
  release_branch: string | null;
  /** 115: its `pono.yaml`, for the rules the repository adds (tighten only). */
  manifest?: Manifest | null;
}

/** 138: the proposal's title is the person's summary, its first sentence, or « Release dev ». */
export function proposalTitle(summary?: string | null): string {
  const first =
    summary
      ?.trim()
      .split(/(?<=[.!?])\s|\n/)[0]
      ?.trim() ?? '';
  if (!first) return 'Release dev';
  return first.length > 100 ? `${first.slice(0, 99).trimEnd()}…` : first;
}

/** The branch dev is proposed into (105): staging when the project has one, else production. */
const firstStep = (p: ProjectRow): string =>
  p.release_branch && p.release_branch !== p.default_branch ? p.release_branch : p.default_branch;

export interface ReleaseView {
  id: string;
  number: number;
  title: string;
  headSha: string;
  branch: string;
  url: string | null;
  mode: string;
  verdict: string;
  guards: GuardResult[];
  status: string;
  createdAt: string;
  decidedAt: string | null;
  /** Whether production serves it once merged: checking, live, not_live (034). */
  live: string | null;
  /** What it changes, in the person's words (036). */
  summary: string | null;
  /** Why the person refused it, for the agent to fix (094). */
  declineNote: string | null;
  /** The plan tasks it finishes (138): accepted and closed once it reaches production. */
  tasks: number[];
}

interface ReleaseRow {
  id: string;
  /** 105: the branch it goes into; production when null (before 105). */
  base: string | null;
  project_id: string;
  number: number;
  title: string;
  head_sha: string;
  branch: string;
  url: string | null;
  mode: string;
  verdict: string;
  guards: GuardResult[];
  status: string;
  created_at: Date;
  decided_at: Date | null;
  live: string | null;
  summary: string | null;
  decline_note: string | null;
  tasks: number[] | null;
}

function view(r: ReleaseRow): ReleaseView {
  return {
    id: r.id,
    number: r.number,
    title: r.title,
    headSha: r.head_sha,
    branch: r.branch,
    url: r.url,
    mode: r.mode,
    verdict: r.verdict,
    guards: r.guards,
    status: r.status,
    createdAt: r.created_at.toISOString(),
    decidedAt: r.decided_at?.toISOString() ?? null,
    live: r.live ?? null,
    summary: r.summary ?? null,
    declineNote: r.decline_note ?? null,
    tasks: r.tasks ?? [],
  };
}

/** The mode in force: a `bypass` past its end is `ask` again (D-006). */
export function modeInForce(
  row: Pick<ProjectRow, 'release_mode' | 'release_mode_until'>,
  now: Date,
): ReleaseMode {
  if (row.release_mode === 'bypass' && (!row.release_mode_until || row.release_mode_until <= now))
    return 'ask';
  return row.release_mode;
}

const LOOSENESS: Record<ReleaseMode, number> = { ask: 0, auto: 1, bypass: 2 };

/**
 * 115: the repository may tighten the mode, never loosen it. `rules.release` in `pono.yaml` caps
 * what Pono's setting allows; Pono's setting stays the ceiling.
 */
export function cappedByRepository(
  mode: ReleaseMode,
  manifest: Manifest | null | undefined,
): ReleaseMode {
  const cap = manifest?.rules?.release;
  return cap && LOOSENESS[cap] < LOOSENESS[mode] ? cap : mode;
}

/** A person, in the console: agents never validate, never change the mode, never roll back (principle 5). */
function personOnly(actor: Actor): void {
  if (actor.channel !== 'console')
    throw new AppError('release.person_only', 403, 'Only a person, in the console, decides this.');
}

/** Whether the person lets a connected chat validate or decline a release (087, D-093). */
export async function chatReleaseOn(pool: Pool, organizationId: string): Promise<boolean> {
  return withOrganization(
    pool,
    organizationId,
    async (client) =>
      (await client.query<{ chat_release: boolean }>('SELECT chat_release FROM org_settings'))
        .rows[0]?.chat_release ?? true,
  );
}

/** The console decides a release; a chat too, once the person has opened it (087). */
async function releaseDecider(deps: ProjectsDeps, actor: Actor): Promise<void> {
  if (actor.channel === 'console') return;
  if (actor.channel === 'mcp' && (await chatReleaseOn(deps.pool, actor.organizationId))) return;
  if (actor.channel === 'mcp')
    throw new AppError(
      'release.chat_closed',
      403,
      'Releasing from a chat is off: the person opens it in the console (Settings → Permissions).',
    );
  personOnly(actor);
}

async function project(client: Client, id: string): Promise<ProjectRow> {
  if (!z.uuid().safeParse(id).success)
    throw new AppError('project.not_found', 404, 'No such project.');
  const { rows } = await client.query<ProjectRow>(
    'SELECT id, name, repository, default_branch, hosting_provider, hosting_ref, release_mode, release_mode_until, release_branch, manifest FROM projects WHERE id = $1',
    [id],
  );
  if (!rows[0]) throw new AppError('project.not_found', 404, 'No such project.');
  return rows[0];
}

async function tools(
  deps: ProjectsDeps,
  actor: Actor,
  p: ProjectRow,
): Promise<{ host: CodeHost; code: string; hosting: Hosting | null; hostingCred: string | null }> {
  const creds = await withOrganization(deps.pool, actor.organizationId, (client) =>
    activeCredentials(client, deps.sealer),
  );
  const host = deps.adapters.codeHosts.find((h) => creds.some((c) => c.provider === h.id));
  const code = creds.find((c) => c.provider === host?.id)?.credential;
  if (!host || !code)
    throw new AppError('connection.code_host_missing', 409, 'Connect your code host first.');
  const hosting = deps.adapters.hostings.find((h) => h.id === p.hosting_provider) ?? null;
  const hostingCred = creds.find((c) => c.provider === hosting?.id)?.credential ?? null;
  return { host, code, hosting, hostingCred };
}

/** 140: a file Pono wrote on its own branch and put in production (the plan): it carries files. */
export const ponoFile = (message: string): boolean => /^chore: \S+ by Pono$/u.test(message);

/**
 * Whether a production commit is a release Pono merged: GitHub's merge commit (« Merge pull
 * request #12 »), an older squash (« Release dev (#12) »), or Pono's own realignment.
 */
export function isPonoRelease(message: string, merged: Set<number>): boolean {
  if (/^chore: bring \S+ back into \S+'s history \(Pono/u.test(message)) return true;
  if (ponoFile(message)) return true;
  const n =
    /^Merge pull request #(\d+)\b/u.exec(message)?.[1] ?? /\(#(\d+)\)\s*$/u.exec(message)?.[1];
  return n !== undefined && merged.has(Number(n));
}

/**
 * Opens the proposal `dev` → the production branch, or finds the one open (D-039): an agent in a
 * chat pushes to `dev` through Pono and has no other way to propose it. Null when `dev` holds
 * nothing production lacks. Pono only proposes; what ships stays the release rule's.
 */
export async function proposeFromDev(
  deps: ProjectsDeps,
  actor: Actor,
  projectId: string,
  /** 138: what it changes, in the person's words: it names the proposal on the code host. */
  summary?: string,
): Promise<{ number: number; url: string } | null> {
  const p = await withOrganization(deps.pool, actor.organizationId, (client) =>
    project(client, projectId),
  );
  const { host, code } = await tools(deps, actor, p);
  const into = firstStep(p);
  if (!host.openProposal || into === 'dev') return null;
  if (host.compareBranches) {
    let diff = await host.compareBranches(code, p.repository, into, 'dev');
    if (diff.behindBy > 0) {
      // Production holds commits dev lacks. When every one of them is a release Pono merged (an
      // earlier squash, a merge commit), dev is brought back into production's history without
      // touching a file. Anything else came from elsewhere: a person decides.
      const merged = await withOrganization(deps.pool, actor.organizationId, (client) =>
        client
          .query<{
            number: number;
          }>("SELECT DISTINCT number FROM releases WHERE project_id = $1 AND status = 'merged'", [
            p.id,
          ])
          .then((r) => new Set(r.rows.map((x) => x.number))),
      );
      const foreign = diff.baseOnly.filter((c) => !isPonoRelease(c.message, merged));
      if (foreign.length > 0 || diff.baseOnly.length < diff.behindBy || !host.realignBranch)
        throw new AppError(
          'release.diverged',
          409,
          'Production holds changes that dev does not have (made outside Pono). Bring them into dev first: pull_changes, then push_changes.',
          {
            commits: foreign
              .slice(0, 5)
              .map((c) => ({ sha: c.sha.slice(0, 7), message: c.message })),
          },
        );
      // 140 (T4): a file Pono wrote on its own branch (the plan) is not in dev: merge it for real,
      // or the next release from dev would undo it. Releases from dev only need the history.
      const carriesFiles = diff.baseOnly.some((c) => ponoFile(c.message));
      const head =
        carriesFiles && host.mergeBranch
          ? ((await host.mergeBranch(code, p.repository, 'dev', into)) ?? '')
          : await host.realignBranch(code, p.repository, 'dev', into);
      await withOrganization(deps.pool, actor.organizationId, (client) =>
        record(client, {
          organizationId: actor.organizationId,
          projectId: p.id,
          action: 'dev.realigned',
          actorPerson: actor.personId,
          channel: actor.channel,
          detail: { head: head.slice(0, 7), releases: diff.baseOnly.length },
        }),
      );
      diff = await host.compareBranches(code, p.repository, into, 'dev');
    }
    // Nothing production lacks, or the same files under another history: nothing to release.
    if (diff.aheadBy === 0 || diff.filesChanged === 0) return null;
  }
  const opened = await host.openProposal(code, p.repository, {
    base: into,
    branch: 'dev',
    title: proposalTitle(summary),
    body: "Proposed by Pono from the dev branch. What ships follows the project's release rule.",
  });
  if (opened)
    await withOrganization(deps.pool, actor.organizationId, (client) =>
      record(client, {
        organizationId: actor.organizationId,
        projectId: p.id,
        action: 'release.proposed',
        actorPerson: actor.personId,
        channel: actor.channel,
        detail: { number: opened.number },
      }),
    );
  return opened;
}

/**
 * Reads the open proposals, evaluates every new head, publishes `pono/release`, and ships what the
 * mode lets ship (D-006). A proposal already evaluated at the same head is not evaluated twice.
 */
export async function evaluateReleases(
  deps: ProjectsDeps,
  actor: Actor,
  projectId: string,
  options: {
    waitForPreviewMs?: number;
    summary?: { number: number; text: string } | null;
    /** 138: the plan tasks this proposal finishes, in the person's plan numbers. */
    tasks?: { number: number; list: number[] } | null;
  } = {},
): Promise<ReleaseView[]> {
  const p = await withOrganization(deps.pool, actor.organizationId, (client) =>
    project(client, projectId),
  );
  // The policy (055): a closed « Sans validation » falls back to asking; a critical flaw may refuse
  // in every mode.
  const policy = await withOrganization(deps.pool, actor.organizationId, policyOf);
  const inForce = modeInForce(p, deps.now());
  const mode = cappedByRepository(
    inForce === 'bypass' && policy.bypass_allowed.value === false ? 'ask' : inForce,
    p.manifest,
  );
  const { host, code, hosting, hostingCred } = await tools(deps, actor, p);
  // 105: the proposals into staging (when the project has one) and into production.
  const proposals = (
    await Promise.all(
      [...new Set([firstStep(p), p.default_branch])].map((base) =>
        host
          .listProposals(code, p.repository, base)
          .then((list) => list.map((x) => ({ ...x, base }))),
      ),
    )
  ).flat();
  const readDeployments = () =>
    hosting && hostingCred && p.hosting_ref
      ? hosting.deployments(hostingCred, p.hosting_ref).catch(() => [])
      : Promise.resolve([]);
  let deployments = await readDeployments();
  // Asked by a person or an agent right after a push: the preview of that commit is usually a
  // minute away. Wait for it a little (reading the hosting, never the database) rather than refuse.
  const deadline = Date.now() + (options.waitForPreviewMs ?? 0);
  const previewOf = (sha: string) =>
    deployments.find((d) => d.environment === 'preview' && d.commitSha === sha) ?? null;
  while (
    Date.now() < deadline &&
    proposals.some((x) => {
      const d = previewOf(x.headSha);
      return !d || d.status === 'building';
    })
  ) {
    await new Promise((r) => setTimeout(r, 5000));
    deployments = await readDeployments();
  }

  for (const proposal of proposals) {
    const known = await withOrganization(deps.pool, actor.organizationId, (client) =>
      client.query<{ verdict: string; guards: GuardResult[] }>(
        'SELECT verdict, guards FROM releases WHERE project_id = $1 AND number = $2 AND head_sha = $3 ORDER BY created_at DESC LIMIT 1',
        [p.id, proposal.number, proposal.headSha],
      ),
    );
    // A head refused only because its preview was not built yet is read again (D-039).
    if (known.rows[0] && !waitedForPreview(known.rows[0])) continue;
    const files = await host.proposalFiles(code, p.repository, proposal.number);
    const manifest = await host
      .fileAt(code, p.repository, 'pono.yaml', proposal.headSha)
      .catch(() => null);
    const preview = previewOf(proposal.headSha);
    // A launched project declares its template's demonstration: it must be gone before going live.
    const demo = declaredDemo(manifest);
    const demoFiles = demo
      ? await Promise.all(
          demo.files.map(async (path) => ({
            path,
            content: await host
              .fileAt(code, p.repository, path, proposal.headSha)
              .catch(() => null),
          })),
        )
      : [];
    // Known flaws in what the proposal installs (051): the first lockfile found at its head.
    const vulnerabilities = deps.adapters.vulnerabilities;
    let lock: { path: string; content: string } | null = null;
    if (vulnerabilities)
      for (const path of LOCKFILES) {
        const content = await host
          .fileAt(code, p.repository, path, proposal.headSha)
          .catch(() => null);
        if (content) {
          lock = { path, content };
          break;
        }
      }
    const packages = lock ? lockedPackages(lock.path, lock.content) : [];
    const advisories =
      lock && vulnerabilities ? await vulnerabilities.check(packages).catch(() => null) : null;
    const guards = [
      secretsGuard(files),
      migrationsGuard(files, declaredDestructions(manifest)),
      previewGuard(preview, files),
      ...(host.checksOf
        ? [ciGuard(await host.checksOf(code, p.repository, proposal.headSha).catch(() => null))]
        : []),
      ...(demo ? [demoGuard(demoFiles, demo.markers)] : []),
      ...(vulnerabilities && lock ? [dependenciesGuard(lock.path, advisories, packages)] : []),
    ];
    const v = verdict(guards, mode, {
      criticalEverywhere: policy.critical_flaws.value === 'all_modes',
    });
    // 138: the plan the person validated in their chat goes in once its guards pass, in any mode.
    const step = v !== 'refused' && planOnly(files) ? 'ship' : nextStep(v, mode);
    const status = step === 'refused' ? 'refused' : 'waiting';
    const releaseId = await withOrganization(deps.pool, actor.organizationId, async (client) => {
      await client.query(
        "UPDATE releases SET status = 'superseded' WHERE project_id = $1 AND number = $2 AND status = 'waiting'",
        [p.id, proposal.number],
      );
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO releases (organization_id, project_id, number, title, head_sha, branch, url, mode, verdict, guards, status, summary, base, tasks)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11,
           COALESCE($12, (SELECT summary FROM releases WHERE project_id = $2 AND number = $3 AND summary IS NOT NULL ORDER BY created_at DESC LIMIT 1)), $13,
           COALESCE($14::int[], (SELECT tasks FROM releases WHERE project_id = $2 AND number = $3 AND tasks IS NOT NULL ORDER BY created_at DESC LIMIT 1)))
         ON CONFLICT (project_id, number, head_sha) DO UPDATE
           SET mode = EXCLUDED.mode, verdict = EXCLUDED.verdict, guards = EXCLUDED.guards,
               status = EXCLUDED.status, created_at = now(),
               summary = COALESCE(EXCLUDED.summary, releases.summary),
               tasks = COALESCE(EXCLUDED.tasks, releases.tasks)
         RETURNING id`,
        [
          actor.organizationId,
          p.id,
          proposal.number,
          proposal.title,
          proposal.headSha,
          proposal.branch,
          proposal.url,
          mode,
          v,
          JSON.stringify(guards),
          status,
          options.summary?.number === proposal.number ? options.summary.text.slice(0, 500) : null,
          proposal.base,
          options.tasks?.number === proposal.number && options.tasks.list.length
            ? [...new Set(options.tasks.list)].slice(0, 30)
            : null,
        ],
      );
      await record(client, {
        organizationId: actor.organizationId,
        projectId: p.id,
        action: v === 'refused' ? 'release.refused' : 'release.evaluated',
        actorPerson: actor.personId,
        channel: actor.channel,
        detail: {
          number: proposal.number,
          verdict: v,
          mode,
          failed: guards.filter((g) => !g.passed).map((g) => g.guard),
        },
      });
      // 138: a red CI on what dev proposes is the « CI broken » loop's signal too, webhook or not:
      // the loop makes it a task at its level, instead of a refusal nobody reads.
      const red = guards.find((g) => g.guard === 'ci' && !g.passed);
      if (red?.findings.some((f) => f.code === 'ci.failed'))
        await raiseSignal(client, {
          organizationId: actor.organizationId,
          projectId: p.id,
          source: 'pono',
          kind: 'ci_failed',
          fingerprint: ciBranchFingerprint(p.id, proposal.branch),
          title: `${p.name}: the CI fails on ${proposal.branch}`,
          level: 'bad',
          detail: {
            project: p.name,
            // 140 (T3): what the console and the task say, in the person's language.
            said: {
              fr: `La CI échoue sur ${proposal.branch}`,
              en: `The CI fails on ${proposal.branch}`,
            },
            release: proposal.number,
            branch: proposal.branch,
            commit: proposal.headSha.slice(0, 7),
            link: proposal.url,
            failing: red.findings.map((f) => f.what ?? '').filter(Boolean),
          },
        });
      else if (guards.some((g) => g.guard === 'ci' && g.passed))
        await resolveSignal(client, ciBranchFingerprint(p.id, proposal.branch));
      return rows[0]!.id;
    });
    // Refused only because the preview is still building: pending on the code host, read again.
    const onlyPreview = v === 'refused' && waitedForPreview({ verdict: v, guards });
    const description = onlyPreview
      ? 'Waiting for the preview to build'
      : v === 'refused'
        ? `Refused: ${guards
            .filter((g) => !g.passed)
            .map((g) => g.guard)
            .join(', ')}`
        : step === 'waiting'
          ? 'Waiting for a person'
          : 'Guards passed';
    await host.setReleaseStatus(
      code,
      p.repository,
      proposal.headSha,
      onlyPreview
        ? 'pending'
        : v === 'refused'
          ? 'failure'
          : step === 'waiting'
            ? 'pending'
            : 'success',
      description,
    );
    if (step === 'ship')
      await ship(
        deps,
        actor,
        p,
        releaseId,
        host,
        code,
        proposal.number,
        proposal.headSha,
        null,
        proposal.base,
      );
  }
  return listReleases(deps, actor, projectId);
}

async function ship(
  deps: ProjectsDeps,
  actor: Actor,
  p: ProjectRow,
  releaseId: string,
  host: CodeHost,
  code: string,
  number: number,
  sha: string,
  decidedBy: string | null,
  base: string = p.default_branch,
): Promise<void> {
  // 105: a merge into staging is not production: no live check, and staging is proposed onward.
  const production = base === p.default_branch;
  await host.setReleaseStatus(
    code,
    p.repository,
    sha,
    'success',
    decidedBy ? 'Validated by a person' : 'Shipped by the project mode',
  );
  let merged: { sha: string | null };
  try {
    merged = await host.merge(code, p.repository, number, sha);
  } catch (error) {
    await withOrganization(deps.pool, actor.organizationId, (client) =>
      client.query("UPDATE releases SET status = 'failed', decided_at = now() WHERE id = $1", [
        releaseId,
      ]),
    );
    // Say why: a conflict, a head that moved, or the code host's own refusal.
    const state = await host.proposalState?.(code, p.repository, number).catch(() => null);
    if (state === 'dirty')
      throw new AppError(
        'release.conflict',
        409,
        'dev and production changed the same lines. Propose again: Pono brings dev back into production when only its own releases differ; otherwise pull_changes, fix the conflict, push_changes.',
        { number },
      );
    const status = (error as { status?: number | null }).status ?? null;
    throw new AppError(
      'release.merge_failed',
      409,
      `The code host refused the merge${status ? ` (${status})` : ''}: the proposal may have changed since it was evaluated. Propose again to read it anew.`,
      { number, status, ...(state ? { state } : {}) },
    );
  }
  // dev follows production to its merge commit, so the next proposal starts from what is live.
  const followed =
    merged.sha && host.fastForward
      ? await host.fastForward(code, p.repository, 'dev', merged.sha).catch(() => false)
      : false;
  // 140 (T4): dev had its own work (the plan came on Pono's own branch): merge production into it.
  if (merged.sha && !followed && host.mergeBranch)
    await host.mergeBranch(code, p.repository, 'dev', base).catch(() => null);
  await withOrganization(deps.pool, actor.organizationId, async (client) => {
    await client.query(
      "UPDATE releases SET status = 'merged', decided_by = $2, decided_at = now(), merged_sha = $3, live = CASE WHEN $4 THEN 'checking' END WHERE id = $1",
      [releaseId, decidedBy, merged.sha, production],
    );
    await record(client, {
      organizationId: actor.organizationId,
      projectId: p.id,
      action: decidedBy ? 'release.approved' : 'release.auto_merged',
      actorPerson: actor.personId,
      channel: actor.channel,
      detail: { number, sha, base },
    });
  });
  // 138: production received it: the plan tasks it (and the staging releases before it) names are done.
  if (production) {
    const tasks = await withOrganization(deps.pool, actor.organizationId, async (client) => {
      const { rows } = await client.query<{ tasks: number[] | null }>(
        `SELECT tasks FROM releases r WHERE r.project_id = $1 AND r.tasks IS NOT NULL AND (r.id = $2 OR (
           r.status = 'merged' AND r.base IS NOT NULL AND r.base <> $3 AND r.decided_at > COALESCE(
             (SELECT max(x.decided_at) FROM releases x WHERE x.project_id = $1 AND x.status = 'merged'
                AND (x.base IS NULL OR x.base = $3) AND x.id <> $2), '-infinity')))`,
        [p.id, releaseId, p.default_branch],
      );
      return rows.flatMap((r) => r.tasks ?? []);
    });
    if (tasks.length)
      await shipTasks(deps, actor, p.id, tasks, number).catch((error: unknown) =>
        reportError(error, {
          where: 'release:ship-tasks',
          organizationId: actor.organizationId,
          extra: { projectId: p.id, number },
        }),
      );
  }
  // 105: what reached staging is proposed to production at once; the release rule decides there too.
  if (!production && host.openProposal) {
    const onward = await host
      .openProposal(code, p.repository, {
        base: p.default_branch,
        branch: base,
        title: `Release ${base}`,
        body: `Proposed by Pono once ${base} received a release. What ships follows the project's release rule.`,
      })
      .catch(() => null);
    if (onward)
      await withOrganization(deps.pool, actor.organizationId, (client) =>
        record(client, {
          organizationId: actor.organizationId,
          projectId: p.id,
          action: 'release.proposed',
          actorPerson: actor.personId,
          channel: actor.channel,
          detail: { number: onward.number, from: base },
        }),
      );
  }
}

export async function listReleases(
  deps: ProjectsDeps,
  actor: Actor,
  projectId: string,
): Promise<ReleaseView[]> {
  return withOrganization(deps.pool, actor.organizationId, async (client) => {
    await project(client, projectId);
    const { rows } = await client.query<ReleaseRow>(
      'SELECT * FROM releases WHERE project_id = $1 ORDER BY created_at DESC LIMIT 30',
      [projectId],
    );
    return rows.map(view);
  });
}

async function waitingRelease(
  deps: ProjectsDeps,
  actor: Actor,
  releaseId: string,
): Promise<{ release: ReleaseRow; p: ProjectRow }> {
  if (!z.uuid().safeParse(releaseId).success)
    throw new AppError('release.not_found', 404, 'No such release.');
  return withOrganization(deps.pool, actor.organizationId, async (client) => {
    const { rows } = await client.query<ReleaseRow>('SELECT * FROM releases WHERE id = $1', [
      releaseId,
    ]);
    const release = rows[0];
    if (!release) throw new AppError('release.not_found', 404, 'No such release.');
    if (release.status !== 'waiting')
      throw new AppError('release.not_waiting', 409, 'This release is not waiting for a decision.');
    return { release, p: await project(client, release.project_id) };
  });
}

/** A person validates this exact version (US: validation on an exact version). */
export async function approveRelease(
  deps: ProjectsDeps,
  actor: Actor,
  releaseId: string,
): Promise<void> {
  await releaseDecider(deps, actor);
  const { release, p } = await waitingRelease(deps, actor, releaseId);
  const { host, code } = await tools(deps, actor, p);
  const base = release.base ?? p.default_branch;
  const current = (await host.listProposals(code, p.repository, base)).find(
    (x) => x.number === release.number,
  );
  if (!current || current.headSha !== release.head_sha)
    throw new AppError('release.changed', 409, 'The proposal changed since it was evaluated.');
  await ship(
    deps,
    actor,
    p,
    release.id,
    host,
    code,
    release.number,
    release.head_sha,
    actor.personId,
    base,
  );
}

export async function declineRelease(
  deps: ProjectsDeps,
  actor: Actor,
  releaseId: string,
  note?: string | null,
): Promise<void> {
  await releaseDecider(deps, actor);
  const remark = note?.trim().slice(0, 500) || null;
  const { release, p } = await waitingRelease(deps, actor, releaseId);
  const { host, code } = await tools(deps, actor, p);
  // The hosting shows the status line beside the commit: the remark travels with it (094).
  const line = remark ? `Declined: ${remark.replace(/\s+/g, ' ')}` : 'Declined by a person';
  await host.setReleaseStatus(
    code,
    p.repository,
    release.head_sha,
    'failure',
    line.length > 140 ? `${line.slice(0, 139)}…` : line,
  );
  await withOrganization(deps.pool, actor.organizationId, async (client) => {
    await client.query(
      "UPDATE releases SET status = 'declined', decided_by = $2, decided_at = now(), decline_note = $3 WHERE id = $1",
      [release.id, actor.personId, remark],
    );
    await record(client, {
      organizationId: actor.organizationId,
      projectId: p.id,
      action: 'release.declined',
      actorPerson: actor.personId,
      channel: actor.channel,
      detail: remark ? { number: release.number, note: remark } : { number: release.number },
    });
  });
}

/** Changes the project's mode; `bypass` always has an end (D-006). */
/** A chat's verdict on the waiting release of proposal `number` (087). */
export async function decideReleaseByNumber(
  deps: ProjectsDeps,
  actor: Actor,
  projectId: string,
  number: number,
  verdict: 'approve' | 'decline',
  note?: string | null,
): Promise<{ releaseId: string; status: 'merged' | 'declined' }> {
  await releaseDecider(deps, actor);
  if (!z.uuid().safeParse(projectId).success)
    throw new AppError('project.not_found', 404, 'No such project.');
  const id = await withOrganization(
    deps.pool,
    actor.organizationId,
    async (client) =>
      (
        await client.query<{ id: string }>(
          "SELECT id FROM releases WHERE project_id = $1 AND number = $2 AND status = 'waiting' ORDER BY created_at DESC LIMIT 1",
          [projectId, number],
        )
      ).rows[0]?.id,
  );
  if (!id) throw new AppError('release.not_waiting', 409, 'No release waits for this proposal.');
  if (verdict === 'approve') await approveRelease(deps, actor, id);
  else await declineRelease(deps, actor, id, note);
  return { releaseId: id, status: verdict === 'approve' ? 'merged' : 'declined' };
}

export async function setReleaseMode(
  deps: ProjectsDeps,
  actor: Actor,
  projectId: string,
  mode: ReleaseMode,
  hours: number | null,
): Promise<void> {
  personOnly(actor);
  if (mode === 'bypass' && !hours)
    throw new AppError(
      'release.bypass_needs_end',
      400,
      'The mode without validation needs an end.',
    );
  const until = mode === 'bypass' ? new Date(deps.now().getTime() + hours! * 3_600_000) : null;
  await withOrganization(deps.pool, actor.organizationId, async (client) => {
    await project(client, projectId);
    await client.query(
      'UPDATE projects SET release_mode = $2, release_mode_until = $3 WHERE id = $1',
      [projectId, mode, until],
    );
    await record(client, {
      organizationId: actor.organizationId,
      projectId,
      action: 'release.mode_changed',
      actorPerson: actor.personId,
      channel: actor.channel,
      detail: { mode, until: until?.toISOString() ?? null },
    });
  });
}

/**
 * 105: dev goes into this branch first (staging), then Pono proposes it to production; null, or the
 * production branch itself, goes straight to production. A person sets it, in the console.
 */
export async function setReleaseBranch(
  deps: ProjectsDeps,
  actor: Actor,
  projectId: string,
  branch: string | null,
): Promise<void> {
  personOnly(actor);
  if (branch === 'dev')
    throw new AppError('release.branch_is_dev', 400, 'dev is where the work happens, not a step.');
  await withOrganization(deps.pool, actor.organizationId, async (client) => {
    const p = await project(client, projectId);
    const value = branch && branch !== p.default_branch ? branch : null;
    await client.query('UPDATE projects SET release_branch = $2 WHERE id = $1', [projectId, value]);
    await record(client, {
      organizationId: actor.organizationId,
      projectId,
      action: 'release.branch_changed',
      actorPerson: actor.personId,
      channel: actor.channel,
      detail: { branch: value },
    });
  });
}

export async function protectProduction(
  deps: ProjectsDeps,
  actor: Actor,
  projectId: string,
): Promise<string> {
  personOnly(actor);
  const p = await withOrganization(deps.pool, actor.organizationId, (client) =>
    project(client, projectId),
  );
  const { host, code } = await tools(deps, actor, p);
  const result = await host.protect(code, p.repository, p.default_branch);
  await withOrganization(deps.pool, actor.organizationId, async (client) => {
    await client.query('UPDATE projects SET production_protection = $2 WHERE id = $1', [
      projectId,
      result,
    ]);
    await record(client, {
      organizationId: actor.organizationId,
      projectId,
      action: 'release.protected',
      actorPerson: actor.personId,
      channel: actor.channel,
      detail: { result },
    });
  });
  return result;
}

export async function rollbackProduction(
  deps: ProjectsDeps,
  actor: Actor,
  projectId: string,
): Promise<{ commit: string | null }> {
  personOnly(actor);
  const p = await withOrganization(deps.pool, actor.organizationId, (client) =>
    project(client, projectId),
  );
  const { hosting, hostingCred } = await tools(deps, actor, p);
  if (!hosting || !hostingCred || !p.hosting_ref)
    throw new AppError('release.no_hosting', 409, 'This project has no hosting to roll back.');
  let back: { commitSha: string | null } | void;
  try {
    back = await hosting.rollback(hostingCred, p.hosting_ref);
  } catch (error) {
    if ((error as { status?: number }).status === 409)
      throw new AppError(
        'release.no_previous',
        409,
        'There is no earlier version online to go back to yet.',
      );
    throw error;
  }
  const commit = back?.commitSha?.slice(0, 7) ?? null;
  await withOrganization(deps.pool, actor.organizationId, async (client) => {
    await record(client, {
      organizationId: actor.organizationId,
      projectId,
      action: 'release.rolled_back',
      actorPerson: actor.personId,
      channel: actor.channel,
      detail: commit ? { commit } : {},
    });
    // The « after » loop's signal (083) is answered: the broken release is no longer online.
    await client.query(
      `UPDATE signals SET resolved_at = now()
       WHERE project_id = $1 AND kind = 'release_broken' AND resolved_at IS NULL`,
      [projectId],
    );
  });
  return { commit };
}

export interface VersionView {
  id: string;
  createdAt: string;
  commit: string | null;
  status: 'building' | 'succeeded' | 'failed' | 'cancelled';
  /** The hosting took a picture of it, relayed by `/projects/:id/picture?d=`. */
  picture: boolean;
  /** The one production serves now. */
  live: boolean;
  /** Where to open this version: the site for the live one, the preview for the draft. */
  url: string | null;
}

/**
 * The project's versions (098): its production deployments, newest first, the one online marked,
 * and the draft that waits (the newest preview with a picture). Read from the database only.
 */
export async function versions(
  deps: ProjectsDeps,
  actor: Actor,
  projectId: string,
): Promise<{ versions: VersionView[]; draft: VersionView | null; canRestore: boolean }> {
  return withOrganization(deps.pool, actor.organizationId, async (client) => {
    const p = await project(client, projectId);
    const pinned = (
      await client.query<{
        live_deployment: string | null;
        live_deployment_at: Date | null;
        production_url: string | null;
      }>('SELECT live_deployment, live_deployment_at, production_url FROM projects WHERE id = $1', [
        projectId,
      ])
    ).rows[0];
    const { rows } = await client.query<{
      external_id: string;
      environment: string;
      status: VersionView['status'];
      commit_sha: string | null;
      created_at: Date;
      picture: boolean;
      url: string | null;
    }>(
      `SELECT external_id, environment, status, commit_sha, created_at, url, picture_url IS NOT NULL AS picture
         FROM deployments WHERE project_id = $1 ORDER BY created_at DESC LIMIT 40`,
      [projectId],
    );
    const view = (r: (typeof rows)[number], live: boolean): VersionView => ({
      id: r.external_id,
      createdAt: r.created_at.toISOString(),
      commit: r.commit_sha?.slice(0, 7) ?? null,
      status: r.status,
      picture: r.picture,
      live,
      // A deployment's own address is often its branch's, which serves the newest build: only
      // the live version and the draft get an address that really opens them.
      url: live
        ? (pinned?.production_url ?? null)
        : r.environment === 'preview' && r.url?.startsWith('https://')
          ? r.url
          : null,
    });
    const production = rows.filter((r) => r.environment === 'production').slice(0, 20);
    const succeeded = production.filter((r) => r.status === 'succeeded');
    // A version put back stays online until a newer production deployment succeeds.
    const restored =
      pinned?.live_deployment &&
      pinned.live_deployment_at &&
      !succeeded.some((r) => r.created_at > pinned.live_deployment_at!)
        ? pinned.live_deployment
        : null;
    const liveId = restored ?? succeeded[0]?.external_id ?? null;
    const draft = rows.find(
      (r) =>
        r.environment === 'preview' &&
        r.status === 'succeeded' &&
        r.picture &&
        r.created_at > (succeeded[0]?.created_at ?? new Date(0)),
    );
    const canRestore = Boolean(
      p.hosting_ref && deps.adapters.hostings.find((h) => h.id === p.hosting_provider)?.restore,
    );
    return {
      versions: production.map((r) => view(r, r.external_id === liveId)),
      draft: draft ? view(draft, false) : null,
      canRestore,
    };
  });
}

/**
 * Puts one version back online (098): the person chooses it by its picture; the hosting serves it
 * again, and it stays marked online until a newer production deployment succeeds.
 */
export async function restoreVersion(
  deps: ProjectsDeps,
  actor: Actor,
  projectId: string,
  deployment: string,
): Promise<{ commit: string | null }> {
  personOnly(actor);
  if (!/^[\w-]{1,80}$/.test(deployment))
    throw new AppError('release.no_version', 404, 'No such version.');
  const { p, row } = await withOrganization(deps.pool, actor.organizationId, async (client) => {
    const p = await project(client, projectId);
    const row = (
      await client.query<{ commit_sha: string | null }>(
        `SELECT commit_sha FROM deployments WHERE project_id = $1 AND external_id = $2
           AND environment = 'production' AND status = 'succeeded'`,
        [projectId, deployment],
      )
    ).rows[0];
    return { p, row };
  });
  if (!row) throw new AppError('release.no_version', 404, 'No such version.');
  const { hosting, hostingCred } = await tools(deps, actor, p);
  if (!hosting?.restore || !hostingCred || !p.hosting_ref)
    throw new AppError('release.no_hosting', 409, 'This project has no hosting to go back with.');
  await hosting.restore(hostingCred, p.hosting_ref, deployment);
  const commit = row.commit_sha?.slice(0, 7) ?? null;
  await withOrganization(deps.pool, actor.organizationId, async (client) => {
    await client.query(
      'UPDATE projects SET live_deployment = $2, live_deployment_at = now() WHERE id = $1',
      [projectId, deployment],
    );
    await record(client, {
      organizationId: actor.organizationId,
      projectId,
      action: 'release.restored',
      actorPerson: actor.personId,
      channel: actor.channel,
      detail: commit ? { commit } : {},
    });
    // As with a rollback (083): the broken release is no longer online.
    await client.query(
      `UPDATE signals SET resolved_at = now()
       WHERE project_id = $1 AND kind = 'release_broken' AND resolved_at IS NULL`,
      [projectId],
    );
  });
  return { commit };
}

/**
 * Whether production serves each merged release (034): a release is done when production builds
 * its merge commit, not when the code host merges it. Read from the hosting's deployments when the
 * releases are read (console, agent) and by the periodic task; one read of the hosting, no loop.
 * A failed production build says so with an alert (the hosting keeps the previous version online).
 */
export async function verifyLive(
  deps: ProjectsDeps,
  actor: Actor,
  projectId: string,
): Promise<{ checked: number; canRollBack: boolean }> {
  const { p, pending } = await withOrganization(deps.pool, actor.organizationId, async (client) => {
    const p = await project(client, projectId);
    const { rows } = await client.query<{ id: string; number: number; merged_sha: string }>(
      "SELECT id, number, merged_sha FROM releases WHERE project_id = $1 AND live = 'checking' AND merged_sha IS NOT NULL",
      [projectId],
    );
    return { p, pending: rows };
  });
  if (!p.hosting_ref) return { checked: 0, canRollBack: false };
  const { hosting, hostingCred } = await tools(deps, actor, p).catch(() => ({
    hosting: null,
    hostingCred: null,
  }));
  if (!hosting || !hostingCred) return { checked: 0, canRollBack: false };
  const deployments = await hosting.deployments(hostingCred, p.hosting_ref).catch(() => []);
  const production = deployments.filter((d) => d.environment === 'production');
  const canRollBack =
    new Set(production.filter((d) => d.status === 'succeeded').map((d) => d.commitSha)).size >= 2;
  let checked = 0;
  for (const r of pending) {
    const deploy = production.find((d) => d.commitSha === r.merged_sha);
    if (!deploy || deploy.status === 'building') continue;
    const live = deploy.status === 'succeeded' ? 'live' : 'not_live';
    checked++;
    await withOrganization(deps.pool, actor.organizationId, async (client) => {
      await client.query('UPDATE releases SET live = $2, live_checked_at = now() WHERE id = $1', [
        r.id,
        live,
      ]);
      await record(client, {
        organizationId: actor.organizationId,
        projectId,
        action: live === 'live' ? 'release.live' : 'release.not_live',
        actorPerson: null,
        channel: 'system',
        detail: { number: r.number },
      });
      if (live === 'not_live')
        await client.query(
          `INSERT INTO alerts (organization_id, key, kind, level, detail) VALUES ($1, $2, 'release', 'bad', $3)
           ON CONFLICT (organization_id, key) WHERE resolved_at IS NULL DO UPDATE SET detail = excluded.detail`,
          [
            actor.organizationId,
            `not-live:${projectId}`,
            { projectId, number: r.number, reason: 'production_build_failed' },
          ],
        );
    });
  }
  // 137: a release that just went live shows in the project's versions at once, not at the next hour.
  if (checked)
    await refreshProject(deps, actor, projectId).catch((error: unknown) =>
      reportError(error, {
        where: 'releases:refresh-after-live',
        organizationId: actor.organizationId,
        extra: { projectId },
      }),
    );
  return { checked, canRollBack };
}

/** An agent may ask for a rollback; a person decides (it waits as an alert). */
export async function requestRollback(
  deps: ProjectsDeps,
  actor: Actor,
  projectId: string,
  reason: string,
): Promise<void> {
  await withOrganization(deps.pool, actor.organizationId, async (client) => {
    await project(client, projectId);
    await client.query(
      `INSERT INTO alerts (organization_id, key, kind, level, detail) VALUES ($1, $2, 'release', 'bad', $3)
       ON CONFLICT (organization_id, key) WHERE resolved_at IS NULL DO UPDATE SET detail = excluded.detail`,
      [actor.organizationId, `rollback:${projectId}`, { projectId, reason: reason.slice(0, 280) }],
    );
    await record(client, {
      organizationId: actor.organizationId,
      projectId,
      action: 'release.rollback_requested',
      actorPerson: actor.personId,
      channel: actor.channel,
      detail: { reason: reason.slice(0, 280) },
    });
  });
}

/** How long a proposal asked by a person or an agent waits for its preview before refusing. */
export const PREVIEW_WAIT_MS = 45_000;

/** How long after a merge Pono watches production, and may roll back (083: the « after » loop). */
export const AUTO_ROLLBACK_WINDOW_MS = 60 * 60 * 1000;

/** Why a release looks broken in the hour after its merge. */
type BrokenReason = 'production_down' | 'new_errors';

/**
 * The « after going live » loop (083, D-089; D-006 mode 2 before it). In the hour after a merge,
 * Pono watches production: it stops answering, or errors appear that were not there before. That
 * opens one signal per release. Then the loop's level decides: « observe » shows it, « propose »
 * asks the person to roll back, « act in a window » rolls back while a work window is open, « act
 * alone » rolls back at once. A merge Pono made by itself in the `auto` mode keeps rolling back
 * alone, as before the loop. At « observe » nothing more than before. Once per release, never a person's own merge unless the person chose
 * to let the loop act. Run by Pono's hourly task, after the projects are read again.
 */
export async function autoRollback(deps: ProjectsDeps, actor: Actor): Promise<string[]> {
  if (actor.channel !== 'system') throw new AppError('release.person_only', 403, 'Pono only.');
  const now = deps.now();
  const plan = await withOrganization(deps.pool, actor.organizationId, async (client) => {
    const { rows } = await client.query<
      ProjectRow & {
        name: string;
        release_id: string;
        number: number;
        by_pono: boolean;
        down: boolean;
        errors: number;
      }
    >(
      `SELECT DISTINCT ON (p.id) p.id, p.name, p.repository, p.default_branch, p.hosting_provider,
         p.hosting_ref, p.release_mode, p.release_mode_until, r.id AS release_id, r.number,
         (r.decided_by IS NULL) AS by_pono, (p.link_status = 'down') AS down,
         (SELECT count(*)::int FROM signals s WHERE s.project_id = p.id AND s.kind = 'error'
            AND s.resolved_at IS NULL AND s.first_seen >= r.decided_at) AS errors
       FROM projects p JOIN releases r ON r.project_id = p.id
       WHERE r.status = 'merged' AND r.decided_at >= $1::timestamptz - make_interval(secs => $2)
         AND NOT EXISTS (SELECT 1 FROM journal j WHERE j.project_id = p.id
           AND j.action IN ('release.auto_rolled_back', 'release.rolled_back')
           AND j.created_at >= r.decided_at)
       ORDER BY p.id, r.decided_at DESC`,
      [now, AUTO_ROLLBACK_WINDOW_MS / 1000],
    );
    const level = (await loopSettings(client)).get('post_release')?.level ?? 'observe';
    const gate = level === 'act_window' ? await windowGate(client, now) : null;
    const broken: ((typeof rows)[number] & { reason: BrokenReason; act: boolean })[] = [];
    for (const r of rows) {
      if (!r.down && r.errors === 0) continue;
      const reason: BrokenReason = r.down ? 'production_down' : 'new_errors';
      // At « observe » the loop adds nothing: production down and errors are already signals
      // where the person lets them signal (D-063, D-069).
      if (level !== 'observe')
        await raiseSignal(client, {
          organizationId: actor.organizationId,
          projectId: r.id,
          source: 'pono',
          kind: 'release_broken',
          fingerprint: `release_broken:${r.release_id}`,
          title: `${r.name}: release #${r.number} broke production`,
          level: 'bad',
          detail: { release: r.number, reason, errors: r.errors },
        });
      const legacy = r.by_pono && reason === 'production_down' && modeInForce(r, now) === 'auto';
      const act =
        legacy ||
        level === 'act_alone' ||
        (level === 'act_window' && gate !== null && !gate.free && Boolean(gate.window));
      broken.push({ ...r, reason, act });
    }
    return broken;
  });
  const done: string[] = [];
  for (const p of plan) {
    if (!p.act) continue;
    const { hosting, hostingCred } = await tools(deps, actor, p).catch(() => ({
      hosting: null,
      hostingCred: null,
    }));
    if (!hosting || !hostingCred || !p.hosting_ref) continue;
    await hosting.rollback(hostingCred, p.hosting_ref);
    await withOrganization(deps.pool, actor.organizationId, async (client) => {
      await record(client, {
        organizationId: actor.organizationId,
        projectId: p.id,
        action: 'release.auto_rolled_back',
        actorPerson: null,
        channel: 'system',
        detail: { number: p.number, reason: p.reason },
        // 088: the « after the release » loop did it (D-089).
        origin: 'loop:post_release',
      });
      await resolveSignal(client, `release_broken:${p.release_id}`);
      await client.query(
        `INSERT INTO alerts (organization_id, key, kind, level, detail) VALUES ($1, $2, 'release', 'bad', $3)
         ON CONFLICT (organization_id, key) WHERE resolved_at IS NULL DO UPDATE SET detail = excluded.detail`,
        [
          actor.organizationId,
          `rolled-back:${p.id}`,
          { projectId: p.id, number: p.number, reason: p.reason },
        ],
      );
    });
    done.push(p.id);
  }
  return done;
}

/** Release routes (phase 5). */
export function releaseRoutes(deps: ProjectsDeps): Hono<AppEnv> {
  const modeBody = z.object({
    mode: z.enum(['ask', 'auto', 'bypass']),
    hours: z.number().int().min(1).max(720).nullish(),
  });
  return (
    new Hono<AppEnv>()
      .get('/projects/:id/releases', async (c) => {
        const { canRollBack } = await verifyLive(deps, c.var.actor, c.req.param('id'));
        const releases = await listReleases(deps, c.var.actor, c.req.param('id'));
        const [p, policy] = await withOrganization(
          deps.pool,
          c.var.actor.organizationId,
          async (client) =>
            [
              await client.query<{
                release_mode: ReleaseMode;
                release_mode_until: Date | null;
                production_protection: string;
                release_branch: string | null;
                default_branch: string;
              }>(
                'SELECT release_mode, release_mode_until, production_protection, release_branch, default_branch FROM projects WHERE id = $1',
                [c.req.param('id')],
              ),
              await policyOf(client),
            ] as const,
        );
        const row = p.rows[0]!;
        const inForce = modeInForce(row, deps.now());
        const bypassAllowed = policy.bypass_allowed.value !== false;
        return c.json({
          // 105: the branch dev goes into before production, when there is one.
          releaseBranch: row.release_branch,
          productionBranch: row.default_branch,
          mode: inForce === 'bypass' && !bypassAllowed ? 'ask' : inForce,
          // « Sans validation » closed by the rules (055): who closed it, so the console says so.
          bypass: { allowed: bypassAllowed, locked: policy.bypass_allowed.locked },
          modeUntil: row.release_mode_until?.toISOString() ?? null,
          protection: row.production_protection,
          canRollBack,
          releases,
        });
      })
      // Like the agents' propose_release: what dev holds is proposed, then every proposal is read.
      .post('/projects/:id/releases/evaluate', async (c) => {
        const body = z
          .object({ summary: z.string().max(500).optional() })
          .safeParse(await c.req.json().catch(() => ({})));
        const summary = body.success ? body.data.summary : undefined;
        const proposal = await proposeFromDev(deps, c.var.actor, c.req.param('id'), summary);
        return c.json({
          proposal,
          releases: await evaluateReleases(deps, c.var.actor, c.req.param('id'), {
            waitForPreviewMs: deps.previewWaitMs ?? PREVIEW_WAIT_MS,
            summary: proposal && summary ? { number: proposal.number, text: summary } : null,
          }),
        });
      })
      .post('/releases/:id/approve', async (c) => {
        await approveRelease(deps, c.var.actor, c.req.param('id'));
        return c.body(null, 204);
      })
      .post('/releases/:id/decline', async (c) => {
        const body = z
          .object({ note: z.string().max(500).optional() })
          .safeParse(await c.req.json().catch(() => ({})));
        await declineRelease(
          deps,
          c.var.actor,
          c.req.param('id'),
          body.success ? body.data.note : null,
        );
        return c.body(null, 204);
      })
      .put('/projects/:id/release-branch', async (c) => {
        const body = z
          .object({
            branch: z
              .string()
              .trim()
              .regex(/^[A-Za-z0-9._/-]{1,100}$/)
              .nullable(),
          })
          .safeParse(await c.req.json().catch(() => null));
        if (!body.success) throw new AppError('request.invalid', 400, 'Expected a branch or null.');
        await setReleaseBranch(deps, c.var.actor, c.req.param('id'), body.data.branch);
        return c.body(null, 204);
      })
      .put('/projects/:id/release-mode', async (c) => {
        const body = modeBody.safeParse(await c.req.json().catch(() => null));
        if (!body.success) throw new AppError('request.invalid', 400, 'Expected a mode.');
        // The release without validation exists only where the policy allows it (055).
        if (body.data.mode === 'bypass') {
          const policy = await withOrganization(deps.pool, c.var.actor.organizationId, policyOf);
          if (policy.bypass_allowed.value === false)
            throw new AppError(
              'policy.bypass_off',
              403,
              'Pono does not allow releases without validation on your plan.',
            );
        }
        await setReleaseMode(
          deps,
          c.var.actor,
          c.req.param('id'),
          body.data.mode,
          body.data.hours ?? null,
        );
        return c.body(null, 204);
      })
      .post('/projects/:id/protect', async (c) =>
        c.json({ protection: await protectProduction(deps, c.var.actor, c.req.param('id')) }),
      )
      .get('/projects/:id/versions', async (c) =>
        c.json(await versions(deps, c.var.actor, c.req.param('id'))),
      )
      .post('/projects/:id/versions/:deployment/restore', async (c) =>
        c.json(
          await restoreVersion(deps, c.var.actor, c.req.param('id'), c.req.param('deployment')),
        ),
      )
      .post('/projects/:id/rollback', async (c) =>
        c.json(await rollbackProduction(deps, c.var.actor, c.req.param('id'))),
      )
  );
}
