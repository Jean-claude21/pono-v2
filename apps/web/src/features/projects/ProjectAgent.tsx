import { useState } from 'react';
import { api, useApi } from '@/lib/api';
import { label } from '@/lib/labels';
import { Card } from '@/features/shell/ui';
import * as m from '@/paraglide/messages.js';

type Agent = 'claude-code' | 'codex';
type Accounts = Record<Agent, { connected: boolean; method: string | null; shared?: boolean }>;
interface Shared {
  agent: Agent;
  method: string | null;
  since: string;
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
};

/**
 * The person's coding agent (063, D-106): Claude Code or Codex, signed in by the person themself
 * at its maker, once for every project. Pono opens the agent's own sign-in on a sandbox and passes
 * the code it gives back, or takes a token made with `claude setup-token`; it keeps the sign-in
 * sealed and puts it in a sandbox only for the work. Without a project (109), Pono picks one of the
 * person's sandboxes itself, wakes it if needed, and opens the sign-in there.
 */
export function ProjectAgent({ projectId }: Readonly<{ projectId?: string }>) {
  const shared = useApi<{ accounts: Shared[] }>('/v1/agent-accounts');
  const here = useApi<{ accounts: Accounts }>(projectId ? `/v1/projects/${projectId}/agent` : null);
  const [login, setLogin] = useState<Login | null>(null);
  const [code, setCode] = useState('');
  const [pasting, setPasting] = useState(false);
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  // The sandbox the sign-in runs on: this project's, or the one Pono picked (109).
  const [via, setVia] = useState<string | null>(projectId ?? null);
  if (!shared.result || (projectId && !here.result)) return null;
  const kept = shared.result.ok ? shared.result.data.accounts : [];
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
    setPasting(false);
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
    const result = await api('/v1/agent-accounts/claude-code', {
      method: 'POST',
      body: { token },
    });
    setBusy(false);
    if (!result.ok) return setNote(label('error', result.error.code));
    setToken('');
    setPasting(false);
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
    <Card title={m.agent_title()} icon="bot">
      <p className="small soft mt-md">{m.agent_help()}</p>
      <div className="mt-md">
        {(Object.keys(NAMES) as Agent[]).map((agent) => {
          const s = status(agent);
          return (
            <div className="item" key={agent}>
              <div>
                <h4>{NAMES[agent]()}</h4>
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
                      aria-expanded={pasting}
                      onClick={() => {
                        setLogin(null);
                        setPasting(!pasting);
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
                ) : (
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
          <p>{m.agent_token_help()}</p>
          <div className="row mt-sm">
            <input
              type="password"
              autoComplete="off"
              spellCheck={false}
              aria-label={m.agent_have_token()}
              value={token}
              placeholder={m.agent_token_placeholder()}
              onChange={(e) => setToken(e.target.value)}
            />
            <button
              type="submit"
              className="btn btn-primary btn-xs"
              disabled={busy || !token.trim().startsWith('sk-ant-oat01-')}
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
      <p className="small mute mt-md">{m.agent_private()}</p>
      <p className="small mute mt-sm">{m.agent_how()}</p>
    </Card>
  );
}
