import { useEffect, useState } from 'react';
import { Segmented } from '@/features/shell/ui';
import { useToast } from '@/features/shell/toast';
import { api, useApi } from '@/lib/api';
import { label } from '@/lib/labels';
import { nameOf } from '@/lib/providers';
import { STATE, type TaskView } from '@/features/tasks/Tasks';
import { TaskViews } from '@/features/tasks/TaskViews';
import { BuildCard } from '@/features/plans/PlanByUse';
import * as m from '@/paraglide/messages.js';
import { getLocale } from '@/paraglide/runtime.js';
import { Button, StateText } from '@/ui/kit';

/**
 * A project's roadmap (134, D-139): the plan read four ways — phases, board, calendar, milestones —
 * plus the file itself. One source, the plan agreed in the chat (132); the tasks' states come from
 * the tasks. Nothing starts from here: the next phase starts on the person's word in the chat.
 */

type Column = 'todo' | 'running' | 'decide' | 'done';
interface RoadmapTask {
  id: string;
  title: string;
  number: number | null;
  column: Column | null;
  state: TaskView['state'] | null;
  notBefore: string | null;
  due: string | null;
  after: string[];
}
interface RoadmapPhase {
  id: string;
  title: string;
  outcome: string | null;
  features: string[];
  exit: string[];
  tools: { name: string; provider?: string | null }[];
  milestone: string | null;
  state: 'done' | 'running' | 'planned';
  tasks: RoadmapTask[];
}
interface Roadmap {
  source: 'plan' | 'file' | 'none';
  goal: string | null;
  current: string | null;
  position: { n: number; of: number } | null;
  next: string | null;
  phases: RoadmapPhase[];
  waiting: { number: number; title: string } | null;
  file: { yaml: string; pending: number | null } | null;
}

/** 139: Tâches and « par usage » joined the roadmap: one place for the plan and its tasks. */
export type View = 'phases' | 'uses' | 'tasks' | 'board' | 'calendar' | 'milestones' | 'text';
type Tone = 'idle' | 'active' | 'warning' | 'healthy' | 'failing';

const PHASE: Record<RoadmapPhase['state'], { tone: Tone; text: () => string }> = {
  done: { tone: 'healthy', text: m.planprop_phase_done },
  running: { tone: 'active', text: m.planprop_phase_running },
  planned: { tone: 'idle', text: m.planprop_phase_planned },
};
const COLUMN: Record<Column, { tone: Tone; text: () => string }> = {
  todo: { tone: 'idle', text: m.roadmap_col_todo },
  running: { tone: 'active', text: m.roadmap_col_running },
  decide: { tone: 'failing', text: m.roadmap_col_decide },
  done: { tone: 'healthy', text: m.roadmap_col_done },
};
const COLUMNS: Column[] = ['todo', 'running', 'decide', 'done'];

const day = (d: string, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long' }) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString(getLocale(), { ...opts, timeZone: 'UTC' });

/** The cells under a phase: one per task, coloured by where it stands. */
function Cells({ tasks }: Readonly<{ tasks: RoadmapTask[] }>) {
  return (
    <span className="road-cells" aria-hidden="true">
      {tasks.map((t) => (
        <i key={t.id} data-col={t.column ?? 'none'} />
      ))}
    </span>
  );
}

function Strip({ road }: Readonly<{ road: Roadmap }>) {
  return (
    <ol
      className="road-strip"
      style={{ gridTemplateColumns: `repeat(${road.phases.length}, 1fr)` }}
    >
      {road.phases.map((p, i) => (
        <li key={p.id} data-now={p.id === road.current || undefined}>
          <small>
            {m.planprop_phase_n({ n: String(i + 1), total: String(road.phases.length) })} ·{' '}
            {PHASE[p.state].text()}
            {p.milestone ? ` · ${day(p.milestone, { day: 'numeric', month: 'short' })}` : ''}
          </small>
          <strong>{p.title}</strong>
          <Cells tasks={p.tasks} />
        </li>
      ))}
    </ol>
  );
}

function TaskLine({ t, all }: Readonly<{ t: RoadmapTask; all: RoadmapTask[] }>) {
  const waits = t.after
    .map((a) => all.find((x) => x.id === a))
    .filter((x): x is RoadmapTask => !!x && x.column !== 'done');
  return (
    <li>
      <span className="road-id">{t.number ? `#${t.number}` : ''}</span>
      <span className="road-t">{t.title}</span>
      {t.column && t.column !== 'done' && waits.length > 0 && t.column === 'todo' ? (
        <StateText tone="idle">
          {/* 137: the same state word as the Tasks page, and what it waits for. */}
          {t.state ? `${STATE[t.state]()} · ` : ''}
          {m.roadmap_after({
            ref: waits.map((w) => (w.number ? `#${w.number}` : w.title)).join(', '),
          })}
        </StateText>
      ) : t.column ? (
        <StateText tone={COLUMN[t.column].tone}>
          {t.state ? STATE[t.state]() : COLUMN[t.column].text()}
        </StateText>
      ) : (
        <span className="small mute">{m.roadmap_planned_task()}</span>
      )}
    </li>
  );
}

function Phases({ road }: Readonly<{ road: Roadmap }>) {
  const all = road.phases.flatMap((p) => p.tasks);
  return (
    <>
      <Strip road={road} />
      {road.phases.map((p, i) => {
        const next = road.phases[i + 1];
        return (
          <article key={p.id} className="road-phase">
            <div className="road-phase-head">
              <h3>
                <span className="mute">{m.roadmap_phase_label({ n: String(i + 1) })}</span>{' '}
                {p.title}
              </h3>
              <StateText tone={PHASE[p.state].tone}>{PHASE[p.state].text()}</StateText>
              {p.outcome && <p>{p.outcome}</p>}
              <dl className="road-meta small">
                {p.milestone && (
                  <div>
                    <dt>{m.roadmap_milestone()}</dt>
                    <dd>{day(p.milestone, { weekday: 'long', day: 'numeric', month: 'long' })}</dd>
                  </div>
                )}
                <div>
                  <dt>{m.roadmap_tasks()}</dt>
                  <dd>
                    {m.roadmap_tasks_done({
                      done: String(p.tasks.filter((t) => t.column === 'done').length),
                      total: String(p.tasks.length),
                    })}
                  </dd>
                </div>
              </dl>
              {p.tools.length > 0 && (
                <p className="small soft">
                  {m.roadmap_tools()}{' '}
                  {p.tools
                    .map((t) =>
                      t.provider
                        ? m.roadmap_tool_linked({ tool: t.name, provider: nameOf(t.provider) })
                        : t.provider === null
                          ? m.roadmap_tool_to_link({ tool: t.name })
                          : t.name,
                    )
                    .join(' · ')}
                </p>
              )}
            </div>
            <div className="road-phase-body">
              <div>
                <h4>{m.roadmap_tasks()}</h4>
                {p.tasks.length ? (
                  <ul className="road-list">
                    {p.tasks.map((t) => (
                      <TaskLine key={t.id} t={t} all={all} />
                    ))}
                  </ul>
                ) : (
                  <p className="small soft">{m.roadmap_no_tasks()}</p>
                )}
              </div>
              <div>
                {p.features.length > 0 && (
                  <>
                    <h4>{m.roadmap_features()}</h4>
                    <ul className="road-feat small">
                      {p.features.map((f) => (
                        <li key={f}>{f}</li>
                      ))}
                    </ul>
                  </>
                )}
                {p.exit.length > 0 && (
                  <>
                    <h4>
                      {next ? m.roadmap_exit_next({ n: String(i + 2) }) : m.roadmap_exit_last()}
                    </h4>
                    <ul className="road-feat small">
                      {p.exit.map((x) => (
                        <li key={x}>{x}</li>
                      ))}
                    </ul>
                    {p.state === 'done' && <p className="small soft">{m.roadmap_exit_check()}</p>}
                  </>
                )}
              </div>
            </div>
          </article>
        );
      })}
    </>
  );
}

function Board({ road }: Readonly<{ road: Roadmap }>) {
  const phase = road.phases.find((p) => p.id === road.current) ?? road.phases[0]!;
  const started = road.phases.flatMap((p) =>
    p.tasks.filter((t) => t.column !== null).map((t) => ({ ...t, phase: p.title })),
  );
  return (
    <>
      <p className="small soft">{m.roadmap_board_intro({ phase: phase.title })}</p>
      <div className="road-board">
        {COLUMNS.map((c) => {
          const here = started.filter((t) => t.column === c);
          return (
            <section key={c} className="road-lane" aria-label={COLUMN[c].text()}>
              <h4>
                {COLUMN[c].text()} <span>{here.length}</span>
              </h4>
              {here.map((t) => (
                <div key={t.id} className="road-ticket">
                  <span className="road-id">
                    {t.number ? `#${t.number}` : ''} · {t.phase}
                  </span>
                  <span className="road-t">{t.title}</span>
                  {t.due && c !== 'done' && (
                    <span className="small mute">{m.roadmap_due({ day: day(t.due) })}</span>
                  )}
                  {c === 'decide' && (
                    <a className="btn btn-primary btn-sm" href="/decide">
                      {m.roadmap_decide()}
                    </a>
                  )}
                </div>
              ))}
            </section>
          );
        })}
      </div>
    </>
  );
}

const iso = (d: Date) => d.toISOString().slice(0, 10);

function Calendar({ road, projectId }: Readonly<{ road: Roadmap; projectId: string }>) {
  const toast = useToast();
  const [url, setUrl] = useState<string | null>(null);
  const [shift, setShift] = useState(0);
  const events = new Map<string, { kind: 'ms' | 'due' | 'from'; text: string }[]>();
  const add = (d: string | null, kind: 'ms' | 'due' | 'from', text: string) => {
    if (!d) return;
    events.set(d, [...(events.get(d) ?? []), { kind, text }]);
  };
  for (const p of road.phases) {
    add(p.milestone, 'ms', m.roadmap_cal_milestone({ phase: p.title }));
    for (const t of p.tasks) {
      if (t.column === 'done') continue;
      add(t.due, 'due', `${t.number ? `#${t.number} ` : ''}${t.title}`);
      add(t.notBefore, 'from', m.roadmap_cal_from({ task: t.number ? `#${t.number}` : t.title }));
    }
  }
  // One month at a time, weeks from Monday; the person moves month by month.
  const today = new Date();
  const first = new Date(Date.UTC(today.getFullYear(), today.getMonth() + shift, 1));
  const start = new Date(first);
  start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0));
  const weeks = Math.ceil((last.getTime() - start.getTime()) / (7 * 864e5) + 1 / 7);
  const days = Array.from({ length: weeks * 7 }, (_, i) => {
    const d = new Date(start);
    d.setUTCDate(d.getUTCDate() + i);
    return d;
  });
  const todayIso = iso(new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())));
  const subscribe = async () => {
    const r = await api<{ url: string }>(`/v1/projects/${projectId}/calendar`, { method: 'POST' });
    if (!r.ok) return toast(label('error', r.error.code));
    setUrl(r.data.url.replace(/^https?:/u, 'webcal:'));
  };
  return (
    <>
      <div className="road-cal-head">
        <h3>
          {first.toLocaleDateString(getLocale(), {
            month: 'long',
            year: 'numeric',
            timeZone: 'UTC',
          })}
        </h3>
        <Button size="sm" onClick={() => setShift((n) => n - 1)}>
          {m.roadmap_month_prev()}
        </Button>
        <Button size="sm" onClick={() => setShift((n) => n + 1)}>
          {m.roadmap_month_next()}
        </Button>
      </div>
      <div className="road-cal" role="grid" aria-label={m.roadmap_view_calendar()}>
        {days.slice(0, 7).map((d) => (
          <div key={`h${iso(d)}`} className="road-cal-dn" role="columnheader">
            {d.toLocaleDateString(getLocale(), { weekday: 'short', timeZone: 'UTC' })}
          </div>
        ))}
        {days.map((d) => (
          <div
            key={iso(d)}
            className="road-cal-day"
            data-today={iso(d) === todayIso || undefined}
            data-out={d.getUTCMonth() !== first.getUTCMonth() || undefined}
          >
            <span className="road-cal-d">{d.getUTCDate()}</span>
            {(events.get(iso(d)) ?? []).map((e) => (
              <span key={e.text} className="road-ev" data-kind={e.kind}>
                {e.text}
              </span>
            ))}
          </div>
        ))}
      </div>
      <div className="road-ical">
        <p className="small soft">{m.roadmap_ical_body()}</p>
        {url ? (
          <>
            <code>{url}</code>
            <Button
              onClick={() => {
                void navigator.clipboard.writeText(url);
                toast(m.roadmap_ical_copied());
              }}
            >
              {m.roadmap_ical_copy()}
            </Button>
          </>
        ) : (
          <Button onClick={() => void subscribe()}>{m.roadmap_ical_make()}</Button>
        )}
      </div>
      {url && <p className="small soft">{m.roadmap_ical_once()}</p>}
    </>
  );
}

function Milestones({ road }: Readonly<{ road: Roadmap }>) {
  const dated = road.phases.filter((p) => p.milestone);
  if (!dated.length) return <p className="soft">{m.roadmap_no_milestones()}</p>;
  // A phase runs from the previous milestone to its own; the first one, four weeks before its own.
  const ends = dated.map((p) => Date.parse(p.milestone!));
  const starts = ends.map((e, i) => (i === 0 ? e - 28 * 864e5 : ends[i - 1]!));
  const t0 = Math.min(Date.now(), starts[0]!) - 5 * 864e5;
  const t1 = Math.max(Date.now(), ends.at(-1)!) + 10 * 864e5;
  const x = (t: number) => `${((t - t0) / (t1 - t0)) * 100}%`;
  return (
    <>
      <div className="road-tl" aria-hidden="true">
        {dated.map((p, i) => {
          const left = x(starts[i]!);
          const width = `${((ends[i]! - starts[i]!) / (t1 - t0)) * 100}%`;
          return (
            <span key={p.id}>
              <span
                className="road-span"
                data-now={p.id === road.current || undefined}
                style={{ left, width, top: `${12 + i * 44}px` }}
              >
                {p.title}
              </span>
              <span className="road-ms" style={{ left: x(ends[i]!) }} />
            </span>
          );
        })}
        <span className="road-today" style={{ left: x(Date.now()) }}>
          <span>{m.roadmap_today()}</span>
        </span>
      </div>
      <ol className="road-ms-list">
        {dated.map((p) => (
          <li key={p.id}>
            <span className="road-date">
              {day(p.milestone!, { day: 'numeric', month: 'short', year: 'numeric' })}
            </span>
            <strong>{p.title}</strong>
            {p.outcome && <p className="small soft">{p.outcome}</p>}
            <StateText tone={PHASE[p.state].tone}>{PHASE[p.state].text()}</StateText>
          </li>
        ))}
      </ol>
    </>
  );
}

/** The plan as its file (136): the same plan as the other views, as Pono holds it. */
function PlanText({ road }: Readonly<{ road: Roadmap }>) {
  return road.file ? (
    <>
      <p className="small soft">
        {road.file.pending
          ? m.roadmap_text_pending({ ref: `#${road.file.pending}` })
          : m.roadmap_text_intro()}
      </p>
      <pre className="road-yaml">{road.file.yaml}</pre>
    </>
  ) : (
    <p className="soft">{m.roadmap_text_none()}</p>
  );
}

export function Roadmap({
  projectId,
  initial = 'phases',
}: Readonly<{ projectId: string; initial?: View }>) {
  const data = useApi<Roadmap>(`/v1/projects/${projectId}/roadmap`);
  const [view, setView] = useState<View>(initial);
  // 140: opened on « #tasks » (the old tasks tab), or the hash set after the first paint: that view.
  useEffect(() => {
    const read = () => {
      if (window.location.hash === '#tasks') setView('tasks');
    };
    read();
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []);
  if (!data.result) return <p className="soft">{m.roadmap_loading()}</p>;
  if (!data.result.ok) return <p className="error">{label('error', data.result.error.code)}</p>;
  const road = data.result.data;
  if (road.source === 'none')
    return (
      <section className="road">
        <h2>{m.roadmap_title()}</h2>
        <p className="soft">{m.roadmap_none()}</p>
        <TaskViews projectId={projectId} />
      </section>
    );
  const current = road.phases.find((p) => p.id === road.current);
  const done = road.phases.flatMap((p) => p.tasks).filter((t) => t.column === 'done').length;
  const total = road.phases.flatMap((p) => p.tasks).filter((t) => t.number !== null).length;
  const next = road.phases.find((p) => p.id === road.next);
  return (
    <section className="road">
      <h2>{m.roadmap_title()}</h2>
      <p className="road-where">
        {road.position && current ? (
          <b>
            {m.planprop_phase_n({ n: String(road.position.n), total: String(road.position.of) })} ·{' '}
            {current.title}
          </b>
        ) : null}
        {' · '}
        {m.roadmap_tasks_done({ done: String(done), total: String(total) })}
        {current?.milestone ? ` · ${m.roadmap_milestone_on({ day: day(current.milestone) })}` : ''}
      </p>
      {road.waiting ? (
        <div className="road-status" role="status">
          <p>{m.roadmap_waiting({ ref: `#${road.waiting.number}`, title: road.waiting.title })}</p>
          <a className="btn btn-primary btn-sm" href="/decide">
            {m.roadmap_decide()}
          </a>
        </div>
      ) : next ? (
        <div className="road-status" role="status">
          <p>{m.planprop_next({ phase: next.title })}</p>
        </div>
      ) : null}
      <div className="road-bar">
        <Segmented
          label={m.roadmap_views()}
          value={view}
          onChange={setView}
          options={[
            ['phases', m.planprop_phases()],
            ['uses', m.roadmap_view_uses()],
            ['tasks', m.tab_tasks()],
            ['board', m.roadmap_view_board()],
            ['calendar', m.roadmap_view_calendar()],
            ['milestones', m.roadmap_view_milestones()],
            ['text', m.roadmap_view_text()],
          ]}
        />
        <span className="small soft">
          {road.file?.pending
            ? m.roadmap_source_pending({ ref: `#${road.file.pending}` })
            : m.roadmap_source()}
        </span>
      </div>
      {view === 'phases' && <Phases road={road} />}
      {view === 'uses' && <BuildCard projectId={projectId} inRoadmap />}
      {view === 'tasks' && <TaskViews projectId={projectId} board={false} />}
      {view === 'board' && <Board road={road} />}
      {view === 'calendar' && <Calendar road={road} projectId={projectId} />}
      {view === 'milestones' && <Milestones road={road} />}
      {view === 'text' && <PlanText road={road} />}
    </section>
  );
}
