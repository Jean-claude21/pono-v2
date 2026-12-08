import { createFileRoute } from '@tanstack/react-router';
import { SubNav } from '@/features/shell/SubNav';
import { useState, type FormEvent } from 'react';
import { Shell } from '@/features/shell/Shell';
import { Card, Icon, PageHead, StateDot } from '@/features/shell/ui';
import { ConnectAgent } from '@/features/start/Start';
import { RoutineCard } from '@/features/tasks/Tasks';
import { api, useApi } from '@/lib/api';
import { ago, label } from '@/lib/labels';
import * as m from '@/paraglide/messages.js';

export const Route = createFileRoute('/agents')({
  component: () => (
    <Shell section="connections">
      <SubNav group="connections" current="agents" />
      <Agents />
    </Shell>
  ),
});

interface AgentView {
  id: string;
  name: string;
  scope: string;
  createdAt: string;
  lastUsedAt: string | null;
  /** It read Pono's tools before they last changed: it misses the new ones (040). */
  staleTools?: boolean;
}

/** An agent that called within the hour is shown as live. */
const LIVE_MS = 60 * 60 * 1000;

/** What an agent can do through Pono's MCP server, by family of tools. */
const CAN: readonly { title: () => string; body: () => string; tools: string }[] = [
  {
    title: m.agents_can_projects,
    body: m.agents_can_projects_body,
    tools: 'find_project · resume_project · adopt_project · launch_project',
  },
  {
    title: m.agents_can_dev,
    body: m.agents_can_dev_body,
    tools: 'start_dev · dev_status · pull_changes · push_changes · check_secrets',
  },
  {
    title: m.agents_can_code,
    body: m.agents_can_code_body,
    tools:
      'list_files · search_code · read_file · edit_file · write_file · run_command · show_changes',
  },
  {
    title: m.agents_can_release,
    body: m.agents_can_release_body,
    tools: 'propose_release · list_releases · decide_release · request_rollback',
  },
  {
    title: m.agents_can_skills,
    body: m.agents_can_skills_body,
    tools: 'get_skill · set_skills · create_skill · save_as_template · list_templates',
  },
  {
    title: m.agents_can_servers,
    body: m.agents_can_servers_body,
    tools: 'list_servers · set_server · read_usage · read_site_metrics',
  },
  {
    title: m.agents_can_variables,
    body: m.agents_can_variables_body,
    tools: 'list_variables · request_variable · get_profile · set_level',
  },
];

/**
 * The coding agents linked to the person's workshop (D-022): how it works, who is linked, how to
 * give an access, and what an agent may and may never do.
 */
function Agents() {
  const data = useApi<{ agents: AgentView[]; chatRelease: boolean }>('/v1/agents');
  const [busy, setBusy] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [scope, setScope] = useState<'read' | 'act'>('read');
  const [copied, setCopied] = useState(false);
  // The key is shown once, right under the button that made it (036), with a way to copy it.
  const copy = () => {
    if (!token) return;
    void navigator.clipboard.writeText(token).then(
      () => setCopied(true),
      () => setCopied(false),
    );
  };

  const give = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const f = new FormData(event.currentTarget);
    setError(null);
    const result = await api<{ token: string }>('/v1/agents', {
      method: 'POST',
      body: { name: String(f.get('name') ?? ''), scope },
    });
    if (!result.ok) return setError(label('error', result.error.code));
    setCopied(false);
    setToken(result.data.token);
    data.reload();
  };
  const cut = async (id: string, name: string) => {
    if (!window.confirm(m.agents_cut_confirm({ name }))) return;
    await api(`/v1/agents/${id}`, { method: 'DELETE' });
    data.reload();
  };
  // 087: the person lets a chat validate or decline a release; off by default (D-093).
  const chatRelease = data.result?.ok ? data.result.data.chatRelease : false;
  const flip = async () => {
    setBusy(true);
    await api('/v1/agents/chat-release', { method: 'PUT', body: { on: !chatRelease } });
    setBusy(false);
    data.reload();
  };
  const origin = typeof window === 'undefined' ? '' : window.location.origin;
  const agents = data.result?.ok ? data.result.data.agents : [];
  const now = Date.now();

  return (
    <>
      <PageHead title={m.agents_title()} intro={m.agents_what()} />

      <Card title={m.agents_connect_title()} icon="plug">
        <ConnectAgent />
      </Card>

      <RoutineCard />

      {data.result?.ok && (
        <Card title={m.chat_release_title()} icon="rocket" foot={m.chat_release_foot()}>
          <ul className="rules-list">
            <li className="rule-row">
              <div className="uses-text">
                <span id="chat-release" className="uses-label">
                  {m.chat_release_on()}
                </span>
                <span className="tiny mute">{m.chat_release_help()}</span>
              </div>
              <button
                type="button"
                role="switch"
                className="switch"
                aria-checked={chatRelease}
                aria-labelledby="chat-release"
                disabled={busy}
                onClick={() => void flip()}
              />
            </li>
          </ul>
        </Card>
      )}

      <Card
        title={m.agents_linked({ count: String(agents.length) })}
        icon="bot"
        foot={m.agents_never()}
      >
        {data.result?.ok && agents.length === 0 && <p className="mute small">{m.agents_none()}</p>}
        <ul className="lines">
          {agents.map((a) => {
            const live = a.lastUsedAt ? now - new Date(a.lastUsedAt).getTime() < LIVE_MS : false;
            return (
              <li key={a.id}>
                <div className="line-top">
                  <span className="name">{a.name}</span>
                  <span className="tag">
                    {a.scope === 'act' ? m.agents_scope_act() : m.agents_scope_read()}
                  </span>
                  <button
                    type="button"
                    className="btn btn-danger btn-xs"
                    onClick={() => cut(a.id, a.name)}
                  >
                    {m.agents_cut()}
                  </button>
                </div>
                <div className="line-top" style={{ marginTop: 4 }}>
                  <StateDot
                    state={live ? 'healthy' : 'idle'}
                    live={live}
                    text={
                      a.lastUsedAt
                        ? m.agents_last_used({ when: ago(a.lastUsedAt) })
                        : m.agents_never_used()
                    }
                  />
                  <span className="sub" style={{ marginLeft: 'auto' }}>
                    {m.agents_created({ when: ago(a.createdAt) })}
                  </span>
                </div>
                {a.staleTools && (
                  <p className="notice warning small" style={{ marginTop: 8 }}>
                    {m.agents_stale_tools()}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      </Card>

      <details className="fold">
        <summary>
          <Icon name="chevron" />
          <span>{m.connect_manual()}</span>
        </summary>
        <div className="fold-body">
          <form className="form" style={{ marginTop: 0 }} onSubmit={give}>
            <div className="field">
              <label htmlFor="agent-name">{m.agents_name()}</label>
              <input
                id="agent-name"
                name="name"
                required
                maxLength={60}
                defaultValue="Claude Code"
              />
            </div>
            <div className="tiles" style={{ gridTemplateColumns: '1fr 1fr', marginTop: 0 }}>
              <button
                type="button"
                className="tile"
                aria-pressed={scope === 'read'}
                onClick={() => setScope('read')}
              >
                <h4>{m.agents_scope_read()}</h4>
                <p>{m.agents_scope_read_body()}</p>
              </button>
              <button
                type="button"
                className="tile"
                aria-pressed={scope === 'act'}
                onClick={() => setScope('act')}
              >
                <h4>{m.agents_scope_act()}</h4>
                <p>{m.agents_scope_act_body()}</p>
              </button>
            </div>
            {error && <p className="small bad">{error}</p>}
            <button
              type="submit"
              className="btn btn-primary btn-sm"
              style={{ justifySelf: 'start' }}
            >
              {m.agents_give()}
            </button>
            {token && (
              <div className="verdict healthy" aria-live="polite">
                <div style={{ minWidth: 0, flex: 1 }}>
                  <span className="mono-label">{m.agents_token_once()}</span>
                  <div className="row" style={{ gap: 8, alignItems: 'center' }}>
                    <code className="address" style={{ flex: 1, minWidth: 0 }}>
                      {token}
                    </code>
                    <button type="button" className="btn btn-ghost btn-xs" onClick={copy}>
                      {copied ? m.agents_copied() : m.agents_copy()}
                    </button>
                  </div>
                  <p className="small mt-sm">{m.agents_config()}</p>
                  <code className="address">{`claude mcp add --transport http pono ${origin}/mcp --header "Authorization: Bearer ${token}"`}</code>
                  <p className="small mt-sm">{m.agents_config_codex()}</p>
                  <code className="address">{`[mcp_servers.pono]
url = "${origin}/mcp"
bearer_token_env_var = "PONO_TOKEN"`}</code>
                </div>
              </div>
            )}
          </form>
        </div>
      </details>

      <details className="fold">
        <summary>
          <Icon name="chevron" />
          <span>{m.agents_can_title()}</span>
        </summary>
        <div className="fold-body">
          <p className="small soft">{m.agents_can_body()}</p>
          <div className="grid-cards">
            {CAN.map((c) => (
              <Card key={c.tools} title={c.title()} icon="code">
                <p className="small soft">{c.body()}</p>
                <p className="tiny mute figures mt-sm">{c.tools}</p>
              </Card>
            ))}
          </div>
        </div>
      </details>
    </>
  );
}
