import { createFileRoute } from '@tanstack/react-router';
import { Shell } from '@/features/shell/Shell';
import { DOT, STATE, type TaskView } from '@/features/tasks/Tasks';
import { Card, PageHead } from '@/features/shell/ui';
import { useApi, type ConnectionView, type ProjectView } from '@/lib/api';
import { label, when } from '@/lib/labels';
import * as m from '@/paraglide/messages.js';
import { ProjectMark, StateText, type Tone } from '@/ui/kit';
import { projectHue } from '@/ui/hue';

export const Route = createFileRoute('/planning')({
  component: () => (
    <Shell section="planning">
      <Planning />
    </Shell>
  ),
});

interface Summary {
  summary: boolean;
  summaryHour: number;
}

/** One project's open tasks, in the order the routine takes them (056). */
function ProjectPlan({ project }: Readonly<{ project: ProjectView }>) {
  const data = useApi<{ tasks: TaskView[] }>(`/v1/projects/${project.id}/tasks`);
  if (!data.result) return null;
  if (!data.result.ok)
    return (
      <Card title={project.name} icon="folder">
        <p className="mute small">{label('error', data.result.error.code)}</p>
      </Card>
    );
  const open = data.result.data.tasks.filter((t) =>
    ['ready', 'scheduled', 'running', 'returned'].includes(t.state),
  );
  if (open.length === 0) return null;
  return (
    <Card title={project.name} icon="folder">
      <ol className="plan-list">
        {open.map((t) => (
          <li key={t.number}>
            <ProjectMark name={project.name} hue={projectHue(project.id)} small />
            <a href={`?tache=${project.id}-${t.number}`}>
              <span className="figures mute">#{t.number}</span> {t.title}
            </a>
            <span className="plan-meta">
              {t.due && <span className="mute small">{when(t.due)}</span>}
              <StateText tone={DOT[t.state] as Tone}>{STATE[t.state]()}</StateText>
            </span>
          </li>
        ))}
      </ol>
    </Card>
  );
}

/**
 * Planning (066): the open tasks of every project, in the order the agent takes them, with their
 * due dates. Slots and the calendar view come in 075 and 076.
 */
function Planning() {
  const projects = useApi<{ projects: ProjectView[] }>('/v1/projects');
  const summary = useApi<Summary>('/v1/summary');
  const connections = useApi<{ connections: ConnectionView[] }>('/v1/connections');
  const list = projects.result?.ok ? projects.result.data.projects : [];
  // Tasks live on the code host: without one connected there is nothing to read, said once.
  const noCodeHost =
    connections.result?.ok &&
    !connections.result.data.connections.some((c) => c.kind === 'code_host');
  return (
    <>
      <PageHead
        title={m.nav_planning()}
        intro={
          summary.result?.ok && summary.result.data.summary
            ? m.planning_intro_summary({ hour: String(summary.result.data.summaryHour) })
            : m.planning_intro()
        }
      />
      {!projects.result && <p className="mute">{m.loading()}</p>}
      {projects.result?.ok && list.length === 0 && <p className="notice">{m.planning_empty()}</p>}
      {noCodeHost && list.length > 0 && (
        <p className="notice">
          {m.planning_no_code_host()}{' '}
          <a className="link" href="/connections">
            {m.nav_tools()}
          </a>
        </p>
      )}
      {connections.result?.ok &&
        !noCodeHost &&
        list.map((p) => <ProjectPlan key={p.id} project={p} />)}
    </>
  );
}
