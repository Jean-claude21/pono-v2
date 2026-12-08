import { useState } from 'react';
import { Card } from '@/features/shell/ui';
import { useToast } from '@/features/shell/toast';
import { api, useApi } from '@/lib/api';
import { label, when } from '@/lib/labels';
import * as m from '@/paraglide/messages.js';
import { Button, StateText } from '@/ui/kit';

/**
 * Incidents (082, D-088): the code host tells Pono when a workflow or a production deployment
 * fails; the « CI cassée » and « construction en échec » loops decide what Pono does with it.
 */
export function ProjectIncidents({ projectId }: Readonly<{ projectId: string }>) {
  const toast = useToast();
  const data = useApi<{ hook: string | null; available: boolean }>(
    `/v1/projects/${projectId}/incidents`,
  );
  const [busy, setBusy] = useState(false);
  if (!data.result?.ok || !data.result.data.available) return null;
  const { hook } = data.result.data;
  const connect = async () => {
    setBusy(true);
    const r = await api(`/v1/projects/${projectId}/incidents/hook`, { method: 'POST' });
    setBusy(false);
    if (!r.ok) return toast(label('error', r.error.code));
    toast(m.incidents_connected());
    data.reload();
  };
  return (
    <Card title={m.incidents_title()} icon="alert">
      <p className="mute small mt-sm">{m.incidents_lead()}</p>
      <div className="incidents-row">
        {hook ? (
          <StateText tone="healthy">{m.incidents_since({ date: when(hook) })}</StateText>
        ) : (
          <StateText tone="idle">{m.incidents_off()}</StateText>
        )}
        <Button
          size="sm"
          variant={hook ? 'ghost' : 'primary'}
          disabled={busy}
          onClick={() => void connect()}
        >
          {hook ? m.incidents_again() : m.incidents_connect()}
        </Button>
      </div>
      <p className="small soft">
        <a href="/rules">{m.incidents_loops()}</a>
      </p>
    </Card>
  );
}
