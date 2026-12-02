import { useState } from 'react';
import { Card } from '@/features/shell/ui';
import { CopyField } from '@/features/start/Start';
import { api, useApi } from '@/lib/api';
import { label } from '@/lib/labels';
import { nameOf } from '@/lib/providers';
import * as m from '@/paraglide/messages.js';

interface LinkView {
  link: { provider: string; project: string } | null;
  trackers: { provider: string; projects: { slug: string; name: string }[] | null }[];
}

/**
 * The project's error tracker (054): which of the person's GlitchTip or Sentry projects watches this
 * site. Pono installs the webhook when the tracker allows it; otherwise it gives the address to paste.
 */
export function ErrorsLink({ projectId }: Readonly<{ projectId: string }>) {
  const data = useApi<LinkView>(`/v1/projects/${projectId}/errors`);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ installed: boolean; webhook: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!data.result?.ok) return null;
  const { link, trackers } = data.result.data;
  if (!trackers.length) return null;
  const choose = async (value: string) => {
    const [provider, project] = value.split('::');
    if (!provider || !project) return;
    setBusy(true);
    setError(null);
    const r = await api<{ installed: boolean; webhook: string }>(
      `/v1/projects/${projectId}/errors`,
      {
        method: 'PUT',
        body: { provider, project },
      },
    );
    setBusy(false);
    if (r.ok) setDone(r.data);
    else setError(label('error', r.error.code));
    data.reload();
  };
  return (
    <Card title={m.errors_title()} icon="alert" foot={m.errors_foot()}>
      <div className="field">
        <label htmlFor={`errors-${projectId}`}>{m.errors_choose()}</label>
        <select
          id={`errors-${projectId}`}
          disabled={busy}
          value={link ? `${link.provider}::${link.project}` : ''}
          onChange={(e) => choose(e.target.value)}
        >
          <option value="">{m.errors_none()}</option>
          {trackers.map((t) =>
            (t.projects ?? []).map((p) => (
              <option key={`${t.provider}::${p.slug}`} value={`${t.provider}::${p.slug}`}>
                {nameOf(t.provider)} · {p.name}
              </option>
            )),
          )}
        </select>
      </div>
      {trackers.some((t) => t.projects === null) && (
        <p className="small mute mt-sm">{m.errors_unreachable()}</p>
      )}
      {error && <p className="notice warning">{error}</p>}
      {done?.installed && <p className="notice healthy">{m.errors_installed()}</p>}
      {done && !done.installed && (
        <div className="mt-sm">
          <p className="small soft">{m.errors_paste()}</p>
          <CopyField value={done.webhook} label={m.errors_title()} />
        </div>
      )}
    </Card>
  );
}
