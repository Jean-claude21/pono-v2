import { createFileRoute } from '@tanstack/react-router';
import { useState, type FormEvent } from 'react';
import { Shell } from '@/features/shell/Shell';
import { Card, Icon, PageHead, StateDot } from '@/features/shell/ui';
import { ClientMark, ConnectAgent, type Client } from '@/features/start/Start';
import { ProjectAgent } from '@/features/projects/ProjectAgent';
import { assistantId, ToolMark } from '@/features/shell/ToolMark';
import { api, useApi } from '@/lib/api';
import { ago, label } from '@/lib/labels';
import * as m from '@/paraglide/messages.js';

export const Route = createFileRoute('/agents')({
  component: () => (
    <Shell section="assistants">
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

function AssistantMark({ name }: Readonly<{ name: string }>) {
  const known = assistantId(name);
  return known ? (
    <ToolMark name={known} size={20} />
  ) : (
    <span className="tool-mark tool-generic" aria-hidden="true">
      <Icon name="bot" />
    </span>
  );
}

/** 112: the chats, one row each as in the validated mockup; the others share the last row. */
const CHAT_ROWS: readonly { id: Client; name: string; mark: string }[] = [
  { id: 'claude', name: 'Claude', mark: 'claude' },
  { id: 'chatgpt', name: 'ChatGPT', mark: 'chatgpt' },
  { id: 'copilot-cli', name: 'Copilot CLI', mark: 'copilot' },
];
const OTHERS: readonly Client[] = ['cursor', 'vscode', 'claude-code', 'codex', 'other'];

/**
 * Who talks to Pono (111, 112): a row per chat with its mark, whether it is linked and when it last
 * acted, and its one gesture. The row opens the steps for that chat, right under it.
 */
function ChatRows({ agents }: Readonly<{ agents: AgentView[] }>) {
  const [open, setOpen] = useState<Client | null>(null);
  const last = (mark: string) =>
    agents
      .filter((a) => assistantId(a.name) === mark)
      .sort((x, y) => Date.parse(y.lastUsedAt ?? '0') - Date.parse(x.lastUsedAt ?? '0'))[0];
  const toggle = (id: Client) => setOpen(open === id ? null : id);
  return (
    <ul className="chat-rows">
      {CHAT_ROWS.map((row) => {
        const a = last(row.mark);
        return (
          <li key={row.id}>
            <div className="chat-row">
              <span className="chat-mark">
                <ClientMark id={row.id} />
              </span>
              <b>{row.name}</b>
              <StateDot
                state={a ? 'healthy' : 'idle'}
                text={
                  a
                    ? a.lastUsedAt
                      ? m.chat_linked_last({ when: ago(a.lastUsedAt) })
                      : m.chat_linked()
                    : m.chat_not_linked()
                }
              />
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                aria-expanded={open === row.id}
                onClick={() => toggle(row.id)}
              >
                {a ? m.chat_link_again() : m.chat_link({ name: row.name })}
              </button>
            </div>
            {open === row.id && <ConnectAgent initial={row.id} only={[row.id]} />}
          </li>
        );
      })}
      <li>
        <div className="chat-row">
          <span className="chat-mark">
            <Icon name="plug" />
          </span>
          <b>{m.chat_other()}</b>
          <span className="chat-others small mute">
            {OTHERS.filter((o) => o !== 'other').map((o) => (
              <ClientMark key={o} id={o} />
            ))}
            {m.chat_other_hint()}
          </span>
          <button
            type="button"
            className="btn btn-ghost btn-xs"
            aria-expanded={open === 'other'}
            onClick={() => toggle('other')}
          >
            {m.chat_give_access()}
          </button>
        </div>
        {open === 'other' && <ConnectAgent initial="cursor" only={OTHERS} />}
      </li>
    </ul>
  );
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
 * Tes IA (111): the two kinds of AI that work with Pono, each in its own block. The chats that
 * talk to Pono through MCP (who is linked, how to link one, how to give an access, what an agent
 * may and may never do, D-022), then the coding agent that writes the code in the sandbox, with
 * the one that gets the tasks by default and the projects that name another one.
 */
function Agents() {
  const data = useApi<{ agents: AgentView[] }>('/v1/agents');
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
  const origin = typeof window === 'undefined' ? '' : window.location.origin;
  const agents = data.result?.ok ? data.result.data.agents : [];
  const now = Date.now();
  // 111: the three most recent first; the others fold away so the coding agent stays in sight.
  const recent = [...agents].sort(
    (x, y) =>
      (y.lastUsedAt ? Date.parse(y.lastUsedAt) : 0) - (x.lastUsedAt ? Date.parse(x.lastUsedAt) : 0),
  );
  const shown = recent.slice(0, 3);
  const rest = recent.slice(3);
  const row = (a: AgentView) => {
    const live = a.lastUsedAt ? now - new Date(a.lastUsedAt).getTime() < LIVE_MS : false;
    return (
      <li key={a.id}>
        <div className="line-top">
          <AssistantMark name={a.name} />
          <span className="name">{a.name}</span>
          <span className="tag">
            {a.scope === 'act' ? m.agents_scope_act() : m.agents_scope_read()}
          </span>
          <button type="button" className="btn btn-danger btn-xs" onClick={() => cut(a.id, a.name)}>
            {m.agents_cut()}
          </button>
        </div>
        <div className="line-top" style={{ marginTop: 4 }}>
          <StateDot
            state={live ? 'healthy' : 'idle'}
            live={live}
            text={
              a.lastUsedAt ? m.agents_last_used({ when: ago(a.lastUsedAt) }) : m.agents_never_used()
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
  };

  return (
    <>
      <PageHead title={m.agents_title()} intro={m.agents_what()} />

      <h2 className="ais-block" id="chats">
        {m.ais_chat_title()} <span>{m.ais_chat_sub()}</span>
      </h2>
      <Card title={m.agents_connect_title()} icon="plug">
        <ChatRows agents={agents} />
      </Card>

      <Card
        title={m.agents_linked({ count: String(agents.length) })}
        icon="bot"
        foot={m.agents_never()}
      >
        {data.result?.ok && agents.length === 0 && <p className="mute small">{m.agents_none()}</p>}
        <ul className="lines">{shown.map(row)}</ul>
        {rest.length > 0 && (
          <details className="fold-inline">
            <summary>{m.agents_more({ count: String(rest.length) })}</summary>
            <ul className="lines">{rest.map(row)}</ul>
          </details>
        )}
      </Card>

      <h2 className="ais-block" id="code">
        {m.ais_code_title()} <span>{m.ais_code_sub()}</span>
      </h2>
      <ProjectAgent title={m.agent_title()} />

      <h2 className="ais-block" id="more">
        {m.ais_more_title()} <span>{m.ais_more_sub()}</span>
      </h2>
      {/* 139: working without you lives in one place, with the windows. */}
      <p className="notice small agent-moved">
        <Icon name="moon" />
        <span>{m.agents_routine_moved()}</span>
        <a className="link" href="/windows#routine">
          {m.agents_routine_open()}
        </a>
      </p>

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
