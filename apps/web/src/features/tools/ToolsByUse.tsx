import {
  createContext,
  useContext,
  useEffect,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import { AskTool } from './AllTools';
import { Icon } from '@/features/shell/ui';
import { useToast } from '@/features/shell/toast';
import { ToolChip, hasMark, toolId, toolName } from '@/features/shell/ToolMark';
import { ConnectedTools, ToolPicker } from './ToolPicker';
import { api, useApi } from '@/lib/api';
import { label, when } from '@/lib/labels';
import * as m from '@/paraglide/messages.js';
import { projectHue } from '@/ui/hue';
import { Button, ProjectMark } from '@/ui/kit';

type KnownUse =
  'tasks' | 'errors' | 'deploys' | 'mail' | 'payments' | 'visits' | 'marketing' | 'database';

interface UseView {
  usage: string;
  label?: string;
  custom: boolean;
  account: { provider: string; source: 'account' | 'connection'; note?: string } | null;
  projects: { projectId: string; provider: string; note?: string }[];
}

interface ToolsView {
  uses: UseView[];
  tools: {
    provider: string;
    kind: string | null;
    connectionId: string | null;
    connectedAt: string | null;
    /** Linked through its own MCP server (108). */
    outsideId: string | null;
    guide: boolean | null;
    signal: boolean | null;
    uses: string[];
    projects: string[];
    lastUsedAt: string | null;
  }[];
  projects: { id: string; name: string }[];
}

const USE: Record<KnownUse, () => string> = {
  tasks: m.tools_use_tasks,
  errors: m.tools_use_errors,
  deploys: m.tools_use_deploys,
  mail: m.tools_use_mail,
  payments: m.tools_use_payments,
  visits: m.tools_use_visits,
  marketing: m.tools_use_marketing,
  database: m.tools_use_database,
};

/** A use's name: Pono's for the eight it knows, the person's own for the others. */
function useName(u: { usage: string; label?: string }): string {
  return u.usage in USE ? USE[u.usage as KnownUse]() : (u.label ?? u.usage);
}

/** « Suivi du temps » → suivi-du-temps; a known use's name gives back its key. */
function useSlug(name: string): string {
  const known = (Object.keys(USE) as KnownUse[]).find(
    (k) => USE[k]().toLowerCase() === name.trim().toLowerCase(),
  );
  if (known) return known;
  return name
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, '-')
    .replace(/^-+|-+$/gu, '')
    .slice(0, 40);
}

interface Save {
  (
    usage: string,
    body: { provider: string | null; projectId?: string; label?: string; note?: string | null },
  ): Promise<boolean>;
}

/**
 * « For …, I use … » (077, 092): one line per use with its tool's mark and the person's
 * instruction; uses not chosen yet wait as suggestions; the person adds their own. A change here is
 * what the agent reads with its next task, in every assistant.
 */
/**
 * 113: what a linked tool's card opens under « Réglages »: its account, what it may do (guide,
 * signal) and its instructions. Given by the page that knows the connections.
 */
export const ToolSettings = createContext<((connectionId: string) => ReactNode) | null>(null);

export function ToolsByUse() {
  const data = useApi<ToolsView>('/v1/tools');
  const toast = useToast();
  const { version } = useContext(AskTool);
  const { reload } = data;
  // 108: linked or cut elsewhere on the page.
  useEffect(() => {
    if (version > 0) reload();
  }, [version, reload]);
  if (!data.result?.ok) return null;
  const view = data.result.data;
  const names = new Map(view.projects.map((p) => [p.id, p.name]));
  const save: Save = async (usage, body) => {
    const r = await api(`/v1/tools/${usage}`, { method: 'PUT', body });
    if (!r.ok) {
      toast(label('error', r.error.code));
      return false;
    }
    toast(m.tools_saved());
    data.reload();
    return true;
  };
  const set = view.uses.filter((u) => u.account || u.projects.length > 0);
  const unset = view.uses.filter((u) => !u.account && u.projects.length === 0);
  return (
    <>
      <section className="card uses-card" aria-labelledby="uses-title">
        <header className="card-head">
          <h2 id="uses-title">{m.tools_uses_title()}</h2>
        </header>
        <p className="small soft">{m.tools_uses_intro()}</p>
        <ConnectedTools.Provider
          value={view.tools.filter((t) => t.connectionId ?? t.outsideId).map((t) => t.provider)}
        >
          <ul className="uses">
            {set.map((u) => (
              <UseRow key={u.usage} use={u} names={names} projects={view.projects} save={save} />
            ))}
          </ul>
          <AddUse unset={unset} projects={view.projects} save={save} />
        </ConnectedTools.Provider>
      </section>
      {view.tools.length > 0 && (
        <section className="block" aria-labelledby="tool-cards">
          <div className="block-head">
            <h2 id="tool-cards">{m.tools_cards_title()}</h2>
            <p>{m.tools_cards_intro()}</p>
          </div>
          <div className="grid-cards">
            {view.tools.map((tool) => (
              <ToolCard
                key={tool.provider}
                tool={tool}
                names={names}
                uses={view.uses}
                onChange={data.reload}
              />
            ))}
          </div>
        </section>
      )}
    </>
  );
}

/** The tool field: free text, with the marks Pono knows offered as the person types. */
function NoteInput({ defaultValue }: Readonly<{ defaultValue?: string | undefined }>) {
  return (
    <label className="field use-note-field">
      <span>{m.tools_note_label()}</span>
      <textarea
        name="note"
        rows={2}
        maxLength={600}
        defaultValue={defaultValue}
        placeholder={m.tools_note_placeholder()}
      />
    </label>
  );
}

const read = (e: FormEvent<HTMLFormElement>) => {
  e.preventDefault();
  const f = new FormData(e.currentTarget);
  const text = (k: string) => String(f.get(k) ?? '').trim();
  // A tool Pono draws is filed under its id; any other keeps the person's own wording.
  const typed = text('provider');
  return { text, provider: typed ? (hasMark(typed) ? toolId(typed) : typed) : null };
};

function UseRow({
  use,
  names,
  projects,
  save,
}: Readonly<{
  use: UseView;
  names: Map<string, string>;
  projects: { id: string; name: string }[];
  save: Save;
}>) {
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const edit = async (e: FormEvent<HTMLFormElement>) => {
    const { text, provider } = read(e);
    const ok = await save(use.usage, {
      provider,
      note: text('note') || null,
      ...(use.custom ? { label: useName(use) } : {}),
    });
    if (ok) setEditing(false);
  };
  const addException = async (e: FormEvent<HTMLFormElement>) => {
    const { text, provider } = read(e);
    const projectId = text('project');
    if (!provider || !projectId) return;
    const ok = await save(use.usage, {
      provider,
      projectId,
      note: text('note') || null,
      ...(use.custom ? { label: useName(use) } : {}),
    });
    if (ok) setAdding(false);
  };
  const free = projects.filter((p) => !use.projects.some((x) => x.projectId === p.id));
  return (
    <li className="use-row">
      <div className="use-name">{useName(use)}</div>
      {editing ? (
        <form className="use-edit" onSubmit={edit}>
          <ToolPicker defaultValue={use.account ? toolName(use.account.provider) : ''} />
          <NoteInput defaultValue={use.account?.note} />
          <div className="row">
            <Button size="sm" variant="primary" type="submit">
              {m.tools_save()}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
              {m.form_cancel()}
            </Button>
            {use.account?.source === 'account' && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  void save(use.usage, { provider: null }).then((ok) => ok && setEditing(false))
                }
              >
                {use.custom ? m.tools_remove_use() : m.tools_clear()}
              </Button>
            )}
          </div>
        </form>
      ) : (
        <div className="use-tool">
          {use.account ? (
            <ToolChip name={use.account.provider} />
          ) : (
            <span className="mute small">{m.tools_use_none()}</span>
          )}
          {use.account?.source === 'connection' && (
            <span className="small mute">{m.tools_source_connection()}</span>
          )}
          {use.account?.note && <p className="use-note">{use.account.note}</p>}
          <button
            type="button"
            className="link small use-edit-btn"
            onClick={() => setEditing(true)}
          >
            {m.tools_edit()}
          </button>
          {use.account?.source === 'account' && (
            <button
              type="button"
              className="link small use-edit-btn"
              onClick={() => void save(use.usage, { provider: null })}
            >
              {use.custom ? m.tools_remove_use() : m.tools_remove_short()}
            </button>
          )}
          {!adding && free.length > 0 && (
            <button
              type="button"
              className="link small use-edit-btn"
              onClick={() => setAdding(true)}
            >
              {m.tools_exception_add()}
            </button>
          )}
        </div>
      )}
      {(use.projects.length > 0 || adding) && (
        <div className="use-exceptions">
          {use.projects.map((x) => (
            <span key={x.projectId} className="use-exception" title={x.note}>
              <ProjectMark
                name={names.get(x.projectId) ?? ''}
                hue={projectHue(x.projectId)}
                small
              />
              <span>{names.get(x.projectId)}</span>
              <ToolChip name={x.provider} />
              <button
                type="button"
                className="ibtn"
                aria-label={m.tools_exception_remove({ project: names.get(x.projectId) ?? '' })}
                onClick={() => void save(use.usage, { provider: null, projectId: x.projectId })}
              >
                <Icon name="close" />
              </button>
            </span>
          ))}
          {adding && (
            <form className="use-edit" onSubmit={addException}>
              <div className="use-add">
                <select
                  name="project"
                  aria-label={m.tools_exception_project()}
                  defaultValue=""
                  required
                >
                  <option value="" disabled>
                    {m.tools_exception_project()}
                  </option>
                  {free.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <ToolPicker />
              </div>
              <NoteInput />
              <div className="row">
                <Button size="sm" type="submit">
                  {m.tools_save()}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setAdding(false)}>
                  {m.form_cancel()}
                </Button>
              </div>
            </form>
          )}
        </div>
      )}
    </li>
  );
}

/** A use of the person's own, or one Pono knows and nobody chose yet (092). */
function AddUse({
  unset,
  projects,
  save,
}: Readonly<{ unset: UseView[]; projects: { id: string; name: string }[]; save: Save }>) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    const { text, provider } = read(e);
    const usage = useSlug(text('use'));
    if (!usage || !provider) return;
    const projectId = text('scope');
    const ok = await save(usage, {
      provider,
      label: text('use'),
      note: text('note') || null,
      ...(projectId ? { projectId } : {}),
    });
    if (ok) {
      setOpen(false);
      setName('');
    }
  };
  const start = (use: string) => {
    setName(use);
    setOpen(true);
  };
  return (
    <div className="use-add-block">
      {unset.length > 0 && !open && (
        <p className="use-suggest small">
          <span className="mute">{m.tools_unset()}</span>{' '}
          {unset.map((u) => (
            <button
              key={u.usage}
              type="button"
              className="use-chip"
              onClick={() => start(useName(u))}
            >
              {useName(u)}
            </button>
          ))}
        </p>
      )}
      {open ? (
        <form className="use-edit use-new" onSubmit={submit}>
          <div className="use-add">
            <label className="field">
              <span>{m.tools_add_use_name()}</span>
              <input
                name="use"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={m.tools_add_use_placeholder()}
                required
                maxLength={60}
                autoFocus
              />
            </label>
            <label className="field">
              <span>{m.tools_exception_tool()}</span>
              <ToolPicker />
            </label>
            <label className="field">
              <span>{m.tools_scope()}</span>
              <select name="scope" defaultValue="">
                <option value="">{m.tools_scope_account()}</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <NoteInput />
          <div className="row">
            <Button size="sm" variant="primary" type="submit">
              {m.tools_add_use()}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
              {m.form_cancel()}
            </Button>
          </div>
        </form>
      ) : (
        <Button size="sm" onClick={() => start('')}>
          <Icon name="plus" /> {m.tools_add_use()}
        </Button>
      )}
    </div>
  );
}

function ToolCard({
  tool,
  names,
  uses,
  onChange,
}: Readonly<{
  tool: ToolsView['tools'][number];
  names: Map<string, string>;
  uses: UseView[];
  onChange: () => void;
}>) {
  const toast = useToast();
  const { ask, changed } = useContext(AskTool);
  const [confirming, setConfirming] = useState<'cut' | 'drop' | null>(null);
  const linked = tool.connectionId !== null || tool.outsideId !== null;
  const cut = async () => {
    const path = tool.connectionId
      ? `/v1/connections/${tool.connectionId}`
      : tool.outsideId
        ? `/v1/outside/${tool.outsideId}`
        : null;
    if (!path) return;
    const r = await api(path, { method: 'DELETE' });
    if (!r.ok) return toast(label('error', r.error.code));
    toast(m.tools_cut_done({ provider: toolName(tool.provider) }));
    setConfirming(null);
    onChange();
    changed();
  };
  // 108: out of every use, for the account and every project, in one gesture.
  const drop = async () => {
    const r = await api(`/v1/tools/by-name/${encodeURIComponent(toolId(tool.provider))}`, {
      method: 'DELETE',
    });
    if (!r.ok) return toast(label('error', r.error.code));
    toast(m.tools_dropped({ provider: toolName(tool.provider) }));
    setConfirming(null);
    onChange();
  };
  const rights = tool.connectionId
    ? [tool.guide ? m.tools_right_guide() : null, tool.signal ? m.tools_right_signal() : null]
        .filter(Boolean)
        .join(' · ') || m.tools_right_none()
    : tool.outsideId
      ? m.tools_right_outside()
      : m.tools_right_none();
  const projectNames = tool.projects.map((id) => names.get(id) ?? '');
  const settings = useContext(ToolSettings);
  return (
    <article className="card tool-card">
      <header className="tool-head">
        <h3>
          <ToolChip name={tool.provider} />
        </h3>
        <span className={linked ? 'need done' : 'need'}>
          {linked ? m.tools_method_connected() : m.tools_method_named()}
        </span>
      </header>
      {!linked && <p className="small soft tool-named">{m.tools_named_hint()}</p>}
      <dl className="tool-facts">
        <dt>{m.tools_fact_uses()}</dt>
        <dd>
          {tool.uses.length
            ? tool.uses
                .map((u) => useName(uses.find((x) => x.usage === u) ?? { usage: u }))
                .join(', ')
            : m.tools_fact_no_project()}
        </dd>
        <dt>{m.tools_fact_rights()}</dt>
        <dd>{rights}</dd>
        <dt>{m.tools_fact_projects()}</dt>
        <dd>
          {projectNames.length === 0
            ? m.tools_fact_no_project()
            : projectNames.length > 3
              ? m.names_and_more({
                  names: projectNames.slice(0, 3).join(', '),
                  count: String(projectNames.length - 3),
                })
              : projectNames.join(', ')}
        </dd>
        <dt>{m.tools_fact_last()}</dt>
        <dd>{tool.lastUsedAt ? when(tool.lastUsedAt) : m.never()}</dd>
      </dl>
      {tool.connectionId && settings && (
        <details className="fold-inline tool-settings">
          <summary>{m.tools_settings()}</summary>
          {settings(tool.connectionId)}
        </details>
      )}
      {confirming ? (
        <div className="tool-cut">
          <span className="small">
            {confirming === 'cut' ? m.tools_cut_confirm() : m.tools_drop_confirm()}
          </span>
          <Button size="sm" onClick={() => void (confirming === 'cut' ? cut() : drop())}>
            {confirming === 'cut' ? m.tools_cut() : m.tools_drop()}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setConfirming(null)}>
            {m.form_cancel()}
          </Button>
        </div>
      ) : (
        <div className="tool-cut">
          {!linked && (
            <Button size="sm" variant="primary" onClick={() => ask(tool.provider)}>
              {m.all_tools_link()}
            </Button>
          )}
          {tool.uses.length > 0 && (
            <Button size="sm" variant="ghost" onClick={() => setConfirming('drop')}>
              {m.tools_drop()}
            </Button>
          )}
          {linked && (
            <Button size="sm" variant="ghost" onClick={() => setConfirming('cut')}>
              {m.tools_cut()}
            </Button>
          )}
        </div>
      )}
    </article>
  );
}
