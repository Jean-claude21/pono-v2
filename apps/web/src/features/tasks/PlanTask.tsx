import { useState, type FormEvent } from 'react';
import { useToast } from '@/features/shell/toast';
import { api, useApi } from '@/lib/api';
import { label } from '@/lib/labels';
import * as m from '@/paraglide/messages.js';
import { Button } from '@/ui/kit';

export interface TaskPlan {
  notBefore: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  due: string | null;
  after: number[];
  windowId: string | null;
  position: number | null;
}
export type Waiting = 'not_before' | 'period' | 'after' | 'window';

export const WAITING: Record<Waiting, () => string> = {
  not_before: m.plan_waiting_not_before,
  period: m.plan_waiting_period,
  after: m.plan_waiting_after,
  window: m.plan_waiting_window,
};

const day = (raw: FormDataEntryValue | null): string | null => String(raw ?? '').trim() || null;

/**
 * Planning a task (075): not before, the span, by when, after which tasks, in which window, and the
 * person's order. Only what changed is sent; an empty field clears it.
 */
export function PlanTask({
  projectId,
  number,
  plan,
  waiting,
  onSaved,
}: Readonly<{
  projectId: string;
  number: number;
  plan: TaskPlan;
  waiting: Waiting | null;
  onSaved: () => void;
}>) {
  const windows = useApi<{ windows: { id: string; name: string }[] }>('/v1/windows');
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const save = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const after = String(f.get('after') ?? '')
      .split(/[\s,#]+/)
      .map(Number)
      .filter((n) => Number.isInteger(n) && n > 0);
    const position = Number(f.get('position') ?? '');
    setBusy(true);
    const r = await api<{ line: string }>(`/v1/projects/${projectId}/tasks/${number}/plan`, {
      method: 'PUT',
      body: {
        notBefore: day(f.get('notBefore')),
        periodStart: day(f.get('periodStart')),
        periodEnd: day(f.get('periodEnd')),
        due: day(f.get('due')),
        after,
        windowId: String(f.get('windowId') ?? '') || null,
        position: Number.isInteger(position) && position > 0 ? position : null,
      },
    });
    setBusy(false);
    if (!r.ok) return toast(label('error', r.error.code));
    toast(m.plan_saved());
    onSaved();
  };
  const list = windows.result?.ok ? windows.result.data.windows : [];
  return (
    <section className="plan-task" aria-labelledby={`plan-${number}`}>
      <h3 id={`plan-${number}`}>{m.plan_title()}</h3>
      {waiting && <p className="small soft">{WAITING[waiting]()}</p>}
      <form className="plan-form" onSubmit={save} key={JSON.stringify(plan)}>
        <div className="field">
          <label htmlFor="plan-not-before">{m.plan_not_before()}</label>
          <input
            id="plan-not-before"
            name="notBefore"
            type="date"
            defaultValue={plan.notBefore ?? ''}
          />
        </div>
        <div className="field">
          <label htmlFor="plan-due">{m.plan_due()}</label>
          <input id="plan-due" name="due" type="date" defaultValue={plan.due ?? ''} />
        </div>
        <div className="field">
          <label htmlFor="plan-period-start">{m.plan_period_start()}</label>
          <input
            id="plan-period-start"
            name="periodStart"
            type="date"
            defaultValue={plan.periodStart ?? ''}
          />
        </div>
        <div className="field">
          <label htmlFor="plan-period-end">{m.plan_period_end()}</label>
          <input
            id="plan-period-end"
            name="periodEnd"
            type="date"
            defaultValue={plan.periodEnd ?? ''}
          />
        </div>
        <div className="field">
          <label htmlFor="plan-after">{m.plan_after()}</label>
          <input
            id="plan-after"
            name="after"
            inputMode="numeric"
            placeholder={m.plan_after_placeholder()}
            defaultValue={plan.after.map((n) => `#${n}`).join(', ')}
          />
        </div>
        <div className="field">
          <label htmlFor="plan-window">{m.plan_window()}</label>
          <select id="plan-window" name="windowId" defaultValue={plan.windowId ?? ''}>
            <option value="">{m.plan_window_any()}</option>
            {list.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="plan-position">{m.plan_position()}</label>
          <input
            id="plan-position"
            name="position"
            type="number"
            min={1}
            placeholder={m.plan_position_none()}
            defaultValue={plan.position ?? ''}
          />
        </div>
        <div className="plan-actions">
          <Button variant="secondary" type="submit" disabled={busy}>
            {m.plan_save()}
          </Button>
        </div>
      </form>
    </section>
  );
}
