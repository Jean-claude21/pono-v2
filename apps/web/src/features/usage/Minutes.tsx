import { useState, type FormEvent } from 'react';
import { Card, Stats, Thin } from '@/features/shell/ui';
import { useToast } from '@/features/shell/toast';
import { api, useApi } from '@/lib/api';
import { figure, label } from '@/lib/labels';
import * as m from '@/paraglide/messages.js';
import { ProjectMark } from '@/ui/kit';
import { projectHue } from '@/ui/hue';

type Level = 'ok' | 'warning' | 'reached';

export interface MinutesView {
  month: string;
  minutes: {
    used: number;
    plan: number | null;
    budget: number | null;
    limit: number | null;
    left: number | null;
    level: Level;
  };
  tokens: { used: number; input: number; output: number; budget: number | null; level: Level };
  stopped: boolean;
  projects: {
    id: string;
    name: string;
    minutes: number;
    tokens: number;
    budget: number | null;
    level: Level;
  }[];
  byOrigin: { window: number; chat: number; console: number };
  byDay: { day: string; minutes: number }[];
}

const TONE: Record<Level, 'ok' | 'warn' | 'crit'> = { ok: 'ok', warning: 'warn', reached: 'crit' };

const numberOr = (raw: FormDataEntryValue | null): number | null => {
  const n = Number(String(raw ?? '').trim());
  return Number.isInteger(n) && n > 0 ? n : null;
};

/** The month's days, one bar each, scaled on the busiest. */
function Days({ days, month }: Readonly<{ days: MinutesView['byDay']; month: string }>) {
  const [y, mo] = month.split('-').map(Number) as [number, number];
  const count = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  const byDay = new Map(days.map((d) => [Number(d.day.slice(8)), d.minutes]));
  const top = Math.max(1, ...days.map((d) => d.minutes));
  return (
    <div className="minute-days" role="img" aria-label={m.minutes_by_day()}>
      {Array.from({ length: count }, (_, i) => {
        const value = byDay.get(i + 1) ?? 0;
        return (
          <span
            key={i}
            title={`${i + 1} · ${m.minutes_used({ count: String(value) })}`}
            style={{ height: `${Math.max(value ? 6 : 2, (value / top) * 100)}%` }}
            data-empty={value === 0 || undefined}
          />
        );
      })}
    </div>
  );
}

/**
 * Sandbox minutes (074): the month against the plan and the person's own ceiling, where they went
 * (windows, chat, console; projects; days), and the ceilings the person sets here.
 */
export function Minutes() {
  const data = useApi<MinutesView>('/v1/minutes');
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  if (!data.result?.ok) return null;
  const v = data.result.data;
  const percent = v.minutes.limit ? (v.minutes.used / v.minutes.limit) * 100 : null;

  const save = async (body: Record<string, unknown>) => {
    setBusy(true);
    const r = await api('/v1/budgets', { method: 'PUT', body });
    setBusy(false);
    if (!r.ok) return toast(label('error', r.error.code));
    toast(m.minutes_budget_saved());
    data.reload();
  };
  const saveAccount = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    void save({ minutes: numberOr(f.get('minutes')), tokens: numberOr(f.get('tokens')) });
  };
  const saveProject = (id: string, e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    void save({ projectId: id, minutes: numberOr(new FormData(e.currentTarget).get('minutes')) });
  };

  return (
    <Card title={m.minutes_title()} icon="gauge" foot={m.minutes_foot()}>
      <div className="minutes-head">
        <div>
          <p className="minutes-figure figures">
            {m.minutes_used({ count: figure(v.minutes.used) })}
            {v.minutes.limit !== null && <span className="mute"> / {figure(v.minutes.limit)}</span>}
          </p>
          <p className="small soft">
            {v.minutes.left !== null
              ? m.minutes_left_sentence({ count: figure(v.minutes.left) })
              : m.minutes_no_ceiling()}
          </p>
        </div>
        {v.stopped && <p className="notice warning">{m.minutes_stopped()}</p>}
      </div>
      {percent !== null && <Thin percent={percent} tone={TONE[v.minutes.level]} mark />}

      <Stats
        items={[
          { value: figure(v.byOrigin.window), unit: 'min', label: m.minutes_origin_window() },
          { value: figure(v.byOrigin.chat), unit: 'min', label: m.minutes_origin_chat() },
          { value: figure(v.byOrigin.console), unit: 'min', label: m.minutes_origin_console() },
          { value: figure(v.tokens.used), label: m.minutes_tokens() },
        ]}
      />
      <Days days={v.byDay} month={v.month} />

      <form className="minutes-budget" onSubmit={saveAccount}>
        <div className="field">
          <label htmlFor="budget-minutes">{m.minutes_budget_minutes()}</label>
          <input
            id="budget-minutes"
            name="minutes"
            type="number"
            min={1}
            placeholder={m.minutes_budget_none()}
            defaultValue={v.minutes.budget ?? ''}
            key={`m${v.minutes.budget}`}
          />
        </div>
        <div className="field">
          <label htmlFor="budget-tokens">{m.minutes_budget_tokens()}</label>
          <input
            id="budget-tokens"
            name="tokens"
            type="number"
            min={1}
            placeholder={m.minutes_budget_none()}
            defaultValue={v.tokens.budget ?? ''}
            key={`t${v.tokens.budget}`}
          />
        </div>
        <button type="submit" className="btn btn-secondary btn-sm" disabled={busy}>
          {m.minutes_budget_save()}
        </button>
      </form>
      <p className="tiny mute">
        {v.minutes.plan !== null
          ? m.minutes_plan_has({ count: figure(v.minutes.plan) })
          : m.minutes_plan_none()}
      </p>

      {v.projects.length > 0 && (
        <table className="minutes-projects">
          <thead>
            <tr>
              <th scope="col">{m.minutes_col_project()}</th>
              <th scope="col">{m.minutes_col_minutes()}</th>
              <th scope="col">{m.minutes_col_tokens()}</th>
              <th scope="col">{m.minutes_col_budget()}</th>
            </tr>
          </thead>
          <tbody>
            {v.projects.map((p) => (
              <tr key={p.id} data-level={p.level}>
                <th scope="row">
                  <span className="ds-inline">
                    <ProjectMark name={p.name} hue={projectHue(p.id)} small />
                    {p.name}
                  </span>
                </th>
                <td className="figures">{figure(p.minutes)}</td>
                <td className="figures">{figure(p.tokens)}</td>
                <td>
                  <form className="row" onSubmit={(e) => saveProject(p.id, e)}>
                    <input
                      name="minutes"
                      type="number"
                      min={1}
                      aria-label={m.minutes_project_budget({ project: p.name })}
                      placeholder={m.minutes_budget_none()}
                      defaultValue={p.budget ?? ''}
                      key={`p${p.budget}`}
                    />
                    <button type="submit" className="btn btn-ghost btn-sm" disabled={busy}>
                      {m.minutes_budget_save()}
                    </button>
                  </form>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}
