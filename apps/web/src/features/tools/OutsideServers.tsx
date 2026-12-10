import { useContext, useEffect, useState, type FormEvent } from 'react';
import { AskTool } from './AllTools';
import { useToast } from '@/features/shell/toast';
import { api, useApi } from '@/lib/api';
import { label, when } from '@/lib/labels';
import * as m from '@/paraglide/messages.js';
import { Button, Segments, StateText } from '@/ui/kit';
import { ToolMark, toolName } from '@/features/shell/ToolMark';
import { connectOfficial, OFFICIAL_MCP } from './officialMcp';

type Access = 'read' | 'propose' | 'act';

interface OutsideServer {
  id: string;
  name: string;
  url: string;
  auth: 'oauth' | 'key' | 'none';
  status: 'pending' | 'active' | 'failed';
  access: Access;
  lastUsedAt: string | null;
}

interface OutsideTool {
  name: string;
  description: string;
  readOnly: boolean;
  allowed: 'yes' | 'proposal' | 'no';
}

const ALLOWED: Record<OutsideTool['allowed'], () => string> = {
  yes: m.outside_allowed_yes,
  proposal: m.outside_allowed_proposal,
  no: m.outside_allowed_no,
};
const AUTH: Record<OutsideServer['auth'], () => string> = {
  oauth: m.outside_auth_oauth,
  key: m.outside_auth_key,
  none: m.outside_auth_none,
};

/**
 * The person's own MCP servers (078, D-084): any address, a name, a key when OAuth is not offered.
 * Each has one right for the agent and the chats: read, propose (the person approves in À décider)
 * or act. Pono holds the key; the agent gets a token valid for one task.
 */
export function OutsideServers() {
  const data = useApi<{ servers: OutsideServer[] }>('/v1/outside');
  const toast = useToast();
  const { version } = useContext(AskTool);
  const { reload } = data;
  // 108: a server linked or cut from the list of all tools.
  useEffect(() => {
    if (version > 0) reload();
  }, [version, reload]);
  const [busy, setBusy] = useState(false);
  const add = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const key = String(f.get('key') ?? '').trim();
    setBusy(true);
    const r = await api<{ server: OutsideServer; authorizeUrl: string | null }>('/v1/outside', {
      method: 'POST',
      body: {
        name: String(f.get('name') ?? '').trim(),
        url: String(f.get('url') ?? '').trim(),
        ...(key ? { key } : {}),
      },
    });
    setBusy(false);
    if (!r.ok) return toast(label('error', r.error.code));
    if (r.data.authorizeUrl) {
      window.location.href = r.data.authorizeUrl;
      return;
    }
    form.reset();
    toast(m.outside_added({ name: r.data.server.name }));
    data.reload();
  };
  const servers = data.result?.ok ? data.result.data.servers : [];
  const [joining, setJoining] = useState<string | null>(null);
  const join = async (provider: string) => {
    setJoining(provider);
    const r = await connectOfficial(
      provider,
      servers.find((s) => s.name === provider),
    );
    setJoining(null);
    if (!r.ok) toast(label('error', r.code));
  };
  // 096: the providers' own servers, one click each; the address form stays for any other.
  const official = Object.keys(OFFICIAL_MCP).filter(
    (p) => !servers.some((s) => s.name === p && s.status === 'active'),
  );
  return (
    <section className="block" aria-labelledby="outside-title">
      <div className="block-head">
        <h2 id="outside-title">{m.outside_title()}</h2>
        <p>{m.outside_intro()}</p>
      </div>
      {official.length > 0 && (
        <div className="official-mcp" aria-label={m.outside_official()}>
          <h3>{m.outside_official()}</h3>
          <ul>
            {official.map((p) => (
              <li key={p}>
                <ToolMark name={p} size={18} />
                <span>{toolName(p)}</span>
                <button
                  type="button"
                  className="btn btn-ghost btn-xs"
                  disabled={joining !== null}
                  onClick={() => void join(p)}
                >
                  {joining === p ? m.connections_checking() : m.outside_connect()}
                </button>
              </li>
            ))}
          </ul>
          <p className="small soft">{m.outside_official_hint()}</p>
        </div>
      )}
      {servers.length > 0 && (
        <div className="grid-cards">
          {servers.map((s) => (
            <ServerCard key={s.id} server={s} onChange={data.reload} />
          ))}
        </div>
      )}
      <form className="card outside-add" onSubmit={add}>
        <h3>{m.outside_add_title()}</h3>
        <div className="outside-fields">
          <label>
            <span>{m.outside_name()}</span>
            <input
              name="name"
              required
              pattern="[a-z0-9][a-z0-9\-]{0,39}"
              placeholder={m.outside_name_example()}
              autoComplete="off"
              spellCheck={false}
            />
          </label>
          <label>
            <span>{m.outside_url()}</span>
            <input
              name="url"
              type="url"
              required
              placeholder={m.outside_url_example()}
              autoComplete="off"
              spellCheck={false}
            />
          </label>
          <label>
            <span>{m.outside_key()}</span>
            <input name="key" type="password" autoComplete="off" />
          </label>
        </div>
        <p className="small soft">{m.outside_add_hint()}</p>
        <div>
          <Button variant="primary" type="submit" disabled={busy}>
            {m.outside_add()}
          </Button>
        </div>
      </form>
    </section>
  );
}

function ServerCard({
  server,
  onChange,
}: Readonly<{ server: OutsideServer; onChange: () => void }>) {
  const toast = useToast();
  const [tools, setTools] = useState<OutsideTool[] | null>(null);
  const [confirming, setConfirming] = useState(false);
  const setAccess = async (access: Access) => {
    const r = await api(`/v1/outside/${server.id}`, { method: 'PUT', body: { access } });
    if (!r.ok) return toast(label('error', r.error.code));
    toast(m.outside_access_saved());
    setTools(null);
    onChange();
  };
  const show = async () => {
    const r = await api<{ tools: OutsideTool[] }>(`/v1/outside/${server.id}/tools`);
    if (!r.ok) return toast(label('error', r.error.code));
    setTools(r.data.tools);
  };
  const remove = async () => {
    const r = await api(`/v1/outside/${server.id}`, { method: 'DELETE' });
    if (!r.ok) return toast(label('error', r.error.code));
    toast(m.outside_removed({ name: server.name }));
    onChange();
  };
  return (
    <article className="card tool-card">
      <header className="tool-head">
        <h3>{server.name}</h3>
        <StateText tone={server.status === 'active' ? 'healthy' : 'warning'}>
          {server.status === 'active' ? AUTH[server.auth]() : m.outside_pending()}
        </StateText>
      </header>
      <p className="small mute outside-url">{server.url}</p>
      <div className="outside-access">
        <span className="small soft">{m.outside_access_label()}</span>
        <Segments<Access>
          value={server.access}
          onChange={(v) => void setAccess(v)}
          label={m.outside_access_label()}
          items={[
            { value: 'read', label: m.outside_access_read() },
            { value: 'propose', label: m.outside_access_propose() },
            { value: 'act', label: m.outside_access_act() },
          ]}
        />
      </div>
      <p className="small soft">
        {m.outside_last({ when: server.lastUsedAt ? when(server.lastUsedAt) : m.never() })}
      </p>
      {tools ? (
        <ul className="outside-tools">
          {tools.map((t) => (
            <li key={t.name}>
              <code>{t.name}</code>
              <StateText
                tone={
                  t.allowed === 'yes' ? 'healthy' : t.allowed === 'proposal' ? 'warning' : 'idle'
                }
              >
                {ALLOWED[t.allowed]()}
              </StateText>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="tool-cut">
        {!tools && !confirming && server.status === 'active' && (
          <Button size="sm" onClick={() => void show()}>
            {m.outside_show_tools()}
          </Button>
        )}
        {confirming ? (
          <>
            <span className="small">{m.outside_remove_confirm()}</span>
            <Button size="sm" onClick={() => void remove()}>
              {m.outside_remove()}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>
              {m.form_cancel()}
            </Button>
          </>
        ) : (
          <Button size="sm" variant="ghost" onClick={() => setConfirming(true)}>
            {m.outside_remove()}
          </Button>
        )}
      </div>
    </article>
  );
}
