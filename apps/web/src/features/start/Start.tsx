import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { api, useApi } from '@/lib/api';
import { nameOf } from '@/lib/providers';
import * as m from '@/paraglide/messages.js';
import { Logo, LOGO_OF } from '@/features/shell/logos';
import { ToolMark } from '@/features/shell/ToolMark';
import { Icon } from '@/features/shell/ui';

interface AgentView {
  id: string;
  name: string;
  lastUsedAt: string | null;
}

function origin(): string {
  return typeof window === 'undefined' ? '' : window.location.origin;
}

/** A value to paste, with its copy button. */
export function CopyField({ value, label }: Readonly<{ value: string; label?: string }>) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // The value stays selectable by hand.
    }
  };
  return (
    <div className="copy-field">
      <code aria-label={label}>{value}</code>
      <button type="button" className="btn btn-ghost btn-xs" onClick={copy}>
        {copied ? m.connect_copied() : m.connect_copy()}
      </button>
    </div>
  );
}

export type Client =
  | 'claude'
  | 'chatgpt'
  | 'copilot-cli'
  | 'claude-code'
  | 'codex'
  | 'vscode'
  | 'cursor'
  | 'le-chat'
  | 'gemini'
  | 'gemini-cli'
  | 'other';
const CLIENTS: readonly { id: Client; name: string }[] = [
  { id: 'claude', name: 'Claude' },
  { id: 'chatgpt', name: 'ChatGPT' },
  // 112: tried for real (2026-12-10): Copilot CLI lists the person's projects through Pono.
  { id: 'copilot-cli', name: 'Copilot CLI' },
  { id: 'claude-code', name: nameOf('claude-code') },
  { id: 'codex', name: nameOf('codex') },
  // 086: GitHub Copilot in VS Code, Cursor, and any assistant that speaks MCP.
  { id: 'vscode', name: nameOf('vscode') },
  { id: 'cursor', name: nameOf('cursor') },
  { id: 'le-chat', name: 'Le Chat' },
  { id: 'gemini', name: 'Gemini' },
  { id: 'gemini-cli', name: 'Gemini CLI' },
  { id: 'other', name: m.connect_other() },
];

/**
 * 112: the assistants shown. Le Chat, Gemini and Gemini CLI take an MCP address too, but join only
 * once a real account has listed its projects through Pono with them.
 */
const READY_CLIENTS: ReadonlySet<Client> = new Set([
  'claude',
  'chatgpt',
  'copilot-cli',
  'claude-code',
  'codex',
  'vscode',
  'cursor',
  'other',
]);

/** The mark of each assistant: its own, Copilot's for VS Code, a neutral one for the others. */
export function ClientMark({ id }: Readonly<{ id: Client }>) {
  if (LOGO_OF[id]) return <Logo name={LOGO_OF[id]!} />;
  if (id === 'other') return <Icon name="plug" />;
  const mark =
    id === 'vscode' || id === 'copilot-cli' ? 'copilot' : id === 'gemini-cli' ? 'gemini' : id;
  return <ToolMark name={mark} size={16} />;
}

/** 112: a key made for this assistant here, with the command that uses it (Copilot CLI). */
function KeyCommand({
  name,
  command,
}: Readonly<{ name: string; command: (key: string) => string }>) {
  const [key, setKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const make = async () => {
    const r = await api<{ token: string }>('/v1/agents', {
      method: 'POST',
      body: { name, scope: 'act' },
    });
    if (!r.ok) return setError(r.error.code);
    setKey(r.data.token);
  };
  return key ? (
    <>
      <CopyField value={command(key)} />
      <span className="small soft">{m.connect_key_once()}</span>
    </>
  ) : (
    <>
      <button type="button" className="btn btn-primary connect-go" onClick={() => void make()}>
        {m.connect_make_key({ name })}
      </button>
      {error && <span className="small bad">{error}</span>}
    </>
  );
}

/** Copies Pono's address, then opens the assistant's own page where it is pasted (096). */
function openWith(url: string, page: string) {
  void navigator.clipboard.writeText(url).catch(() => undefined);
  window.open(page, '_blank', 'noopener');
}

/** One button per assistant (096): the gesture first, the manual way under it. */
function Go({
  children,
  href,
  onClick,
}: Readonly<{ children: ReactNode; href?: string; onClick?: () => void }>) {
  return href ? (
    <a className="btn btn-primary connect-go" href={href}>
      {children}
    </a>
  ) : (
    <button type="button" className="btn btn-primary connect-go" onClick={onClick}>
      {children}
    </button>
  );
}

/**
 * How to add Pono to an assistant (D-027): the MCP address to paste, OAuth does the rest. Codex
 * alone takes an access key. The same block on the welcome and on the Agents page.
 */
export function ConnectAgent({
  initial = 'claude',
  only,
}: Readonly<{ initial?: Client; only?: readonly Client[] }> = {}) {
  const [client, setClient] = useState<Client>(initial);
  const url = `${origin()}/mcp`;
  const steps: Record<Client, ReactNode> = {
    claude: (
      <ol className="how">
        <li>
          {m.connect_claude_1()}
          <Go onClick={() => openWith(url, 'https://claude.ai/settings/connectors')}>
            {m.connect_go_claude()}
          </Go>
        </li>
        <li>
          {m.connect_claude_2()}
          <CopyField value={url} label={m.connect_address()} />
        </li>
        <li>{m.connect_claude_3()}</li>
      </ol>
    ),
    chatgpt: (
      <ol className="how">
        <li>
          {m.connect_chatgpt_1()}
          <Go onClick={() => openWith(url, 'https://chatgpt.com/#settings/Connectors')}>
            {m.connect_go_chatgpt()}
          </Go>
        </li>
        <li>
          {m.connect_chatgpt_2()}
          <CopyField value={url} label={m.connect_address()} />
        </li>
        <li>{m.connect_chatgpt_3()}</li>
      </ol>
    ),
    'copilot-cli': (
      <ol className="how">
        <li>
          {m.connect_copilot_cli_1()}
          <KeyCommand
            name="Copilot CLI"
            command={(key) =>
              `copilot mcp add --transport http pono ${url} --header "Authorization: Bearer ${key}"`
            }
          />
        </li>
        <li>{m.connect_copilot_cli_2()}</li>
      </ol>
    ),
    'le-chat': (
      <ol className="how">
        <li>{m.connect_le_chat_1()}</li>
        <li>
          {m.connect_le_chat_2()}
          <CopyField value={url} label={m.connect_address()} />
        </li>
        <li>{m.connect_chatgpt_3()}</li>
      </ol>
    ),
    gemini: (
      <ol className="how">
        <li>
          {m.connect_gemini_1()}
          <Go onClick={() => openWith(url, 'https://gemini.google.com/')}>
            {m.connect_go_gemini()}
          </Go>
        </li>
        <li>
          {m.connect_gemini_2()}
          <CopyField value={url} label={m.connect_address()} />
        </li>
        <li>{m.connect_chatgpt_3()}</li>
      </ol>
    ),
    'gemini-cli': (
      <ol className="how">
        <li>
          {m.connect_gemini_cli_1()}
          <CopyField value={`gemini mcp add --transport http pono ${url}`} />
        </li>
        <li>{m.connect_gemini_cli_2()}</li>
      </ol>
    ),
    'claude-code': (
      <ol className="how">
        <li>
          {m.connect_code_1()}
          <CopyField value={`claude mcp add --transport http pono ${url}`} />
        </li>
        <li>{m.connect_code_2()}</li>
      </ol>
    ),
    codex: (
      <ol className="how">
        <li>
          {m.connect_codex_1()}
          <CopyField value={`codex mcp add pono --url ${url}`} />
        </li>
        <li>
          {m.connect_codex_2()}
          <CopyField value="codex mcp login pono" />
        </li>
        <li>{m.connect_codex_3()}</li>
      </ol>
    ),
    vscode: (
      <ol className="how">
        <li>
          {m.connect_vscode_go()}
          <Go
            href={`vscode:mcp/install?${encodeURIComponent(JSON.stringify({ name: 'pono', type: 'http', url }))}`}
          >
            {m.connect_go_vscode()}
          </Go>
          <span className="small soft connect-else">{m.connect_vscode_1()}</span>
          <CopyField
            value={`{
  "servers": {
    "pono": { "type": "http", "url": "${url}" }
  }
}`}
          />
        </li>
        <li>{m.connect_vscode_2()}</li>
        <li>{m.connect_vscode_3()}</li>
      </ol>
    ),
    cursor: (
      <ol className="how">
        <li>
          {m.connect_cursor_go()}
          <Go
            href={`cursor://anysphere.cursor-deeplink/mcp/install?name=pono&config=${encodeURIComponent(btoa(JSON.stringify({ url })))}`}
          >
            {m.connect_go_cursor()}
          </Go>
          <span className="small soft connect-else">{m.connect_cursor_1()}</span>
          <CopyField
            value={`{
  "mcpServers": {
    "pono": { "url": "${url}" }
  }
}`}
          />
        </li>
        <li>{m.connect_cursor_2()}</li>
        <li>{m.connect_cursor_3()}</li>
      </ol>
    ),
    other: (
      <ol className="how">
        <li>
          {m.connect_other_1()}
          <CopyField value={url} label={m.connect_address()} />
        </li>
        <li>{m.connect_other_2()}</li>
        <li>{m.connect_other_3()}</li>
      </ol>
    ),
  };
  return (
    <div className="connect-agent">
      {(!only || only.length > 1) && (
        <div className="segmented">
          {CLIENTS.filter((c) => (only ? only.includes(c.id) : READY_CLIENTS.has(c.id))).map(
            (c) => (
              <button
                key={c.id}
                type="button"
                aria-pressed={client === c.id}
                onClick={() => setClient(c.id)}
              >
                <ClientMark id={c.id} />
                {c.name}
              </button>
            ),
          )}
        </div>
      )}
      {steps[client]}
      {client !== 'copilot-cli' && client !== 'gemini-cli' && (
        <p className="small soft">{m.connect_try()}</p>
      )}
    </div>
  );
}

/** The live answer: an agent that called Pono at least once. */
export function useLinkedAgent(): AgentView | null {
  const agents = useApi<{ agents: AgentView[] }>('/v1/agents');
  const { reload } = agents;
  const linked = agents.result?.ok
    ? (agents.result.data.agents.find((a) => a.lastUsedAt) ?? null)
    : null;
  // No polling (the database must sleep, LEARNINGS-BASES-SERVERLESS): the person links their AI in
  // another app, then comes back to this tab; that return is when to look again.
  useEffect(() => {
    if (linked) return;
    const look = () => {
      if (document.visibilityState === 'visible') reload();
    };
    window.addEventListener('focus', look);
    document.addEventListener('visibilitychange', look);
    return () => {
      window.removeEventListener('focus', look);
      document.removeEventListener('visibilitychange', look);
    };
  }, [linked, reload]);
  return linked;
}

/**
 * Premier jour (098, 111): an account with no project yet sees one screen, the site to come. The
 * next gesture only (GitHub, then a chat, then the coding agent, then one sentence to say to the
 * chat), where its picture will appear, and four facts that are true of every account. The coding
 * agent never blocks the first site: the sentence is offered beside it.
 */
export function FirstDay({
  login,
  hasCodeHost,
  minutes,
}: Readonly<{ login: string; hasCodeHost: boolean; minutes: number | null }>) {
  const agent = useLinkedAgent();
  const coders = useApi<{ accounts: { agent: string }[] }>('/v1/agent-accounts');
  const coder = coders.result?.ok ? (coders.result.data.accounts[0]?.agent ?? null) : null;
  const steps = [
    { done: hasCodeHost, label: m.first_step_github(), marks: ['github'] },
    {
      done: agent !== null,
      label: agent ? agent.name : m.first_step_assistant(),
      marks: agent ? [agent.name] : ['claude', 'chatgpt'],
    },
    {
      done: coder !== null,
      label: m.first_step_agent(),
      marks: coder ? [coder] : ['claude-code', 'codex'],
    },
    { done: false, label: m.first_step_site(), marks: [] },
  ];
  return (
    <section className="first-day" aria-labelledby="first-day-title">
      <h1 id="first-day-title">
        {m.first_title_hello({ name: login })}
        <br />
        {m.first_title()}
      </h1>
      <ol className="first-steps">
        {steps.map((s, i) => (
          <li
            key={i}
            className={s.done ? 'done' : i === steps.findIndex((x) => !x.done) ? 'now' : ''}
          >
            <span className="first-square" aria-hidden />
            {s.marks.map((n) => (
              <ToolMark key={n} name={n} size={16} />
            ))}
            {s.label}
            <span className="sr-only">{s.done ? m.first_done() : m.first_todo()}</span>
          </li>
        ))}
      </ol>
      <div className="first-frame" role="img" aria-label={m.first_frame()}>
        <b>{m.first_frame()}</b>
        <span className="small soft">{m.first_frame_when()}</span>
      </div>
      <div className="first-next">
        {!hasCodeHost ? (
          <>
            <p>{m.first_github_body()}</p>
            <a className="btn btn-primary" href="/connections">
              {m.start_step_github_todo()}
            </a>
          </>
        ) : !agent ? (
          <>
            <p>{m.first_assistant_body()}</p>
            <ConnectAgent />
          </>
        ) : !coder ? (
          <>
            <p>{m.first_agent_body()}</p>
            <a className="btn btn-primary" href="/agents#code">
              {m.first_agent_go()}
            </a>
            <p className="small soft">{m.first_or_now()}</p>
            <CopyField value={m.first_say_text()} />
          </>
        ) : (
          <>
            <p>{m.first_say({ name: agent.name })}</p>
            <CopyField value={m.first_say_text()} />
            <p className="small soft">
              {m.first_or()}{' '}
              <a className="link" href="/import">
                {m.start_import()}
              </a>{' '}
              ·{' '}
              <a className="link" href="/catalog">
                {m.start_template()}
              </a>
            </p>
          </>
        )}
      </div>
      <dl className="first-facts" style={{ '--facts': minutes === null ? 3 : 2 } as CSSProperties}>
        <div>
          <dt>{m.first_fact_ai()}</dt>
          <dd>{m.first_fact_ai_body()}</dd>
        </div>
        <div>
          <dt>{m.first_fact_you()}</dt>
          <dd>{m.first_fact_you_body()}</dd>
        </div>
        <div>
          <dt>{m.first_fact_code()}</dt>
          <dd>{m.first_fact_code_body()}</dd>
        </div>
        {minutes !== null && (
          <div>
            <dt>{m.first_fact_minutes({ count: String(minutes) })}</dt>
            <dd>{m.first_fact_minutes_body()}</dd>
          </div>
        )}
      </dl>
    </section>
  );
}
