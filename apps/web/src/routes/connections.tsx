import { OutsideServers } from '@/features/tools/OutsideServers';
import { ToolSettings, ToolsByUse } from '@/features/tools/ToolsByUse';
import { AllTools, AskTool, useToolAsk } from '@/features/tools/AllTools';
import { createFileRoute } from '@tanstack/react-router';
import { useEffect, useState, type FormEvent } from 'react';
import { connectOfficial, OFFICIAL_MCP, type McpServer } from '@/features/tools/officialMcp';
import { Shell } from '@/features/shell/Shell';
import { Icon, PageHead, StateDot, type IconName, Loading } from '@/features/shell/ui';
import { hasMark, rememberTool, ToolMark } from '@/features/shell/ToolMark';
import { say, type Words } from '@/features/loops/words';
import { ConnectionUses } from '@/features/capabilities/Uses';
import { api, useApi, type ConnectionView } from '@/lib/api';
import { ago, label, rememberKind } from '@/lib/labels';
import { nameOf } from '@/lib/providers';
import * as m from '@/paraglide/messages.js';

export const Route = createFileRoute('/connections')({
  component: () => (
    <Shell section="connections">
      <Connections />
    </Shell>
  ),
});

interface Available {
  provider: string;
  kind: string;
  fields: string[];
  optionalFields: string[];
  keyUrl: string | null;
  keyScopes: string | null;
  /** Where to sign in at the provider instead of giving a key (D-029). */
  signIn: string | null;
  /** A tool declared as a file at Pono (124): its name, role, kind and mark come with it. */
  about: {
    name: string;
    role: Words;
    kindName: Words;
    why: Words;
    mark: { viewBox: string; d: string; fill: string } | null;
  } | null;
}

type Need = 'required' | 'recommended' | 'optional';

/** A drawn icon per kind of service, for a brand without its own mark here (046). */
const KIND_ICON: Record<string, IconName> = {
  code_host: 'github',
  hosting: 'globe',
  database: 'server',
  analytics: 'chart',
  errors: 'alert',
  mail: 'inbox',
  tasks: 'list',
  sales: 'chart',
};

/** In the order a person needs them: code first, then where it runs, then the rest. */
const KINDS: readonly { kind: string; need: Need; why: () => string }[] = [
  { kind: 'code_host', need: 'required', why: m.kind_why_code_host },
  { kind: 'hosting', need: 'recommended', why: m.kind_why_hosting },
  { kind: 'database', need: 'recommended', why: m.kind_why_database },
  { kind: 'analytics', need: 'optional', why: m.kind_why_analytics },
  { kind: 'errors', need: 'optional', why: m.kind_why_errors },
  { kind: 'tasks', need: 'optional', why: m.kind_why_tasks },
  { kind: 'mail', need: 'optional', why: m.kind_why_mail },
  { kind: 'sales', need: 'optional', why: m.kind_why_sales },
];

const ROLES: Record<string, () => string> = {
  github: m.provider_github,
  netlify: m.provider_netlify,
  vercel: m.provider_vercel,
  cloudflare: m.provider_cloudflare,
  coolify: m.provider_coolify,
  neon: m.provider_neon,
  umami: m.provider_umami,
  'umami-self': m.provider_umami_self,
  posthog: m.provider_posthog,
  glitchtip: m.provider_glitchtip,
  sentry: m.provider_sentry,
  resend: m.provider_resend,
  linear: m.provider_linear,
  stripe: m.provider_stripe,
  chariow: m.provider_chariow,
};

/** What the page was opened for: `?connect=` a provider or a kind, or the end of a sign-in. */
function useQuery() {
  const [q, setQ] = useState<Record<string, string>>({});
  useEffect(() => {
    setQ(Object.fromEntries(new URLSearchParams(window.location.search)));
  }, []);
  return q;
}

/**
 * The person's own accounts that Pono works with (D-022, D-029): first the path of a project from
 * code to online, then each service by what it is for, signed in with a click where the provider
 * allows it, otherwise with a key created on the provider's own page, opened from here.
 */
function Connections() {
  const data = useApi<{ connections: ConnectionView[]; available: Available[] }>('/v1/connections');
  const outside = useApi<{ servers: McpServer[] }>('/v1/outside');
  const mcp = outside.result?.ok ? outside.result.data.servers : [];
  const query = useQuery();
  const toolAsk = useToolAsk();
  // 113: grid or list, kept for the next visit.
  const [view, setView] = useState<'grid' | 'list'>('grid');
  useEffect(() => {
    try {
      if (window.localStorage.getItem('pono-tools-view') === 'list') setView('list');
    } catch {
      /* no storage: the grid */
    }
  }, []);
  const choose = (v: 'grid' | 'list') => {
    setView(v);
    try {
      window.localStorage.setItem('pono-tools-view', v);
    } catch {
      /* no storage */
    }
  };
  const { reload: reloadData } = data;
  const { reload: reloadOutside } = outside;
  // 108: a tool linked or cut anywhere on the page, read again here.
  useEffect(() => {
    if (toolAsk.version === 0) return;
    reloadData();
    reloadOutside();
  }, [toolAsk.version, reloadData, reloadOutside]);
  // Opened on a kind (« #kind-database », from the project path): that section, once loaded.
  useEffect(() => {
    if (data.result?.ok && window.location.hash.startsWith('#kind-'))
      document.getElementById(window.location.hash.slice(1))?.scrollIntoView({ block: 'start' });
  }, [data.result]);
  if (!data.result) return <Loading />;
  if (!data.result.ok) return <p className="notice">{label('error', data.result.error.code)}</p>;
  const { connections, available } = data.result.data;
  for (const a of available)
    if (a.about) {
      rememberTool({ id: a.provider, ...a.about });
      rememberKind(a.kind, a.about.kindName);
    }
  // Every kind Pono reads: the built-in ones, then each kind a declared tool brings (124).
  const kinds = [
    ...KINDS.map((k) => ({ ...k, title: label('kind', k.kind), text: k.why() })),
    ...[...new Map(available.flatMap((a) => (a.about ? [[a.kind, a.about]] : []))).entries()]
      .filter(([kind]) => !KINDS.some((k) => k.kind === kind))
      .map(([kind, about]) => ({
        kind,
        need: 'optional' as Need,
        title: say(about.kindName),
        text: say(about.why),
      })),
  ];
  const has = (kind: string) => connections.some((c) => c.kind === kind);
  // 113: a provider is « linked » once its account or its own MCP server is; it then lives in
  // « Tes outils » with its settings, and leaves « Ajouter un outil ».
  const linkedProvider = (provider: string) =>
    connections.some((c) => c.provider === provider && c.status === 'active') ||
    mcp.some((s) => s.name === provider && s.status === 'active');
  const settingsOf = (connectionId: string) => {
    const connection = connections.find((c) => c.id === connectionId);
    const a = connection && available.find((x) => x.provider === connection.provider);
    if (!connection || !a) return null;
    return (
      <ConnectionSettings
        available={a}
        connection={connection}
        onChange={() => {
          reloadData();
          toolAsk.changed();
        }}
      />
    );
  };

  const outcome = query.outside
    ? query.outside === 'failed' || query.outside === 'cancelled'
      ? { tone: 'warning', text: m.connections_mcp_failed() }
      : { tone: 'healthy', text: m.connections_mcp_done({ name: nameOf(query.outside) }) }
    : query.connected
      ? { tone: 'healthy', text: m.connections_connected_now({ name: nameOf(query.connected) }) }
      : query.failed
        ? { tone: 'warning', text: m.connections_failed_now({ name: nameOf(query.failed) }) }
        : query.cancelled
          ? {
              tone: 'warning',
              text: m.connections_cancelled_now({ name: nameOf(query.cancelled) }),
            }
          : null;

  const stages: { title: string; done: boolean; state: string; tone: string }[] = [
    {
      title: m.connections_stage_code(),
      done: has('code_host'),
      state: has('code_host') ? m.connections_state_done() : m.connections_state_todo(),
      tone: has('code_host') ? 'healthy' : 'failing',
    },
    {
      title: m.connections_stage_dev(),
      done: true,
      state: m.connections_state_included(),
      tone: 'healthy',
    },
    {
      title: m.connections_stage_publish(),
      done: has('hosting'),
      state: has('hosting') ? m.connections_state_done() : m.connections_state_todo(),
      tone: has('hosting') ? 'healthy' : 'warning',
    },
    {
      title: m.connections_stage_data(),
      done: has('database'),
      state: has('database') ? m.connections_state_done() : m.connections_state_if_needed(),
      tone: has('database') ? 'healthy' : 'idle',
    },
    {
      title: m.connections_stage_extras(),
      done: has('analytics'),
      state: has('analytics') ? m.connections_state_done() : m.connections_state_optional(),
      tone: has('analytics') ? 'healthy' : 'idle',
    },
  ];

  return (
    <AskTool.Provider value={toolAsk}>
      <PageHead
        title={m.nav_tools()}
        intro={m.connections_intro()}
        actions={
          <div className="seg" role="group" aria-label={m.tools_view()}>
            <button type="button" aria-pressed={view === 'grid'} onClick={() => choose('grid')}>
              {m.tools_view_grid()}
            </button>
            <button type="button" aria-pressed={view === 'list'} onClick={() => choose('list')}>
              {m.tools_view_list()}
            </button>
          </div>
        }
      />
      {outcome && (
        <div className={`verdict ${outcome.tone}`}>
          <div>
            <h3>{outcome.text}</h3>
          </div>
        </div>
      )}

      <div className={`tools-page view-${view}`}>
        <h2 className="ais-block" id="path">
          {m.tools_block_path()} <span>{m.tools_block_path_sub()}</span>
        </h2>
        <section className="card path-card">
          <header className="card-head">
            <h2>{m.connections_path_title()}</h2>
          </header>
          <ol className="path">
            {stages.map((s) => (
              <li key={s.title} className={s.done ? 'done' : undefined}>
                <span className="path-mark">{s.done ? <Icon name="check" /> : null}</span>
                <strong>{s.title}</strong>
                <StateDot state={s.tone} text={s.state} />
              </li>
            ))}
          </ol>
          <p className="small soft">
            {!has('code_host')
              ? m.connections_start()
              : has('hosting')
                ? m.connections_ready_all()
                : m.connections_ready_code()}
          </p>
        </section>

        <h2 className="ais-block" id="mine">
          {m.tools_block_mine()} <span>{m.tools_block_mine_sub()}</span>
        </h2>
        <ToolSettings.Provider value={settingsOf}>
          <ToolsByUse />
        </ToolSettings.Provider>
        {/* 111: the coding agent now lives on « Tes IA »; one line says where. */}
        <p className="notice small agent-moved">
          <ToolMark name="claude-code" size={16} />
          <ToolMark name="codex" size={16} />
          <span>{m.connections_agent_moved()}</span>
          <a className="link" href="/agents#code">
            {m.connections_agent_open()}
          </a>
        </p>

        <h2 className="ais-block" id="add">
          {m.tools_block_add()} <span>{m.tools_block_add_sub()}</span>
        </h2>
        {kinds.map(({ kind, need, title, text }) => {
          const all = available.filter((a) => a.kind === kind);
          if (all.length === 0) return null;
          const providers = all.filter((a) => !linkedProvider(a.provider));
          const done = has(kind);
          return (
            <section className="block" key={kind} id={`kind-${kind}`}>
              <div className="block-head">
                <h2>{title}</h2>
                <span className={`need ${done ? 'done' : need === 'required' ? 'required' : ''}`}>
                  {done ? m.need_done() : label('need', need)}
                </span>
                <p>{text}</p>
              </div>
              {providers.length === 0 && (
                <p className="small soft">
                  {m.tools_kind_all_linked({
                    names: all
                      .filter((a) => linkedProvider(a.provider))
                      .map((a) => nameOf(a.provider))
                      .join(', '),
                  })}
                </p>
              )}
              <div className="grid-cards">
                {providers.map((a) => (
                  <Provider
                    key={a.provider}
                    available={a}
                    connection={connections.find((c) => c.provider === a.provider)}
                    mcp={mcp.find((s) => s.name === a.provider)}
                    asked={query.connect === a.provider || toolAsk.asked?.id === a.provider}
                    askTurn={toolAsk.asked?.id === a.provider ? toolAsk.asked.turn : 0}
                    primary={need === 'required' && !done}
                    onChange={toolAsk.changed}
                  />
                ))}
              </div>
            </section>
          );
        })}

        {/* 139: each tool once: the services above by kind, then only the others, by their server. */}
        <AllTools
          keyed={available.map((a) => a.provider)}
          connected={connections.filter((c) => c.status === 'active').map((c) => c.provider)}
          servers={mcp}
        />
        <OutsideServers />
      </div>
    </AskTool.Provider>
  );
}

function Provider({
  available,
  connection,
  asked,
  askTurn = 0,
  primary,
  onChange,
  mcp,
}: Readonly<{
  available: Available;
  connection: ConnectionView | undefined;
  /** Its own MCP server, when the person linked it (096). */
  mcp?: McpServer | undefined;
  asked: boolean;
  /** Asked again from a tool's card or the list below (108): opens the form once more. */
  askTurn?: number;
  primary: boolean;
  onChange: () => void;
}>) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const name = nameOf(available.provider);
  // 096: where the provider has its own MCP server, signing in there comes first; the key is the
  // fallback, and what Pono itself needs to publish or read the meters.
  const official = !available.signIn && OFFICIAL_MCP[available.provider] !== undefined;
  const linked = mcp?.status === 'active';
  const viaMcp = async () => {
    setBusy(true);
    const r = await connectOfficial(available.provider, mcp);
    setBusy(false);
    if (!r.ok) setError(label('error', r.code));
  };
  const id = `provider-${available.provider}`;

  // Opened from an agent's link: this provider's form, in view.
  useEffect(() => {
    if (!asked || connection) return;
    if (!available.signIn) setOpen(true);
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [asked, askTurn, connection, available.signIn, id]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const fields = Object.fromEntries(
      available.fields
        .map((f) => [f, String(form.get(f) ?? '').trim()] as const)
        .filter(([, v]) => v !== ''),
    );
    setBusy(true);
    setError(null);
    const result = await api('/v1/connections', {
      method: 'POST',
      body: { provider: available.provider, fields },
    });
    setBusy(false);
    if (!result.ok) return setError(label('error', result.error.code));
    setOpen(false);
    onChange();
  };

  const cut = async () => {
    if (!connection || !window.confirm(m.connections_cut_confirm({ name }))) return;
    await api(`/v1/connections/${connection.id}`, { method: 'DELETE' });
    onChange();
  };

  return (
    <section className={`card${asked && !connection ? ' asked' : ''}`} id={id}>
      <header className="card-head" style={{ marginBottom: 10 }}>
        <span className="provider-logo" aria-hidden="true">
          {hasMark(available.provider) ? (
            <ToolMark name={available.provider} />
          ) : (
            <Icon name={KIND_ICON[available.kind] ?? 'plug'} />
          )}
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <h2 style={{ whiteSpace: 'normal' }}>{name}</h2>
          <p className="tiny mute">
            {ROLES[available.provider]?.() ??
              (available.about ? say(available.about.role) : label('kind', available.kind))}
          </p>
        </div>
      </header>
      <div className="card-body">
        {connection ? (
          <StateDot
            state={connection.status === 'active' ? 'healthy' : 'warning'}
            text={
              connection.status === 'active'
                ? m.connections_connected()
                : label('connectionStatus', connection.status)
            }
          />
        ) : linked ? (
          <>
            <StateDot state="healthy" text={m.connections_mcp_linked()} />
            <p className="tiny mute">{m.connections_mcp_key_also()}</p>
          </>
        ) : (
          <StateDot state="idle" text={m.connections_not_connected()} />
        )}
        {!open && error && <p className="small bad">{error}</p>}
        {connection && connection.status === 'active' && available.kind !== 'code_host' && (
          <ConnectionUses connection={connection} onChange={onChange} />
        )}
        {open && (
          <form className="form" onSubmit={submit}>
            {available.keyUrl && (
              <div className="key-step">
                <span className="small">{m.connections_step_open({ name })}</span>
                <a
                  className="btn btn-ghost btn-sm"
                  href={available.keyUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  <Icon name="external" />
                  {m.connections_open_key({ name })}
                </a>
                {available.keyScopes && <small className="mute">{available.keyScopes}</small>}
              </div>
            )}
            <span className="small">{m.connections_step_paste()}</span>
            {available.fields.map((field) => (
              <div className="field" key={field}>
                <label htmlFor={`${available.provider}-${field}`}>
                  {label('field', field)}
                  {available.optionalFields.includes(field) && (
                    <span className="mute"> · {m.connections_optional()}</span>
                  )}
                </label>
                <input
                  id={`${available.provider}-${field}`}
                  name={field}
                  type={['token', 'apiKey', 'password'].includes(field) ? 'password' : 'text'}
                  autoComplete="off"
                  required={!available.optionalFields.includes(field)}
                />
              </div>
            ))}
            {error && <p className="small bad">{error}</p>}
            <div className="row">
              <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
                {busy ? m.connections_checking() : m.connections_connect()}
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen(false)}>
                {m.form_cancel()}
              </button>
            </div>
          </form>
        )}
      </div>
      <div className="tile-foot">
        <span className="tiny mute" style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
          {connection
            ? `${connection.account} · ${m.connections_since({ when: ago(connection.createdAt) })}`
            : ''}
        </span>
        {connection ? (
          <div className="row" style={{ gap: 6 }}>
            {available.kind === 'code_host' && available.signIn && (
              <a className="btn btn-ghost btn-xs" href={available.signIn}>
                {m.connections_reconnect()}
              </a>
            )}
            <button type="button" className="btn btn-danger btn-xs" onClick={cut}>
              {m.connections_cut()}
            </button>
          </div>
        ) : (
          !open && (
            <div className="row" style={{ gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
              {official ? (
                <>
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs"
                    onClick={() => setOpen(true)}
                  >
                    {m.connections_with_key()}
                  </button>
                  {!linked && (
                    <button
                      type="button"
                      className={`btn btn-xs ${primary ? 'btn-primary' : 'btn-dark'}`}
                      disabled={busy}
                      onClick={() => void viaMcp()}
                    >
                      {busy ? m.connections_checking() : m.connections_sign_in({ name })}
                    </button>
                  )}
                </>
              ) : available.signIn ? (
                <>
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs"
                    onClick={() => setOpen(true)}
                  >
                    {m.connections_with_key()}
                  </button>
                  <a
                    className={`btn btn-xs ${primary ? 'btn-primary' : 'btn-ghost'}`}
                    href={available.signIn}
                  >
                    {m.connections_sign_in({ name })}
                  </a>
                </>
              ) : (
                <button
                  type="button"
                  className={`btn btn-xs ${primary ? 'btn-primary' : 'btn-ghost'}`}
                  onClick={() => setOpen(true)}
                >
                  {m.connections_connect()}
                </button>
              )}
            </div>
          )
        )}
      </div>
    </section>
  );
}

/**
 * 113: a linked account's settings, inside its tool card: which account, since when, what Pono may
 * do with it (guide, signal) and the instructions, and signing in again for the code host.
 */
function ConnectionSettings({
  available,
  connection,
  onChange,
}: Readonly<{ available: Available; connection: ConnectionView; onChange: () => void }>) {
  return (
    <div className="tool-settings-body">
      <StateDot
        state={connection.status === 'active' ? 'healthy' : 'warning'}
        text={
          connection.status === 'active'
            ? `${connection.account} · ${m.connections_since({ when: ago(connection.createdAt) })}`
            : label('connectionStatus', connection.status)
        }
      />
      {connection.status === 'active' && available.kind !== 'code_host' && (
        <ConnectionUses connection={connection} onChange={onChange} />
      )}
      {available.kind === 'code_host' && available.signIn && (
        <a className="btn btn-ghost btn-xs" href={available.signIn}>
          {m.connections_reconnect()}
        </a>
      )}
    </div>
  );
}
