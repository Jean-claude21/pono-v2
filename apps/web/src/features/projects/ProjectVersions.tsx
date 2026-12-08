import { useEffect, useMemo, useState } from 'react';
import { changedZones } from '@/features/home/changedZone';
import { pictureSrc, SitePicture } from '@/features/home/SitePicture';
import { useToast } from '@/features/shell/toast';
import { api, useApi } from '@/lib/api';
import { hour, label, when } from '@/lib/labels';
import * as m from '@/paraglide/messages.js';

interface Version {
  id: string;
  createdAt: string;
  commit: string | null;
  status: 'building' | 'succeeded' | 'failed' | 'cancelled';
  picture: boolean;
  live: boolean;
  url: string | null;
}
interface Versions {
  versions: Version[];
  draft: Version | null;
  canRestore: boolean;
}

const SHOWN = 3;

/** Today's versions by their hour, older ones by their day. */
function moment(iso: string): string {
  return new Date(iso).toDateString() === new Date().toDateString() ? hour(iso) : when(iso);
}

/**
 * The versions that changed the screen (098): each picture compared with the one before it, in
 * the browser; a version that looks the same as the previous one is left out of the strip. The
 * live one and the draft always stay.
 */
function useVisible(projectId: string, data: Versions | null): Version[] {
  const pictured = useMemo(
    () => (data ? data.versions.filter((v) => v.status === 'succeeded' && v.picture) : []),
    [data],
  );
  const [same, setSame] = useState<Set<string>>(new Set());
  useEffect(() => {
    let gone = false;
    void (async () => {
      const out = new Set<string>();
      for (let i = 0; i < pictured.length - 1 && i < 8; i++) {
        const newer = pictured[i]!;
        const older = pictured[i + 1]!;
        const zones = await changedZones(
          pictureSrc(projectId, older.id),
          pictureSrc(projectId, newer.id),
        );
        if (zones && zones.length === 0 && !newer.live) out.add(newer.id);
      }
      if (!gone) setSame(out);
    })();
    return () => {
      gone = true;
    };
  }, [projectId, pictured]);
  const versions = pictured.filter((v) => !same.has(v.id));
  const draft = data?.draft ? [data.draft] : [];
  return [...draft, ...versions].slice(0, SHOWN);
}

export function ProjectVersions({
  projectId,
  onAll,
}: Readonly<{ projectId: string; onAll: () => void }>) {
  const state = useApi<Versions>(`/v1/projects/${projectId}/versions`);
  const toast = useToast();
  const data = state.result?.ok ? state.result.data : null;
  const shown = useVisible(projectId, data);
  const [chosen, setChosen] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!data || data.versions.length + (data.draft ? 1 : 0) === 0) return null;
  const selected =
    shown.find((v) => v.id === chosen) ?? shown.find((v) => v.live) ?? shown[0] ?? null;
  const isDraft = (v: Version) => v.id === data.draft?.id;
  const caption = (v: Version) =>
    isDraft(v) ? m.versions_draft() : v.live ? m.versions_live() : m.versions_earlier();

  const restore = async (v: Version) => {
    setBusy(true);
    const r = await api<{ commit: string | null }>(
      `/v1/projects/${projectId}/versions/${encodeURIComponent(v.id)}/restore`,
      { method: 'POST' },
    );
    setBusy(false);
    setConfirming(false);
    if (!r.ok) return toast(label('error', r.error.code));
    toast(m.versions_restored({ time: moment(v.createdAt) }));
    state.reload();
  };

  return (
    <section className="versions" aria-labelledby="versions-title">
      <header className="desk-head">
        <h2 id="versions-title">{m.versions_title()}</h2>
        <span className="figures mute small">
          {m.versions_count({ count: String(data.versions.length) })}
        </span>
        <button type="button" className="link small versions-all" onClick={onAll}>
          {m.versions_all()}
        </button>
      </header>

      {shown.length > 0 && (
        <div className="versions-strip">
          {shown.map((v) => (
            <button
              key={v.id}
              type="button"
              aria-pressed={selected?.id === v.id}
              className={`versions-frame${isDraft(v) ? ' versions-frame-draft' : ''}`}
              onClick={() => {
                setChosen(v.id);
                setConfirming(false);
              }}
            >
              <SitePicture
                projectId={projectId}
                name={caption(v)}
                deployment={v.id}
                available={v.picture}
                alt={m.versions_picture({ what: caption(v), time: moment(v.createdAt) })}
              />
              <span className="versions-meta">
                <span>{caption(v)}</span>
                <span className="figures mute">{moment(v.createdAt)}</span>
              </span>
            </button>
          ))}
        </div>
      )}

      {selected && (
        <div className="versions-detail">
          <div className="versions-big">
            <div className="versions-bar">
              <span className={`versions-dot${selected.live ? ' is-live' : ''}`} aria-hidden />
              <span className="figures small versions-address">
                {selected.url ? new URL(selected.url).host : (selected.commit ?? selected.id)}
              </span>
              {selected.url && (
                <a className="link small" href={selected.url} target="_blank" rel="noreferrer">
                  {m.versions_open()}
                </a>
              )}
            </div>
            <SitePicture
              projectId={projectId}
              name={caption(selected)}
              deployment={selected.id}
              available={selected.picture}
              alt={m.versions_picture({
                what: caption(selected),
                time: moment(selected.createdAt),
              })}
            />
          </div>
          <div className="versions-side">
            <h3>
              {caption(selected)} <span className="figures mute">{moment(selected.createdAt)}</span>
            </h3>
            {selected.commit && <p className="figures small mute">{selected.commit}</p>}
            <p className="small soft">
              {isDraft(selected)
                ? m.versions_draft_note()
                : selected.live
                  ? m.versions_live_note()
                  : m.versions_earlier_note()}
            </p>
            {isDraft(selected) ? (
              <a className="btn btn-ghost btn-sm" href="/decide">
                {m.versions_decide()}
              </a>
            ) : (
              !selected.live &&
              data.canRestore &&
              (confirming ? (
                <span className="row" style={{ gap: 8 }}>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={busy}
                    onClick={() => void restore(selected)}
                  >
                    {m.versions_restore_confirm()}
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setConfirming(false)}
                  >
                    {m.form_cancel()}
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setConfirming(true)}
                >
                  {m.versions_restore()}
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </section>
  );
}
