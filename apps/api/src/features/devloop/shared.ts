import { withOrganization } from '../../platform/db.js';
import type { Actor } from '../../platform/context.js';
import { AppError } from '../../platform/errors.js';
import { record } from '../journal/index.js';
import {
  CLAUDE_TOKEN,
  CODING_AGENTS,
  KEY_AGENTS,
  type KeyAgent,
  codexSignIn,
  installCodexCommand,
  markCodexCommand,
  readCodexAuth,
  readCodexAuthCommand,
  removeSharedCodexCommand,
  type AgentAccounts,
  type CodingAgent,
} from './agent.js';
import type { DevLoopDeps } from './index.js';

/**
 * The coding agent connected once for every project (100, D-106). Pono keeps one sealed sign-in
 * per agent: Claude Code's long-lived token, Codex's sign-in file. It is opened only to put it in
 * a sandbox for the work (Claude Code's token in the agent's environment, never on disk; Codex's
 * file where Codex reads it, marked as Pono's), and it never leaves through the API.
 */

export interface SharedAccount {
  agent: CodingAgent;
  method: string | null;
  since: string;
  /** The agent that gets the tasks of every project without an exception (111). */
  isDefault: boolean;
}

/** A project whose tasks go to another agent than the default (111). */
export interface AgentException {
  projectId: string;
  name: string;
  agent: CodingAgent;
}

interface Row {
  agent: CodingAgent;
  method: string | null;
  is_default: boolean;
  sealed_credential: string;
  refreshed_at: Date | null;
  created_at: Date;
}

const rows = (deps: DevLoopDeps, organizationId: string) =>
  withOrganization(
    deps.pool,
    organizationId,
    async (client) =>
      (
        await client.query<Row>(
          'SELECT agent, method, is_default, sealed_credential, refreshed_at, created_at FROM agent_accounts',
        )
      ).rows,
  );

const consoleOnly = (actor: Actor) => {
  if (actor.channel !== 'console')
    throw new AppError(
      'agent.console_only',
      403,
      'The person connects their coding agent themself, in the console, with their own account.',
    );
};

/** What is connected for every project: never the sign-in itself. */
export async function sharedAccounts(deps: DevLoopDeps, actor: Actor): Promise<SharedAccount[]> {
  return (await rows(deps, actor.organizationId))
    .map((r) => ({
      agent: r.agent,
      method: r.method,
      since: r.created_at.toISOString(),
      isDefault: r.is_default,
    }))
    .sort((a, b) => CODING_AGENTS.indexOf(a.agent) - CODING_AGENTS.indexOf(b.agent));
}

/** Keeps a sign-in, sealed, in place of the previous one. */
export async function keepShared(
  deps: DevLoopDeps,
  actor: Actor,
  input: {
    agent: CodingAgent;
    credential: string;
    method: string;
    refreshedAt?: Date | null;
    projectId?: string;
  },
): Promise<void> {
  await withOrganization(deps.pool, actor.organizationId, async (client) => {
    const { rows: before } = await client.query('SELECT 1 FROM agent_accounts WHERE agent = $1', [
      input.agent,
    ]);
    await client.query(
      `INSERT INTO agent_accounts (organization_id, agent, method, sealed_credential, refreshed_at, created_by)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (organization_id, agent) DO UPDATE
         SET method = EXCLUDED.method, sealed_credential = EXCLUDED.sealed_credential,
             refreshed_at = EXCLUDED.refreshed_at, updated_at = now()`,
      [
        actor.organizationId,
        input.agent,
        input.method,
        deps.sealer.seal(input.credential),
        input.refreshedAt ?? null,
        actor.personId,
      ],
    );
    // A refresh Codex made by itself is not an event for the person; a new sign-in is.
    if (before.length === 0 || actor.channel === 'console')
      await record(client, {
        organizationId: actor.organizationId,
        projectId: input.projectId ?? null,
        action: 'agent.shared',
        actorPerson: actor.personId,
        channel: actor.channel,
        detail: { agent: input.agent, method: input.method },
      });
  });
}

/** A token made with `claude setup-token` on the person's own computer, pasted once. */
export async function pasteClaudeToken(
  deps: DevLoopDeps,
  actor: Actor,
  token: string,
): Promise<SharedAccount[]> {
  consoleOnly(actor);
  const pasted = token.trim();
  if (CLAUDE_TOKEN.exec(pasted)?.[0] !== pasted)
    throw new AppError(
      'agent.bad_token',
      400,
      'Paste the whole token `claude setup-token` printed: it starts with sk-ant-oat01-.',
    );
  await keepShared(deps, actor, { agent: 'claude-code', credential: pasted, method: 'claude.ai' });
  return sharedAccounts(deps, actor);
}

/** 112: how each pasted key reads for the person (« clé API », « jeton GitHub »). */
const KEY_METHOD: Record<Exclude<KeyAgent, 'claude-code'>, string> = {
  'gemini-cli': 'Gemini API',
  'copilot-cli': 'GitHub',
};

/**
 * A key pasted once for Gemini CLI (a Gemini API key) or Copilot CLI (a fine-grained GitHub token
 * with the « Copilot Requests » permission), 112. Kept sealed; put in the agent's environment only
 * for the work, like Claude Code's token.
 */
export async function pasteAgentKey(
  deps: DevLoopDeps,
  actor: Actor,
  agent: Exclude<KeyAgent, 'claude-code'>,
  key: string,
): Promise<SharedAccount[]> {
  consoleOnly(actor);
  const pasted = key.trim();
  if (!KEY_AGENTS[agent].shape.test(pasted))
    throw new AppError(
      'agent.bad_key',
      400,
      agent === 'gemini-cli'
        ? 'Paste the whole Gemini API key: it starts with AIza.'
        : 'Paste a fine-grained GitHub token (github_pat_…) with the Copilot Requests permission.',
    );
  await keepShared(deps, actor, { agent, credential: pasted, method: KEY_METHOD[agent] });
  return sharedAccounts(deps, actor);
}

/**
 * Forgets a sign-in: no sandbox gets it any more, and the sandboxes awake now lose Pono's copy of
 * Codex's file at once; a sleeping one loses it the next time Pono uses it.
 */
export async function forgetShared(
  deps: DevLoopDeps,
  actor: Actor,
  agent: CodingAgent,
): Promise<SharedAccount[]> {
  consoleOnly(actor);
  const running = await withOrganization(deps.pool, actor.organizationId, async (client) => {
    await client.query('DELETE FROM agent_accounts WHERE agent = $1', [agent]);
    await record(client, {
      organizationId: actor.organizationId,
      projectId: null,
      action: 'agent.forgotten',
      actorPerson: actor.personId,
      channel: actor.channel,
      detail: { agent },
    });
    return (
      await client.query<{ external_id: string }>(
        "SELECT external_id FROM project_servers WHERE status = 'running' AND external_id IS NOT NULL",
      )
    ).rows;
  });
  if (agent === 'codex')
    await Promise.all(
      running.map((s) =>
        deps.serverHost
          .run(s.external_id, removeSharedCodexCommand(), { timeoutMs: 30_000 })
          .catch(() => undefined),
      ),
    );
  return sharedAccounts(deps, actor);
}

/**
 * Readies a sandbox for the agent's work: what is connected there, with the shared sign-ins on
 * top, and the environment the agent runs with. Codex's file goes where Codex reads it; when the
 * sandbox's copy is newer (Codex refreshed it there), Pono keeps that one instead. A copy Pono put
 * there after the person forgot it is taken away.
 */
export async function readyAgents(
  deps: DevLoopDeps,
  actor: Actor,
  server: { externalId: string; projectId: string },
  sandbox: AgentAccounts,
): Promise<{ accounts: AgentAccounts; env: Record<string, string> }> {
  const kept = await rows(deps, actor.organizationId);
  const accounts: AgentAccounts = { ...sandbox };
  const env: Record<string, string> = {};
  const claude = kept.find((r) => r.agent === 'claude-code');
  const token = claude ? deps.sealer.open(claude.sealed_credential) : null;
  if (claude && token) {
    env.CLAUDE_CODE_OAUTH_TOKEN = token;
    accounts['claude-code'] = { connected: true, method: claude.method, shared: true };
  }
  // 112: the keys pasted for Gemini CLI and Copilot CLI, in their own variables.
  for (const agent of ['gemini-cli', 'copilot-cli'] as const) {
    const row = kept.find((r) => r.agent === agent);
    const key = row ? deps.sealer.open(row.sealed_credential) : null;
    if (row && key) {
      env[KEY_AGENTS[agent].env] = key;
      accounts[agent] = { connected: true, method: row.method, shared: true };
    }
  }
  const codex = kept.find((r) => r.agent === 'codex');
  const file = codex ? deps.sealer.open(codex.sealed_credential) : null;
  const run = (command: string) =>
    deps.serverHost.run(server.externalId, command, { timeoutMs: 30_000 });
  const there = readCodexAuth((await run(readCodexAuthCommand())).stdout);
  if (codex && file) {
    const ours = codexSignIn(file)?.refreshedAt ?? null;
    const theirs = there.auth && there.shared ? codexSignIn(there.auth)?.refreshedAt : null;
    if (there.auth && theirs && (!ours || theirs > ours))
      await keepShared(
        deps,
        { ...actor, channel: 'system' as const },
        {
          agent: 'codex',
          credential: there.auth,
          method: codex.method ?? 'ChatGPT',
          refreshedAt: theirs,
          projectId: server.projectId,
        },
      );
    else if (there.auth !== file) await run(installCodexCommand(file));
    accounts.codex = { connected: true, method: codex.method, shared: true };
  } else if (there.shared) {
    await run(removeSharedCodexCommand());
    accounts.codex = { connected: false, method: null };
  }
  return { accounts, env };
}

/**
 * A Codex sign-in the person just made on a sandbox becomes the one for every project (100), the
 * first time Pono sees it there.
 */
export async function shareCodexFrom(
  deps: DevLoopDeps,
  actor: Actor,
  server: { externalId: string; projectId: string },
): Promise<boolean> {
  const there = readCodexAuth(
    (await deps.serverHost.run(server.externalId, readCodexAuthCommand(), { timeoutMs: 30_000 }))
      .stdout,
  );
  if (!there.auth || there.shared) return false;
  await keepShared(deps, actor, {
    agent: 'codex',
    credential: there.auth,
    method: 'ChatGPT',
    refreshedAt: codexSignIn(there.auth)?.refreshedAt ?? null,
    projectId: server.projectId,
  });
  await deps.serverHost.run(server.externalId, markCodexCommand(), { timeoutMs: 30_000 });
  return true;
}

/**
 * The agent a task goes to (111): the project's exception, else the default, else the first one
 * connected. A choice whose agent is not connected any more is passed over, never blocking.
 */
export function chooseAgent(
  connected: (agent: CodingAgent) => boolean,
  choice: { exception: CodingAgent | null; default: CodingAgent | null },
): CodingAgent | undefined {
  for (const agent of [choice.exception, choice.default])
    if (agent && connected(agent)) return agent;
  return CODING_AGENTS.find(connected);
}

/** The project's exception and the default, as kept (111). */
export async function agentChoice(
  deps: DevLoopDeps,
  actor: Actor,
  projectId: string,
): Promise<{ exception: CodingAgent | null; default: CodingAgent | null }> {
  return withOrganization(deps.pool, actor.organizationId, async (client) => {
    const p = await client.query<{ coding_agent: CodingAgent | null }>(
      'SELECT coding_agent FROM projects WHERE id = $1',
      [projectId],
    );
    const d = await client.query<{ agent: CodingAgent }>(
      'SELECT agent FROM agent_accounts WHERE is_default',
    );
    return { exception: p.rows[0]?.coding_agent ?? null, default: d.rows[0]?.agent ?? null };
  });
}

/** Makes a connected agent the default for every project (111). */
export async function setDefaultAgent(
  deps: DevLoopDeps,
  actor: Actor,
  agent: CodingAgent,
): Promise<SharedAccount[]> {
  consoleOnly(actor);
  await withOrganization(deps.pool, actor.organizationId, async (client) => {
    const { rowCount } = await client.query('SELECT 1 FROM agent_accounts WHERE agent = $1', [
      agent,
    ]);
    if (!rowCount)
      throw new AppError('agent.not_connected', 409, 'Connect this agent before choosing it.');
    await client.query('UPDATE agent_accounts SET is_default = false WHERE is_default');
    await client.query('UPDATE agent_accounts SET is_default = true WHERE agent = $1', [agent]);
    await record(client, {
      organizationId: actor.organizationId,
      projectId: null,
      action: 'agent.default_changed',
      actorPerson: actor.personId,
      channel: actor.channel,
      detail: { agent },
    });
  });
  return sharedAccounts(deps, actor);
}

/** The projects that name their own agent (111). */
export async function agentExceptions(deps: DevLoopDeps, actor: Actor): Promise<AgentException[]> {
  return withOrganization(deps.pool, actor.organizationId, async (client) =>
    (
      await client.query<{ id: string; name: string; coding_agent: CodingAgent }>(
        'SELECT id, name, coding_agent FROM projects WHERE coding_agent IS NOT NULL ORDER BY name',
      )
    ).rows.map((r) => ({ projectId: r.id, name: r.name, agent: r.coding_agent })),
  );
}

/** Names the project's own agent, or gives it back to the default with null (111). */
export async function setProjectAgent(
  deps: DevLoopDeps,
  actor: Actor,
  projectId: string,
  agent: CodingAgent | null,
): Promise<AgentException[]> {
  consoleOnly(actor);
  await withOrganization(deps.pool, actor.organizationId, async (client) => {
    const { rowCount } = await client.query('UPDATE projects SET coding_agent = $2 WHERE id = $1', [
      projectId,
      agent,
    ]);
    if (!rowCount) throw new AppError('project.not_found', 404, 'No such project.');
    await record(client, {
      organizationId: actor.organizationId,
      projectId,
      action: 'agent.exception_changed',
      actorPerson: actor.personId,
      channel: actor.channel,
      detail: { agent },
    });
  });
  return agentExceptions(deps, actor);
}
