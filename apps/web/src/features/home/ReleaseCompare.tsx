import { useState } from 'react';
import { useToast } from '@/features/shell/toast';
import { api, useApi } from '@/lib/api';
import { ago, label } from '@/lib/labels';
import * as m from '@/paraglide/messages.js';
import { SitePicture } from './SitePicture';

interface Guard {
  guard: string;
  passed: boolean;
}
interface Release {
  id: string;
  number: number;
  title: string;
  summary: string | null;
  status: string;
  createdAt: string;
  guards: Guard[];
}

/**
 * A release that waits, as two pictures side by side (093): what is live, and the draft. The
 * person looks, reads the summary in their words and the guards, and decides here.
 */
export function ReleaseCompare({
  projectId,
  projectName,
  number,
  before,
  after,
  onDone,
}: Readonly<{
  projectId: string;
  projectName: string;
  number: number;
  before: string | null;
  after: string | null;
  onDone: () => void;
}>) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const releases = useApi<{ releases: Release[] }>(`/v1/projects/${projectId}/releases`);
  const release = releases.result?.ok
    ? releases.result.data.releases.find((r) => r.number === number && r.status === 'waiting')
    : undefined;

  const act = async (verdict: 'approve' | 'decline') => {
    if (!release) return;
    setBusy(true);
    const r = await api(`/v1/releases/${release.id}/${verdict}`, { method: 'POST' });
    setBusy(false);
    if (!r.ok) return toast(label('error', r.error.code));
    toast(verdict === 'approve' ? m.desk_released() : m.desk_declined());
    onDone();
  };

  return (
    <article
      className="compare"
      aria-label={`${projectName} · ${m.compare_number({ number: String(number) })}`}
    >
      <header className="compare-top">
        <a href={`/projects/${projectId}`}>
          <b>{projectName}</b>
        </a>
        <span className="soft">· {m.compare_number({ number: String(number) })}</span>
        {release && <span className="figures mute compare-when">{ago(release.createdAt)}</span>}
      </header>
      <div className="compare-pair">
        <figure>
          <figcaption>
            <b>{m.compare_live()}</b>
          </figcaption>
          <SitePicture
            projectId={projectId}
            name={projectName}
            deployment={before}
            available={!!before}
            alt={m.picture_live({ name: projectName })}
          />
        </figure>
        <figure className="compare-draft">
          <figcaption>
            <b>{m.compare_draft()}</b>
          </figcaption>
          <SitePicture
            projectId={projectId}
            name={projectName}
            deployment={after}
            available={!!after}
            alt={m.picture_draft({ name: projectName })}
          />
        </figure>
      </div>
      <div className="compare-under">
        <p className="compare-summary">{release?.summary ?? release?.title ?? ''}</p>
        {release && (
          <ul className="compare-guards">
            {release.guards.map((g) => (
              <li key={g.guard} className={g.passed ? 'passed' : 'failed'}>
                {label('guard', g.guard)}
              </li>
            ))}
          </ul>
        )}
        <div className="compare-actions">
          <a className="btn btn-ghost btn-sm" href={`/projects/${projectId}#releases`}>
            {m.compare_open()}
          </a>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={busy || !release}
            onClick={() => void act('decline')}
          >
            {m.releases_decline()}
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={busy || !release}
            onClick={() => void act('approve')}
          >
            {m.compare_go()}
          </button>
        </div>
      </div>
    </article>
  );
}
