import { useState, type ReactNode } from 'react';
import { api, useApi } from '@/lib/api';
import { label } from '@/lib/labels';
import { Card } from '@/features/shell/ui';
import { ToolMark } from '@/features/shell/ToolMark';
import * as m from '@/paraglide/messages.js';

type Agent = 'claude-code' | 'codex' | 'gemini-cli' | 'copilot-cli';
type Accounts = Record<Agent, { connected: boolean; method: string | null; shared?: boolean }>;
interface Shared {
  agent: Agent;
  method: string | null;
  since: string;
  isDefault: boolean;
}
interface Exception {
  projectId: string;
  name: string;
  agent: Agent;
}
interface Login {
  agent: Agent;
  url: string;
  code: string | null;
  needsCode: boolean;
}

const NAMES: Record<Agent, () => string> = {
  'claude-code': m.agent_claude_code,
  codex: m.agent_codex,
  'gemini-cli': m.agent_gemini_cli,
  'copilot-cli': m.agent_copilot_cli,
};

/**
 * 112: the agents offered to connect. Gemini CLI and Copilot CLI join once a real key has run a
 * task on a real sandbox; until then only someone who already kept one sees it.
 */
const READY: ReadonlySet<Agent> = new Set(['claude-code', 'codex']);

/** The key each agent takes when pasted: how it starts, and the help that says where to get it. */
const KEYS: Partial<Record<Agent, { prefix: string; help: () => string; hint: () => string }>> = {
  'claude-code': {
    prefix: 'sk-ant-oat01-',
    help: m.agent_token_help,
    hint: m.agent_token_placeholder,
  },
  'gemini-cli': { prefix: 'AIza', help: m.agent_key_gemini_help, hint: m.agent_key_gemini_hint },
  'copilot-cli': {
    prefix: 'github_pat_',
    help: m.agent_key_copilot_help,
    hint: m.agent_key_copilot_hint,
  },
};

/**
 * The person's coding agent (063, D-106): Claude Code or Codex, signed in by the person themself
 * at its maker, once for every project. Pono opens the agent's own sign-in on a sandbox and passes
 * the code it gives back, or takes a token made with `claude setup-token`; it keeps the sign-in
 * sealed and puts it in a sandbox only for the work. Without a project (109), Pono picks one of the
 * person's sandboxes itself, wakes it if needed, and opens the sign-in there.
 */
export function ProjectAgent({
  projectId,
  title,
}: Readonly<{ projectId?: string; title?: ReactNode }>) {
  const shared = useApi<{ accounts: Shared[]; exceptions?: Exception[] }>('/v1/agent-accounts');
  const here = useApi<{ accounts: Accounts }>(projectId ? `/v1/projects/${projectId}/agent` : null);
  const [login, setLogin] = useState<Login | null>(null);
  const [code, setCode] = useState('');
  const [pasting, setPasting] = useState<Agent | null>(null);
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  // The sandbox the sign-in runs on: this project's, or the one Pono picked (109).
  const [via, setVia] = useState<string | null>(projectId ?? null);
  if (!shared.result || (projectId && !here.result)) return null;
  const kept = shared.result.ok ? shared.result.data.accounts : [];
  const exceptions = shared.result.ok ? (shared.result.data.exceptions ?? []) : [];
  // 111: the agent that gets the tasks when no project names its own.
  const byDefault = kept.find((k) => k.isDefault)?.agent ?? kept[0]?.agent ?? null;
  const awake = Boolean(projectId && here.result?.ok);
  const canStart = awake || !projectId;
  if (projectId && here.result && !here.result.ok) {
    const c = here.result.error.code;
    if (c !== 'dev.server_asleep' && c !== 'dev.no_server') return null;
  }
  const sandbox = here.result?.ok ? here.result.data.accounts : null;
  const reload = () => {
    shared.reload();
    if (projectId) here.reload();
  };

  const start = async (agent: Agent, mode: 'subscription' | 'console') => {
    setBusy(true);
    setNote(null);
    setCode('');
    setPasting(null);
    if (!projectId) setNote(m.agent_waking());
    const result = await api<Login & { projectId?: string }>(
      projectId ? `/v1/projects/${projectId}/agent/login` : '/v1/agent-accounts/login',
      { method: 'POST', body: { agent, mode } },
    );
    setBusy(false);
    if (!result.ok) return setNote(label('error', result.error.code));
    setNote(null);
    setVia(result.data.projectId ?? projectId ?? null);
    setLogin(result.data);
  };

  const send = async () => {
    setBusy(true);
    setNote(null);
    const result = await api<{ accounts: Accounts; failure: string | null }>(
      `/v1/projects/${via}/agent/code`,
      { method: 'POST', body: { code } },
    );
    setBusy(false);
    if (!result.ok) return setNote(label('error', result.error.code));
    if (result.data.failure)
      return setNote(
        m.agent_failed({
          reason: result.data.failure === 'not_connected' ? '…' : result.data.failure,
        }),
      );
    setLogin(null);
    setNote(m.agent_done());
    reload();
  };

  const check = async () => {
    setBusy(true);
    const result = await api<{ accounts: Accounts }>(`/v1/projects/${via}/agent`);
    setBusy(false);
    if (!result.ok) return setNote(label('error', result.error.code));
    if (login && result.data.accounts[login.agent].connected) {
      setLogin(null);
      setNote(m.agent_done());
      reload();
    } else setNote(m.agent_still_waiting());
  };

  const saveToken = async () => {
    setBusy(true);
    setNote(null);
    if (!pasting) return;
    const result = await api(`/v1/agent-accounts/${pasting}`, {
      method: 'POST',
      body: { token },
    });
    setBusy(false);
    if (!result.ok) return setNote(label('error', result.error.code));
    setToken('');
    setPasting(null);
    setNote(m.agent_done());
    reload();
  };

  /** Shared: forgotten everywhere. On this sandbox only: signed out here. */
  const disconnect = async (agent: Agent, everywhere: boolean) => {
    setBusy(true);
    const result = everywhere
      ? await api(`/v1/agent-accounts/${agent}`, { method: 'DELETE' })
      : await api(`/v1/projects/${projectId}/agent/logout`, { method: 'POST', body: { agent } });
    setBusy(false);
    setNote(result.ok ? null : label('error', result.error.code));
    reload();
  };

  const status = (agent: Agent) => {
    const k = kept.find((x) => x.agent === agent);
    if (k)
      return {
        on: true,
        shared: true,
        text: k.method ? m.agent_shared_as({ method: k.method }) : m.agent_shared(),
      };
    const s = sandbox?.[agent];
    if (s?.connected)
      return {
        on: true,
        shared: false,
        text: m.agent_here_only({ method: s.method ?? NAMES[agent]() }),
      };
    return { on: false, shared: false, text: m.agent_not_connected() };
  };

  return (
    <Card title={title ?? m.agent_title()} icon="bot">
      <p className="small soft mt-md">{m.agent_help()}</p>
      <div className="mt-md">
        {(Object.keys(NAMES) as Agent[])
          .filter((agent) => READY.has(agent) || kept.some((k) => k.agent === agent))
          .map((agent) => {
            const s = status(agent);
            return (
              <div className="item" key={agent}>
                <div className="agent-who">
                  <ToolMark name={agent} size={22} />
                  <div>
                    <h4>
                      {NAMES[agent]()}
                      {s.shared && byDefault === agent && (
                        <span className="tag">{m.agent_default_tag()}</span>
                      )}
                    </h4>
                    <p className="small mute">
                      <span className={`state state-${s.on ? 'healthy' : 'idle'}`}>{s.text}</span>
                    </p>
                    {!s.on && !awake && (
                      <p className="small mute mt-sm">
                        {projectId
                          ? agent === 'codex'
                            ? m.agent_asleep_codex()
                            : m.agent_asleep_claude()
                          : m.agent_anywhere_hint()}
                      </p>
                    )}
                  </div>
                </div>
                <div className="row">
                  {s.on ? (
                    <button
                      type="button"
                      className="btn btn-ghost btn-xs"
                      disabled={busy}
                      onClick={() => disconnect(agent, s.shared)}
                    >
                      {s.shared ? m.agent_forget() : m.agent_disconnect()}
                    </button>
                  ) : agent === 'claude-code' ? (
                    <>
                      {canStart && (
                        <button
                          type="button"
                          className="btn btn-primary btn-xs"
                          disabled={busy}
                          onClick={() => start(agent, 'subscription')}
                        >
                          {m.agent_with_subscription()}
                        </button>
                      )}
                      <button
                        type="button"
                        className={`btn btn-xs ${canStart ? 'btn-ghost' : 'btn-primary'}`}
                        disabled={busy}
                        aria-expanded={pasting === agent}
                        onClick={() => {
                          setLogin(null);
                          setPasting(pasting === agent ? null : agent);
                        }}
                      >
                        {m.agent_have_token()}
                      </button>
                      {canStart && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-xs"
                          disabled={busy}
                          onClick={() => start(agent, 'console')}
                        >
                          {m.agent_with_api()}
                        </button>
                      )}
                    </>
                  ) : agent === 'codex' ? (
                    canStart && (
                      <button
                        type="button"
                        className="btn btn-primary btn-xs"
                        disabled={busy}
                        onClick={() => start(agent, 'subscription')}
                      >
                        {m.agent_with_chatgpt()}
                      </button>
                    )
                  ) : (
                    <button
                      type="button"
                      className="btn btn-primary btn-xs"
                      disabled={busy}
                      aria-expanded={pasting === agent}
                      onClick={() => {
                        setLogin(null);
                        setPasting(pasting === agent ? null : agent);
                      }}
                    >
                      {m.agent_paste_key()}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
      </div>
      {pasting && (
        <form
          className="notice mt-md small"
          onSubmit={(e) => {
            e.preventDefault();
            void saveToken();
          }}
        >
          <p>{KEYS[pasting]?.help()}</p>
          <div className="row mt-sm">
            <input
              type="password"
              autoComplete="off"
              spellCheck={false}
              aria-label={m.agent_paste_key()}
              value={token}
              placeholder={KEYS[pasting]?.hint()}
              onChange={(e) => setToken(e.target.value)}
            />
            <button
              type="submit"
              className="btn btn-primary btn-xs"
              disabled={busy || !token.trim().startsWith(KEYS[pasting]?.prefix ?? '\u0000')}
            >
              {m.agent_token_save()}
            </button>
          </div>
        </form>
      )}
      {login && (
        <div className="notice mt-md small">
          <p>{m.agent_step_open()}</p>
          <p className="mt-sm">
            <a className="btn btn-primary btn-xs" href={login.url} target="_blank" rel="noreferrer">
              {m.agent_open()}
            </a>
          </p>
          {login.needsCode ? (
            <>
              <p className="mt-md">{m.agent_step_paste()}</p>
              <div className="row mt-sm">
                <input
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  value={code}
                  placeholder={m.agent_paste_placeholder()}
                  onChange={(e) => setCode(e.target.value)}
                />
                <button
                  type="button"
                  className="btn btn-primary btn-xs"
                  disabled={busy || code.trim().length < 8}
                  onClick={send}
                >
                  {m.agent_send()}
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="mt-md">{m.agent_step_code()}</p>
              <p className="figures mt-sm">
                <strong>{login.code}</strong>
              </p>
              <p className="mt-sm">
                <button
                  type="button"
                  className="btn btn-ghost btn-xs"
                  disabled={busy}
                  onClick={check}
                >
                  {m.agent_check()}
                </button>
              </p>
            </>
          )}
        </div>
      )}
      {note && <p className="notice mt-md small">{note}</p>}
      {!projectId && (
        <AgentChoice
          kept={kept}
          byDefault={byDefault}
          exceptions={exceptions}
          onChange={shared.reload}
        />
      )}
      <p className="small mute mt-md">{m.agent_private()}</p>
      <p className="small mute mt-sm">{m.agent_how()}</p>
    </Card>
  );
}

/**
 * Which agent gets the tasks (111): one default for every project, and the projects that name
 * another one. Only connected agents can be chosen; an exception whose agent was forgotten says so,
 * and its project follows the default meanwhile.
 */
function AgentChoice({
  kept,
  byDefault,
  exceptions,
  onChange,
}: Readonly<{
  kept: Shared[];
  byDefault: Agent | null;
  exceptions: Exception[];
  onChange: () => void;
}>) {
  const projects = useApi<{ projects: { id: string; name: string }[] }>('/v1/projects');
  const [adding, setAdding] = useState(false);
  const [project, setProject] = useState('');
  const [agent, setAgent] = useState<Agent | ''>('');
  const [error, setError] = useState<string | null>(null);
  const connected = kept.map((k) => k.agent);
  const all = projects.result?.ok ? projects.result.data.projects : [];
  const free = all.filter((p) => !exceptions.some((e) => e.projectId === p.id));

  const choose = async (next: Agent) => {
    const r = await api('/v1/agent-accounts/default', { method: 'PUT', body: { agent: next } });
    setError(r.ok ? null : label('error', r.error.code));
    onChange();
  };
  const name = async (projectId: string, next: Agent | null) => {
    const r = await api(`/v1/projects/${projectId}/coding-agent`, {
      method: 'PUT',
      body: { agent: next },
    });
    setError(r.ok ? null : label('error', r.error.code));
    if (r.ok) {
      setAdding(false);
      setProject('');
      setAgent('');
    }
    onChange();
  };

  return (
    <div className="agent-choice mt-md">
      <div className="agent-default">
        {connected.length === 0 ? (
          <span className="small mute">{m.agent_default_none()}</span>
        ) : (
          <>
            <label htmlFor="agent-default">{m.agent_default_label()}</label>
            <span className="agent-select">
              {byDefault && <ToolMark name={byDefault} size={14} />}
              <select
                id="agent-default"
                value={byDefault ?? ''}
                disabled={connected.length < 2}
                onChange={(e) => void choose(e.target.value as Agent)}
              >
                {connected.map((a) => (
                  <option key={a} value={a}>
                    {NAMES[a]()}
                  </option>
                ))}
              </select>
            </span>
            {connected.length === 1 && <span className="small mute">{m.agent_default_only()}</span>}
          </>
        )}
      </div>
      <div className="agent-exceptions">
        <b className="small">{m.agent_exceptions()}</b>
        {exceptions.length === 0 && !adding && (
          <span className="small mute">{m.agent_exceptions_none()}</span>
        )}
        <ul>
          {exceptions.map((e) => (
            <li key={e.projectId}>
              <span>{e.name}</span>
              <span aria-hidden="true">→</span>
              <ToolMark name={e.agent} size={14} />
              <span>{NAMES[e.agent]()}</span>
              {!connected.includes(e.agent) && (
                <span className="small warn">
                  {m.agent_exception_gone({ agent: NAMES[e.agent]() })}
                </span>
              )}
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                onClick={() => void name(e.projectId, null)}
              >
                {m.agent_exception_remove()}
              </button>
            </li>
          ))}
        </ul>
        {adding ? (
          <form
            className="row"
            onSubmit={(ev) => {
              ev.preventDefault();
              if (project && agent) void name(project, agent);
            }}
          >
            <select
              aria-label={m.agent_exception_project()}
              value={project}
              onChange={(e) => setProject(e.target.value)}
            >
              <option value="">{m.agent_exception_project()}</option>
              {free.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <select
              aria-label={m.agent_exception_agent()}
              value={agent}
              onChange={(e) => setAgent(e.target.value as Agent)}
            >
              <option value="">{m.agent_exception_agent()}</option>
              {connected.map((a) => (
                <option key={a} value={a}>
                  {NAMES[a]()}
                </option>
              ))}
            </select>
            <button type="submit" className="btn btn-primary btn-xs" disabled={!project || !agent}>
              {m.agent_exception_save()}
            </button>
            <button type="button" className="btn btn-ghost btn-xs" onClick={() => setAdding(false)}>
              {m.form_cancel()}
            </button>
          </form>
        ) : (
          connected.length > 1 &&
          free.length > 0 && (
            <button type="button" className="btn btn-ghost btn-xs" onClick={() => setAdding(true)}>
              {m.agent_exception_add()}
            </button>
          )
        )}
      </div>
      {error && <p className="small bad">{error}</p>}
    </div>
  );
}
