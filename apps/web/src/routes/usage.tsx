import { createFileRoute } from '@tanstack/react-router';
import { SubNav } from '@/features/shell/SubNav';
import { Shell } from '@/features/shell/Shell';
import { PageHead, Loading } from '@/features/shell/ui';
import { useApi } from '@/lib/api';
import { label } from '@/lib/labels';
import { alertText, type UsageView } from '@/lib/usage';
import { Minutes } from '@/features/usage/Minutes';
import * as m from '@/paraglide/messages.js';

export const Route = createFileRoute('/usage')({
  component: () => (
    <Shell section="account">
      <SubNav group="account" current="usage" />
      <Usage />
    </Shell>
  ),
});

/**
 * Consommation (095, 096, D-101): the sandbox minutes, for everyone, the administrator too; the
 * alerts that can stop a production. What things cost lives in Administration.
 */
function Usage() {
  const usage = useApi<UsageView>('/v1/usage');
  if (!usage.result) return <Loading />;
  if (!usage.result.ok) return <p className="notice">{label('error', usage.result.error.code)}</p>;
  const { alerts } = usage.result.data;
  const bad = alerts.filter((a) => a.level === 'bad');
  return (
    <>
      <PageHead title={m.usage_title()} intro={m.usage_intro_minutes()} />
      {alerts.length > 0 && (
        <div className={`verdict${bad.length ? '' : ' warning'}`}>
          <div>
            <span className="mono-label">{m.usage_alerts()}</span>
            {alerts.map((a) => (
              <h3 key={a.id}>{alertText(a)}</h3>
            ))}
          </div>
        </div>
      )}
      <Minutes />
    </>
  );
}
