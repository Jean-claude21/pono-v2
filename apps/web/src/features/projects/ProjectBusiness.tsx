import { useState } from 'react';
import { Card } from '@/features/shell/ui';
import { useToast } from '@/features/shell/toast';
import { api, useApi } from '@/lib/api';
import { figure, label, whenDay } from '@/lib/labels';
import * as m from '@/paraglide/messages.js';
import { Button } from '@/ui/kit';

interface Period {
  count: number;
  totals: { currency: string; amount: number }[];
}
type Sales =
  | { state: 'measured'; provider: string; week: Period; previous: Period }
  | { state: 'not_connected' | 'shared' | 'refused'; provider?: string };
type Visits = { state: 'measured'; visits: number; previous: number } | { state: 'unavailable' };
export type ProposalKind = 'sales_drop' | 'no_sales' | 'visits_drop' | 'sales_up';
interface Proposal {
  id: string;
  kind: ProposalKind;
  detail: Record<string, number>;
  status: 'proposed' | 'task' | 'dismissed';
  taskNumber: number | null;
}
interface Business {
  summary: { from: string; to: string; sales: Sales; visits: Visits } | null;
  proposals: Proposal[];
}

/** One proposal in the person's words (084). */
export function proposalText(kind: string, d: Record<string, unknown>): string {
  const n = (k: string) => String(d[k] ?? '');
  switch (kind) {
    case 'sales_drop':
      return m.business_sales_drop({
        percent: n('percent'),
        count: n('count'),
        previous: n('previous'),
      });
    case 'no_sales':
      return m.business_no_sales({ visits: n('visits') });
    case 'visits_drop':
      return m.business_visits_drop({ percent: n('percent') });
    default:
      return m.business_sales_up({ percent: n('percent') });
  }
}

const money = (p: Period) =>
  p.totals
    .map((t) =>
      new Intl.NumberFormat(undefined, { style: 'currency', currency: t.currency }).format(
        t.amount,
      ),
    )
    .join(' · ');

const day = (iso: string) => whenDay(iso.slice(0, 10));

/**
 * The week (084, D-090): last week's sales and visits, read on Monday, and at most three proposals.
 * Pono proposes; a proposal becomes a task only by the person's gesture.
 */
export function ProjectBusiness({ projectId }: Readonly<{ projectId: string }>) {
  const data = useApi<Business>(`/v1/projects/${projectId}/business`);
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  if (!data.result?.ok) return null;
  const { summary, proposals } = data.result.data;
  const answer = async (id: string, gesture: 'task' | 'dismiss') => {
    setBusy(true);
    const r = await api(`/v1/business/proposals/${id}/${gesture}`, { method: 'POST' });
    setBusy(false);
    if (!r.ok) return toast(label('error', r.error.code));
    toast(gesture === 'task' ? m.decide_loop_made() : m.business_let_go_done());
    data.reload();
  };
  return (
    <Card title={m.business_title()} icon="chart" foot={m.business_foot()}>
      {!summary ? (
        <p className="mute small mt-sm">{m.business_empty()}</p>
      ) : (
        <>
          <p className="mute small mt-sm">
            {m.business_period({
              from: day(summary.from),
              to: day(new Date(new Date(summary.to).getTime() - 86_400_000).toISOString()),
            })}
          </p>
          <dl className="facts mt-md">
            <div className="fact">
              <dt>{m.business_sales()}</dt>
              <dd className="figures">
                {summary.sales.state === 'measured' ? figure(summary.sales.week.count) : '—'}
              </dd>
              <dd className="tiny mute">
                {summary.sales.state === 'measured'
                  ? [
                      money(summary.sales.week),
                      m.business_before({ value: figure(summary.sales.previous.count) }),
                    ]
                      .filter(Boolean)
                      .join(' · ')
                  : summary.sales.state === 'shared'
                    ? m.business_sales_shared()
                    : summary.sales.state === 'refused'
                      ? m.business_sales_refused()
                      : m.business_sales_none()}
              </dd>
            </div>
            <div className="fact">
              <dt>{m.visits_visits()}</dt>
              <dd className="figures">
                {summary.visits.state === 'measured' ? figure(summary.visits.visits) : '—'}
              </dd>
              <dd className="tiny mute">
                {summary.visits.state === 'measured'
                  ? m.business_before({ value: figure(summary.visits.previous) })
                  : m.business_visits_none()}
              </dd>
            </div>
          </dl>
          {proposals.length === 0 ? (
            <p className="mute small">{m.business_no_proposal()}</p>
          ) : (
            <ul className="business-proposals">
              {proposals.map((p) => (
                <li key={p.id}>
                  <p>{proposalText(p.kind, p.detail)}</p>
                  {p.status === 'proposed' ? (
                    <div className="row">
                      <Button size="sm" onClick={() => void answer(p.id, 'task')} disabled={busy}>
                        {m.todo_action_make_task()}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => void answer(p.id, 'dismiss')}
                        disabled={busy}
                      >
                        {m.business_let_go()}
                      </Button>
                    </div>
                  ) : (
                    <p className="tiny mute">
                      {p.status === 'task'
                        ? m.business_made_task({ number: String(p.taskNumber ?? '') })
                        : m.business_let_go_done()}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Card>
  );
}
