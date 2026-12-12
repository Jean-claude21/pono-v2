import type { ProjectView } from '@/lib/api';
import { label } from '@/lib/labels';
import * as m from '@/paraglide/messages.js';
import { ProjectMark, StateDot, type Tone } from '@/ui/kit';
import { projectHue } from '@/ui/hue';
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '@/ui/parts';
import { Icon } from './ui';

const CURRENT_KEY = 'pono-project';

/** The project the rail speaks of (110): the one open, else the last one opened, else the latest. */
export function currentProjectId(path: string, projects: ProjectView[]): string | null {
  const open = path.startsWith('/projects/') ? path.split('/')[2] : undefined;
  if (open && projects.some((p) => p.id === open)) {
    try {
      window.localStorage.setItem(CURRENT_KEY, open);
    } catch {
      // Without storage, the rail falls back to the latest project.
    }
    return open;
  }
  let kept: string | null = null;
  try {
    kept = window.localStorage.getItem(CURRENT_KEY);
  } catch {
    kept = null;
  }
  if (kept && projects.some((p) => p.id === kept)) return kept;
  return projects[0]?.id ?? null;
}

/**
 * The project switcher and its environments (110), at the top of the rail as in the validated
 * mockup: which project « Ce projet » speaks of, then where it runs (production, dev).
 */
export function ProjectSwitch({
  projects,
  current,
}: Readonly<{ projects: ProjectView[]; current: ProjectView }>) {
  return (
    <div className="switcher rail-text">
      <Menu>
        <MenuTrigger className="proj-switch" title={m.switch_project()}>
          <ProjectMark name={current.name} hue={projectHue(current.id)} />
          <span className="switch-text">
            <strong>{current.name}</strong>
            <small>
              <StateDot tone={current.state as Tone} />
              {label('state', current.state)}
            </small>
          </span>
          <Icon name="expand" />
        </MenuTrigger>
        <MenuContent className="switch-menu">
          {projects.map((p) => (
            <MenuItem
              key={p.id}
              value={p.id}
              onSelect={() => window.location.assign(`/projects/${p.id}`)}
            >
              <ProjectMark name={p.name} hue={projectHue(p.id)} small />
              <span className="switch-name">{p.name}</span>
              <StateDot tone={p.state as Tone} />
            </MenuItem>
          ))}
          <MenuSeparator />
          <MenuItem value="all" onSelect={() => window.location.assign('/projects')}>
            <Icon name="grid" /> {m.rail_all_projects({ count: String(projects.length) })}
          </MenuItem>
          <MenuItem value="new" onSelect={() => window.location.assign('/new')}>
            <Icon name="plus" /> {m.new_title()}
          </MenuItem>
        </MenuContent>
      </Menu>
      <Menu>
        <MenuTrigger className="proj-env" title={m.env_title()}>
          <Icon name="code" />
          <span>{current.productionUrl ? m.env_production() : m.env_dev()}</span>
          <Icon name="expand" />
        </MenuTrigger>
        <MenuContent className="switch-menu">
          <MenuItem
            value="production"
            disabled={!current.productionUrl}
            onSelect={() => current.productionUrl && window.open(current.productionUrl, '_blank')}
          >
            <Icon name="globe" />
            <span className="switch-name">
              {m.env_production()}
              <small>
                {current.productionUrl?.replace(/^https?:\/\//u, '') ?? m.env_not_online()}
              </small>
            </span>
          </MenuItem>
          <MenuItem
            value="dev"
            onSelect={() => window.location.assign(`/projects/${current.id}#sandbox`)}
          >
            <Icon name="server" />
            <span className="switch-name">
              {m.env_dev()}
              <small>{m.env_dev_hint()}</small>
            </span>
          </MenuItem>
        </MenuContent>
      </Menu>
    </div>
  );
}
