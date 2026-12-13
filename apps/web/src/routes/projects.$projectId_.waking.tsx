import { createFileRoute } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { Shell } from '@/features/shell/Shell';
import { Card } from '@/features/shell/ui';
import { api } from '@/lib/api';
import { label } from '@/lib/labels';
import * as m from '@/paraglide/messages.js';
import { StateText } from '@/ui/kit';

export const Route = createFileRoute('/projects/$projectId_/waking')({
  component: function WakingPage() {
    const { projectId } = Route.useParams();
    return (
      <Shell section="home" crumb={m.waking_title()}>
        <Waking id={projectId} />
      </Shell>
    );
  },
});

type Step = 'waking' | 'starting' | 'ready';

const TRANSIENT = new Set([
  'provider.conflict',
  'provider.unavailable',
  'provider.unreachable',
  'provider.rate_limited',
]);

/**
 * 136: the preview of a sandbox that slept. The person opened a link to see their app; Pono wakes
 * the sandbox, starts the app, then opens the preview by itself. Never a raw error for a nap.
 */
function Waking({ id }: Readonly<{ id: string }>) {
  const [step, setStep] = useState<Step>('waking');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let stop = false;
    // 139 (T6): a service busy changing state or slow to answer is waited for, a few times.
    let patience = 15;
    const tick = async () => {
      const r = await api<{ ready: boolean; step: Step }>(`/v1/projects/${id}/preview/wake`, {
        method: 'POST',
      });
      if (stop) return;
      if (!r.ok) {
        if (TRANSIENT.has(r.error.code) && patience-- > 0) {
          setTimeout(() => void tick(), 4000);
          return;
        }
        setError(label('error', r.error.code));
        return;
      }
      setStep(r.data.step);
      if (r.data.ready) window.location.replace(`/v1/projects/${id}/preview`);
      else setTimeout(() => void tick(), 4000);
    };
    void tick();
    return () => {
      stop = true;
    };
  }, [id]);
  return (
    <Card title={m.waking_title()} icon="server">
      <p>{m.waking_body()}</p>
      {error ? (
        <p className="error" role="alert">
          {error}
        </p>
      ) : (
        <p role="status" aria-live="polite">
          <StateText tone="active">
            {step === 'waking'
              ? m.waking_step_server()
              : step === 'starting'
                ? m.waking_step_app()
                : m.waking_step_open()}
          </StateText>
        </p>
      )}
    </Card>
  );
}
