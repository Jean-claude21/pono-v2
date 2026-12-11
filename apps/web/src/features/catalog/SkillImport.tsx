import { Link } from '@tanstack/react-router';
import { unzipSync } from 'fflate';
import { useState, type ChangeEvent, type FormEvent } from 'react';
import { Markdown } from '@/features/catalog/SkillView';
import { Segmented } from '@/features/shell/ui';
import { api } from '@/lib/api';
import { label } from '@/lib/labels';
import * as m from '@/paraglide/messages.js';

interface Result {
  imported: string[];
  problems: { path: string; message: string }[];
}

type Source = 'directory' | 'folder' | 'zip' | 'github';

/** A skill of the public directory (118). */
interface Found {
  id: string;
  name: string;
  source: string;
  skill: string;
  installs: number;
  url: string;
}

/** What a skill would bring, read before importing it (118). */
interface Preview {
  link: string;
  skills: {
    path: string;
    name: string | null;
    description: string | null;
    body: string | null;
    files: string[];
    scripts: string[];
    license: boolean;
    problem: string | null;
  }[];
}

const installs = (n: number) =>
  n >= 1000
    ? m.skill_find_installs_k({ count: String(Math.round(n / 1000)) })
    : m.skill_find_installs({ count: String(n) });

/** The API takes text files only, each under 100 kB, 400 at most. */
const MAX_FILE = 100_000;
const MAX_FILES = 400;

/** Text, or null for a binary file (an image, a font): those stay out. */
function asText(bytes: Uint8Array): string | null {
  if (bytes.length > MAX_FILE || bytes.subarray(0, 4000).includes(0)) return null;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

/** A problem said in the person's words: an error code has its label, the rest one sentence. */
const problemText = (message: string) =>
  /^[a-z_]+\.[a-z_]+$/.test(message) ? label('error', message) : m.skill_import_unreadable();

/**
 * Bring skills in (114, 118): found in the public directory, a folder, a zip or a GitHub link. A
 * skill from the directory or GitHub is read first (its files, its licence, its scripts — which Pono
 * never runs), then imported; each one lands in « Tes skills », private, on no project yet.
 */
export function SkillImport({
  onDone,
  onClose,
  initial,
}: Readonly<{ onDone: () => void; onClose: () => void; initial?: string | undefined }>) {
  const [source, setSource] = useState<Source>('directory');
  const [found, setFound] = useState<{ results: Found[]; available: boolean } | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [opened, setOpened] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);

  const send = async (path: string, body: unknown) => {
    setBusy(true);
    setError(null);
    setResult(null);
    const answer = await api<Result>(path, { method: 'POST', body });
    setBusy(false);
    if (!answer.ok) return setError(label('error', answer.error.code));
    setResult(answer.data);
    if (answer.data.imported.length > 0) onDone();
  };
  const sendFiles = (files: Record<string, string>) => {
    const entries = Object.entries(files).slice(0, MAX_FILES);
    if (entries.length === 0) return setError(m.skill_import_empty());
    void send('/v1/catalog/skills/import', { files: Object.fromEntries(entries) });
  };

  const fromFolder = async (event: ChangeEvent<HTMLInputElement>) => {
    const list = [...(event.target.files ?? [])];
    const files: Record<string, string> = {};
    for (const file of list.slice(0, MAX_FILES * 2)) {
      if (file.size > MAX_FILE) continue;
      const text = asText(new Uint8Array(await file.arrayBuffer()));
      if (text !== null) files[file.webkitRelativePath || file.name] = text;
    }
    sendFiles(files);
  };
  const fromZip = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    let entries: Record<string, Uint8Array>;
    try {
      entries = unzipSync(new Uint8Array(await file.arrayBuffer()));
    } catch {
      return setError(m.skill_import_bad_zip());
    }
    const files: Record<string, string> = {};
    for (const [path, bytes] of Object.entries(entries)) {
      if (path.endsWith('/') || path.startsWith('__MACOSX/')) continue;
      const text = asText(bytes);
      if (text !== null) files[path] = text;
    }
    sendFiles(files);
  };
  const read = async (body: { link: string } | { source: string; skill: string }) => {
    setBusy(true);
    setError(null);
    setResult(null);
    const answer = await api<Preview>('/v1/catalog/skills/preview', { method: 'POST', body });
    setBusy(false);
    if (!answer.ok) return setError(label('error', answer.error.code));
    setPreview(answer.data);
  };
  const fromGitHub = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void read({ link: String(new FormData(event.currentTarget).get('link') ?? '') });
  };
  const find = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const q = String(new FormData(event.currentTarget).get('q') ?? '').trim();
    if (q.length < 2) return;
    setBusy(true);
    setError(null);
    const answer = await api<{ results: Found[]; available: boolean }>(
      `/v1/catalog/skills/directory?q=${encodeURIComponent(q)}`,
    );
    setBusy(false);
    if (!answer.ok) return setError(label('error', answer.error.code));
    setFound(answer.data);
  };
  // 118: a review link from the chat (« owner/repo/skill ») opens that skill's reading at once.
  if (initial && !opened) {
    setOpened(true);
    const [owner, repo, ...rest] = initial.split('/');
    if (owner && repo && rest.length)
      void read({ source: `${owner}/${repo}`, skill: rest.join('/') });
  }
  const importPreview = async () => {
    if (!preview) return;
    await send('/v1/catalog/skills/import-github', { link: preview.link });
    setPreview(null);
  };

  return (
    <section className="card skill-import" aria-labelledby="skill-import-title">
      <div className="spread">
        <h2 id="skill-import-title" className="card-title-text">
          {m.skill_import_title()}
        </h2>
        <button type="button" className="btn btn-ghost btn-xs" onClick={onClose}>
          {m.catalog_skill_close()}
        </button>
      </div>
      <p className="small soft mt-sm">{m.skill_import_body()}</p>
      <div className="mt-md">
        <Segmented
          label={m.skill_import_from()}
          value={source}
          onChange={(s) => {
            setSource(s);
            setResult(null);
            setError(null);
            setPreview(null);
          }}
          options={[
            ['directory', m.skill_import_directory()],
            ['folder', m.skill_import_folder()],
            ['zip', m.skill_import_zip()],
            ['github', m.skill_import_github()],
          ]}
        />
      </div>
      {preview ? (
        <SkillReading
          preview={preview}
          busy={busy}
          onImport={importPreview}
          onBack={() => setPreview(null)}
        />
      ) : (
        <div className="mt-md">
          {source === 'directory' && (
            <>
              <form className="toolbar" onSubmit={find}>
                <label className="search-field" style={{ flex: 1 }}>
                  <input
                    name="q"
                    required
                    minLength={2}
                    placeholder={m.skill_find_placeholder()}
                    aria-label={m.skill_find_label()}
                  />
                </label>
                <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
                  {m.skill_find_go()}
                </button>
              </form>
              <p className="tiny mute mt-sm">{m.skill_find_help()}</p>
              {found && !found.available && <p className="notice mt-md">{m.skill_find_down()}</p>}
              {found?.available && found.results.length === 0 && (
                <p className="small mute mt-md">{m.skill_find_none()}</p>
              )}
              {found && found.results.length > 0 && (
                <ul className="lines mt-md skill-found">
                  {found.results.map((f) => (
                    <li key={f.id}>
                      <div className="spread">
                        <div>
                          <strong className="figures">{f.name}</strong>
                          <p className="tiny mute">
                            {f.source} · {installs(f.installs)}
                          </p>
                        </div>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          disabled={busy}
                          onClick={() => void read({ source: f.source, skill: f.skill })}
                        >
                          {m.skill_find_read()}
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
          {source === 'folder' && (
            <label className="file-drop">
              <span className="small">{m.skill_import_folder_pick()}</span>
              <input
                type="file"
                disabled={busy}
                onChange={fromFolder}
                // A folder and everything in it, read in the browser.
                {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
              />
            </label>
          )}
          {source === 'zip' && (
            <label className="file-drop">
              <span className="small">{m.skill_import_zip_pick()}</span>
              <input type="file" accept=".zip,application/zip" disabled={busy} onChange={fromZip} />
            </label>
          )}
          {source === 'github' && (
            <form className="toolbar" onSubmit={fromGitHub}>
              <label className="search-field" style={{ flex: 1 }}>
                <input
                  name="link"
                  required
                  placeholder={m.skill_import_github_placeholder()}
                  aria-label={m.skill_import_github_label()}
                />
              </label>
              <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
                {m.skill_find_read()}
              </button>
            </form>
          )}
          {source === 'github' && <p className="tiny mute mt-sm">{m.skill_import_github_help()}</p>}
        </div>
      )}
      {busy && <p className="small mute mt-md">{m.skill_import_working()}</p>}
      {error && <p className="notice mt-md">{error}</p>}
      {result && (
        <div className="mt-md">
          {result.imported.length > 0 && (
            <p className="small">
              {result.imported.length === 1
                ? m.skill_import_done_one()
                : m.skill_import_done({ count: String(result.imported.length) })}{' '}
              {result.imported.map((name, i) => (
                <span key={name}>
                  {i > 0 && ' · '}
                  <Link to="/skills/$name" params={{ name }} className="figures">
                    {name}
                  </Link>
                </span>
              ))}
            </p>
          )}
          {result.problems.length > 0 && (
            <ul className="lines mt-sm">
              {result.problems.map((p) => (
                <li key={p.path || p.message}>
                  <span className="figures small">{p.path || '—'}</span>
                  <p className="tiny bad">{problemText(p.message)}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

/**
 * A skill read before it is imported (118): where it comes from, its licence, its files, the
 * scripts Pono will never run, and its instructions as the agents will read them.
 */
function SkillReading({
  preview,
  busy,
  onImport,
  onBack,
}: Readonly<{ preview: Preview; busy: boolean; onImport: () => void; onBack: () => void }>) {
  const readable = preview.skills.filter((s) => !s.problem);
  return (
    <div className="skill-preview mt-md">
      <p className="tiny mute">
        {m.skill_read_from()}{' '}
        <a href={preview.link} target="_blank" rel="noreferrer" className="figures">
          {preview.link.replace(/^https:\/\//, '')}
        </a>
      </p>
      {preview.skills.map((s) => (
        <article key={s.path} className="skill-preview-one">
          <div className="spread">
            <strong className="figures">{s.name ?? s.path}</strong>
            <span className={`tag ${s.license ? '' : 'tag-warn'}`}>
              {s.license ? m.skill_read_license() : m.skill_read_no_license()}
            </span>
          </div>
          {s.problem ? (
            <p className="tiny bad">{m.skill_import_unreadable()}</p>
          ) : (
            <>
              {s.description && <p className="small">{s.description}</p>}
              {s.scripts.length > 0 && (
                <p className="notice warning">
                  {m.skill_read_scripts({ count: String(s.scripts.length) })}{' '}
                  <span className="figures tiny">{s.scripts.join(' · ')}</span>
                </p>
              )}
              {s.files.length > 0 && (
                <p className="tiny mute">
                  {m.skill_read_files()} <span className="figures">{s.files.join(' · ')}</span>
                </p>
              )}
              {s.body && (
                <details className="skill-preview-body">
                  <summary className="small">{m.skill_read_body()}</summary>
                  <Markdown source={s.body} />
                </details>
              )}
            </>
          )}
        </article>
      ))}
      <div className="row mt-md">
        <button
          type="button"
          className="btn btn-primary btn-sm"
          disabled={busy || readable.length === 0}
          onClick={onImport}
        >
          {m.skill_read_import()}
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onBack}>
          {m.skill_read_back()}
        </button>
      </div>
      <p className="tiny mute mt-sm">{m.skill_read_after()}</p>
    </div>
  );
}
