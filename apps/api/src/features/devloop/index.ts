import { Hono } from 'hono';
import { z } from 'zod';
import { DESIGN_ESSENTIALS, qualityFindings, unreadDesignSkills } from '../quality/index.js';
import { systemActor, type Actor, type AppEnv } from '../../platform/context.js';
import { withOrganization } from '../../platform/db.js';
import { AppError, providerHint } from '../../platform/errors.js';
import { ProviderError } from '../../platform/http.js';
import { activeCredentials } from '../connections/index.js';
import { record } from '../journal/index.js';
import { readManifest } from '../manifest/domain.js';
import type { ProjectsDeps } from '../projects/application.js';
import { blockedByNetwork, wakeServer, type ServersDeps } from '../servers/index.js';
import { checkSecrets } from '../variables/index.js';
import {
  devPlan,
  envFileCommand,
  prepareCommand,
  pullCommand,
  pushCommand,
  readPrepared,
  readStatus,
  redact,
  reloads,
  stagedCommand,
  startCommand,
  statusCommand,
  stopCommand,
  workdir,
  type DevState,
} from './domain.js';
import {
  codeCommand,
  devProblems,
  jobCommand,
  WRITING_OPS,
  LIMITS,
  readCode,
  readRun,
  runCommand,
  safePath,
  type CodeOp,
  type RunResult,
} from './code.js';

export * from './domain.js';
export * from './code.js';
export * from './shot.js';
export * from './agent.js';
import {
  accountsCommand,
  pasteCodeCommand,
  CODING_AGENTS,
  loginCommand,
  loginFailure,
  logoutCommand,
  PASTED_CODE,
  plain,
  readAccounts,
  readClaudeToken,
  readLogin,
  taskCommand,
  type AgentAccounts,
  envFor,
  type AgentLogin,
  type CodingAgent,
  type LoginMode,
} from './agent.js';
import {
  browserInstallCommand,
  designFindings,
  PREVIEW_PATH,
  readShot,
  shotCommand,
  type DesignFinding,
  type Device,
  type PageFacts,
} from './shot.js';
import { declaredDemo } from '../releases/guards.js';
import {
  forgetShared,
  keepShared,
  pasteClaudeToken,
  readyAgents,
  shareCodexFrom,
  sharedAccounts,
  setDefaultAgent,
  pasteAgentKey,
  agentChoice,
  chooseAgent,
  agentExceptions,
  setProjectAgent,
} from './shared.js';

export type DevLoopDeps = ProjectsDeps &
  ServersDeps & {
    /** The console's address: private previews open through it (D-031). */
    publicUrl?: string;
  };

/** Private previews (D-031): the host mints time-boxed links, nothing stays open to the internet. */
const privatePreviews = (deps: DevLoopDeps) => Boolean(deps.serverHost.previewLink);

/** The stable address a person opens: Pono checks who they are, then hands a fresh private link. */
const previewEntry = (deps: DevLoopDeps, projectId: string) =>
  `${deps.publicUrl ?? ''}/v1/projects/${projectId}/preview`;

/** How long the person's own link lasts: a working session. */
const OWN_PREVIEW_SECONDS = 12 * 3600;

export interface Target {
  projectId: string;
  repository: string;
  defaultBranch: string;
  serverId: string;
  externalId: string;
  status: string;
  devPort: number | null;
  devCommand: string | null;
  previewUrl: string | null;
  values: string[];
  /** 136: the development values by name, written to the server at each start. */
  variables: [string, string][];
}

/** The project's awake server, and the development values to hide from logs. */
export async function target(deps: DevLoopDeps, actor: Actor, projectId: string): Promise<Target> {
  if (!z.uuid().safeParse(projectId).success)
    throw new AppError('project.not_found', 404, 'No such project.');
  return withOrganization(deps.pool, actor.organizationId, async (client) => {
    const { rows } = await client.query<{
      repository: string;
      default_branch: string;
      server_id: string | null;
      external_id: string | null;
      status: string | null;
      dev_port: number | null;
      dev_command: string | null;
      preview_url: string | null;
    }>(
      `SELECT p.repository, p.default_branch, s.id AS server_id, s.external_id, s.status, s.dev_port, s.dev_command, s.preview_url
       FROM projects p LEFT JOIN project_servers s ON s.project_id = p.id AND s.status <> 'released'
       WHERE p.id = $1`,
      [projectId],
    );
    const row = rows[0];
    if (!row) throw new AppError('project.not_found', 404, 'No such project.');
    if (!row.server_id || !row.external_id)
      throw new AppError('dev.no_server', 409, 'Give this project a server first.');
    if (row.status !== 'running')
      throw new AppError('dev.server_asleep', 409, 'The server sleeps: wake it first.', {
        serverId: row.server_id,
      });
    const sealed = await client.query<{ name: string; sealed_value: string }>(
      'SELECT name, sealed_value FROM project_variables WHERE project_id = $1 AND sealed_value IS NOT NULL',
      [projectId],
    );
    return {
      projectId,
      repository: row.repository,
      defaultBranch: row.default_branch,
      serverId: row.server_id,
      externalId: row.external_id,
      status: row.status,
      devPort: row.dev_port,
      devCommand: row.dev_command,
      previewUrl: row.preview_url,
      values: sealed.rows.flatMap((v) => deps.sealer.open(v.sealed_value) ?? []),
      variables: sealed.rows.flatMap((v) => {
        const value = deps.sealer.open(v.sealed_value);
        return value === null ? [] : [[v.name, value] as [string, string]];
      }),
    };
  });
}

async function gitAccess(deps: DevLoopDeps, actor: Actor, repository: string) {
  const creds = await withOrganization(deps.pool, actor.organizationId, (client) =>
    activeCredentials(client, deps.sealer, 'code_host'),
  );
  for (const host of deps.adapters.codeHosts) {
    const credential = creds.find((c) => c.provider === host.id)?.credential;
    if (credential) return host.gitAccess(credential, repository);
  }
  throw new AppError('connection.code_host_missing', 409, 'Connect your code host first.');
}

export async function journal(
  deps: DevLoopDeps,
  actor: Actor,
  projectId: string,
  action: string,
  detail: Record<string, unknown> = {},
) {
  await withOrganization(deps.pool, actor.organizationId, (client) =>
    record(client, {
      organizationId: actor.organizationId,
      projectId,
      action,
      actorPerson: actor.personId,
      channel: actor.channel,
      detail,
    }),
  );
}

export interface DevView extends DevState {
  previewUrl: string | null;
  /** true when the dev server follows file changes; false: call start_dev again after a change. */
  reloads?: boolean;
  /** true when the preview opens only through Pono, or by a link shared for a while (D-031). */
  private?: boolean;
  port: number | null;
  /** The server's own health, when its host says it: a dev server killed by memory shows here. */
  server?: { restarts: number; outOfMemory: boolean; verdict: string | null } | undefined;
}

/**
 * Starts the project's dev server on its project server (D-020): the repository cloned or fetched
 * on `dev`, the plan read from pono.yaml or package.json, installed and run in the background, its
 * port published. The preview address stays the same for this server.
 */
export async function startDev(
  deps: DevLoopDeps,
  actor: Actor,
  projectId: string,
): Promise<DevView> {
  const t = await target(deps, actor, projectId);
  const access = await gitAccess(deps, actor, t.repository);
  const prepared = await deps.serverHost.run(
    t.externalId,
    prepareCommand({
      repository: t.repository,
      url: access.url,
      header: access.header,
      defaultBranch: t.defaultBranch,
      author: { name: actor.name ?? actor.login, email: `${actor.login}@users.noreply.pono.dev` },
    }),
  );
  if (prepared.exitCode !== 0)
    throw new AppError(
      'dev.clone_failed',
      502,
      'The repository could not be fetched on the server.',
      {
        output: redact(`${prepared.stdout}\n${prepared.stderr}`, [
          access.header,
          ...t.values,
        ]).slice(-1500),
      },
    );
  const seen = readPrepared(prepared.stdout);
  const manifest = seen.manifest ? readManifest(seen.manifest) : null;
  const plan = devPlan({
    manifestDev: manifest?.ok ? manifest.manifest.dev : undefined,
    packageJson: seen.packageJson,
    files: seen.files,
  });
  if (!plan)
    throw new AppError(
      'dev.unknown',
      422,
      'Nothing says how this project runs: add `dev:` (install, command, port) to pono.yaml.',
    );
  await deps.serverHost.run(t.externalId, stopCommand(t.repository));
  await deps.serverHost.run(t.externalId, envFileCommand(t.variables));
  await deps.serverHost.start(
    t.externalId,
    startCommand({ repository: t.repository, plan, hostSuffix: deps.serverHost.publicHostSuffix }),
  );
  let url: string | null;
  if (privatePreviews(deps)) {
    // No public address: an earlier one is closed, the preview opens through Pono (D-031).
    await deps.serverHost.unpublishPort?.(t.externalId, plan.port).catch(() => undefined);
    url = null;
  } else {
    const prefix = t.repository
      .split('/')
      .pop()!
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 30)
      .replace(/-+$/, '');
    url = (
      await deps.serverHost.publishPort(t.externalId, plan.port, 'preview', prefix || undefined)
    ).url;
  }
  await withOrganization(deps.pool, actor.organizationId, (client) =>
    client.query(
      'UPDATE project_servers SET dev_port = $2, dev_command = $3, preview_url = $4, dev_started_at = now() WHERE id = $1',
      [t.serverId, plan.port, plan.command, url],
    ),
  );
  await journal(deps, actor, projectId, 'dev.started', { port: plan.port, command: plan.command });
  return {
    ...(await devStatus(deps, actor, projectId)),
    previewUrl: url ?? previewEntry(deps, projectId),
    port: plan.port,
  };
}

/** Where the dev server stands: phase, process, what its port answers, branch, the logs' end. */
export async function devStatus(
  deps: DevLoopDeps,
  actor: Actor,
  projectId: string,
  lines = 20,
): Promise<DevView> {
  const t = await target(deps, actor, projectId);
  if (!t.devPort)
    return {
      phase: 'absent',
      alive: false,
      http: 0,
      branch: null,
      commit: null,
      changedFiles: 0,
      logs: '',
      previewUrl: null,
      port: null,
    };
  const out = await deps.serverHost.run(
    t.externalId,
    statusCommand(t.repository, t.devPort, lines),
  );
  const state = readStatus(out.stdout);
  const health = await deps.serverHost.health?.(t.externalId).catch(() => null);
  return {
    ...state,
    logs: redact(state.logs, t.values),
    previewUrl: privatePreviews(deps) ? previewEntry(deps, projectId) : t.previewUrl,
    reloads: reloads(t.devCommand),
    ...(privatePreviews(deps) ? { private: true } : {}),
    port: t.devPort,
    ...(health
      ? {
          server: {
            restarts: health.restarts,
            outOfMemory: health.outOfMemory,
            verdict: health.verdict,
          },
        }
      : {}),
  };
}

/** A fresh private link to the preview, for the person signed in (or for someone they share it with). */
export async function previewLink(
  deps: DevLoopDeps,
  actor: Actor,
  projectId: string,
  hours?: number,
): Promise<{ url: string; expiresAt: string | null; shared: boolean }> {
  const t = await target(deps, actor, projectId);
  if (!t.devPort) throw new AppError('dev.no_preview', 404, 'No preview yet: start dev.');
  if (!deps.serverHost.previewLink) {
    if (!t.previewUrl) throw new AppError('dev.no_preview', 404, 'No preview yet: start dev.');
    return { url: t.previewUrl, expiresAt: null, shared: false };
  }
  const seconds = hours
    ? Math.min(Math.max(1, Math.round(hours)), 168) * 3600
    : OWN_PREVIEW_SECONDS;
  const link = await deps.serverHost.previewLink(t.externalId, t.devPort, seconds);
  if (hours) await journal(deps, actor, projectId, 'dev.preview_shared', { hours });
  return { url: link.url, expiresAt: link.expiresAt.toISOString(), shared: Boolean(hours) };
}

/**
 * 136: the preview of a sleeping sandbox wakes it instead of answering an error. One step per call,
 * so the page that waits can say where it is: the sandbox wakes, then its dev server starts, then the
 * preview opens. The person never sees a raw error for a sandbox that only slept.
 */
export async function wakePreview(
  deps: DevLoopDeps,
  actor: Actor,
  projectId: string,
): Promise<{ ready: boolean; step: 'waking' | 'starting' | 'ready' }> {
  // 139 (T6): the sandbox already changing state answers « conflict »: it is on its way, not a failure.
  const moving = (error: unknown) =>
    (error instanceof ProviderError && providerHint(error.status) === 'conflict') ||
    (error instanceof AppError && error.code === 'provider.conflict');
  try {
    await target(deps, actor, projectId);
  } catch (error) {
    if (moving(error)) return { ready: false, step: 'waking' };
    if (!(error instanceof AppError) || error.code !== 'dev.server_asleep') throw error;
    await wakeServer(deps, actor, String(error.detail!.serverId)).catch((e: unknown) => {
      if (!moving(e)) throw e;
    });
    return { ready: false, step: 'waking' };
  }
  const status = await devStatus(deps, actor, projectId, 0).catch(() => null);
  const started = status && ['installing', 'starting', 'running'].includes(status.phase);
  if (!started) {
    await startDev(deps, actor, projectId).catch((e: unknown) => {
      if (!moving(e)) throw e;
    });
    return { ready: false, step: 'starting' };
  }
  const ready = status.phase === 'running' && status.alive && status.http > 0;
  return { ready, step: ready ? 'ready' : 'starting' };
}

/**
 * A shared preview link at Pono's own address (035): `<console>/s/<sealed>`. The person or their
 * client sees Pono's domain, never the server provider's; opening it mints the provider's link for
 * the time left, then sends the browser there. Sealed (AES-GCM): it cannot be forged or extended.
 */
export async function shareLink(
  deps: DevLoopDeps,
  actor: Actor,
  projectId: string,
  hours: number,
): Promise<{ url: string; expiresAt: string | null; shared: boolean }> {
  const link = await previewLink(deps, actor, projectId, hours);
  if (!deps.publicUrl || !link.expiresAt) return link;
  const token = deps.sealer.seal(
    JSON.stringify({ p: projectId, o: actor.organizationId, e: Date.parse(link.expiresAt) }),
  );
  return { url: `${deps.publicUrl}/s/${token}`, expiresAt: link.expiresAt, shared: true };
}

/** Opens a shared link: the provider's preview for the time left, or a clear refusal. */
export async function openSharedLink(deps: DevLoopDeps, token: string): Promise<string> {
  const raw = deps.sealer.open(token);
  let claim: { p?: string; o?: string; e?: number } = {};
  try {
    claim = raw ? (JSON.parse(raw) as typeof claim) : {};
  } catch {
    claim = {};
  }
  if (!claim.p || !claim.o || !claim.e)
    throw new AppError('share.invalid', 404, 'This link is not valid.');
  const left = claim.e - deps.now().getTime();
  if (left <= 0) throw new AppError('share.expired', 410, 'This link has expired.');
  const t = await target(deps, systemActor(claim.o), claim.p);
  if (!t.devPort || !deps.serverHost.previewLink)
    throw new AppError('dev.no_preview', 404, 'The preview is not running right now.');
  const link = await deps.serverHost.previewLink(
    t.externalId,
    t.devPort,
    Math.max(60, Math.floor(left / 1000)),
  );
  return link.url;
}

export async function stopDev(deps: DevLoopDeps, actor: Actor, projectId: string): Promise<void> {
  const t = await target(deps, actor, projectId);
  await deps.serverHost.run(t.externalId, stopCommand(t.repository));
  await journal(deps, actor, projectId, 'dev.stopped');
}

/** Takes what was pushed to `dev` elsewhere; the dev server reloads by itself. */
export async function pullChanges(
  deps: DevLoopDeps,
  actor: Actor,
  projectId: string,
): Promise<{ commit: string }> {
  const t = await target(deps, actor, projectId);
  const access = await gitAccess(deps, actor, t.repository);
  const out = await deps.serverHost.run(t.externalId, pullCommand(t.repository, access.header));
  if (out.exitCode !== 0)
    throw new AppError(
      'dev.pull_failed',
      409,
      'The server could not take the changes (diverged?).',
      {
        output: redact(`${out.stdout}\n${out.stderr}`, [access.header, ...t.values]).slice(-1500),
      },
    );
  const commit = out.stdout.trim().split('\n').pop() ?? '';
  await journal(deps, actor, projectId, 'dev.pulled', { commit });
  return { commit };
}

/** What changed on the server, staged, with its content (for the secrets check, 035). */
export async function changedFiles(
  deps: DevLoopDeps,
  actor: Actor,
  projectId: string,
): Promise<{ path: string; content: string }[]> {
  const t = await target(deps, actor, projectId);
  const staged = await deps.serverHost.run(t.externalId, stagedCommand(t.repository));
  if (staged.exitCode !== 0)
    throw new AppError(
      'dev.not_ready',
      409,
      'The repository is not on the server yet: start dev first.',
    );
  return staged.stdout
    .split('\n')
    .filter((l) => l.startsWith('{'))
    .map((l) => JSON.parse(l) as { path: string; content: string });
}

/**
 * Commits what changed on the server and pushes it to `dev`, after the secrets guard (D-007): a
 * finding stops the push and names file and line, never the value. Production is reached only by a
 * proposal, under the release rule.
 */
export async function pushChanges(
  deps: DevLoopDeps,
  actor: Actor,
  projectId: string,
  message: string,
): Promise<{ pushed: boolean; commit?: string; files: number; findings?: unknown[] }> {
  const t = await target(deps, actor, projectId);
  const staged = await deps.serverHost.run(t.externalId, stagedCommand(t.repository));
  if (staged.exitCode !== 0)
    throw new AppError(
      'dev.not_ready',
      409,
      'The repository is not on the server yet: start dev first.',
    );
  const files = staged.stdout
    .split('\n')
    .filter((l) => l.startsWith('{'))
    .map((l) => JSON.parse(l) as { path: string; content: string });
  if (!files.length) return { pushed: false, files: 0 };
  const check = checkSecrets(files);
  if (!check.clean) {
    await journal(deps, actor, projectId, 'dev.push_refused', {
      files: files.length,
      findings: check.findings.length,
    });
    return { pushed: false, files: files.length, findings: check.findings };
  }
  const access = await gitAccess(deps, actor, t.repository);
  const out = await deps.serverHost.run(
    t.externalId,
    pushCommand(t.repository, access.header, message.slice(0, 200) || 'Work from the Pono server'),
  );
  if (out.exitCode !== 0)
    throw new AppError('dev.push_failed', 409, 'The push was refused (not on dev, or behind).', {
      output: redact(`${out.stdout}\n${out.stderr}`, [access.header, ...t.values]).slice(-1500),
    });
  const commit = out.stdout.trim().split('\n').pop() ?? '';
  await journal(deps, actor, projectId, 'dev.pushed', { commit, files: files.length });
  return { pushed: true, commit, files: files.length };
}

/** Paths the agent gave, made safe; a path outside the repository is refused, never guessed. */
function pathOf(path: string): string {
  const clean = safePath(path);
  if (!clean)
    throw new AppError(
      'code.bad_path',
      400,
      'Give a path relative to the repository, without `..`, outside .git and node_modules.',
    );
  return clean;
}

/**
 * One file operation in the project's repository on its server (D-027): read, list, search, edit,
 * write, move, delete, or the changes so far. Writes are journaled with their paths; nothing that
 * leaves the server carries a development value.
 */
export async function codeOn(
  deps: DevLoopDeps,
  actor: Actor,
  projectId: string,
  input: CodeOp,
): Promise<Record<string, unknown>> {
  const op: CodeOp =
    'path' in input && input.path !== null ? { ...input, path: pathOf(input.path) } : input;
  if (op.op === 'move') op.to = pathOf(op.to);
  if (
    (op.op === 'write' && op.content.length > LIMITS.writeChars) ||
    (op.op === 'patch' && op.patch.length > LIMITS.writeChars)
  )
    throw new AppError('code.too_large', 413, 'Write large files in several smaller parts.');
  const t = await target(deps, actor, projectId);
  const out = await deps.serverHost.run(t.externalId, codeCommand(t.repository, op), {
    timeoutMs: 60_000,
  });
  const problems = redact(devProblems(out.stdout).join('\n'), t.values);
  const answer = readCode(out.stdout);
  if (answer.error === 'not_ready')
    throw new AppError(
      'dev.not_ready',
      409,
      'The repository is not on the server yet: call start_dev first.',
    );
  if (answer.error === 'no_answer')
    throw new AppError('code.server_failed', 502, 'The server did not answer.', {
      output: redact(out.stderr, t.values).slice(-1500),
    });
  const wrote = !answer.error && WRITING_OPS.has(op.op) && !(op.op === 'edit' && op.dryRun);
  if (wrote)
    await journal(deps, actor, projectId, `code.${op.op}`, {
      path: 'path' in op ? op.path : null,
      ...(op.op === 'move' ? { to: op.to } : {}),
      ...(op.op === 'patch' && Array.isArray(answer.applied)
        ? { files: (answer.applied as { path: string }[]).map((a) => a.path).slice(0, 50) }
        : {}),
    });
  const safe = JSON.parse(redact(JSON.stringify(answer), t.values)) as Record<string, unknown>;
  return wrote && problems ? { ...safe, devServer: problems.split('\n') } : safe;
}

/**
 * A shell command in the project's repository on its server (D-027): install a package, run the
 * tests, build. Bounded in time; in the background, read later with `jobOutput`. The command is
 * journaled; its output never carries a development value.
 */
export async function runOn(
  deps: DevLoopDeps,
  actor: Actor,
  projectId: string,
  command: string,
  seconds: number,
  background: boolean,
): Promise<RunResult> {
  const t = await target(deps, actor, projectId);
  const limit = Math.min(Math.max(1, Math.round(seconds)), LIMITS.seconds);
  const out = await deps.serverHost.run(
    t.externalId,
    runCommand(t.repository, command, limit, background),
    { timeoutMs: background ? 30_000 : (limit + 30) * 1000 },
  );
  const result = readRun(out.stdout);
  if (!result.ready)
    throw new AppError(
      'dev.not_ready',
      409,
      'The repository is not on the server yet: call start_dev first.',
    );
  await journal(deps, actor, projectId, 'code.run', {
    command: redact(command, t.values).slice(0, 200),
    ...(result.job ? { job: result.job } : { exitCode: result.exitCode }),
  });
  const output = redact(result.output, t.values);
  return blockedByNetwork(output)
    ? {
        ...result,
        output,
        blocked:
          "The server's network is limited: a domain this command needs is not allowed. Tell the person which domain, and that they can add it in the project's Network card in the console.",
      }
    : { ...result, output };
}

/** A background command's output so far, and its exit code once it ended. */
export async function jobOutput(
  deps: DevLoopDeps,
  actor: Actor,
  projectId: string,
  job: string,
): Promise<RunResult> {
  if (!/^\d{6,24}$/.test(job)) throw new AppError('code.no_job', 404, 'No such job.');
  const t = await target(deps, actor, projectId);
  const out = await deps.serverHost.run(t.externalId, jobCommand(t.repository, job));
  const agentJob = out.stdout.startsWith('<<<agent>>>');
  const result = readRun(
    agentJob ? out.stdout.slice('<<<agent>>>'.length).replace(/^\n/, '') : out.stdout,
  );
  if (!result.ready) throw new AppError('code.no_job', 404, 'No such job.');
  // The agent's task kept the server awake (063): its end gives the usual time back.
  if (agentJob && result.done)
    await deps.serverHost.setIdle?.(t.externalId, deps.serverIdleSeconds);
  return {
    ...result,
    job,
    output: redact(agentJob ? plain(result.output) : result.output, t.values),
  };
}

const consoleOnly = (actor: Actor) => {
  if (actor.channel !== 'console')
    throw new AppError(
      'agent.console_only',
      403,
      'The person connects their coding agent themself, in the console, with their own account.',
    );
};

/**
 * Whether Claude Code and Codex are signed in for the project's server (063): on the sandbox, or
 * once for every project (100). A Codex sign-in the person just made there becomes the shared one.
 */
export async function agentAccounts(
  deps: DevLoopDeps,
  actor: Actor,
  projectId: string,
): Promise<AgentAccounts> {
  const t = await target(deps, actor, projectId);
  const server = { externalId: t.externalId, projectId };
  const out = await deps.serverHost.run(t.externalId, accountsCommand(), { timeoutMs: 30_000 });
  const sandbox = readAccounts(out.stdout);
  const kept = await sharedAccounts(deps, actor);
  if (
    actor.channel === 'console' &&
    sandbox.codex.connected &&
    sandbox.codex.method === 'ChatGPT' &&
    !kept.some((k) => k.agent === 'codex')
  )
    await shareCodexFrom(deps, actor, server);
  return (await readyAgents(deps, actor, server, sandbox)).accounts;
}

/**
 * Starts the agent's own sign-in on the server (063, D-073): the page to open at the agent's
 * maker, where the person signs in with their own account. Console only.
 */
export async function startAgentLogin(
  deps: DevLoopDeps,
  actor: Actor,
  projectId: string,
  agent: CodingAgent,
  mode: LoginMode,
): Promise<AgentLogin> {
  consoleOnly(actor);
  if (agent === 'codex' && mode === 'console')
    throw new AppError('request.invalid', 400, 'Codex signs in with ChatGPT.');
  const t = await target(deps, actor, projectId);
  const out = await deps.serverHost.run(t.externalId, loginCommand(agent, mode), {
    timeoutMs: 60_000,
  });
  const login = readLogin(agent, out.stdout);
  if (!login)
    throw new AppError('agent.login_failed', 502, 'The agent did not start its sign-in.', {
      output: plain(out.stdout).slice(-400),
    });
  await journal(deps, actor, projectId, 'agent.login_started', { agent, mode });
  return login;
}

/**
 * The agent's sign-in from anywhere (109): Pono picks a sandbox itself, the awake one first, else
 * the most recent, wakes it if it sleeps, and opens the sign-in there. The sign-in is then shared
 * with every project (100), so which sandbox served it does not matter to the person.
 */
export async function startSharedLogin(
  deps: DevLoopDeps,
  actor: Actor,
  agent: CodingAgent,
  mode: LoginMode,
): Promise<AgentLogin & { projectId: string }> {
  consoleOnly(actor);
  const rows = await withOrganization(deps.pool, actor.organizationId, async (client) => {
    const r = await client.query<{ id: string; project_id: string; status: string }>(
      `SELECT id, project_id, status FROM project_servers
       WHERE status IN ('running', 'waking', 'sleeping', 'stopped')
       ORDER BY (status = 'running') DESC, status_at DESC LIMIT 1`,
    );
    return r.rows;
  });
  const server = rows[0];
  if (!server)
    throw new AppError('agent.no_sandbox', 409, 'No project has a sandbox to sign in on yet.');
  if (server.status !== 'running') await wakeServer(deps, actor, server.id);
  return {
    ...(await startAgentLogin(deps, actor, server.project_id, agent, mode)),
    projectId: server.project_id,
  };
}

/** Hands Claude Code the code its sign-in page showed the person (063). Console only. */
export async function finishAgentLogin(
  deps: DevLoopDeps,
  actor: Actor,
  projectId: string,
  code: string,
): Promise<{ accounts: AgentAccounts; failure: string | null }> {
  consoleOnly(actor);
  const pasted = code.trim();
  if (!PASTED_CODE.test(pasted))
    throw new AppError('agent.bad_code', 400, 'Paste the whole code the sign-in page shows.');
  const t = await target(deps, actor, projectId);
  const out = await deps.serverHost.run(t.externalId, pasteCodeCommand(pasted), {
    timeoutMs: 60_000,
  });
  if (out.stdout.includes('<<<no_login>>>'))
    throw new AppError('agent.no_login', 409, 'No sign-in is waiting: start it again.');
  let accounts = readAccounts(out.stdout);
  // The long-lived token (100): kept sealed for every project, never left on the sandbox.
  const token = readClaudeToken(out.stdout);
  if (token) {
    await keepShared(deps, actor, {
      agent: 'claude-code',
      credential: token,
      method: 'claude.ai',
      projectId,
    });
    accounts = {
      ...accounts,
      'claude-code': { connected: true, method: 'claude.ai', shared: true },
    };
  }
  const connected = accounts['claude-code'].connected;
  if (connected) await journal(deps, actor, projectId, 'agent.connected', { agent: 'claude-code' });
  return { accounts, failure: connected ? null : (loginFailure(out.stdout) ?? 'not_connected') };
}

/** Signs the agent out of the server: its token leaves with it (063). Console only. */
export async function agentLogout(
  deps: DevLoopDeps,
  actor: Actor,
  projectId: string,
  agent: CodingAgent,
): Promise<AgentAccounts> {
  consoleOnly(actor);
  const t = await target(deps, actor, projectId);
  const out = await deps.serverHost.run(t.externalId, logoutCommand(agent), { timeoutMs: 30_000 });
  await journal(deps, actor, projectId, 'agent.disconnected', { agent });
  return readAccounts(out.stdout);
}

/**
 * Hands a task to the person's coding agent on the server (063): it works alone, up to `minutes`,
 * on the repository's dev branch, and leaves its changes for show_changes and push_changes. The
 * server stays awake meanwhile.
 */
export async function handTask(
  deps: DevLoopDeps,
  actor: Actor,
  projectId: string,
  input: {
    task: string;
    agent?: CodingAgent | undefined;
    minutes: number;
    /** 106: the skills written on the sandbox just before. */
    skills?: string[];
  },
): Promise<Record<string, unknown>> {
  const t = await target(deps, actor, projectId);
  const { accounts, env } = await readyAgents(
    deps,
    actor,
    { externalId: t.externalId, projectId },
    readAccounts(
      (await deps.serverHost.run(t.externalId, accountsCommand(), { timeoutMs: 30_000 })).stdout,
    ),
  );
  // 111: an agent named in the request, else the project's exception, the default, the first one.
  const agent =
    input.agent ??
    chooseAgent((a) => accounts[a].connected, await agentChoice(deps, actor, projectId));
  if (!agent || !accounts[agent].connected)
    throw new AppError(
      'agent.not_connected',
      409,
      'No coding agent is connected. The person connects theirs once, in the console (page « Tes IA »), with their own account (Claude or ChatGPT); it then works on every project. Never ask for it in the conversation.',
      { connectAt: `${deps.publicUrl ?? ''}/projects/${projectId}`, accounts },
    );
  const out = await deps.serverHost.run(
    t.externalId,
    taskCommand(
      t.repository,
      agent,
      input.task,
      input.minutes,
      envFor(agent, env),
      input.skills ?? [],
    ),
    { timeoutMs: 30_000 },
  );
  const result = readRun(out.stdout);
  if (!result.ready || !result.job)
    throw new AppError(
      'dev.not_ready',
      409,
      'The repository is not on the server yet: call start_dev first.',
    );
  await deps.serverHost.setIdle?.(t.externalId, input.minutes * 60 + 900);
  await journal(deps, actor, projectId, 'agent.task', {
    agent,
    minutes: input.minutes,
    job: result.job,
    task: redact(input.task, t.values).slice(0, 200),
  });
  return {
    job: result.job,
    agent,
    minutes: input.minutes,
    next: 'The agent works alone. Read its progress with command_output (this job), every few minutes, not more. When it is done: show_changes, review_design if the page changed, then push_changes.',
  };
}

/** `/v1/projects/:id/dev/*`. */
export function devRoutes(deps: DevLoopDeps): Hono<AppEnv> {
  return new Hono<AppEnv>()
    .get('/projects/:id/dev', async (c) =>
      c.json(
        await devStatus(
          deps,
          c.var.actor,
          c.req.param('id'),
          Math.min(200, Number(c.req.query('lines') ?? 20) || 20),
        ),
      ),
    )
    .post('/projects/:id/dev/start', async (c) =>
      c.json(await startDev(deps, c.var.actor, c.req.param('id'))),
    )
    .post('/projects/:id/dev/stop', async (c) => {
      await stopDev(deps, c.var.actor, c.req.param('id'));
      return c.body(null, 204);
    })
    .post('/projects/:id/dev/pull', async (c) =>
      c.json(await pullChanges(deps, c.var.actor, c.req.param('id'))),
    )
    .post('/projects/:id/dev/push', async (c) => {
      const body = z
        .object({ message: z.string().min(1).max(200) })
        .safeParse(await c.req.json().catch(() => null));
      if (!body.success) throw new AppError('request.invalid', 400, 'Expected a commit message.');
      return c.json(await pushChanges(deps, c.var.actor, c.req.param('id'), body.data.message));
    })
    .get('/projects/:id/preview', async (c) => {
      const id = c.req.param('id');
      const link = await previewLink(deps, c.var.actor, id).catch((error: unknown) => {
        // 136: a sandbox asleep, or a dev server not started: the console's waiting page wakes it.
        if (
          error instanceof AppError &&
          (error.code === 'dev.server_asleep' || error.code === 'dev.no_preview')
        )
          return null;
        throw error;
      });
      return c.redirect(link ? link.url : `/projects/${id}/waking`);
    })
    .post('/projects/:id/preview/wake', async (c) =>
      c.json(await wakePreview(deps, c.var.actor, c.req.param('id'))),
    )
    .get('/projects/:id/agent', async (c) =>
      c.json({ accounts: await agentAccounts(deps, c.var.actor, c.req.param('id')) }),
    )
    .post('/projects/:id/agent/login', async (c) => {
      const body = z
        .object({
          agent: z.enum(CODING_AGENTS),
          mode: z.enum(['subscription', 'console']).default('subscription'),
        })
        .safeParse(await c.req.json().catch(() => null));
      if (!body.success) throw new AppError('request.invalid', 400, 'Expected an agent.');
      return c.json(
        await startAgentLogin(
          deps,
          c.var.actor,
          c.req.param('id'),
          body.data.agent,
          body.data.mode,
        ),
      );
    })
    .post('/projects/:id/agent/code', async (c) => {
      const body = z
        .object({ code: z.string().min(1).max(700) })
        .safeParse(await c.req.json().catch(() => null));
      if (!body.success) throw new AppError('request.invalid', 400, 'Expected the code.');
      return c.json(await finishAgentLogin(deps, c.var.actor, c.req.param('id'), body.data.code));
    })
    .post('/projects/:id/agent/logout', async (c) => {
      const body = z
        .object({ agent: z.enum(CODING_AGENTS) })
        .safeParse(await c.req.json().catch(() => null));
      if (!body.success) throw new AppError('request.invalid', 400, 'Expected an agent.');
      return c.json({
        accounts: await agentLogout(deps, c.var.actor, c.req.param('id'), body.data.agent),
      });
    })
    .post('/agent-accounts/login', async (c) => {
      const body = z
        .object({
          agent: z.enum(CODING_AGENTS),
          mode: z.enum(['subscription', 'console']).default('subscription'),
        })
        .safeParse(await c.req.json().catch(() => null));
      if (!body.success) throw new AppError('request.invalid', 400, 'Expected an agent.');
      return c.json(await startSharedLogin(deps, c.var.actor, body.data.agent, body.data.mode));
    })
    .get('/agent-accounts', async (c) =>
      c.json({
        accounts: await sharedAccounts(deps, c.var.actor),
        exceptions: await agentExceptions(deps, c.var.actor),
      }),
    )
    .put('/agent-accounts/default', async (c) => {
      const body = z
        .object({ agent: z.enum(CODING_AGENTS) })
        .safeParse(await c.req.json().catch(() => null));
      if (!body.success) throw new AppError('request.invalid', 400, 'Expected an agent.');
      return c.json({ accounts: await setDefaultAgent(deps, c.var.actor, body.data.agent) });
    })
    .put('/projects/:id/coding-agent', async (c) => {
      const body = z
        .object({ agent: z.enum(CODING_AGENTS).nullable() })
        .safeParse(await c.req.json().catch(() => null));
      if (!body.success) throw new AppError('request.invalid', 400, 'Expected an agent or null.');
      return c.json({
        exceptions: await setProjectAgent(deps, c.var.actor, c.req.param('id'), body.data.agent),
      });
    })
    .post('/agent-accounts/claude-code', async (c) => {
      const body = z
        .object({ token: z.string().min(1).max(400) })
        .safeParse(await c.req.json().catch(() => null));
      if (!body.success) throw new AppError('request.invalid', 400, 'Expected the token.');
      return c.json({ accounts: await pasteClaudeToken(deps, c.var.actor, body.data.token) });
    })
    .post('/agent-accounts/:agent{gemini-cli|copilot-cli}', async (c) => {
      const body = z
        .object({ token: z.string().min(1).max(400) })
        .safeParse(await c.req.json().catch(() => null));
      if (!body.success) throw new AppError('request.invalid', 400, 'Expected the key.');
      const agent = c.req.param('agent') as 'gemini-cli' | 'copilot-cli';
      return c.json({
        accounts: await pasteAgentKey(deps, c.var.actor, agent, body.data.token),
      });
    })
    .delete('/agent-accounts/:agent', async (c) => {
      const agent = z.enum(CODING_AGENTS).safeParse(c.req.param('agent'));
      if (!agent.success) throw new AppError('request.invalid', 400, 'Expected an agent.');
      return c.json({ accounts: await forgetShared(deps, c.var.actor, agent.data) });
    })
    .post('/projects/:id/preview/share', async (c) => {
      const body = z
        .object({ hours: z.number().int().min(1).max(168) })
        .safeParse(await c.req.json().catch(() => null));
      if (!body.success) throw new AppError('request.invalid', 400, 'Expected hours, 1 to 168.');
      return c.json(await shareLink(deps, c.var.actor, c.req.param('id'), body.data.hours));
    });
}

/**
 * The preview as the agent sees it (D-038): a capture of a page of the dev server, taken on the
 * project's server, with the page's answer and its console errors. Development values are hidden
 * from the errors like from the logs.
 */
/** What the last change touched (104): the last commit's files, and those not committed yet. */
export async function lastChangedFiles(
  deps: DevLoopDeps,
  actor: Actor,
  projectId: string,
): Promise<string[]> {
  const t = await target(deps, actor, projectId);
  const out = await deps.serverHost.run(
    t.externalId,
    `cd "${workdir(t.repository)}" 2>/dev/null && { git diff --name-only HEAD~1 HEAD 2>/dev/null; git diff --name-only; git ls-files --others --exclude-standard; } | sort -u | head -200`,
    { timeoutMs: 30_000 },
  );
  return out.stdout
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
}

/**
 * The page as it is online now (104): the « before » of a task, seen by the sandbox's browser at the
 * production address. Null without a production, or when it does not answer.
 */
export async function liveShot(
  deps: DevLoopDeps,
  actor: Actor,
  projectId: string,
  path: string,
): Promise<{ image: string } | null> {
  if (!PREVIEW_PATH.test(path)) return null;
  const base = await withOrganization(deps.pool, actor.organizationId, (client) =>
    client
      .query<{ production_url: string | null }>(
        'SELECT production_url FROM projects WHERE id = $1',
        [projectId],
      )
      .then((r) => r.rows[0]?.production_url ?? null),
  );
  if (!base || !/^https:\/\//.test(base)) return null;
  const t = await target(deps, actor, projectId);
  const out = await deps.serverHost.run(
    t.externalId,
    shotCommand({ base, path, device: 'desktop' }),
    { timeoutMs: 90_000 },
  );
  const shot = readShot(out.stdout);
  return shot.ok && (shot.status === null || shot.status < 400) ? { image: shot.image } : null;
}

export async function previewShot(
  deps: DevLoopDeps,
  actor: Actor,
  projectId: string,
  input: { path: string; device: Device },
): Promise<{
  image: string;
  status: number | null;
  errors: string[];
  path: string;
  device: Device;
  facts: PageFacts | null;
}> {
  if (!PREVIEW_PATH.test(input.path))
    throw new AppError('preview.bad_path', 400, 'Give a path of the site, starting with /.');
  const t = await target(deps, actor, projectId);
  if (!t.devPort)
    throw new AppError('dev.no_preview', 404, 'No preview yet: call start_dev first.');
  const take = () =>
    deps.serverHost.run(
      t.externalId,
      shotCommand({ port: t.devPort!, path: input.path, device: input.device }),
      { timeoutMs: 90_000 },
    );
  let out = await take();
  let shot = readShot(out.stdout);
  // A sandbox made without Pono's template (an agent's own image): Pono installs the browser once,
  // for the system Python the capture uses, then looks again (038). A browser that cannot start for
  // a missing system library is the same case (039).
  const missingLibrary = /error while loading shared libraries/u.test(
    `${out.stdout}\n${out.stderr}`,
  );
  if (!shot.ok && (shot.reason === 'no_browser' || missingLibrary)) {
    await deps.serverHost
      .run(t.externalId, browserInstallCommand(), { timeoutMs: 300_000 })
      .catch(() => null);
    out = await take();
    shot = readShot(out.stdout);
  }
  if (!shot.ok && shot.reason === 'no_browser')
    throw new AppError(
      'preview.no_browser',
      501,
      'This sandbox has no browser and Pono could not install one. Tell the person plainly that the visual check could not run; do not install one yourself.',
    );
  if (!shot.ok)
    throw new AppError('preview.no_capture', 502, 'The capture failed.', {
      output: redact(out.stderr, t.values).slice(-800),
    });
  return {
    image: shot.image,
    status: shot.status,
    errors: shot.errors.map((e) => redact(e, t.values)),
    path: input.path,
    device: input.device,
    facts: shot.facts,
  };
}

/**
 * A look at the page as the person will see it (035): desktop and mobile captures, the console's
 * errors, and what a person notices first (default fonts, a page wider than the phone, the
 * template's demonstration still there). The agent fixes the findings, then looks again.
 */
export async function reviewDesign(
  deps: DevLoopDeps,
  actor: Actor,
  projectId: string,
  path: string,
): Promise<{
  shots: { device: Device; image: string; status: number | null; errors: string[] }[];
  findings: DesignFinding[];
  say: string;
}> {
  const desktop = await previewShot(deps, actor, projectId, { path, device: 'desktop' });
  const mobile = await previewShot(deps, actor, projectId, { path, device: 'mobile' });
  const t = await target(deps, actor, projectId);
  const manifest = await deps.serverHost
    .run(t.externalId, `cat "${workdir(t.repository)}/pono.yaml" 2>/dev/null || true`)
    .then((r) => r.stdout)
    .catch(() => '');
  const found = designFindings(
    [
      { device: 'desktop', facts: desktop.facts },
      { device: 'mobile', facts: mobile.facts },
    ],
    declaredDemo(manifest || null)?.markers ?? [],
  );
  // 144: what a visitor sees first, measured like the rest.
  const findings = [
    ...found,
    // 145: what a visitor sees first is the home page; a legal or text page needs no image.
    ...(path === '/'
      ? qualityFindings([
          { device: 'desktop', facts: desktop.facts },
          { device: 'mobile', facts: mobile.facts },
        ])
      : []),
  ];
  const unread = await withOrganization(deps.pool, actor.organizationId, unreadDesignSkills).catch(
    () => [] as string[],
  );
  await journal(deps, actor, projectId, 'design.reviewed', {
    path,
    findings: findings.map((f) => f.code),
  });
  return {
    shots: [desktop, mobile].map((s) => ({
      device: s.device,
      image: s.image,
      status: s.status,
      errors: s.errors,
    })),
    findings,
    say: [
      unread.length
        ? `Not read yet: ${unread.join(', ')}. Read them with get_skill now, before changing anything visible.`
        : '',
      findings.length
        ? 'Fix these findings, look at both captures with the impeccable skill in mind (hierarchy, spacing, contrast, a layout specific to this subject), then call review_design again.'
        : 'No finding. Still judge both captures against the brief and the essentials below before showing the person.',
      `Essentials: ${DESIGN_ESSENTIALS.join(' ')}`,
    ]
      .filter(Boolean)
      .join(' '),
  };
}
