import { createFileRoute, Link } from '@tanstack/react-router';
import { useState, type FormEvent } from 'react';
import { Shell } from '@/features/shell/Shell';
import { Card, Icon, PageHead } from '@/features/shell/ui';
import { api, useApi } from '@/lib/api';
import { label } from '@/lib/labels';
import * as m from '@/paraglide/messages.js';
import { getLocale } from '@/paraglide/runtime.js';

export const Route = createFileRoute('/projects/$projectId_/handover')({
  component: function HandoverPage() {
    const { projectId } = Route.useParams();
    return (
      <Shell section="projects" crumb={m.handover_title()}>
        <Handover id={projectId} />
      </Shell>
    );
  },
});

interface Sheet {
  project: string;
  repository: string;
  productionUrl: string | null;
  hosting: string | null;
  database: string | null;
  mode: string;
  variables: string[];
  releases: { number: number; summary: string; at: string | null; by: 'person' | 'rule' }[];
  handedBy: string;
  generatedAt: string;
}

const day = (iso: string | null) =>
  iso ? new Intl.DateTimeFormat(getLocale(), { dateStyle: 'long' }).format(new Date(iso)) : '—';

/**
 * Handing a project to the client (036, the validated sheet): the three gestures (transfer, export,
 * take out of Pono), then the sheet itself, written for the client, printable. Values never appear:
 * names only, and where they are kept.
 */
function Handover({ id }: Readonly<{ id: string }>) {
  const data = useApi<Sheet>(`/v1/projects/${id}/handover`);
  const [owner, setOwner] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'healthy' | 'warning'; text: string } | null>(null);
  if (!data.result) return <p className="mute">{m.loading()}</p>;
  if (!data.result.ok) return <p className="notice">{label('error', data.result.error.code)}</p>;
  const s = data.result.data;

  const transfer = async (e: FormEvent) => {
    e.preventDefault();
    if (!owner.trim() || !window.confirm(m.handover_transfer_confirm({ owner }))) return;
    setBusy(true);
    const r = await api(`/v1/projects/${id}/transfer`, {
      method: 'POST',
      body: { newOwner: owner.trim() },
    });
    setBusy(false);
    setNotice(
      r.ok
        ? { tone: 'healthy', text: m.handover_transfer_done({ owner: owner.trim() }) }
        : { tone: 'warning', text: label('error', r.error.code) },
    );
  };
  const retire = async () => {
    if (!window.confirm(m.handover_retire_confirm())) return;
    setBusy(true);
    const r = await api<{ released: number }>(`/v1/projects/${id}/retire`, { method: 'POST' });
    setBusy(false);
    setNotice(
      r.ok
        ? { tone: 'healthy', text: m.handover_retire_done() }
        : { tone: 'warning', text: label('error', r.error.code) },
    );
  };

  return (
    <>
      <PageHead
        title={m.handover_title()}
        intro={m.handover_intro({ project: s.project })}
        actions={
          <Link
            to="/projects/$projectId"
            params={{ projectId: id }}
            className="btn btn-ghost btn-sm"
          >
            {m.handover_back()}
          </Link>
        }
      />
      {notice && <p className={`notice ${notice.tone}`}>{notice.text}</p>}

      <div className="handover-gestures">
        <Card title={m.handover_transfer()} icon="github">
          <p className="small mute">{m.handover_transfer_body()}</p>
          <form className="row mt-sm" onSubmit={transfer}>
            <div className="field" style={{ flex: 1, minWidth: 0 }}>
              <label htmlFor="handover-owner">{m.handover_transfer_owner()}</label>
              <input
                id="handover-owner"
                value={owner}
                onChange={(e) => setOwner(e.target.value)}
                autoComplete="off"
              />
            </div>
            <button type="submit" className="btn btn-ghost btn-sm" disabled={busy || !owner.trim()}>
              {m.handover_transfer_go()}
            </button>
          </form>
        </Card>
        <Card title={m.handover_export()} icon="file">
          <p className="small mute">{m.handover_export_body()}</p>
          <div className="row mt-sm">
            <a
              className="btn btn-primary btn-sm"
              href={`/v1/projects/${id}/handover.zip?lang=${getLocale()}`}
            >
              {m.handover_export_go()}
            </a>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => window.print()}>
              {m.handover_print()}
            </button>
          </div>
        </Card>
        <Card title={m.handover_retire()} icon="server">
          <p className="small mute">{m.handover_retire_body()}</p>
          <div className="row mt-sm">
            <button
              type="button"
              className="btn btn-danger btn-sm"
              onClick={retire}
              disabled={busy}
            >
              {m.handover_retire_go()}
            </button>
          </div>
        </Card>
      </div>

      <article className="handover-sheet" aria-label={m.handover_sheet()}>
        <header>
          <div className="handover-meta">
            <span>{m.handover_sheet()}</span>
            <span className="figures">{day(s.generatedAt)}</span>
          </div>
          <h2>{s.project}</h2>
          <p>{m.handover_sheet_intro({ by: s.handedBy })}</p>
        </header>

        <section>
          <h3>{m.handover_where()}</h3>
          <div className="table-wrap">
            <table className="table">
              <tbody>
                <tr>
                  <th scope="row">{m.handover_code()}</th>
                  <td className="figures">{`github.com/${s.repository}`}</td>
                </tr>
                <tr>
                  <th scope="row">{m.handover_site()}</th>
                  <td>
                    {s.productionUrl ?? m.handover_none()}
                    {s.hosting ? ` · ${s.hosting}` : ''}
                  </td>
                </tr>
                <tr>
                  <th scope="row">{m.handover_database()}</th>
                  <td>{s.database ?? m.handover_none()}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <section>
          <h3>{m.handover_settings()}</h3>
          <p className="small mute">{m.handover_settings_note()}</p>
          {s.variables.length === 0 ? (
            <p className="small">{m.handover_none()}</p>
          ) : (
            <ul className="handover-names">
              {s.variables.map((v) => (
                <li key={v} className="figures">
                  {v}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section>
          <h3>{m.handover_releases()}</h3>
          {s.releases.length === 0 ? (
            <p className="small">{m.handover_none()}</p>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <tbody>
                  {s.releases.map((r) => (
                    <tr key={r.number}>
                      <td className="figures">{day(r.at)}</td>
                      <td>{r.summary}</td>
                      <td className="mute small">
                        {r.by === 'person' ? m.handover_by_person() : m.handover_by_rule()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section>
          <h3>{m.handover_after()}</h3>
          <ul className="handover-after">
            <li>
              <Icon name="check" />
              {m.handover_after_1()}
            </li>
            <li>
              <Icon name="check" />
              {m.handover_after_2()}
            </li>
          </ul>
        </section>
      </article>
    </>
  );
}
