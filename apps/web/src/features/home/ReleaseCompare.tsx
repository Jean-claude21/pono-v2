import { useEffect, useRef, useState } from 'react';
import { useToast } from '@/features/shell/toast';
import { api, useApi } from '@/lib/api';
import { ago, label } from '@/lib/labels';
import * as m from '@/paraglide/messages.js';
import { changedZones, type Zone } from './changedZone';
import { pictureSrc, SitePicture } from './SitePicture';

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

const BAND: Record<Zone['band'], () => string> = {
  top: m.compare_band_top,
  middle: m.compare_band_middle,
  bottom: m.compare_band_bottom,
};

/**
 * A release that waits, as two pictures side by side (093): what is live, and the draft. The
 * person looks, reads the summary in their words and the guards, and decides here. 094: what
 * moved between the two is outlined on the draft and said in words; a refusal carries a remark the
 * agent reads, prefilled with where it moved.
 */
export function ReleaseCompare({
  projectId,
  projectName,
  number,
  before,
  after,
  onDone,
  headless = false,
}: Readonly<{
  projectId: string;
  projectName: string;
  number: number;
  before: string | null;
  after: string | null;
  onDone: () => void;
  /** Inside a page that already names the project (À décider): no header of its own. */
  headless?: boolean;
}>) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const releases = useApi<{ releases: Release[] }>(`/v1/projects/${projectId}/releases`);
  const release = releases.result?.ok
    ? releases.result.data.releases.find((r) => r.number === number && r.status === 'waiting')
    : undefined;

  const [zones, setZones] = useState<Zone[] | null>(null);
  const [refusing, setRefusing] = useState(false);
  const [note, setNote] = useState('');
  const noteField = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!before || !after) return;
    let gone = false;
    void changedZones(pictureSrc(projectId, before), pictureSrc(projectId, after)).then(
      (z) => !gone && setZones(z),
    );
    return () => {
      gone = true;
    };
  }, [projectId, before, after]);

  const where = zones?.length
    ? [...new Set(zones.map((z) => z.band))].map((b) => BAND[b]()).join(', ')
    : null;

  const refuse = () => {
    setNote(where ? m.compare_note_prefill({ where }) : '');
    setRefusing(true);
    requestAnimationFrame(() => {
      const f = noteField.current;
      f?.focus();
      f?.setSelectionRange(f.value.length, f.value.length);
    });
  };

  const act = async (verdict: 'approve' | 'decline') => {
    if (!release) return;
    setBusy(true);
    const r = await api(`/v1/releases/${release.id}/${verdict}`, {
      method: 'POST',
      ...(verdict === 'decline' && note.trim() ? { body: { note: note.trim() } } : {}),
    });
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
      {!headless && (
        <header className="compare-top">
          <a href={`/projects/${projectId}`}>
            <b>{projectName}</b>
          </a>
          <span className="soft">· {m.compare_number({ number: String(number) })}</span>
          {release && <span className="figures mute compare-when">{ago(release.createdAt)}</span>}
        </header>
      )}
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
          >
            {zones?.map((z) => (
              <span
                key={`${z.y}-${z.x}`}
                className="zone"
                aria-hidden="true"
                style={{
                  left: `${z.x * 100}%`,
                  top: `${z.y * 100}%`,
                  width: `${z.w * 100}%`,
                  height: `${z.h * 100}%`,
                }}
              />
            ))}
          </SitePicture>
          {zones && (
            <p className="compare-zones">
              {where ? m.compare_zones({ where }) : m.compare_zones_none()}
            </p>
          )}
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
            disabled={busy || !release || refusing}
            onClick={refuse}
          >
            {m.releases_decline()}
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={busy || !release || refusing}
            onClick={() => void act('approve')}
          >
            {m.compare_go()}
          </button>
        </div>
      </div>
      {refusing && (
        <form
          className="compare-refuse"
          onSubmit={(e) => {
            e.preventDefault();
            void act('decline');
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setRefusing(false);
          }}
        >
          <label htmlFor={`note-${projectId}-${number}`}>{m.compare_note_label()}</label>
          <textarea
            id={`note-${projectId}-${number}`}
            ref={noteField}
            rows={3}
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={m.compare_note_placeholder()}
          />
          <p className="small mute">{m.compare_note_hint()}</p>
          <div className="compare-actions">
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setRefusing(false)}
            >
              {m.form_cancel()}
            </button>
            <button type="submit" className="btn btn-dark btn-sm" disabled={busy}>
              {m.compare_note_send()}
            </button>
          </div>
        </form>
      )}
    </article>
  );
}
