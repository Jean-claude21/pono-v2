import { useEffect, useState, type ReactNode } from 'react';
import { api, useApi, type Me, type ProjectView } from '@/lib/api';
import { label } from '@/lib/labels';
import * as m from '@/paraglide/messages.js';
import {
  Dialog,
  DialogBackdrop,
  DialogContent,
  DialogTitle,
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
} from '@/ui/parts';
import { Home } from '@/features/home/Home';
import { LocaleSwitch } from './LocaleSwitch';
import { Palette, type Destination, type PaletteAction } from './Palette';
import { currentProjectId, ProjectSwitch } from './ProjectSwitch';
import { QuickAdd } from './QuickAdd';
import { useShortcuts } from './shortcuts';
import { SignIn } from './SignIn';
import { TaskDrawer } from './TaskDrawer';
import { ToastProvider } from './toast';
import { Icon, type IconName, Loading } from './ui';

/**
 * Where a page belongs (065): the four entries (desk, decide, planning, journal), then tools and
 * settings, the new-project flow and the operator's page.
 */
export type Section =
  | 'home'
  | 'decide'
  | 'planning'
  | 'journal'
  | 'new'
  | 'assistants'
  | 'connections'
  | 'skills'
  | 'loops'
  | 'account'
  | 'admin';

interface Item {
  label: string;
  href: string;
  section: Section;
  icon: IconName;
  keys?: string;
  count?: number | undefined;
}

/** The project's own entries (110): each opens a part of the project page, by its address. */
const PROJECT_PARTS: { tab: string; icon: IconName; label: () => string }[] = [
  { tab: 'overview', icon: 'grid', label: () => m.nav_overview() },
  { tab: 'roadmap', icon: 'calendar', label: () => m.roadmap_title() },
  { tab: 'releases', icon: 'rocket', label: () => m.tab_releases() },
  { tab: 'visits', icon: 'chart', label: () => m.fold_visits() },
  { tab: 'sandbox', icon: 'server', label: () => m.tab_sandbox() },
  { tab: 'settings', icon: 'settings', label: () => m.tab_settings() },
  { tab: 'journal', icon: 'book', label: () => m.project_journal() },
];

interface Slots {
  active: number;
  limit: number;
}

type Theme = 'light' | 'dark' | 'system';
const THEME_KEY = 'pono-theme';

function readStored(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}
function store(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Without storage the choice lasts for this page only.
  }
}

/** Light, dark or the computer's choice (D-022, 065), kept for the person. */
export function useTheme() {
  const [theme, setTheme] = useState<Theme>('system');
  useEffect(() => {
    const stored = readStored(THEME_KEY);
    setTheme(stored === 'light' || stored === 'dark' ? stored : 'system');
  }, []);
  const choose = (next: Theme) => {
    if (next === 'system') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = next;
    store(THEME_KEY, next);
    setTheme(next);
  };
  const isDark = () =>
    document.documentElement.dataset.theme
      ? document.documentElement.dataset.theme === 'dark'
      : window.matchMedia('(prefers-color-scheme: dark)').matches;
  return { theme, choose, flip: () => choose(isDark() ? 'light' : 'dark') };
}

function NavLink({ item, current }: Readonly<{ item: Item; current: boolean }>) {
  return (
    <a href={item.href} title={item.label} aria-current={current ? 'page' : undefined}>
      <Icon name={item.icon} />
      <span className="rail-text">{item.label}</span>
      {item.count ? <span className="rail-count">{item.count}</span> : null}
    </a>
  );
}

interface RunningJob {
  projectId: string;
  number: number;
}

function PlanRing({ slots, job }: Readonly<{ slots: Slots; job: RunningJob | null }>) {
  const ratio = slots.limit > 0 ? Math.min(1, slots.active / slots.limit) : 0;
  const circumference = 2 * Math.PI * 15;
  return (
    // 073: while Pono's launch runs, the line opens the agent at work, live.
    <a
      className="plan-card"
      href={job ? `?tache=${job.projectId}-${job.number}` : '/servers'}
      title={job ? m.rail_agent_open() : m.rail_plan_title()}
    >
      <svg className="ring" viewBox="0 0 36 36" aria-hidden="true">
        <circle className="track" cx="18" cy="18" r="15" />
        <circle
          className={`fill${slots.active >= slots.limit ? ' full' : ''}`}
          cx="18"
          cy="18"
          r="15"
          strokeDasharray={`${ratio * circumference} ${circumference}`}
        />
        <text x="18" y="21" textAnchor="middle">
          {slots.active}/{slots.limit}
        </text>
      </svg>
      <div className="rail-text">
        <strong>{job ? m.rail_agent_working() : m.rail_plan_title()}</strong>
        <span>
          {m.rail_plan_body({ active: String(slots.active), limit: String(slots.limit) })}
        </span>
      </div>
    </a>
  );
}

function Help({
  open,
  onOpenChange,
}: Readonly<{ open: boolean; onOpenChange: (o: boolean) => void }>) {
  const rows: [string, string][] = [
    ['Ctrl K', m.help_palette()],
    ['C', m.help_add()],
    ['G B', m.nav_desk()],
    ['G D', m.nav_decide()],
    ['G P', m.nav_planning()],
    ['G J', m.nav_journal()],
    ['?', m.help_this()],
    ['Esc', m.help_close()],
  ];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogBackdrop />
      <DialogContent className="ui-dialog">
        <div className="ui-dialog-head">
          <DialogTitle>{m.help_title()}</DialogTitle>
        </div>
        <dl className="ui-dialog-body keys">
          {rows.map(([keys, what]) => (
            <div key={keys}>
              <dt>
                {keys.split(' ').map((k) => (
                  <kbd key={k}>{k}</kbd>
                ))}
              </dt>
              <dd>{what}</dd>
            </div>
          ))}
        </dl>
      </DialogContent>
    </Dialog>
  );
}

/**
 * The workshop's frame (065): the rail with its four entries and the projects, the top bar, the
 * palette, quick add, the task drawer, shortcuts and, on a phone, the bottom bar.
 */
/** 098: dispatched on window to open the quick add from a page. */
export const ADD_EVENT = 'pono:add';

export function Shell(
  props: Readonly<{ section: Section; crumb?: string | undefined; children: ReactNode }>,
) {
  return (
    <ToastProvider>
      <Frame {...props} />
    </ToastProvider>
  );
}

function Frame({
  section,
  crumb,
  children,
}: Readonly<{ section: Section; crumb?: string | undefined; children: ReactNode }>) {
  const me = useApi<Me>('/v1/me');
  const servers = useApi<Slots>('/v1/servers');
  const jobs = useApi<{ jobs: RunningJob[] }>('/v1/jobs');
  const projectsData = useApi<{ projects: ProjectView[] }>('/v1/projects');
  const todo = useApi<{ items: unknown[] }>('/v1/todo');
  const theme = useTheme();
  const [collapsed, setCollapsed] = useState(false);
  const [menu, setMenu] = useState(false);
  const [palette, setPalette] = useState(false);
  const [adding, setAdding] = useState(false);
  const [help, setHelp] = useState(false);
  const [path, setPath] = useState('');
  const [hash, setHash] = useState('');

  useEffect(() => {
    setCollapsed(readStored('pono-rail') === 'collapsed');
    setPath(window.location.pathname);
    // 110: the rail's « Ce projet » follows the part open on the project page.
    const follow = () => setHash(window.location.hash.slice(1));
    follow();
    window.addEventListener('hashchange', follow);
    window.addEventListener('pono:part', follow);
    return () => {
      window.removeEventListener('hashchange', follow);
      window.removeEventListener('pono:part', follow);
    };
  }, []);
  // 098: a page's own « Ask for a change » opens the same quick add as « C ».
  useEffect(() => {
    const open = () => setAdding(true);
    window.addEventListener(ADD_EVENT, open);
    return () => window.removeEventListener(ADD_EVENT, open);
  }, []);
  const anyOpen = palette || adding || help;
  useShortcuts(
    {
      palette: () => setPalette((o) => !o),
      add: () => setAdding(true),
      help: () => setHelp(true),
      go: (href) => window.location.assign(href),
    },
    !anyOpen,
  );

  // 095: while the account loads, the console's frame is already there, in outline.
  if (!me.result)
    return (
      <div className="console">
        <aside className="rail" aria-hidden="true">
          <span className="monogram">
            <b>P</b>
            <span className="rail-text">Pono</span>
          </span>
          <span className="skel skel-rail">
            {[0, 1, 2, 3].map((i) => (
              <span key={i} className="skel-bar" />
            ))}
          </span>
        </aside>
        <main className="main">
          <header className="topbar" />
          <div className="content">
            <Loading />
          </div>
        </main>
      </div>
    );
  if (!me.result.ok) {
    // Signed out: the public page on the home address, the sign-in everywhere else.
    if (me.result.error.status === 401) return section === 'home' ? <Home /> : <SignIn />;
    return <p className="page">{label('error', me.result.error.code)}</p>;
  }
  const { person, organization, isAdmin } = me.result.data;
  const slots = servers.result?.ok ? servers.result.data : null;
  const projects = projectsData.result?.ok ? projectsData.result.data.projects : [];
  // The rail shows the projects worked on last (091): today's project is never below the fold.
  const recent = [...projects].sort((a, b) => lastMove(b) - lastMove(a));
  const waiting = todo.result?.ok ? todo.result.data.items.length : undefined;

  const main: Item[] = [
    { label: m.nav_desk(), href: '/', section: 'home', icon: 'home', keys: 'g b' },
    {
      label: m.nav_decide(),
      href: '/decide',
      section: 'decide',
      icon: 'inbox',
      keys: 'g d',
      count: waiting,
    },
    {
      label: m.nav_planning(),
      href: '/planning',
      section: 'planning',
      icon: 'calendar',
      keys: 'g p',
    },
    { label: m.nav_journal(), href: '/journal', section: 'journal', icon: 'book', keys: 'g j' },
  ];
  // 110: the account's own pages follow the four entries, under « Tout le compte ».
  const account: Item[] = [
    // 095: connecting an assistant is the first gesture; it has its own entry, apart from tools.
    { label: m.nav_assistants(), href: '/agents', section: 'assistants', icon: 'bot' },
    { label: m.nav_tools(), href: '/connections', section: 'connections', icon: 'plug' },
    { label: m.nav_skills(), href: '/catalog#skills', section: 'skills', icon: 'file' },
    { label: m.nav_loops(), href: '/loops', section: 'loops', icon: 'gauge' },
  ];
  const lower: Item[] = [
    { label: m.nav_settings(), href: '/settings', section: 'account', icon: 'settings' },
    ...(isAdmin
      ? [
          {
            label: m.rail_admin(),
            href: '/admin',
            section: 'admin' as const,
            icon: 'shield' as const,
          },
        ]
      : []),
  ];
  const all = [
    ...main,
    ...account,
    ...lower,
    { label: m.new_title(), href: '/new', section: 'new' as const, icon: 'plus' as const },
  ];
  const inProject = path.startsWith('/projects/');
  const here = all.find((i) => i.section === section);
  const pages: Destination[] = all.map((i) => ({
    label: i.label,
    href: i.href,
    icon: i.icon,
    ...(i.keys ? { shortcut: i.keys } : {}),
  }));
  const actions: PaletteAction[] = [
    { id: 'add', label: m.task_add(), icon: 'plus', shortcut: 'c', run: () => setAdding(true) },
    {
      id: 'project',
      label: m.new_title(),
      icon: 'folder',
      run: () => window.location.assign('/new'),
    },
    { id: 'theme', label: m.palette_theme(), icon: 'moon', run: theme.flip },
    { id: 'help', label: m.help_title(), icon: 'help', shortcut: '?', run: () => setHelp(true) },
  ];
  const currentProject = inProject ? path.split('/')[2] : undefined;
  const railProjectId = path ? currentProjectId(path, recent) : null;
  const railProject = recent.find((p) => p.id === railProjectId) ?? null;
  // 139: #tasks is the roadmap's Tâches view.
  const part = inProject ? (hash === 'tasks' ? 'roadmap' : hash || 'overview') : null;
  const initials = (person.name ?? person.login)
    .split(/[\s-]+/)
    .map((w) => w[0] ?? '')
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const signOut = async () => {
    await api('/auth/sign-out', { method: 'POST' });
    window.location.assign('/');
  };
  const collapse = () => {
    store('pono-rail', collapsed ? 'open' : 'collapsed');
    setCollapsed(!collapsed);
  };

  return (
    <div className={`console${collapsed ? ' collapsed' : ''}${menu ? ' menu-open' : ''}`}>
      <aside className="rail">
        <a className="monogram" href="/">
          <b>P</b>
          <span className="rail-text">Pono</span>
        </a>
        {railProject && <ProjectSwitch projects={recent} current={railProject} />}
        {railProject && (
          <nav className="rail-group" aria-label={m.rail_this_project()}>
            <span className="rail-label rail-text">{m.rail_this_project()}</span>
            {PROJECT_PARTS.map((p) => (
              <NavLink
                key={p.tab}
                item={{
                  label: p.label(),
                  href: `/projects/${railProject.id}#${p.tab}`,
                  section: 'home',
                  icon: p.icon,
                }}
                current={inProject && currentProject === railProject.id && part === p.tab}
              />
            ))}
          </nav>
        )}
        <nav className="rail-group" aria-label={m.rail_main()}>
          <span className="rail-label rail-text">{m.rail_account()}</span>
          {main.map((item) => (
            <NavLink key={item.href} item={item} current={item.section === section && !inProject} />
          ))}
          {account.map((item) => (
            <NavLink key={item.href} item={item} current={item.section === section} />
          ))}
        </nav>
        <div className="foot">
          {slots && (
            <PlanRing
              slots={slots}
              job={jobs.result?.ok ? (jobs.result.data.jobs[0] ?? null) : null}
            />
          )}
          <nav aria-label={m.rail_lower()}>
            {lower.map((item) => (
              <NavLink key={item.href} item={item} current={item.section === section} />
            ))}
          </nav>
          <div className="rail-row">
            <Menu>
              <MenuTrigger className="rail-item">
                <Icon
                  name={
                    theme.theme === 'dark' ? 'moon' : theme.theme === 'light' ? 'sun' : 'monitor'
                  }
                />
                <span className="rail-text">{m.rail_theme()}</span>
              </MenuTrigger>
              <MenuContent>
                <MenuItem value="light" onSelect={() => theme.choose('light')}>
                  <Icon name="sun" /> {m.theme_light()}
                </MenuItem>
                <MenuItem value="dark" onSelect={() => theme.choose('dark')}>
                  <Icon name="moon" /> {m.theme_dark()}
                </MenuItem>
                <MenuItem value="system" onSelect={() => theme.choose('system')}>
                  <Icon name="monitor" /> {m.theme_system()}
                </MenuItem>
              </MenuContent>
            </Menu>
            <span className="rail-text">
              <LocaleSwitch />
            </span>
          </div>
          <Menu>
            <MenuTrigger className="who">
              <span className="avatar">{initials}</span>
              <span className="rail-text who-name">{person.name ?? person.login}</span>
            </MenuTrigger>
            <MenuContent>
              <MenuItem value="settings" onSelect={() => window.location.assign('/settings')}>
                <Icon name="settings" /> {m.nav_settings()}
              </MenuItem>
              <MenuItem value="collapse" onSelect={collapse}>
                <Icon name="sidebar" /> {collapsed ? m.rail_expand() : m.rail_collapse()}
              </MenuItem>
              <MenuSeparator />
              <MenuItem value="out" onSelect={signOut}>
                <Icon name="logout" /> {m.rail_sign_out()}
              </MenuItem>
            </MenuContent>
          </Menu>
        </div>
      </aside>
      <main className="main" onClick={() => menu && setMenu(false)}>
        <header className="topbar">
          <div className="row" style={{ flexWrap: 'nowrap', minWidth: 0 }}>
            <button
              type="button"
              className="icon-btn menu-btn"
              aria-label={m.top_menu()}
              onClick={(e) => {
                e.stopPropagation();
                setMenu(!menu);
              }}
            >
              <Icon name="menu" />
            </button>
            <nav className="crumbs" aria-label={m.top_path()}>
              {organization && (
                <>
                  <span className="org-name">{organization.name}</span>
                  <span className="org-sep">
                    <Icon name="chevron" />
                  </span>
                </>
              )}
              {crumb && here ? (
                <>
                  <a href={inProject ? '/' : here.href}>
                    {inProject ? m.rail_projects() : here.label}
                  </a>
                  <Icon name="chevron" />
                  <strong>{crumb}</strong>
                </>
              ) : (
                <strong>{here?.label}</strong>
              )}
            </nav>
          </div>
          <div className="top-actions">
            <button type="button" className="search-btn" onClick={() => setPalette(true)}>
              <Icon name="search" />
              <span>{m.top_search()}</span>
              <kbd>{m.top_search_keys()}</kbd>
            </button>
            <Menu>
              <MenuTrigger className="btn btn-primary btn-sm top-add" aria-label={m.top_create()}>
                <Icon name="plus" />
                <span className="top-add-text">{m.top_create()}</span>
              </MenuTrigger>
              <MenuContent>
                <MenuItem value="task" onSelect={() => setAdding(true)}>
                  <Icon name="list" /> {m.task_add()} <kbd>C</kbd>
                </MenuItem>
                <MenuItem value="project" onSelect={() => window.location.assign('/new')}>
                  <Icon name="folder" /> {m.new_title()}
                </MenuItem>
              </MenuContent>
            </Menu>
            <button
              type="button"
              className="icon-btn"
              aria-label={m.help_title()}
              onClick={() => setHelp(true)}
            >
              <Icon name="help" />
            </button>
          </div>
        </header>
        <div className="content">{children}</div>
      </main>
      {/* 110: on a phone, the desk, what waits, the project and the whole menu (the mockup). */}
      <nav className="tabbar" aria-label={m.rail_main()}>
        {main.slice(0, 2).map((item) => (
          <a
            key={item.href}
            href={item.href}
            aria-current={item.section === section && !inProject ? 'page' : undefined}
          >
            <Icon name={item.icon} />
            <span>{item.label}</span>
            {item.count ? <b className="tab-count">{item.count}</b> : null}
          </a>
        ))}
        {railProject && (
          <a href={`/projects/${railProject.id}`} aria-current={inProject ? 'page' : undefined}>
            <Icon name="grid" />
            <span>{m.tabbar_project()}</span>
          </a>
        )}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setMenu(true);
          }}
        >
          <Icon name="menu" />
          <span>{m.tabbar_menu()}</span>
        </button>
      </nav>
      <Palette
        open={palette}
        onOpenChange={setPalette}
        actions={actions}
        pages={pages}
        projects={projects}
      />
      <QuickAdd
        open={adding}
        onOpenChange={setAdding}
        projects={projects}
        preferred={currentProject}
      />
      <Help open={help} onOpenChange={setHelp} />
      <TaskDrawer projects={projects} />
    </div>
  );
}

/** When a project last moved: its last commit, or its last reading. */
/**
 * When the project last moved (139): its last commit. The hourly reading refreshes every project, so
 * it only orders those without any commit yet.
 */
function lastMove(p: ProjectView): number {
  return Date.parse(p.lastCommitAt ?? '') || (Date.parse(p.refreshedAt ?? '') || 0) / 1e3;
}
