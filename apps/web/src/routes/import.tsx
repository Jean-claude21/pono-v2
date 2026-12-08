import { createFileRoute } from '@tanstack/react-router';
import { SubNav } from '@/features/shell/SubNav';
import { useState } from 'react';
import { Shell } from '@/features/shell/Shell';
import { api, useApi } from '@/lib/api';
import { ago, label } from '@/lib/labels';
import { nameOf } from '@/lib/providers';
import { Card, Icon, PageHead } from '@/features/shell/ui';
import { Button, StateText } from '@/ui/kit';
import * as m from '@/paraglide/messages.js';

export const Route = createFileRoute('/import')({
  component: () => (
    <Shell section="home" crumb={m.import_title()}>
      <SubNav group="new" current="import" />
      <Import />
    </Shell>
  ),
});

interface Repository {
  fullName: string;
  private: boolean;
  pushedAt: string | null;
  language: string | null;
  hosting: { provider: string; url: string | null } | null;
  live: 'up' | 'down' | 'unknown' | null;
  projectId: string | null;
}
interface Survey {
  repositories: Repository[];
  access: { install: string | null; manage: { account: string; url: string }[] } | null;
}

/** What Pono understood of a repository, in one line (085). */
function Understood({ r }: Readonly<{ r: Repository }>) {
  const bits = [
    r.language,
    r.hosting ? m.import_hosted({ provider: nameOf(r.hosting.provider) }) : null,
  ].filter(Boolean);
  return (
    <span className="import-understood small soft">
      {bits.join(' · ')}
      {r.live === 'up' && <StateText tone="healthy">{m.import_live()}</StateText>}
      {r.live === 'down' && <StateText tone="failing">{m.import_down()}</StateText>}
    </span>
  );
}

/**
 * Import (US3, 085): the repositories with what Pono understood (language, hosting, whether it
 * answers), several at once, and where to allow more on GitHub. Pono then finds the rest itself.
 */
function Import() {
  const repos = useApi<Survey>('/v1/repositories/understood');
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [state, setState] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const list = repos.result?.ok ? repos.result.data.repositories : [];
  const access = repos.result?.ok ? repos.result.data.access : null;
  const q = query.trim().toLowerCase();
  const shown = list.filter((r) => r.fullName.toLowerCase().includes(q));
  const toggle = (name: string) =>
    setPicked((p) => {
      const next = new Set(p);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });

  // One after the other: each import reads the hosting and the database, as a single one does.
  const importPicked = async () => {
    setBusy(true);
    let ok = 0;
    for (const fullName of picked) {
      setState((s) => ({ ...s, [fullName]: 'working' }));
      const result = await api<{ id: string }>('/v1/projects', {
        method: 'POST',
        body: { repository: fullName },
      });
      setState((s) => ({ ...s, [fullName]: result.ok ? 'done' : result.error.code }));
      if (result.ok) ok++;
    }
    setBusy(false);
    setPicked(new Set());
    if (ok === picked.size) window.location.assign('/');
    else repos.reload();
  };

  return (
    <>
      <PageHead title={m.import_title()} intro={m.import_intro()} />
      {!repos.result && <p className="mute mt-lg">{m.loading()}</p>}
      {repos.result && !repos.result.ok && (
        <p className="notice">
          {label('error', repos.result.error.code)}{' '}
          <a className="link" href="/connections">
            {m.connections_title()}
          </a>
        </p>
      )}
      {repos.result?.ok && (
        <Card
          title={m.import_repositories({ count: String(list.length) })}
          icon="folder"
          tools={
            <label className="search-field" style={{ minWidth: 200 }}>
              <Icon name="search" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={m.projects_search()}
                aria-label={m.projects_search()}
              />
            </label>
          }
          foot={
            access && (access.install || access.manage.length) ? (
              <>
                {m.import_missing()}{' '}
                <a
                  className="link"
                  href={access.manage[0]?.url ?? access.install ?? ''}
                  target="_blank"
                  rel="noreferrer"
                >
                  {m.import_choose_on_github()}
                </a>
                {access.install && access.manage.length > 0 && (
                  <>
                    {' · '}
                    <a className="link" href={access.install} target="_blank" rel="noreferrer">
                      {m.import_add_account()}
                    </a>
                  </>
                )}
              </>
            ) : undefined
          }
        >
          {shown.length === 0 && <p className="empty">{m.palette_empty()}</p>}
          <ul className="lines import-list">
            {shown.map((r) => {
              const s = state[r.fullName];
              const id = `pick-${r.fullName}`;
              return (
                <li key={r.fullName}>
                  <div className="line-top" style={{ alignItems: 'center' }}>
                    {r.projectId || s === 'done' ? (
                      <Icon name="check" />
                    ) : (
                      <input
                        id={id}
                        type="checkbox"
                        checked={picked.has(r.fullName)}
                        onChange={() => toggle(r.fullName)}
                        disabled={busy}
                      />
                    )}
                    <label htmlFor={id} className="name figures" style={{ fontWeight: 500 }}>
                      {r.fullName}
                    </label>
                    {r.private && <span className="tag">{m.import_private()}</span>}
                    <span className="sub">{ago(r.pushedAt)}</span>
                    {r.projectId ? (
                      <a className="btn btn-ghost btn-xs" href={`/projects/${r.projectId}`}>
                        {m.import_open()}
                      </a>
                    ) : s === 'working' ? (
                      <span className="small mute">{m.import_working()}</span>
                    ) : null}
                  </div>
                  <Understood r={r} />
                  {s && !['working', 'done'].includes(s) && (
                    <p className="small bad">{label('error', s)}</p>
                  )}
                </li>
              );
            })}
          </ul>
          <div className="import-bar">
            <Button
              variant="primary"
              onClick={() => void importPicked()}
              disabled={busy || picked.size === 0}
            >
              {picked.size > 1
                ? m.import_action_many({ count: String(picked.size) })
                : m.import_action()}
            </Button>
            <span className="small mute">{m.import_after()}</span>
          </div>
        </Card>
      )}
    </>
  );
}
