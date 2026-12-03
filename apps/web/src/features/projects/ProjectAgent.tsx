import { useState } from 'react';
import { api, useApi } from '@/lib/api';
import { label } from '@/lib/labels';
import { Card } from '@/features/shell/ui';
import * as m from '@/paraglide/messages.js';

type Agent = 'claude-code' | 'codex';
type Accounts = Record<Agent, { connected: boolean; method: string | null }>;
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
 * The person's coding agent on the project's server (063, D-073): Claude Code or Codex, signed in
 * by the person themself at its maker. Pono opens the agent's own sign-in and passes the code it
 * gives back; the sign-in stays on the server.
 */
export function ProjectAgent({ projectId }: Readonly<{ projectId: string }>) {
  const data = useApi<{ accounts: Accounts }>(`/v1/projects/${projectId}/agent`);
  const [login, setLogin] = useState<Login | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  if (!data.result) return null;
  if (!data.result.ok) {
    const code = data.result.error.code;
    if (code !== 'dev.server_asleep' && code !== 'dev.no_server') return null;
    return (
      <Card title={m.agent_title()} icon="bot">
        <p className="small soft mt-md">{m.agent_help()}</p>
        <p className="small mute mt-sm">{m.agent_asleep()}</p>
      </Card>
    );
  }
  const accounts = data.result.data.accounts;

  const start = async (agent: Agent, mode: 'subscription' | 'console') => {
    setBusy(true);
    setNote(null);
    setCode('');
    const result = await api<Login>(`/v1/projects/${projectId}/agent/login`, {
      method: 'POST',
      body: { agent, mode },
    });
    setBusy(false);
    if (!result.ok) return setNote(label('error', result.error.code));
    setLogin(result.data);
  };

  const send = async () => {
    setBusy(true);
    setNote(null);
    const result = await api<{ accounts: Accounts; failure: string | null }>(
      `/v1/projects/${projectId}/agent/code`,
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
    data.reload();
  };

  const check = async () => {
    setBusy(true);
    const result = await api<{ accounts: Accounts }>(`/v1/projects/${projectId}/agent`);
    setBusy(false);
    if (!result.ok) return setNote(label('error', result.error.code));
    if (login && result.data.accounts[login.agent].connected) {
      setLogin(null);
      setNote(m.agent_done());
      data.reload();
    } else setNote(m.agent_still_waiting());
  };

  const logout = async (agent: Agent) => {
    setBusy(true);
    const result = await api(`/v1/projects/${projectId}/agent/logout`, {
      method: 'POST',
      body: { agent },
    });
    setBusy(false);
    setNote(result.ok ? null : label('error', result.error.code));
    data.reload();
  };

  return (
    <Card title={m.agent_title()} icon="bot">
      <p className="small soft mt-md">{m.agent_help()}</p>
      <div className="mt-md">
        {(Object.keys(NAMES) as Agent[]).map((agent) => {
          const a = accounts[agent];
          return (
            <div className="item" key={agent}>
              <div>
                <h4>{NAMES[agent]()}</h4>
                <p className="small mute">
                  <span className={`state state-${a.connected ? 'healthy' : 'idle'}`}>
                    {a.connected
                      ? a.method
                        ? m.agent_connected_as({ method: a.method })
                        : m.agent_connected()
                      : m.agent_not_connected()}
                  </span>
                </p>
              </div>
              <div className="row">
                {a.connected ? (
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs"
                    disabled={busy}
                    onClick={() => logout(agent)}
                  >
                    {m.agent_disconnect()}
                  </button>
                ) : agent === 'claude-code' ? (
                  <>
                    <button
                      type="button"
                      className="btn btn-primary btn-xs"
                      disabled={busy}
                      onClick={() => start(agent, 'subscription')}
                    >
                      {m.agent_with_subscription()}
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-xs"
                      disabled={busy}
                      onClick={() => start(agent, 'console')}
                    >
                      {m.agent_with_api()}
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="btn btn-primary btn-xs"
                    disabled={busy}
                    onClick={() => start(agent, 'subscription')}
                  >
                    {m.agent_with_chatgpt()}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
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
