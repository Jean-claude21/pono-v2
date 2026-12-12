import { createFileRoute } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { ProjectDev } from '@/features/projects/ProjectDev';
import { ProjectFiles } from '@/features/projects/ProjectFiles';
import { ProjectManifest } from '@/features/projects/ProjectManifest';
import { ProjectServices, SignalsCard } from '@/features/capabilities/Uses';
import { ErrorsLink } from '@/features/capabilities/ErrorsLink';
import { InstructionsCard } from '@/features/rules/Rules';
import { ProjectPlan, type PlanPart } from '@/features/projects/ProjectPlan';
import { RemoveProject } from '@/features/projects/RemoveProject';
import { ProjectServer } from '@/features/projects/ProjectServer';
import { ProjectAgent } from '@/features/projects/ProjectAgent';
import { ProjectBackups, ProjectNetwork } from '@/features/projects/ProjectSafety';
import { ProjectKeys } from '@/features/projects/ProjectKeys';
import { ProjectIncidents } from '@/features/projects/ProjectIncidents';
import { TaskSource } from '@/features/tasks/TaskSource';
import { ProjectVariables } from '@/features/projects/ProjectVariables';
import { ProjectBusiness } from '@/features/projects/ProjectBusiness';
import { ProjectGoals } from '@/features/projects/ProjectGoals';
import { ProjectVisits } from '@/features/projects/ProjectVisits';
import { Releases } from '@/features/releases/Releases';
import { TaskViews } from '@/features/tasks/TaskViews';
import { Tabs, TabsIndicator, TabsList, TabsPanel, TabsTab } from '@/ui/parts';
import { ADD_EVENT, Shell } from '@/features/shell/Shell';
import { ProjectVersions } from '@/features/projects/ProjectVersions';
import { Icon, PageHead, StateDot, Loading } from '@/features/shell/ui';
import { BuildCard } from '@/features/plans/PlanByUse';
import { Roadmap } from '@/features/roadmap/Roadmap';
import { api, useApi, type DeploymentView, type JournalLine, type ProjectView } from '@/lib/api';
import { ago, label, when } from '@/lib/labels';
import * as m from '@/paraglide/messages.js';

export const Route = createFileRoute('/projects/$projectId')({
  component: function ProjectPage() {
    const { projectId } = Route.useParams();
    const [name, setName] = useState<string | undefined>(undefined);
    return (
      <Shell section="home" crumb={name}>
        <Project id={projectId} onName={setName} />
      </Shell>
    );
  },
});

interface Detail {
  project: ProjectView;
  deployments: DeploymentView[];
  journal: JournalLine[];
}

/** The project's tabs (067); old addresses (#variables, #dev…) open the right one. */
type Tab =
  'overview' | 'roadmap' | 'tasks' | 'releases' | 'sandbox' | 'settings' | 'visits' | 'journal';
const TAB_OF_HASH: Record<string, Tab> = {
  overview: 'overview',
  roadmap: 'roadmap',
  tasks: 'tasks',
  releases: 'releases',
  dev: 'sandbox',
  sandbox: 'sandbox',
  variables: 'settings',
  manifest: 'settings',
  settings: 'settings',
  visits: 'visits',
  journal: 'journal',
};

function deployState(status: string): string {
  if (status === 'failed') return 'failing';
  if (status === 'succeeded') return 'healthy';
  return 'warning';
}

/**
 * A project (045, 067): its state and the one gesture that matters now at the top, then tabs:
 * overview, tasks, releases, sandbox, settings, visits, journal.
 */
function Project({ id, onName }: Readonly<{ id: string; onName: (name: string) => void }>) {
  const detail = useApi<Detail>(`/v1/projects/${id}`);
  const path = useApi<{ verdict: string }>(`/v1/projects/${id}/path`);
  const [busy, setBusy] = useState(false);
  const [keysMade, setKeysMade] = useState(0);
  const [onlineNote, setOnlineNote] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const [tab, setTab] = useState<Tab>(() =>
    typeof window === 'undefined'
      ? 'overview'
      : (TAB_OF_HASH[window.location.hash.slice(1)] ?? 'overview'),
  );
  const name = detail.result?.ok ? detail.result.data.project.name : null;
  useEffect(() => {
    if (name) onName(name);
  }, [name, onName]);

  // An in-page link to #variables, #dev… changes the tab without reloading.
  useEffect(() => {
    const onHash = () => {
      const next = TAB_OF_HASH[window.location.hash.slice(1)];
      if (next) setTab(next);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  const reveal = (next: Tab) => {
    setTab(next);
    window.history.replaceState(null, '', `#${next}`);
    // 110: the rail's « Ce projet » follows (replaceState fires no hashchange).
    window.dispatchEvent(new Event('pono:part'));
  };
  if (!detail.result) return <Loading />;
  if (!detail.result.ok)
    return <p className="notice">{label('error', detail.result.error.code)}</p>;
  const { project, deployments, journal } = detail.result.data;
  const waiting = path.result?.ok && path.result.data.verdict === 'release_waiting';

  const refresh = async () => {
    setBusy(true);
    await api(`/v1/projects/${id}/refresh`, { method: 'POST' });
    setBusy(false);
    detail.reload();
    path.reload();
  };
  // The site at the connected hosting, linked to the repository (D-037).
  const putOnline = async () => {
    setBusy(true);
    setOnlineNote(null);
    const result = await api<{ productionUrl: string | null; productionBuilt?: boolean }>(
      `/v1/projects/${id}/online`,
      { method: 'POST' },
    );
    setBusy(false);
    if (!result.ok) {
      setOnlineNote(
        result.error.code === 'release.no_hosting'
          ? m.project_online_no_hosting()
          : label('error', result.error.code),
      );
      return;
    }
    setOnlineNote(
      result.data.productionBuilt === false
        ? m.releases_first_build()
        : m.project_online_done({ url: result.data.productionUrl ?? '—' }),
    );
    detail.reload();
  };

  // The one gesture that matters now, in the head (045); then a change to ask for (098).
  const open = project.productionUrl ? (
    <a
      className="btn btn-ghost btn-sm"
      href={project.productionUrl}
      target="_blank"
      rel="noreferrer"
    >
      <Icon name="external" />
      {m.project_open_production()}
    </a>
  ) : null;
  const primary = waiting ? (
    <button type="button" className="btn btn-primary btn-sm" onClick={() => reveal('releases')}>
      {m.todo_action_validate()}
    </button>
  ) : project.productionUrl ? (
    <button
      type="button"
      className="btn btn-primary btn-sm"
      onClick={() => window.dispatchEvent(new Event(ADD_EVENT))}
    >
      {m.project_ask_change()}
      <kbd className="kbd">C</kbd>
    </button>
  ) : project.hosting.status !== 'found' ? (
    <button type="button" className="btn btn-primary btn-sm" onClick={putOnline} disabled={busy}>
      <Icon name="rocket" />
      {m.project_put_online()}
    </button>
  ) : null;

  return (
    <>
      <PageHead
        title={
          <span className="row" style={{ gap: 12 }}>
            {project.name}
            <StateDot state={project.state} text={label('state', project.state)} />
          </span>
        }
        intro={
          <>
            <span className="figures">{project.repository}</span>
            {project.refreshedAt
              ? ` · ${m.project_refreshed_at({ when: ago(project.refreshedAt) })}`
              : ''}
          </>
        }
        actions={
          <>
            {open}
            {/* 110: on the plan, the next step is said in its status line, not twice. */}
            {tab !== 'overview' && primary}
            <details className="more">
              <summary
                className="btn btn-ghost btn-sm more-btn"
                aria-label={m.project_more()}
                title={m.project_more()}
              >
                <Icon name="more" />
              </summary>
              <div className="more-menu">
                <button type="button" onClick={refresh} disabled={busy}>
                  {m.project_refresh()}
                </button>
                <a href={`/projects/${id}/handover`}>{m.handover_open()}</a>
                <button type="button" className="danger" onClick={() => setRemoving(true)}>
                  {m.project_remove()}
                </button>
              </div>
            </details>
            <RemoveProject
              projectId={id}
              name={project.name}
              open={removing}
              onOpenChange={setRemoving}
            />
          </>
        }
      />

      {onlineNote && <p className="notice">{onlineNote}</p>}

      <Tabs value={tab} onValueChange={(v) => v && reveal(v as Tab)} className="project-tabs">
        <TabsList aria-label={m.project_tabs()} className="project-tablist">
          <TabsTab value="overview">{m.nav_plan()}</TabsTab>
          <TabsTab value="roadmap">{m.roadmap_title()}</TabsTab>
          <TabsTab value="tasks">{m.tab_tasks()}</TabsTab>
          <TabsTab value="releases">{m.tab_releases()}</TabsTab>
          <TabsTab value="sandbox">{m.tab_sandbox()}</TabsTab>
          <TabsTab value="settings">{m.tab_settings()}</TabsTab>
          <TabsTab value="visits">{m.fold_visits()}</TabsTab>
          <TabsTab value="journal">{m.project_journal()}</TabsTab>
          <TabsIndicator />
        </TabsList>
        <TabsPanel value="overview" className="tab-panel">
          {tab === 'overview' && (
            <>
              <ProjectPlan
                projectId={id}
                onPart={(part: PlanPart) => reveal(part)}
                onAsk={() => window.dispatchEvent(new Event(ADD_EVENT))}
                status={
                  <StateDot
                    state={project.state}
                    text={
                      project.productionUrl
                        ? `${label('state', project.state)} · ${project.productionUrl.replace(/^https?:\/\//u, '')}`
                        : label('state', project.state)
                    }
                  />
                }
              />
              <ProjectVersions projectId={id} onAll={() => reveal('releases')} />
            </>
          )}
          <SignalsCard projectId={id} />
        </TabsPanel>
        <TabsPanel value="roadmap" className="tab-panel">
          {tab === 'roadmap' && <Roadmap projectId={id} />}
        </TabsPanel>
        <TabsPanel value="tasks" className="tab-panel">
          {tab === 'tasks' && (
            <>
              <BuildCard projectId={id} />
              <TaskViews projectId={id} />
            </>
          )}
        </TabsPanel>
        <TabsPanel value="releases" className="tab-panel">
          {tab === 'releases' && <Releases projectId={id} />}
          {deployments.length > 0 && (
            <details className="fold small-fold">
              <summary>
                <Icon name="chevron" />
                <span>{m.project_deployments()}</span>
              </summary>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>{m.col_environment()}</th>
                      <th>{m.col_status()}</th>
                      <th>{m.col_commit()}</th>
                      <th className="num">{m.col_when()}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {deployments.map((d) => (
                      <tr key={`${d.environment}-${d.createdAt}`}>
                        <td>{label('env', d.environment)}</td>
                        <td>
                          <StateDot
                            state={deployState(d.status)}
                            text={label('deploy', d.status)}
                          />
                        </td>
                        <td className="figures tiny">{d.commit?.slice(0, 7) ?? '—'}</td>
                        <td className="num small">{when(d.createdAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          )}
        </TabsPanel>
        <TabsPanel value="sandbox" className="tab-panel">
          {tab === 'sandbox' && (
            <>
              <div className="grid-cards two">
                <ProjectServer projectId={id} />
                <ProjectBackups projectId={id} />
              </div>
              <ProjectDev projectId={id} />
              <ProjectAgent projectId={id} />
            </>
          )}
        </TabsPanel>
        <TabsPanel value="settings" className="tab-panel">
          {tab === 'settings' && (
            <>
              <TaskSource projectId={id} />
              <ProjectKeys projectId={id} onChange={() => setKeysMade((n) => n + 1)} />
              <ProjectVariables key={keysMade} projectId={id} />
              <ProjectNetwork projectId={id} />
              <InstructionsCard
                path={`/v1/projects/${id}/instructions`}
                title={m.rules_project_title()}
                help={m.rules_project_help()}
                placeholder={m.rules_project_placeholder()}
              />
              <ProjectIncidents projectId={id} />
              <ProjectServices projectId={id} />
              <ErrorsLink projectId={id} />
              <ProjectManifest projectId={id} />
              <ProjectFiles projectId={id} />
            </>
          )}
        </TabsPanel>
        <TabsPanel value="visits" className="tab-panel">
          {tab === 'visits' && (
            <>
              <ProjectGoals projectId={id} />
              <ProjectBusiness projectId={id} />
              <ProjectVisits projectId={id} />
            </>
          )}
        </TabsPanel>
        <TabsPanel value="journal" className="tab-panel">
          {journal.length === 0 && <p className="mute small">{m.palette_empty()}</p>}
          <ul className="activity">
            {journal.map((j) => (
              <li key={j.id}>
                <span className="figures">{ago(j.createdAt)}</span>
                <span>
                  {label('action', j.action)}{' '}
                  <span className="mute">· {label('channel', j.channel)}</span>
                </span>
              </li>
            ))}
          </ul>
        </TabsPanel>
      </Tabs>
    </>
  );
}
