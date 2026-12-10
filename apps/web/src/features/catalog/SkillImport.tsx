import { Link } from '@tanstack/react-router';
import { unzipSync } from 'fflate';
import { useState, type ChangeEvent, type FormEvent } from 'react';
import { Segmented } from '@/features/shell/ui';
import { api } from '@/lib/api';
import { label } from '@/lib/labels';
import * as m from '@/paraglide/messages.js';

interface Result {
  imported: string[];
  problems: { path: string; message: string }[];
}

type Source = 'folder' | 'zip' | 'github';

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
 * Bring skills in (114): a folder, a zip or a GitHub link. Every SKILL.md found starts a skill and
 * its folder's text files come with it; each one lands in « Tes skills », private.
 */
export function SkillImport({
  onDone,
  onClose,
}: Readonly<{ onDone: () => void; onClose: () => void }>) {
  const [source, setSource] = useState<Source>('folder');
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
  const fromGitHub = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const link = String(new FormData(event.currentTarget).get('link') ?? '');
    void send('/v1/catalog/skills/import-github', { link });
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
          }}
          options={[
            ['folder', m.skill_import_folder()],
            ['zip', m.skill_import_zip()],
            ['github', m.skill_import_github()],
          ]}
        />
      </div>
      <div className="mt-md">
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
                placeholder="https://github.com/owner/repo/tree/main/skills"
                aria-label={m.skill_import_github_label()}
              />
            </label>
            <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
              {m.skill_import_go()}
            </button>
          </form>
        )}
        {source === 'github' && <p className="tiny mute mt-sm">{m.skill_import_github_help()}</p>}
      </div>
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
