import { useEffect, useState } from 'react';
import { api, useApi } from '@/lib/api';
import * as m from '@/paraglide/messages.js';

export interface LoopCall {
  server: string;
  tool: string;
  arguments: Record<string, unknown>;
}

interface Server {
  id: string;
  name: string;
  status: 'pending' | 'active' | 'failed';
}
interface Tool {
  name: string;
  description: string;
  allowed: 'yes' | 'proposal' | 'no';
}

/** Parses the arguments the person wrote: a JSON object, or null when it is not one. */
type Args = Record<string, unknown> | null;
function parseArgs(text: string): Args {
  if (!text.trim()) return {};
  try {
    const v = JSON.parse(text) as unknown;
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/**
 * The tool a loop calls (125): one of the person's MCP servers, one of its tools that its right
 * allows (« read » keeps the tools that change something out), and its arguments.
 */
export function CallPicker({
  value,
  onChange,
}: Readonly<{ value: LoopCall | null; onChange: (call: LoopCall | null) => void }>) {
  const data = useApi<{ servers: Server[] }>('/v1/outside');
  const servers = data.result?.ok
    ? data.result.data.servers.filter((s) => s.status === 'active')
    : [];
  const [server, setServer] = useState(value?.server ?? '');
  const [tool, setTool] = useState(value?.tool ?? '');
  const [text, setText] = useState(value ? JSON.stringify(value.arguments) : '{}');
  const [tools, setTools] = useState<Tool[]>([]);
  const id = servers.find((s) => s.name === server)?.id;

  useEffect(() => {
    if (!id) return setTools([]);
    void api<{ tools: Tool[] }>(`/v1/outside/${id}/tools`).then((r) =>
      setTools(r.ok ? r.data.tools.filter((t) => t.allowed !== 'no') : []),
    );
  }, [id]);

  const args = parseArgs(text);
  useEffect(() => {
    onChange(server && tool && args ? { server, tool, arguments: args } : null);
  }, [server, tool, text]);

  // Nothing until the person's servers are read: no picker that turns into a notice.
  if (!data.result) return null;
  if (data.result?.ok && servers.length === 0)
    return (
      <p className="small soft">
        {m.loop_new_no_server()}{' '}
        <a className="link" href="/connections#outside">
          {m.loopmap_link_source()}
        </a>
      </p>
    );
  return (
    <div className="loop-new-call">
      <select
        aria-label={m.loop_new_pick_server()}
        value={server}
        onChange={(e) => {
          setServer(e.target.value);
          setTool('');
        }}
      >
        <option value="">{m.loop_new_pick_server()}</option>
        {servers.map((s) => (
          <option key={s.id} value={s.name}>
            {s.name}
          </option>
        ))}
      </select>
      <select
        aria-label={m.loop_new_pick_tool()}
        value={tool}
        disabled={!server}
        onChange={(e) => setTool(e.target.value)}
      >
        <option value="">{m.loop_new_pick_tool()}</option>
        {tools.map((t) => (
          <option key={t.name} value={t.name} title={t.description}>
            {t.name}
          </option>
        ))}
      </select>
      <label className="loop-new-args">
        <span className="small soft">
          {m.loop_new_arguments({ project: '{project}', site: '{site}', title: '{title}' })}
        </span>
        <textarea
          rows={2}
          value={text}
          onChange={(e) => setText(e.target.value)}
          spellCheck={false}
        />
      </label>
      {!args && (
        <p className="small" role="status">
          {m.loop_new_arguments_bad()}
        </p>
      )}
    </div>
  );
}
