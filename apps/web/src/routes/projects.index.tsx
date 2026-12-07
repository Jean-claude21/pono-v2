import { createFileRoute } from '@tanstack/react-router';
import { Shell } from '@/features/shell/Shell';
import { PageHead } from '@/features/shell/ui';
import { useApi, type ProjectView } from '@/lib/api';
import { ago, label } from '@/lib/labels';
import * as m from '@/paraglide/messages.js';
import { ProjectMark, StateText, type Tone } from '@/ui/kit';
import { projectHue } from '@/ui/hue';

export const Route = createFileRoute('/projects/')({
  component: () => (
    <Shell section="home" crumb={m.rail_projects()}>
      <Projects />
    </Shell>
  ),
});

/** Every project as a card (067): its mark, its state, its production and its last change. */
function Projects() {
  const data = useApi<{ projects: ProjectView[] }>('/v1/projects');
  const list = data.result?.ok ? data.result.data.projects : [];
  return (
    <>
      <PageHead
        title={m.rail_projects()}
        intro={m.projects_intro()}
        actions={
          <a className="btn btn-primary btn-sm" href="/new">
            {m.new_title()}
          </a>
        }
      />
      {!data.result && <p className="mute">{m.loading()}</p>}
      {data.result?.ok && list.length === 0 && <p className="notice">{m.home_no_project()}</p>}
      <ul className="project-cards">
        {list.map((p) => (
          <li key={p.id}>
            <a href={`/projects/${p.id}`}>
              <span className="project-card-top">
                <ProjectMark name={p.name} hue={projectHue(p.id)} />
                <strong>{p.name}</strong>
              </span>
              <StateText tone={p.state as Tone}>{label('state', p.state)}</StateText>
              <span className="mute small">
                {p.productionUrl ? new URL(p.productionUrl).host : label('link', 'missing')}
              </span>
              <span className="mute small">{ago(p.lastCommitAt)}</span>
            </a>
          </li>
        ))}
      </ul>
    </>
  );
}
