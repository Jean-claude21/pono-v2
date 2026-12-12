import { useState, type FormEvent } from 'react';
import { Card } from '@/features/shell/ui';
import { useToast } from '@/features/shell/toast';
import { measureName, say, useMeasures, type Words } from '@/features/loops/words';
import { api, useApi } from '@/lib/api';
import { label, whenDay } from '@/lib/labels';
import * as m from '@/paraglide/messages.js';
import { Button, Segments, StateText, type Tone } from '@/ui/kit';

type Status = 'unread' | 'on_track' | 'behind' | 'reached' | 'missed';
type Direction = 'at_least' | 'at_most';

interface Goal {
  id: string;
  measure: string;
  name: Words;
  unit: string;
  direction: Direction;
  target: number;
  windowDays: number;
  windowed: boolean;
  dueOn: string;
  start: number | null;
  current: number | null;
  progress: number | null;
  elapsed: number;
  status: Status;
}

const STATUS: Record<Status, { tone: Tone; text: () => string }> = {
  unread: { tone: 'idle', text: m.goals_status_unread },
  on_track: { tone: 'healthy', text: m.goals_status_on_track },
  behind: { tone: 'warning', text: m.goals_status_behind },
  reached: { tone: 'healthy', text: m.goals_status_reached },
  missed: { tone: 'failing', text: m.goals_status_missed },
};
const DIRECTION: Record<Direction, () => string> = {
  at_least: m.goals_at_least,
  at_most: m.goals_at_most,
};

/** A number as the measure counts it: a score out of 100 keeps its unit. */
const shown = (n: number, unit: string) =>
  unit === 'score' ? `${n}/100` : unit === 'percent' ? `${n} %` : String(n);

/**
 * A project's goals (126): a figure to reach by a date, read every day with the loops' measures.
 * Each says where it started, where it is, how far along, and whether it keeps pace with the days.
 */
export function ProjectGoals({ projectId }: Readonly<{ projectId: string }>) {
  const toast = useToast();
  const data = useApi<{ goals: Goal[] }>(`/v1/projects/${projectId}/goals`);
  const { measures } = useMeasures();
  const [open, setOpen] = useState(false);
  const [measure, setMeasure] = useState('');
  const [direction, setDirection] = useState<Direction>('at_least');
  const [target, setTarget] = useState('');
  const [days, setDays] = useState('7');
  const [due, setDue] = useState('');
  const [busy, setBusy] = useState(false);
  if (!data.result?.ok) return null;
  const goals = data.result.data.goals;
  const chosen = measures.find((x) => x.id === measure);
  const ready =
    !!chosen?.available && target.trim() !== '' && Number.isFinite(Number(target)) && !!due;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    const r = await api(`/v1/projects/${projectId}/goals`, {
      method: 'POST',
      body: {
        measure,
        direction,
        target: Number(target),
        windowDays: Math.min(90, Math.max(1, Number(days) || 7)),
        dueOn: due,
      },
    });
    setBusy(false);
    if (!r.ok) return toast(label('error', r.error.code));
    toast(m.goals_saved());
    setOpen(false);
    setTarget('');
    data.reload();
  };
  const remove = async (g: Goal) => {
    if (!window.confirm(m.goals_remove_confirm({ name: say(g.name) }))) return;
    const r = await api(`/v1/goals/${g.id}`, { method: 'DELETE' });
    if (!r.ok) return toast(label('error', r.error.code));
    data.reload();
  };

  return (
    <Card
      title={m.goals_title()}
      icon="gauge"
      tools={
        !open && (
          <Button size="sm" onClick={() => setOpen(true)}>
            {m.goals_add()}
          </Button>
        )
      }
    >
      <p className="small soft">{m.goals_lead()}</p>
      {goals.length === 0 && !open && <p className="small mute">{m.goals_empty()}</p>}
      <ul className="goals">
        {goals.map((g) => (
          <li key={g.id} className="goal">
            <div className="goal-head">
              <strong>
                {m.goals_line({
                  name: say(g.name),
                  direction: DIRECTION[g.direction](),
                  target: shown(g.target, g.unit),
                })}
              </strong>
              <StateText tone={STATUS[g.status].tone}>{STATUS[g.status].text()}</StateText>
            </div>
            <span
              className={`quota-bar${g.status === 'behind' || g.status === 'missed' ? ' is-bad' : ''}`}
              role="img"
              aria-label={m.goals_progress({
                n: String(Math.round((g.progress ?? 0) * 100)),
                elapsed: String(Math.round(g.elapsed * 100)),
              })}
            >
              <span style={{ width: `${(g.progress ?? 0) * 100}%` }} />
            </span>
            <p className="small soft goal-facts">
              {g.current !== null && g.start !== null
                ? `${m.goals_now({ current: shown(g.current, g.unit), start: shown(g.start, g.unit) })} · `
                : ''}
              {m.goals_due_on({ date: whenDay(g.dueOn) })} ·{' '}
              {m.goals_progress({
                n: String(Math.round((g.progress ?? 0) * 100)),
                elapsed: String(Math.round(g.elapsed * 100)),
              })}
            </p>
            <button type="button" className="link small" onClick={() => void remove(g)}>
              {m.goals_remove()}
            </button>
          </li>
        ))}
      </ul>
      {open && (
        <form className="goal-new" onSubmit={(e) => void submit(e)}>
          <label>
            <span>{m.goals_measure()}</span>
            <select value={measure} onChange={(e) => setMeasure(e.target.value)}>
              <option value="">{m.loop_new_pick_measure()}</option>
              {measures.map((x) => (
                <option key={x.id} value={x.id} disabled={!x.available}>
                  {measureName(x.id)}
                </option>
              ))}
            </select>
          </label>
          <div className="goal-new-row">
            <Segments<Direction>
              value={direction}
              onChange={setDirection}
              label={m.goals_direction()}
              items={[
                { value: 'at_least', label: m.goals_at_least() },
                { value: 'at_most', label: m.goals_at_most() },
              ]}
            />
            <input
              aria-label={m.goals_target()}
              placeholder={m.goals_target()}
              type="number"
              inputMode="decimal"
              value={target}
              onChange={(e) => setTarget(e.target.value)}
            />
            {chosen?.windowed && (
              <label className="loop-new-days">
                <span>{m.goals_over()}</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={90}
                  value={days}
                  onChange={(e) => setDays(e.target.value)}
                />
                <span>{m.goals_days()}</span>
              </label>
            )}
          </div>
          <label>
            <span>{m.goals_due()}</span>
            <input type="date" value={due} onChange={(e) => setDue(e.target.value)} />
          </label>
          {chosen && !chosen.available && (
            <p className="small" role="status">
              {m.goals_unreadable()}
            </p>
          )}
          <div className="loop-new-actions">
            <Button variant="primary" type="submit" disabled={!ready || busy}>
              {m.goals_save()}
            </Button>
            <Button onClick={() => setOpen(false)}>{m.goals_cancel()}</Button>
          </div>
        </form>
      )}
    </Card>
  );
}
