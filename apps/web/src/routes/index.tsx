import { createFileRoute } from '@tanstack/react-router';
import { TodoCard } from '@/features/shell/TodoCard';
import { SignalsCard } from '@/features/capabilities/Uses';
import { NightCard } from '@/features/night/Night';
import { Shell } from '@/features/shell/Shell';
import { Start } from '@/features/start/Start';
import { PageHead, StateDot } from '@/features/shell/ui';
import { useApi, type ConnectionView, type ProjectView } from '@/lib/api';
import { ago, label, money } from '@/lib/labels';
import type { UsageView } from '@/lib/usage';
import * as m from '@/paraglide/messages.js';

export const Route = createFileRoute('/')({
  component: () => (
    <Shell section="home">
      <HomePage />
    </Shell>
  ),
});

interface ServersSlots {
  active: number;
  limit: number;
}

/**
 * Home (045): what waits for the person, then their projects, then the month in one line. A new
 * account sees its first steps instead; nothing else competes for attention.
 */
function HomePage() {
  const projects = useApi<{ projects: ProjectView[] }>('/v1/projects');
  const servers = useApi<ServersSlots>('/v1/servers');
  const usage = useApi<UsageView>('/v1/usage');
  const connections = useApi<{ connections: ConnectionView[] }>('/v1/connections');
  const list = projects.result?.ok ? projects.result.data.projects : [];
  const recent = [...list].sort((a, b) =>
    (b.lastCommitAt ?? '').localeCompare(a.lastCommitAt ?? ''),
  );

  return (
    <>
      <PageHead title={m.home_title()} intro={m.home_intro()} />

      {projects.result?.ok && connections.result?.ok && (
        <Start
          hasCodeHost={connections.result.data.connections.some((c) => c.kind === 'code_host')}
          projects={list.length}
        />
      )}

      <TodoCard calm={list.length > 0} />
      <NightCard />
      <SignalsCard />

      <section className="home-projects" aria-label={m.home_projects()}>
        <h2 className="section-title">{m.home_projects()}</h2>
        {!projects.result && <p className="mute">{m.loading()}</p>}
        {projects.result?.ok && list.length === 0 && (
          <p className="notice">
            {m.home_no_project()}{' '}
            <a className="link" href="/new">
              {m.new_title()}
            </a>
          </p>
        )}
        <ul className="project-grid">
          {recent.map((p) => (
            <li key={p.id}>
              <a className="project-tile" href={`/projects/${p.id}`}>
                <span className="project-tile-top">
                  <strong>{p.name}</strong>
                  <StateDot state={p.state} text={label('state', p.state)} />
                </span>
                <span className="sub">
                  {p.productionUrl ? new URL(p.productionUrl).host : label('link', 'missing')}
                  {` · ${ago(p.lastCommitAt)}`}
                </span>
              </a>
            </li>
          ))}
        </ul>
      </section>

      {usage.result?.ok && servers.result?.ok && (
        <p className="home-month">
          {m.home_month({
            amount: money(usage.result.data.total.totalMicros),
            active: String(servers.result.data.active),
            limit: String(servers.result.data.limit),
          })}{' '}
          <a className="link" href="/usage">
            {m.home_month_detail()}
          </a>
        </p>
      )}
    </>
  );
}
