import { createFileRoute } from '@tanstack/react-router';
import { SubNav } from '@/features/shell/SubNav';
import { useState } from 'react';
import { Shell } from '@/features/shell/Shell';
import { Card, PageHead, StateDot, Stats, Thin, toneOf, Loading } from '@/features/shell/ui';
import { api, useApi } from '@/lib/api';
import { ago, figure, label, money } from '@/lib/labels';
import { alertText, type Reading, type UsageView } from '@/lib/usage';
import { nameOf } from '@/lib/providers';
import { Minutes } from '@/features/usage/Minutes';
import { ThreeLines } from '@/features/usage/ThreeLines';
import * as m from '@/paraglide/messages.js';

export const Route = createFileRoute('/usage')({
  component: () => (
    <Shell section="account">
      <SubNav group="account" current="usage" />
      <Usage />
    </Shell>
  ),
});

function percentOf(r: Reading): number | null {
  return r.used !== null && r.quota ? Math.min(100, Math.round((r.used / r.quota) * 100)) : null;
}

/**
 * What everything costs and uses (D-022): the month's total and where each figure comes from,
 * then one card per provider with its meters against their quotas (047: nothing declared by hand).
 */
function Usage() {
  const usage = useApi<UsageView>('/v1/usage');
  const [busy, setBusy] = useState(false);
  if (!usage.result) return <Loading />;
  if (!usage.result.ok) return <p className="notice">{label('error', usage.result.error.code)}</p>;
  const { total, readings, alerts } = usage.result.data;
  // 095: a person reads their minutes; amounts and meters are Pono's administrator's.
  if (!total)
    return (
      <>
        <PageHead title={m.usage_title()} intro={m.usage_intro_minutes()} />
        <Minutes />
      </>
    );

  const refresh = async () => {
    setBusy(true);
    await api('/v1/usage/refresh', { method: 'POST' });
    setBusy(false);
    usage.reload();
  };

  const providers = [...new Set(readings.map((r) => r.provider))];
  const bad = alerts.filter((a) => a.level === 'bad');
  const lastRead =
    readings
      .map((r) => r.readAt)
      .sort()
      .at(-1) ?? null;

  return (
    <>
      <PageHead
        title={m.usage_title()}
        intro={m.usage_intro()}
        actions={
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={refresh}
            disabled={busy}
          >
            {m.usage_refresh()}
          </button>
        }
      />

      <ThreeLines />

      <Minutes />

      {alerts.length > 0 ? (
        <div className={`verdict${bad.length ? '' : ' warning'}`}>
          <div>
            <span className="mono-label">{m.usage_alerts()}</span>
            {alerts.map((a) => (
              <h3 key={a.id}>{alertText(a)}</h3>
            ))}
          </div>
        </div>
      ) : (
        readings.length > 0 && (
          <div className="verdict healthy">
            <div>
              <span className="mono-label">{m.usage_calm_label()}</span>
              <h3>{m.usage_calm()}</h3>
            </div>
          </div>
        )
      )}

      <Card
        title={m.usage_month()}
        icon="gauge"
        foot={
          <>
            {m.usage_sources_explained()}
            {lastRead ? ` · ${m.usage_read_at({ when: ago(lastRead) })}` : ''}
          </>
        }
      >
        <Stats
          items={[
            { value: money(total.totalMicros), label: m.usage_total() },
            { value: money(total.bySource.measured ?? 0), label: label('source', 'measured') },
            { value: money(total.bySource.estimated ?? 0), label: label('source', 'estimated') },
          ]}
        />
        {total.unavailable > 0 && (
          <p className="tiny mute">
            {m.usage_unavailable_count({ count: String(total.unavailable) })}
          </p>
        )}
      </Card>

      <section className="block">
        <div className="block-head">
          <h2>{m.usage_meters()}</h2>
          <p>{m.usage_meters_body()}</p>
        </div>
        {readings.length === 0 ? (
          <p className="notice">{m.usage_no_reading()}</p>
        ) : (
          <div className="grid-cards">
            {providers.map((provider) => {
              const own = readings.filter((r) => r.provider === provider);
              const worst = Math.max(0, ...own.map((r) => percentOf(r) ?? 0));
              return (
                <Card
                  key={provider}
                  title={nameOf(provider)}
                  icon="plug"
                  tools={
                    worst >= 80 ? (
                      <StateDot
                        state={worst >= 95 ? 'failing' : 'warning'}
                        text={worst >= 95 ? m.overview_alert_bad() : m.overview_alert_warn()}
                      />
                    ) : undefined
                  }
                  foot={m.usage_read_at({ when: ago(own[0]?.readAt ?? null) })}
                >
                  <ul className="lines">
                    {own.map((r) => {
                      const percent = percentOf(r);
                      return (
                        <li key={`${r.meter}-${r.subject}`}>
                          <div className="line-top">
                            <span className="name">{label('meter', r.meter)}</span>
                            <span className={`src ${r.source}`}>{label('source', r.source)}</span>
                          </div>
                          {r.subject && (
                            <div className="line-top">
                              <span className="mono">{r.subject}</span>
                            </div>
                          )}
                          {r.used === null ? (
                            <p className="tiny mute">
                              {r.reason ? label('unavailableReason', r.reason) : '—'}
                            </p>
                          ) : (
                            <>
                              <div className="line-top" style={{ marginTop: 4 }}>
                                <span className="figures sub" style={{ flex: 1 }}>
                                  {figure(r.used)}
                                  {r.quota !== null ? ` / ${figure(r.quota)}` : ''} {r.unit}
                                </span>
                                {percent !== null && <span className="figures">{percent} %</span>}
                              </div>
                              {percent !== null && (
                                <Thin percent={percent} tone={toneOf(percent)} mark />
                              )}
                            </>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </Card>
              );
            })}
          </div>
        )}
      </section>
    </>
  );
}
