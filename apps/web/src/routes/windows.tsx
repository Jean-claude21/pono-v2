import { createFileRoute } from '@tanstack/react-router';
import { useState, type FormEvent } from 'react';
import { Shell } from '@/features/shell/Shell';
import { SubNav } from '@/features/shell/SubNav';
import { Icon, PageHead } from '@/features/shell/ui';
import { useToast } from '@/features/shell/toast';
import { api, useApi, type ProjectView } from '@/lib/api';
import { label, money, when } from '@/lib/labels';
import * as m from '@/paraglide/messages.js';
import { getLocale } from '@/paraglide/runtime.js';
import { Button, IconButton, Segments, StateText, Toggle } from '@/ui/kit';

export const Route = createFileRoute('/windows')({
  component: () => (
    <Shell section="account">
      <SubNav group="account" current="windows" />
      <Windows />
    </Shell>
  ),
});

interface WindowView {
  id: string;
  name: string;
  kind: 'night' | 'weekend' | 'now' | 'custom';
  days: number[];
  startHour: number | null;
  endHour: number | null;
  startsAt: string | null;
  endsAt: string | null;
  enabled: boolean;
  projects: string[] | null;
  maxTasks: number;
  budgetMinutes: number | null;
  budgetMicros: number | null;
  reach: 'pr' | 'preview';
  open: boolean;
}
interface PauseView {
  id: string;
  projectId: string | null;
  startsOn: string;
  endsOn: string;
  note: string | null;
}
interface WindowsData {
  windows: WindowView[];
  pauses: PauseView[];
  timezone: string | null;
}

const DAY: (() => string)[] = [
  m.day_sun,
  m.day_mon,
  m.day_tue,
  m.day_wed,
  m.day_thu,
  m.day_fri,
  m.day_sat,
];
/** Monday first, as people read a week. */
const WEEK = [1, 2, 3, 4, 5, 6, 0];
const HOURS = Array.from({ length: 24 }, (_, h) => h);
const hour = (h: number) => m.windows_hour({ hour: String(h) });
/** A local date (YYYY-MM-DD) as people read it: « jeu. 24 déc. ». */
const day = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString(getLocale(), {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });

/** « Tous les jours, 23 h à 7 h », « Sam. et dim., 9 h à 19 h », « Jusqu'à 17 h ». */
function sayWhen(w: WindowView): string {
  if (w.kind === 'now') return m.windows_until({ when: when(w.endsAt) });
  const days =
    w.days.length === 7
      ? m.windows_every_day()
      : WEEK.filter((d) => w.days.includes(d))
          .map((d) => DAY[d]!())
          .join(', ');
  return m.windows_span({ days, from: hour(w.startHour!), to: hour(w.endHour!) });
}

function WindowCard({
  w,
  projects,
  onChanged,
}: Readonly<{ w: WindowView; projects: ProjectView[]; onChanged: () => void }>) {
  const toast = useToast();
  const patch = async (body: Record<string, unknown>) => {
    const r = await api(`/v1/windows/${w.id}`, { method: 'PATCH', body });
    if (!r.ok) return toast(label('error', r.error.code));
    onChanged();
  };
  const remove = async () => {
    const r = await api(`/v1/windows/${w.id}`, { method: 'DELETE' });
    if (!r.ok) return toast(label('error', r.error.code));
    toast(m.windows_removed());
    onChanged();
  };
  const numberOrNull = (v: string) => (v.trim() ? Math.max(1, Math.round(Number(v))) : null);
  return (
    <article className="window-card" data-open={w.open || undefined}>
      <header>
        <div>
          <h3>{w.name}</h3>
          <p className="mute small">{sayWhen(w)}</p>
        </div>
        <StateText tone={w.open ? 'active' : w.enabled ? 'idle' : 'idle'}>
          {w.open ? m.windows_open() : w.enabled ? m.windows_closed() : m.windows_off()}
        </StateText>
        <Toggle
          label={m.windows_enabled()}
          checked={w.enabled}
          onChange={(v) => void patch({ enabled: v })}
        />
        <IconButton label={m.windows_remove()} onClick={() => void remove()}>
          <Icon name="close" />
        </IconButton>
      </header>
      <div className="window-limits">
        <label className="field">
          <span>{m.windows_projects()}</span>
          <select
            value={w.projects?.[0] ?? ''}
            onChange={(e) => void patch({ projects: e.target.value ? [e.target.value] : null })}
          >
            <option value="">{m.windows_all_projects()}</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>{m.windows_max_tasks()}</span>
          <input
            type="number"
            min={1}
            max={50}
            defaultValue={w.maxTasks}
            onBlur={(e) =>
              Number(e.target.value) !== w.maxTasks &&
              void patch({ maxTasks: numberOrNull(e.target.value) ?? 1 })
            }
          />
        </label>
        <label className="field">
          <span>{m.windows_budget_minutes()}</span>
          <input
            type="number"
            min={1}
            placeholder={m.windows_no_limit()}
            defaultValue={w.budgetMinutes ?? ''}
            onBlur={(e) => void patch({ budgetMinutes: numberOrNull(e.target.value) })}
          />
        </label>
        <label className="field">
          <span>{m.windows_budget_money()}</span>
          <input
            type="number"
            min={1}
            placeholder={m.windows_no_limit()}
            defaultValue={w.budgetMicros ? w.budgetMicros / 1_000_000 : ''}
            onBlur={(e) => {
              const v = numberOrNull(e.target.value);
              void patch({ budgetMicros: v === null ? null : v * 1_000_000 });
            }}
          />
          {w.budgetMicros !== null && <small className="mute">{money(w.budgetMicros)}</small>}
        </label>
        <div className="field">
          <span>{m.windows_reach()}</span>
          <Segments
            label={m.windows_reach()}
            value={w.reach}
            onChange={(reach) => void patch({ reach })}
            items={[
              { value: 'pr', label: m.windows_reach_pr() },
              { value: 'preview', label: m.windows_reach_preview() },
            ]}
          />
        </div>
      </div>
    </article>
  );
}

function Custom({ onDone }: Readonly<{ onDone: () => void }>) {
  const toast = useToast();
  const [days, setDays] = useState<number[]>([1, 2, 3, 4, 5]);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const r = await api('/v1/windows', {
      method: 'POST',
      body: {
        preset: 'custom',
        name: String(form.get('name') || '').trim() || undefined,
        days,
        startHour: Number(form.get('start')),
        endHour: Number(form.get('end')),
      },
    });
    if (!r.ok) return toast(label('error', r.error.code));
    toast(m.windows_added());
    onDone();
  };
  return (
    <form className="window-custom" onSubmit={(e) => void submit(e)}>
      <label className="field">
        <span>{m.windows_name()}</span>
        <input name="name" maxLength={60} placeholder={m.windows_name_hint()} />
      </label>
      <fieldset className="window-days">
        <legend>{m.windows_days()}</legend>
        {WEEK.map((d) => (
          <label key={d} className="day-chip">
            <input
              type="checkbox"
              checked={days.includes(d)}
              onChange={(e) =>
                setDays(e.target.checked ? [...days, d] : days.filter((x) => x !== d))
              }
            />
            {DAY[d]!()}
          </label>
        ))}
      </fieldset>
      <label className="field">
        <span>{m.windows_from()}</span>
        <select name="start" defaultValue={20}>
          {HOURS.map((h) => (
            <option key={h} value={h}>
              {hour(h)}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>{m.windows_to()}</span>
        <select name="end" defaultValue={23}>
          {HOURS.map((h) => (
            <option key={h} value={h}>
              {hour(h)}
            </option>
          ))}
        </select>
      </label>
      <Button variant="primary" type="submit" disabled={days.length === 0}>
        {m.windows_add()}
      </Button>
    </form>
  );
}

function Pauses({
  pauses,
  projects,
  onChanged,
}: Readonly<{ pauses: PauseView[]; projects: ProjectView[]; onChanged: () => void }>) {
  const toast = useToast();
  const add = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const el = e.currentTarget;
    const form = new FormData(el);
    const r = await api('/v1/pauses', {
      method: 'POST',
      body: {
        startsOn: String(form.get('from')),
        endsOn: String(form.get('to') || form.get('from')),
        projectId: String(form.get('project') || '') || null,
        note: String(form.get('note') || '').trim() || undefined,
      },
    });
    if (!r.ok) return toast(label('error', r.error.code));
    toast(m.windows_paused());
    el.reset();
    onChanged();
  };
  const remove = async (id: string) => {
    const r = await api(`/v1/pauses/${id}`, { method: 'DELETE' });
    if (!r.ok) return toast(label('error', r.error.code));
    onChanged();
  };
  const name = (id: string | null) =>
    id ? (projects.find((p) => p.id === id)?.name ?? '—') : m.windows_all_projects();
  return (
    <section className="panel" aria-labelledby="pauses">
      <header className="panel-head">
        <h2 id="pauses">{m.windows_pauses()}</h2>
      </header>
      {pauses.length === 0 ? (
        <p className="mute small">{m.windows_no_pause()}</p>
      ) : (
        <ul className="pause-list">
          {pauses.map((p) => (
            <li key={p.id}>
              <span>
                {p.startsOn === p.endsOn
                  ? day(p.startsOn)
                  : m.windows_pause_range({ from: day(p.startsOn), to: day(p.endsOn) })}
              </span>
              <span>{name(p.projectId)}</span>
              <span className="mute">{p.note}</span>
              <IconButton label={m.windows_remove()} onClick={() => void remove(p.id)}>
                <Icon name="close" />
              </IconButton>
            </li>
          ))}
        </ul>
      )}
      <form className="pause-form" onSubmit={(e) => void add(e)}>
        <label className="field">
          <span>{m.windows_pause_from()}</span>
          <input type="date" name="from" required />
        </label>
        <label className="field">
          <span>{m.windows_pause_to()}</span>
          <input type="date" name="to" />
        </label>
        <label className="field">
          <span>{m.windows_projects()}</span>
          <select name="project" defaultValue="">
            <option value="">{m.windows_all_projects()}</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>{m.windows_pause_note()}</span>
          <input name="note" maxLength={300} />
        </label>
        <Button type="submit">{m.windows_pause_add()}</Button>
      </form>
    </section>
  );
}

/**
 * Créneaux (071): when the agent may work alone. Presets first (night, weekend, now for two hours),
 * custom hours next; each window carries its limits; pauses below.
 */
function Windows() {
  const data = useApi<WindowsData>('/v1/windows');
  const projects = useApi<{ projects: ProjectView[] }>('/v1/projects');
  const toast = useToast();
  const [custom, setCustom] = useState(false);
  if (!data.result) return <p className="mute">{m.loading()}</p>;
  if (!data.result.ok) return <p className="error">{label('error', data.result.error.code)}</p>;
  const { windows, pauses, timezone } = data.result.data;
  const list = projects.result?.ok ? projects.result.data.projects : [];
  const preset = async (p: 'night' | 'weekend' | 'now') => {
    const r = await api('/v1/windows', { method: 'POST', body: { preset: p } });
    if (!r.ok) return toast(label('error', r.error.code));
    toast(m.windows_added());
    data.reload();
  };
  return (
    <>
      <PageHead title={m.windows_title()} intro={m.windows_intro()} />
      <p className="mute small">
        {m.windows_timezone({ zone: timezone ?? 'UTC' })}{' '}
        <a className="link" href="/rules">
          {m.windows_timezone_change()}
        </a>
      </p>
      <div className="row window-presets">
        <Button onClick={() => void preset('night')}>{m.windows_preset_night()}</Button>
        <Button onClick={() => void preset('weekend')}>{m.windows_preset_weekend()}</Button>
        <Button onClick={() => void preset('now')}>{m.windows_preset_now()}</Button>
        <Button variant="ghost" onClick={() => setCustom(!custom)}>
          {m.windows_preset_custom()}
        </Button>
      </div>
      {custom && (
        <Custom
          onDone={() => {
            setCustom(false);
            data.reload();
          }}
        />
      )}
      {windows.length === 0 ? (
        <div className="ui-verdict" data-state="idle" role="status">
          <b>{m.windows_none()}</b>
        </div>
      ) : (
        <div className="window-list">
          {windows.map((w) => (
            <WindowCard key={w.id} w={w} projects={list} onChanged={data.reload} />
          ))}
        </div>
      )}
      <Pauses pauses={pauses} projects={list} onChanged={data.reload} />
    </>
  );
}
