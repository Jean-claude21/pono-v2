import { useEffect, useState } from 'react';
import { Card, Icon } from '@/features/shell/ui';
import { api, useApi } from '@/lib/api';
import { label } from '@/lib/labels';
import * as m from '@/paraglide/messages.js';

/**
 * « Cette nuit » (057): what the routine did in the last 24 hours, what waits for the person's
 * validation, what came back. Nothing happened: nothing shown.
 */

interface NightTask {
  projectId: string;
  project: string;
  number: number;
  title: string | null;
  note: string | null;
}
interface NightReport {
  done: NightTask[];
  tried: NightTask[];
  handedBack: NightTask[];
  waiting: { projectId: string; project: string; number: number; title: string }[];
}

function Line({ t }: Readonly<{ t: NightTask }>) {
  return (
    <li>
      <a className="name" href={`/projects/${t.projectId}#tasks`}>
        {t.project} · #{t.number} {t.title ?? ''}
      </a>
      {t.note && <span className="small soft"> {t.note}</span>}
    </li>
  );
}

export function NightCard() {
  const data = useApi<NightReport>('/v1/night');
  if (!data.result?.ok) return null;
  const r = data.result.data;
  if (!r.done.length && !r.tried.length && !r.handedBack.length) return null;
  const block = (title: string, list: NightTask[]) =>
    list.length > 0 && (
      <div className="night-block">
        <h3 className="tiny mute">{title}</h3>
        <ul className="night-list">
          {list.map((t) => (
            <Line key={`${t.projectId}-${t.number}`} t={t} />
          ))}
        </ul>
      </div>
    );
  return (
    <Card title={m.night_title()} icon="moon" foot={m.night_foot()}>
      {r.waiting.length > 0 && (
        <p className="notice night-waiting">
          {m.night_waiting({ count: String(r.waiting.length) })}{' '}
          <a className="link" href={`/projects/${r.waiting[0]!.projectId}#releases`}>
            {m.todo_action_validate()}
          </a>
        </p>
      )}
      {block(m.night_handed_back(), r.handedBack)}
      {block(m.night_done(), r.done)}
      {block(m.night_tried(), r.tried)}
    </Card>
  );
}

interface SummaryView {
  summary: boolean;
  summaryHour: number;
  timezone: string | null;
  quietFrom: number;
}

const browserZone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || null;
  } catch {
    return null;
  }
};

/** When the person hears from Pono (057): the morning summary, its hour, and the quiet hours. */
export function SummaryCard() {
  const data = useApi<SummaryView>('/v1/summary');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const zone = browserZone();
  const put = async (body: Record<string, unknown>) => {
    setBusy(true);
    setError(null);
    const r = await api('/v1/summary', { method: 'PUT', body });
    setBusy(false);
    if (!r.ok) setError(label('error', r.error.code));
    data.reload();
  };
  const view = data.result?.ok ? data.result.data : null;
  // The hour is read in the person's own time zone: learnt once from their browser.
  useEffect(() => {
    if (view && !view.timezone && zone) void put({ timezone: zone });
  }, [view?.timezone]);
  if (!view) return null;
  const hours = Array.from({ length: 24 }, (_, h) => h);
  return (
    <Card
      title={m.summary_title()}
      icon="sun"
      foot={m.summary_foot({ from: String(view.quietFrom) })}
    >
      <ul className="rules-list">
        <li className="rule-row">
          <div className="uses-text">
            <span id="summary-on" className="uses-label">
              {m.summary_on()}
            </span>
            <span className="tiny mute">{m.summary_on_help()}</span>
          </div>
          <button
            type="button"
            role="switch"
            className="switch"
            aria-checked={view.summary}
            aria-labelledby="summary-on"
            disabled={busy}
            onClick={() => put({ summary: !view.summary })}
          />
        </li>
        {view.summary && (
          <li className="rule-row">
            <div className="uses-text">
              <label htmlFor="summary-hour" className="uses-label">
                {m.summary_hour()}
              </label>
              <span className="tiny mute">{m.summary_zone({ zone: view.timezone ?? 'UTC' })}</span>
            </div>
            <select
              id="summary-hour"
              className="rule-number"
              value={view.summaryHour}
              disabled={busy}
              onChange={(e) => put({ summaryHour: Number(e.target.value) })}
            >
              {hours.map((h) => (
                <option key={h} value={h}>
                  {m.summary_hour_value({ hour: String(h) })}
                </option>
              ))}
            </select>
          </li>
        )}
      </ul>
      {error && <p className="notice warning">{error}</p>}
      {zone && view.timezone && zone !== view.timezone && (
        <button type="button" className="link-btn small" onClick={() => put({ timezone: zone })}>
          <Icon name="globe" /> {m.summary_use_zone({ zone })}
        </button>
      )}
    </Card>
  );
}
