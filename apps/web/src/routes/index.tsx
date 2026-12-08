import { createFileRoute } from '@tanstack/react-router';
import { SignalsCard } from '@/features/capabilities/Uses';
import { Shell } from '@/features/shell/Shell';
import { Start } from '@/features/start/Start';
import { PageHead } from '@/features/shell/ui';
import { useApi, type ConnectionView, type Me } from '@/lib/api';
import { ago, label, money } from '@/lib/labels';
import { say, TONE, type TodoItem } from '@/lib/todo';
import * as m from '@/paraglide/messages.js';
import { ProjectMark, StateDot, StateText, type Tone } from '@/ui/kit';
import { projectHue } from '@/ui/hue';

export const Route = createFileRoute('/')({
  component: () => (
    <Shell section="home">
      <Desk />
    </Shell>
  ),
});

interface AwayTask {
  projectId: string;
  project: string;
  number: number;
  title: string | null;
  note: string | null;
}
interface DeskView {
  decisions: TodoItem[];
  projects: {
    id: string;
    name: string;
    state: string;
    productionUrl: string | null;
    lastCommitAt: string | null;
  }[];
  activity: {
    id: string;
    projectId: string | null;
    project: string | null;
    action: string;
    channel: string;
    createdAt: string;
  }[];
  away: { done: AwayTask[]; tried: AwayTask[]; handedBack: AwayTask[] };
  monthMicros: number;
  minutes: {
    used: number;
    limit: number | null;
    left: number | null;
    level: 'ok' | 'warning' | 'reached';
  };
  /** 085: what the work needs to go on without the person. */
  autonomy?: { sandbox: boolean; window: boolean; tools: number };
}
interface Slots {
  active: number;
  limit: number;
}

const DECISIONS_SHOWN = 5;

function host(url: string | null): string {
  if (!url) return label('link', 'missing');
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

function Tile({
  label: name,
  value,
  href,
  tone,
  hint,
}: Readonly<{
  label: string;
  value: string;
  href: string;
  tone?: Tone | undefined;
  hint?: string | undefined;
}>) {
  return (
    <a className="tile" href={href}>
      <span className="tile-label">
        {tone && <StateDot tone={tone} />}
        {name}
      </span>
      <strong className="tile-value">{value}</strong>
      {hint && <span className="tile-hint">{hint}</span>}
    </a>
  );
}

/**
 * Bureau (066): « tout va bien ? qu'est-ce qui m'attend ? » at a glance. The verdict in one line,
 * four tiles, what waits, what happened while the person was away, the projects, the activity.
 */
function Desk() {
  const me = useApi<Me>('/v1/me');
  const desk = useApi<DeskView>('/v1/desk');
  const servers = useApi<Slots>('/v1/servers');
  const connections = useApi<{ connections: ConnectionView[] }>('/v1/connections');
  const name = me.result?.ok
    ? (me.result.data.person.name ?? me.result.data.person.login).split(' ')[0]!
    : '';

  if (!desk.result) return <p className="mute">{m.loading()}</p>;
  if (!desk.result.ok) return <p className="error">{label('error', desk.result.error.code)}</p>;
  const d = desk.result.data;
  const failing = d.projects.filter((p) => p.state === 'failing');
  const live = d.projects.filter((p) => p.productionUrl);
  const slots = servers.result?.ok ? servers.result.data : null;
  const verdict =
    failing.length > 0
      ? {
          tone: 'failing' as const,
          text: m.desk_verdict_failing({ count: String(failing.length) }),
        }
      : d.decisions.length > 0
        ? {
            tone: 'warning' as const,
            text: m.desk_verdict_waiting({ count: String(d.decisions.length) }),
          }
        : { tone: 'healthy' as const, text: m.desk_verdict_calm() };
  const away = [...d.away.done, ...d.away.tried, ...d.away.handedBack];

  return (
    <>
      <PageHead title={m.desk_hello({ name })}>
        <p className="desk-verdict">
          <StateText tone={verdict.tone}>{verdict.text}</StateText>
        </p>
      </PageHead>

      {connections.result?.ok && (
        <Start
          hasCodeHost={connections.result.data.connections.some((c) => c.kind === 'code_host')}
          projects={d.projects.length}
        />
      )}

      {d.autonomy && d.projects.length !== 0 && <Autonomy a={d.autonomy} />}

      <div className="tiles">
        <Tile
          label={m.desk_tile_live()}
          value={`${live.length}/${d.projects.length}`}
          href="#projects"
          tone={failing.length ? 'failing' : live.length ? 'healthy' : 'idle'}
        />
        <Tile
          label={m.nav_decide()}
          value={String(d.decisions.length)}
          href="/decide"
          tone={d.decisions.length ? 'warning' : undefined}
        />
        <Tile
          label={m.desk_tile_running()}
          value={slots ? `${slots.active}/${slots.limit}` : '—'}
          href="/servers"
          tone={slots?.active ? 'active' : 'idle'}
        />
        {/* 074: the month's sandbox minutes, left when there is a ceiling; the money below. */}
        <Tile
          label={m.desk_tile_month()}
          value={
            d.minutes.left !== null
              ? m.minutes_left({ count: String(d.minutes.left) })
              : m.minutes_used({ count: String(d.minutes.used) })
          }
          hint={money(d.monthMicros)}
          href="/usage"
          tone={
            d.minutes.level === 'reached'
              ? 'failing'
              : d.minutes.level === 'warning'
                ? 'warning'
                : undefined
          }
        />
      </div>

      <div className="desk-grid">
        <section className="panel" aria-labelledby="desk-decide">
          <header className="panel-head">
            <h2 id="desk-decide">{m.nav_decide()}</h2>
            {d.decisions.length > 0 && (
              <a className="link small" href="/decide">
                {m.desk_see_all({ count: String(d.decisions.length) })}
              </a>
            )}
          </header>
          {d.decisions.length === 0 ? (
            <p className="mute small">{m.todo_none()}</p>
          ) : (
            <ul className="desk-list">
              {d.decisions.slice(0, DECISIONS_SHOWN).map((item) => (
                <li key={item.id}>
                  <span className="decide-dot">
                    {!item.seen && <span className="ui-unseen" title={m.decide_unseen()} />}
                  </span>
                  <StateDot tone={TONE[item.kind]} />
                  <a href={`/decide?d=${encodeURIComponent(item.id)}`}>{say(item).what}</a>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="panel" aria-labelledby="desk-away">
          <header className="panel-head">
            <h2 id="desk-away">{m.desk_away()}</h2>
          </header>
          {away.length === 0 ? (
            <p className="mute small">{m.desk_away_none()}</p>
          ) : (
            <ul className="desk-list">
              {d.away.done.map((t) => (
                <li key={`d${t.projectId}${t.number}`}>
                  <StateDot tone="healthy" />
                  <a href={`?tache=${t.projectId}-${t.number}`}>
                    {m.desk_away_done({ project: t.project, title: t.title ?? `#${t.number}` })}
                  </a>
                </li>
              ))}
              {d.away.tried.map((t) => (
                <li key={`t${t.projectId}${t.number}`}>
                  <StateDot tone="warning" />
                  <a href={`?tache=${t.projectId}-${t.number}`}>
                    {m.desk_away_tried({ project: t.project, title: t.title ?? `#${t.number}` })}
                  </a>
                </li>
              ))}
              {d.away.handedBack.map((t) => (
                <li key={`h${t.projectId}${t.number}`}>
                  <StateDot tone="failing" />
                  <a href={`/decide?tache=${t.projectId}-${t.number}`}>
                    {m.desk_away_back({ project: t.project, title: t.title ?? `#${t.number}` })}
                  </a>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <SignalsCard />

      <section className="panel" id="projects" aria-labelledby="desk-projects">
        <header className="panel-head">
          <h2 id="desk-projects">{m.home_projects()}</h2>
          <a className="link small" href="/new">
            {m.new_title()}
          </a>
        </header>
        {d.projects.length === 0 ? (
          <p className="mute small">{m.home_no_project()}</p>
        ) : (
          <table className="desk-table">
            <thead>
              <tr>
                <th>{m.desk_col_project()}</th>
                <th>{m.desk_col_state()}</th>
                <th>{m.desk_col_production()}</th>
                <th>{m.desk_col_last()}</th>
              </tr>
            </thead>
            <tbody>
              {d.projects.map((p) => (
                <tr key={p.id}>
                  <td>
                    <a className="desk-project" href={`/projects/${p.id}`}>
                      <ProjectMark name={p.name} hue={projectHue(p.id)} />
                      {p.name}
                    </a>
                  </td>
                  <td>
                    <StateText tone={p.state as Tone}>{label('state', p.state)}</StateText>
                  </td>
                  <td className="mute">{host(p.productionUrl)}</td>
                  <td className="mute">{ago(p.lastCommitAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {d.activity.length > 0 && (
        <section className="panel" aria-labelledby="desk-activity">
          <header className="panel-head">
            <h2 id="desk-activity">{m.desk_activity()}</h2>
            <a className="link small" href="/journal">
              {m.nav_journal()}
            </a>
          </header>
          <ul className="activity">
            {d.activity.map((j) => (
              <li key={j.id}>
                <span className="figures">{ago(j.createdAt)}</span>
                <span>
                  {label('action', j.action)}
                  {j.project && <span className="mute"> · {j.project}</span>}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

/**
 * « Pour que ça avance sans toi » (085): a sandbox for the agent, a window, the tools. Each line
 * says what is set or where to set it; the card leaves once all three are there.
 */
function Autonomy({ a }: Readonly<{ a: { sandbox: boolean; window: boolean; tools: number } }>) {
  const rows = [
    {
      done: a.sandbox,
      title: m.autonomy_sandbox(),
      todo: m.autonomy_sandbox_todo(),
      href: '/servers',
    },
    {
      done: a.window,
      title: m.autonomy_window(),
      todo: m.autonomy_window_todo(),
      href: '/windows',
    },
    {
      done: a.tools > 0,
      title: m.autonomy_tools({ count: String(a.tools) }),
      todo: m.autonomy_tools_todo(),
      href: '/connections',
    },
  ];
  if (rows.every((r) => r.done)) return null;
  return (
    <section className="card autonomy" aria-labelledby="autonomy-title">
      <h2 id="autonomy-title">{m.autonomy_title()}</h2>
      <p className="small soft">{m.autonomy_body()}</p>
      <ul>
        {rows.map((r) => (
          <li key={r.href}>
            <StateText tone={r.done ? 'healthy' : 'idle'}>{r.done ? r.title : r.todo}</StateText>
            {!r.done && (
              <a className="btn btn-ghost btn-xs" href={r.href}>
                {m.autonomy_set()}
              </a>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
