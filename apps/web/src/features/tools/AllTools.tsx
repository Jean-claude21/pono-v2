import { createContext, useContext, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useToast } from '@/features/shell/toast';
import { Icon } from '@/features/shell/ui';
import { KNOWN_TOOLS, ToolMark, toolId, toolName } from '@/features/shell/ToolMark';
import { api } from '@/lib/api';
import { label } from '@/lib/labels';
import * as m from '@/paraglide/messages.js';
import { Button } from '@/ui/kit';
import { connectOfficial, OFFICIAL_MCP, type McpServer } from './officialMcp';

/**
 * One gesture for every tool on the page (108): « Relier » from a tool's card or from the list
 * below opens the right way in, and a change anywhere refreshes the parts that show it.
 */
export interface ToolAsk {
  /** The tool asked for, and a turn so that asking twice opens it twice. */
  asked: { id: string; turn: number } | null;
  ask: (id: string) => void;
  /** Grows each time a tool is linked or cut, for the parts that read their own data. */
  version: number;
  changed: () => void;
}

export const AskTool = createContext<ToolAsk>({
  asked: null,
  ask: () => undefined,
  version: 0,
  changed: () => undefined,
});

export function useToolAsk(): ToolAsk {
  const [asked, setAsked] = useState<ToolAsk['asked']>(null);
  const [version, setVersion] = useState(0);
  return useMemo(
    () => ({
      asked,
      ask: (id: string) => setAsked((a) => ({ id: toolId(id), turn: (a?.turn ?? 0) + 1 })),
      version,
      changed: () => setVersion((v) => v + 1),
    }),
    [asked, version],
  );
}

/** How a tool comes in: a key Pono uses itself, its own server in one click, or an address. */
type Way = 'key' | 'official' | 'address';

interface Row {
  id: string;
  name: string;
  way: Way;
  linked: boolean;
  outsideId: string | null;
}

const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[\s._-]+/gu, '');

const WAY: Record<Way, () => string> = {
  key: m.all_tools_way_key,
  official: m.all_tools_way_official,
  address: m.all_tools_way_address,
};

/**
 * Every tool Pono knows, at the foot of Connexions (108): each linked once for the account, then
 * offered first in every use and every project. A tool Pono reads with a key opens its card above;
 * a tool with its own MCP server is one click; any other takes its server's address, or stays a
 * name the agent reads.
 */
export function AllTools({
  keyed,
  connected,
  servers,
}: Readonly<{
  /** The services Pono reads with a key (the cards above). */
  keyed: string[];
  /** Those of them already connected. */
  connected: string[];
  /** The person's MCP servers. */
  servers: (McpServer & { name: string })[];
}>) {
  const { asked } = useContext(AskTool);
  const [query, setQuery] = useState('');
  const rows = useMemo<Row[]>(() => {
    // A tool of the person's own, asked from its card, gets its row too.
    const own = asked && /^[a-z0-9][a-z0-9-]{0,39}$/u.test(asked.id) ? [asked.id] : [];
    const ids = [
      ...new Set([...keyed, ...Object.keys(OFFICIAL_MCP), ...KNOWN_TOOLS, ...own].map(toolId)),
    ].filter((id) => id !== 'umami-self');
    // 139: a service read with a key has its card above, by kind; here only the others.
    return ids
      .filter((id) => !keyed.includes(id))
      .map((id) => {
        const server = servers.find((s) => s.name === id && s.status === 'active');
        const way: Way = keyed.includes(id) ? 'key' : OFFICIAL_MCP[id] ? 'official' : 'address';
        return {
          id,
          name: toolName(id),
          way,
          linked: connected.includes(id) || server !== undefined,
          outsideId: server?.id ?? null,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [keyed, connected, servers, asked]);
  // Asked from a tool's card: the search shows it.
  useEffect(() => {
    if (asked && rows.some((r) => r.id === asked.id && r.way !== 'key')) setQuery('');
  }, [asked, rows]);
  const q = fold(query);
  const shown = q ? rows.filter((r) => fold(r.name).includes(q)) : rows;
  const linked = rows.filter((r) => r.linked).length;
  return (
    <section className="block" aria-labelledby="all-tools-title" id="all-tools">
      <div className="block-head">
        <h2 id="all-tools-title">{m.all_tools_title()}</h2>
        <span className="need">
          {m.all_tools_count({ linked: String(linked), total: String(rows.length) })}
        </span>
        <p>{m.all_tools_intro()}</p>
      </div>
      <div className="all-tools">
        <label className="all-tools-search">
          <Icon name="search" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={m.all_tools_search()}
            aria-label={m.all_tools_search()}
            autoComplete="off"
            spellCheck={false}
          />
        </label>
        {shown.length === 0 ? (
          <p className="small soft all-tools-empty">{m.all_tools_none({ name: query.trim() })}</p>
        ) : (
          <ul>
            {shown.map((r) => (
              <ToolRow key={r.id} row={r} servers={servers} />
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function ToolRow({
  row,
  servers,
}: Readonly<{ row: Row; servers: (McpServer & { name: string })[] }>) {
  const { asked, ask, changed } = useContext(AskTool);
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const id = `tool-row-${row.id}`;
  useEffect(() => {
    if (!asked || asked.id !== row.id || row.way === 'key') return;
    if (row.way === 'address' && !row.linked) setOpen(true);
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [asked, row.id, row.way, row.linked, id]);

  const official = async () => {
    setBusy(true);
    const r = await connectOfficial(
      row.id,
      servers.find((s) => s.name === row.id),
    );
    setBusy(false);
    if (!r.ok) toast(label('error', r.code));
  };
  const add = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const key = String(f.get('key') ?? '').trim();
    setBusy(true);
    const r = await api<{ authorizeUrl: string | null }>('/v1/outside', {
      method: 'POST',
      body: { name: row.id, url: String(f.get('url') ?? '').trim(), ...(key ? { key } : {}) },
    });
    setBusy(false);
    if (!r.ok) return toast(label('error', r.error.code));
    if (r.data.authorizeUrl) {
      window.location.href = r.data.authorizeUrl;
      return;
    }
    setOpen(false);
    toast(m.outside_added({ name: row.name }));
    changed();
  };
  const cut = async () => {
    if (!row.outsideId) return;
    const r = await api(`/v1/outside/${row.outsideId}`, { method: 'DELETE' });
    if (!r.ok) return toast(label('error', r.error.code));
    toast(m.tools_cut_done({ provider: row.name }));
    changed();
  };

  return (
    <li id={id} className={asked?.id === row.id ? 'is-asked' : undefined}>
      <div className="all-tools-line">
        <span className="all-tools-name">
          <ToolMark name={row.id} size={20} />
          <strong>{row.name}</strong>
        </span>
        <span className="small mute all-tools-way">{WAY[row.way]()}</span>
        <span className={row.linked ? 'need done' : 'need'}>
          {row.linked ? m.tools_method_connected() : m.all_tools_not_linked()}
        </span>
        <span className="all-tools-act">
          {row.linked ? (
            row.outsideId ? (
              <Button size="sm" variant="ghost" onClick={() => void cut()}>
                {m.tools_cut()}
              </Button>
            ) : null
          ) : row.way === 'key' ? (
            <Button size="sm" variant="ghost" onClick={() => ask(row.id)}>
              {m.all_tools_link()}
            </Button>
          ) : row.way === 'official' ? (
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => void official()}>
              {busy ? m.connections_checking() : m.connections_sign_in({ name: row.name })}
            </Button>
          ) : (
            !open && (
              <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>
                {m.all_tools_link()}
              </Button>
            )
          )}
        </span>
      </div>
      {open && !row.linked && (
        <form className="all-tools-form" onSubmit={add}>
          <p className="small soft">{m.all_tools_address_hint({ name: row.name })}</p>
          <div className="outside-fields all-tools-fields">
            <label>
              <span>{m.outside_url()}</span>
              <input
                name="url"
                type="url"
                required
                placeholder={m.all_tools_url_example()}
                autoComplete="off"
                spellCheck={false}
              />
            </label>
            <label>
              <span>{m.outside_key()}</span>
              <input name="key" type="password" autoComplete="off" />
            </label>
          </div>
          <div className="row">
            <Button size="sm" variant="primary" type="submit" disabled={busy}>
              {busy ? m.connections_checking() : m.all_tools_link()}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
              {m.form_cancel()}
            </Button>
          </div>
        </form>
      )}
    </li>
  );
}
