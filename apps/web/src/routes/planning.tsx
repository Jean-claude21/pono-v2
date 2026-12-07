import { createFileRoute } from '@tanstack/react-router';
import { Shell } from '@/features/shell/Shell';
import { Card, PageHead } from '@/features/shell/ui';
import { useApi } from '@/lib/api';
import * as m from '@/paraglide/messages.js';
import { ProjectMark } from '@/ui/kit';
import { projectHue } from '@/ui/hue';

export const Route = createFileRoute('/planning')({
  component: () => (
    <Shell section="planning">
      <Planning />
    </Shell>
  ),
});

interface Night {
  waiting: { projectId: string; project: string; number: number; title: string }[];
}
interface Summary {
  summary: boolean;
  summaryHour: number;
}

/** Planning (065): what the routine takes next, project by project. Dates and slots come in 075. */
function Planning() {
  const night = useApi<Night>('/v1/night');
  const summary = useApi<Summary>('/v1/summary');
  const waiting = night.result?.ok ? night.result.data.waiting : [];
  const byProject = new Map<string, Night['waiting']>();
  for (const t of waiting) byProject.set(t.projectId, [...(byProject.get(t.projectId) ?? []), t]);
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
      {!night.result && <p className="mute">{m.loading()}</p>}
      {night.result?.ok && waiting.length === 0 && <p className="notice">{m.planning_empty()}</p>}
      {[...byProject.entries()].map(([projectId, tasks]) => (
        <Card key={projectId} title={tasks[0]!.project} icon="folder">
          <ol className="plan-list">
            {tasks.map((t) => (
              <li key={t.number}>
                <ProjectMark name={t.project} hue={projectHue(projectId)} small />
                <a href={`?tache=${projectId}-${t.number}`}>
                  <span className="figures mute">#{t.number}</span> {t.title}
                </a>
              </li>
            ))}
          </ol>
        </Card>
      ))}
    </>
  );
}
