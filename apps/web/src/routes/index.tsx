import { createFileRoute } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { SignalsCard } from '@/features/capabilities/Uses';
import { ReleaseCompare } from '@/features/home/ReleaseCompare';
import { SitePicture } from '@/features/home/SitePicture';
import { QuotaBar, quotaFacts } from '@/features/home/Quota';
import { Shell } from '@/features/shell/Shell';
import { ToolMark } from '@/features/shell/ToolMark';
import { useToast } from '@/features/shell/toast';
import { FirstDay } from '@/features/start/Start';
import { PageHead, Loading } from '@/features/shell/ui';
import { api, useApi, type ConnectionView } from '@/lib/api';
import { ago, hour, label } from '@/lib/labels';
import { say, toolOf, toneOf, type TodoItem } from '@/lib/todo';
import * as m from '@/paraglide/messages.js';
import { ProjectMark, StateDot, StateText, type Tone } from '@/ui/kit';
import { groupLines } from '@/features/journal/group';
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
    /** 093: the hosting took a picture of the live site. */
    picture?: boolean;
  }[];
  activity: {
    id: string;
    projectId: string | null;
    project: string | null;
    action: string;
    channel: string;
    origin: string | null;
    createdAt: string;
  }[];
  away: { done: AwayTask[]; tried: AwayTask[]; handedBack: AwayTask[] };
  minutes: {
    used: number;
    limit: number | null;
    left: number | null;
    level: 'ok' | 'warning' | 'reached';
  };
  /** 085: what the work needs to go on without the person. */
  autonomy?: { sandbox: boolean; window: boolean; tools: number; assistants?: number };
  /** 093: the work running now. */
  running?: {
    projectId: string;
    project: string | null;
    number: number;
    title: string | null;
    startedAt: string;
  }[];
  /** 093: for each release that waits, the live deployment and the draft, as pictures. */
}
const DECISIONS_SHOWN = 5;

/** Today's moments by their hour, older ones by how long ago. */
function sameDay(iso: string): boolean {
  return new Date(iso).toDateString() === new Date().toDateString();
}
const VIEW_KEY = 'pono.desk.view';

function host(url: string | null): string {
  if (!url) return label('link', 'missing');
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/**
 * Bureau (066, redrawn by 093 as a contact sheet): the state in one sentence; what runs and what
 * the month costs, each figure with its source; what waits, a release as two pictures; the sites
 * as pictures, what needs a look first; the activity.
 */
function Desk() {
  const desk = useApi<DeskView>('/v1/desk');
  const connections = useApi<{ connections: ConnectionView[] }>('/v1/connections');
  const me = useApi<{ person: { login: string } }>('/v1/me');
  const toast = useToast();
  const [view, setView] = useState<'sheet' | 'list'>('sheet');
  useEffect(() => {
    try {
      if (window.localStorage.getItem(VIEW_KEY) === 'list') setView('list');
    } catch {
      /* no storage: the sheet */
    }
  }, []);
  const choose = (v: 'sheet' | 'list') => {
    setView(v);
    try {
      window.localStorage.setItem(VIEW_KEY, v);
    } catch {
      /* no storage */
    }
  };

  if (!desk.result) return <Loading />;
  if (!desk.result.ok) return <p className="error">{label('error', desk.result.error.code)}</p>;
  const d = desk.result.data;
  // 098: no project yet, the Bureau is the first day: the site to come, and the next gesture.
  if (d.projects.length === 0) {
    if (!connections.result || !me.result) return <Loading />;
    return (
      <FirstDay
        login={me.result.ok ? me.result.data.person.login : ''}
        hasCodeHost={
          connections.result.ok &&
          connections.result.data.connections.some((c) => c.kind === 'code_host')
        }
        minutes={d.minutes.limit}
      />
    );
  }
  const failing = d.projects.filter((p) => p.state === 'failing');
  const verdict =
    failing.length > 0
      ? m.desk_verdict_failing({ count: String(failing.length) })
      : d.decisions.length > 0
        ? m.desk_verdict_waiting({ count: String(d.decisions.length) })
        : m.desk_verdict_calm();
  // 094: a waiting release carries its two pictures; it shows as a comparison, not a row.
  const compares = d.decisions.flatMap((item) =>
    item.kind === 'release_waiting' && item.projectId
      ? [
          {
            item,
            projectId: item.projectId,
            before: typeof item.detail.before === 'string' ? item.detail.before : null,
            after: typeof item.detail.after === 'string' ? item.detail.after : null,
          },
        ]
      : [],
  );
  const compared = new Set(compares.map((c) => c.item.id));
  const others = d.decisions.filter((x) => !compared.has(x.id)).slice(0, DECISIONS_SHOWN);
  const waitingOn = new Set(d.decisions.map((x) => x.projectId).filter(Boolean));
  const rank = (p: DeskView['projects'][number]) =>
    p.state === 'failing' ? 0 : waitingOn.has(p.id) ? 1 : 2;
  const sites = [...d.projects].sort((a, b) => rank(a) - rank(b));
  const stop = async (projectId: string, number: number) => {
    const r = await api(`/v1/projects/${projectId}/tasks/${number}/stop`, { method: 'POST' });
    if (!r.ok) return toast(label('error', r.error.code));
    toast(m.desk_stopped());
    desk.reload();
  };

  return (
    <>
      <PageHead title={verdict} />

      <div className="desk-rows">
        {d.autonomy?.assistants === 0 && (
          // 095: no assistant connected, so nothing gives Pono work: say where to connect one.
          <div className="desk-row">
            <span className="desk-row-label">{m.nav_assistants()}</span>
            <span className="desk-row-body">
              <StateDot tone="warning" />
              <span>{m.desk_no_assistant()}</span>
            </span>
            <a className="btn btn-primary btn-xs" href="/agents">
              {m.desk_connect_assistant()}
            </a>
          </div>
        )}
        {(d.running ?? []).map((r) => (
          <div className="desk-row" key={`${r.projectId}-${r.number}`}>
            <span className="desk-row-label">{m.desk_now()}</span>
            <span className="desk-row-body">
              <StateDot tone="active" />
              <a href={`/projects/${r.projectId}`}>
                <b>{r.project ?? ''}</b>
              </a>
              <span>· {r.title ?? m.desk_now_task({ number: String(r.number) })}</span>
              <span className="mute">· {m.desk_now_since({ time: hour(r.startedAt) })}</span>
            </span>
            <button
              type="button"
              className="btn btn-ghost btn-xs"
              onClick={() => void stop(r.projectId, r.number)}
            >
              {m.live_stop()}
            </button>
          </div>
        ))}
        <div className="desk-row">
          <span className="desk-row-label">{m.desk_month()}</span>
          <span className="desk-row-body">
            <span>{m.desk_month_sandbox({ count: String(d.minutes.used) })}</span>
            <span className="src">{m.source_measured()}</span>
            {d.minutes.level !== 'ok' && (
              <StateText tone={d.minutes.level === 'reached' ? 'failing' : 'warning'}>
                {d.minutes.left !== null
                  ? m.minutes_left({ count: String(d.minutes.left) })
                  : m.minutes_used({ count: String(d.minutes.used) })}
              </StateText>
            )}
          </span>
          <a className="link small" href="/usage">
            {m.desk_month_detail()}
          </a>
        </div>
      </div>

      <section className="desk-section" aria-labelledby="desk-decide">
        <header className="desk-head">
          <h2 id="desk-decide">{m.nav_decide()}</h2>
          <span className="figures mute">{d.decisions.length}</span>
          {d.decisions.length > 0 && (
            <a className="link small" href="/decide">
              {m.desk_see_all({ count: String(d.decisions.length) })}
            </a>
          )}
        </header>
        {d.decisions.length === 0 ? (
          <p className="mute small">{m.todo_none()}</p>
        ) : (
          <>
            {compares.map((c) => (
              <ReleaseCompare
                key={c.item.id}
                projectId={c.projectId}
                projectName={c.item.projectName ?? ''}
                number={Number(c.item.detail.number ?? 0)}
                before={c.before}
                after={c.after}
                onDone={desk.reload}
              />
            ))}
            {others.length > 0 && (
              <ul className="asks">
                {others.map((item) => {
                  const tool = toolOf(item);
                  return (
                    <li key={item.id}>
                      <span className="ask-mark">
                        {tool ? <ToolMark name={tool} /> : <StateDot tone={toneOf(item)} />}
                      </span>
                      <span className="ask-body">
                        <a href={`/decide?d=${encodeURIComponent(item.id)}`}>
                          {!item.seen && <span className="ui-unseen" title={m.decide_unseen()} />}
                          {say(item).what}
                        </a>
                        {item.decision.view === 'quota' && (
                          // 098: a tool near its free allowance, with its pace.
                          <span className="ask-quota">
                            <span className="small mute">{quotaFacts(item)}</span>
                            <QuotaBar item={item} />
                          </span>
                        )}
                      </span>
                      <a
                        className="btn btn-ghost btn-xs"
                        href={`/decide?d=${encodeURIComponent(item.id)}`}
                      >
                        {say(item).action}
                      </a>
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        )}
      </section>

      <SignalsCard />

      <section className="desk-section" id="projects" aria-labelledby="desk-projects">
        <header className="desk-head">
          <h2 id="desk-projects">{m.desk_sites()}</h2>
          <span className="figures mute">
            {d.projects.length}
            {sites.length > 0 && rank(sites[0]!) < 2 ? ` · ${m.desk_sites_first()}` : ''}
          </span>
          <div className="segs" role="group" aria-label={m.view_label()}>
            <button type="button" aria-pressed={view === 'sheet'} onClick={() => choose('sheet')}>
              {m.view_sheet()}
            </button>
            <button type="button" aria-pressed={view === 'list'} onClick={() => choose('list')}>
              {m.view_list()}
            </button>
          </div>
        </header>
        {d.projects.length === 0 ? (
          <p className="mute small">{m.home_no_project()}</p>
        ) : view === 'sheet' ? (
          <div className="sheet">
            {sites.map((p, i) => (
              <a
                key={p.id}
                className={`frame${p.state === 'failing' ? ' frame-failing' : ''}${waitingOn.has(p.id) ? ' frame-waiting' : ''}${p.state === 'idle' ? ' frame-asleep' : ''}`}
                href={`/projects/${p.id}`}
              >
                {waitingOn.has(p.id) && <span className="frame-tag">{m.nav_decide()}</span>}
                <SitePicture
                  projectId={p.id}
                  name={p.name}
                  available={!!p.picture}
                  alt={m.picture_site({ name: p.name })}
                />
                <span className="frame-meta">
                  <span className="frame-index">{String(i + 1).padStart(2, '0')}</span>
                  <span className="frame-name">{p.name}</span>
                  <span className="frame-when">{ago(p.lastCommitAt)}</span>
                  <span className="frame-url">{host(p.productionUrl)}</span>
                  <span className="frame-state">
                    <StateText tone={p.state as Tone}>{label('state', p.state)}</StateText>
                  </span>
                </span>
              </a>
            ))}
          </div>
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
              {sites.map((p) => (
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
        <section className="desk-section" aria-labelledby="desk-activity">
          <header className="desk-head">
            <h2 id="desk-activity">{m.desk_activity()}</h2>
            <a className="link small" href="/journal">
              {m.nav_journal()}
            </a>
          </header>
          <ul className="activity">
            {/* 139: the same gesture in a row shows once, with how many times. */}
            {groupLines(d.activity)
              .slice(0, 8)
              .map((j) => (
                <li key={j.id}>
                  <span className="figures">
                    {sameDay(j.createdAt) ? hour(j.createdAt) : ago(j.createdAt)}
                  </span>
                  <span>
                    {label('action', j.action)}
                    {j.times > 1 && <span className="figures"> × {j.times}</span>}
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
