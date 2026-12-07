import { useState, type FormEvent } from 'react';
import { Icon } from '@/features/shell/ui';
import { useToast } from '@/features/shell/toast';
import { api, useApi } from '@/lib/api';
import { label, when } from '@/lib/labels';
import * as m from '@/paraglide/messages.js';
import { projectHue } from '@/ui/hue';
import { Button, ProjectMark } from '@/ui/kit';

type Use =
  'tasks' | 'errors' | 'deploys' | 'mail' | 'payments' | 'visits' | 'marketing' | 'database';

interface ToolsView {
  uses: {
    usage: Use;
    account: { provider: string; source: 'account' | 'connection' } | null;
    projects: { projectId: string; provider: string }[];
  }[];
  tools: {
    provider: string;
    kind: string | null;
    connectionId: string | null;
    connectedAt: string | null;
    guide: boolean | null;
    signal: boolean | null;
    uses: Use[];
    projects: string[];
    lastUsedAt: string | null;
  }[];
  projects: { id: string; name: string }[];
}

const USE: Record<Use, () => string> = {
  tasks: m.tools_use_tasks,
  errors: m.tools_use_errors,
  deploys: m.tools_use_deploys,
  mail: m.tools_use_mail,
  payments: m.tools_use_payments,
  visits: m.tools_use_visits,
  marketing: m.tools_use_marketing,
  database: m.tools_use_database,
};

/** Names offered as you type; any other name is accepted (a tool may come before its connection). */
const KNOWN = [
  'github',
  'linear',
  'sentry',
  'glitchtip',
  'coolify',
  'vercel',
  'netlify',
  'cloudflare',
  'resend',
  'postmark',
  'brevo',
  'stripe',
  'paddle',
  'umami',
  'plausible',
  'posthog',
  'mailchimp',
  'neon',
  'supabase',
];

/**
 * « For …, I use … » (077, D-083): one line per use, the account's tool and each project's
 * exception, then a card per tool. A change here is what the agent reads with its next task.
 */
export function ToolsByUse() {
  const data = useApi<ToolsView>('/v1/tools');
  const toast = useToast();
  if (!data.result?.ok) return null;
  const view = data.result.data;
  const names = new Map(view.projects.map((p) => [p.id, p.name]));
  const save = async (usage: Use, provider: string | null, projectId?: string) => {
    const r = await api(`/v1/tools/${usage}`, {
      method: 'PUT',
      body: { provider, ...(projectId ? { projectId } : {}) },
    });
    if (!r.ok) {
      toast(label('error', r.error.code));
      return false;
    }
    toast(m.tools_saved());
    data.reload();
    return true;
  };
  return (
    <>
      <section className="card uses-card" aria-labelledby="uses-title">
        <header className="card-head">
          <h2 id="uses-title">{m.tools_uses_title()}</h2>
        </header>
        <p className="small soft">{m.tools_uses_intro()}</p>
        <datalist id="known-tools">
          {KNOWN.map((k) => (
            <option key={k} value={k} />
          ))}
        </datalist>
        <ul className="uses">
          {view.uses.map((u) => (
            <UseRow
              key={`${u.usage}:${u.account?.provider ?? ''}`}
              use={u}
              names={names}
              projects={view.projects}
              save={save}
            />
          ))}
        </ul>
      </section>
      {view.tools.length > 0 && (
        <section className="block" aria-labelledby="tool-cards">
          <div className="block-head">
            <h2 id="tool-cards">{m.tools_cards_title()}</h2>
            <p>{m.tools_cards_intro()}</p>
          </div>
          <div className="grid-cards">
            {view.tools.map((tool) => (
              <ToolCard key={tool.provider} tool={tool} names={names} onChange={data.reload} />
            ))}
          </div>
        </section>
      )}
    </>
  );
}

function UseRow({
  use,
  names,
  projects,
  save,
}: Readonly<{
  use: ToolsView['uses'][number];
  names: Map<string, string>;
  projects: { id: string; name: string }[];
  save: (usage: Use, provider: string | null, projectId?: string) => Promise<boolean>;
}>) {
  const [adding, setAdding] = useState(false);
  const saved = use.account?.provider ?? '';
  const [value, setValue] = useState(saved);
  const dirty = value.trim() !== saved;
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!dirty) return;
    await save(use.usage, value.trim() || null);
  };
  const addException = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const provider = String(f.get('provider') ?? '').trim();
    const projectId = String(f.get('project') ?? '');
    if (!provider || !projectId) return;
    if (await save(use.usage, provider, projectId)) setAdding(false);
  };
  const free = projects.filter((p) => !use.projects.some((x) => x.projectId === p.id));
  return (
    <li className="use-row">
      <form className="use-main" onSubmit={submit}>
        <label htmlFor={`use-${use.usage}`}>{USE[use.usage]()}</label>
        <input
          id={`use-${use.usage}`}
          name="provider"
          list="known-tools"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => e.key === 'Escape' && setValue(saved)}
          placeholder={m.tools_use_none()}
          autoComplete="off"
          spellCheck={false}
        />
        <span className="use-source small mute">
          {use.account?.source === 'connection' ? m.tools_source_connection() : ''}
        </span>
        {dirty && (
          <Button size="sm" variant="primary" type="submit">
            {m.tools_save()}
          </Button>
        )}
      </form>
      {(use.projects.length > 0 || adding) && (
        <div className="use-exceptions">
          {use.projects.map((x) => (
            <span key={x.projectId} className="use-exception">
              <ProjectMark
                name={names.get(x.projectId) ?? ''}
                hue={projectHue(x.projectId)}
                small
              />
              {m.tools_exception({ project: names.get(x.projectId) ?? '', provider: x.provider })}
              <button
                type="button"
                className="ibtn"
                aria-label={m.tools_exception_remove({ project: names.get(x.projectId) ?? '' })}
                onClick={() => void save(use.usage, null, x.projectId)}
              >
                <Icon name="close" />
              </button>
            </span>
          ))}
          {adding && (
            <form className="use-add" onSubmit={addException}>
              <select name="project" aria-label={m.tools_exception_project()} defaultValue="">
                <option value="" disabled>
                  {m.tools_exception_project()}
                </option>
                {free.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <input
                name="provider"
                list="known-tools"
                aria-label={m.tools_exception_tool()}
                placeholder={m.tools_exception_tool()}
                autoComplete="off"
                spellCheck={false}
              />
              <Button size="sm" type="submit">
                {m.tools_save()}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setAdding(false)}>
                {m.form_cancel()}
              </Button>
            </form>
          )}
        </div>
      )}
      {!adding && free.length > 0 && (
        <button type="button" className="link small use-more" onClick={() => setAdding(true)}>
          {m.tools_exception_add()}
        </button>
      )}
    </li>
  );
}

function ToolCard({
  tool,
  names,
  onChange,
}: Readonly<{
  tool: ToolsView['tools'][number];
  names: Map<string, string>;
  onChange: () => void;
}>) {
  const toast = useToast();
  const [confirming, setConfirming] = useState(false);
  const cut = async () => {
    if (!tool.connectionId) return;
    const r = await api(`/v1/connections/${tool.connectionId}`, { method: 'DELETE' });
    if (!r.ok) return toast(label('error', r.error.code));
    toast(m.tools_cut_done({ provider: tool.provider }));
    onChange();
  };
  const rights = tool.connectionId
    ? [tool.guide ? m.tools_right_guide() : null, tool.signal ? m.tools_right_signal() : null]
        .filter(Boolean)
        .join(' · ') || m.tools_right_none()
    : m.tools_right_none();
  return (
    <article className="card tool-card">
      <header className="tool-head">
        <h3>{tool.provider}</h3>
        <span className={tool.connectionId ? 'need done' : 'need'}>
          {tool.connectionId ? m.tools_method_connected() : m.tools_method_named()}
        </span>
      </header>
      <dl className="tool-facts">
        <dt>{m.tools_fact_uses()}</dt>
        <dd>
          {tool.uses.length ? tool.uses.map((u) => USE[u]()).join(', ') : m.tools_fact_no_project()}
        </dd>
        <dt>{m.tools_fact_rights()}</dt>
        <dd>{rights}</dd>
        <dt>{m.tools_fact_projects()}</dt>
        <dd>
          {tool.projects.length
            ? tool.projects.map((id) => names.get(id)).join(', ')
            : m.tools_fact_no_project()}
        </dd>
        <dt>{m.tools_fact_last()}</dt>
        <dd>{tool.lastUsedAt ? when(tool.lastUsedAt) : m.never()}</dd>
      </dl>
      {tool.connectionId &&
        (confirming ? (
          <div className="tool-cut">
            <span className="small">{m.tools_cut_confirm()}</span>
            <Button size="sm" onClick={() => void cut()}>
              {m.tools_cut()}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>
              {m.form_cancel()}
            </Button>
          </div>
        ) : (
          <div className="tool-cut">
            <Button size="sm" variant="ghost" onClick={() => setConfirming(true)}>
              {m.tools_cut()}
            </Button>
          </div>
        ))}
    </article>
  );
}
