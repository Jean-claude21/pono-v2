import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { CodeFile, Markdown } from '@/features/catalog/SkillView';
import { Shell } from '@/features/shell/Shell';
import { Card, Loading, PageHead, Segmented } from '@/features/shell/ui';
import { api, useApi } from '@/lib/api';
import { ago, label, when } from '@/lib/labels';
import * as m from '@/paraglide/messages.js';
import { getLocale } from '@/paraglide/runtime.js';

export const Route = createFileRoute('/skills/$name')({
  component: () => (
    <Shell section="skills">
      <SkillWorkspace />
    </Shell>
  ),
});

export interface SkillFull {
  name: string;
  family: 'safety' | 'opinion' | 'design';
  description: string;
  descriptionFr?: string;
  body: string;
  files?: Record<string, string>;
  scope?: string;
  basedOn?: string;
  license?: string;
  compatibility?: string;
}

interface Opened {
  skill: SkillFull;
  mine: boolean;
  locked: boolean;
  hasBase: boolean;
}

interface Version {
  id: string;
  savedAt: string;
  savedBy: string | null;
}

const MAIN = 'SKILL.md';

/** The text of a file of the skill: SKILL.md is its body, the others its files. */
const textOf = (s: SkillFull, path: string) => (path === MAIN ? s.body : (s.files?.[path] ?? ''));

/** The skill's files as a tree: SKILL.md first, then one folder at a time. */
function treeOf(s: SkillFull): [string | null, string[]][] {
  const paths = Object.keys(s.files ?? {}).sort();
  const loose = paths.filter((p) => !p.includes('/'));
  const folders = [...new Set(paths.filter((p) => p.includes('/')).map((p) => p.split('/')[0]!))];
  return [
    [null, [MAIN, ...loose]],
    ...folders.map(
      (f) => [f, paths.filter((p) => p.startsWith(`${f}/`))] as [string | null, string[]],
    ),
  ];
}

/**
 * One skill, open (114): its files in a tree, each one rendered (Markdown) or coloured (code);
 * « Créer ma version » for a base skill that is not locked, the editor for one's own, every save
 * kept with a way back.
 */
function SkillWorkspace() {
  const { name } = Route.useParams();
  const navigate = useNavigate();
  const opened = useApi<Opened>(`/v1/catalog/skills/${encodeURIComponent(name)}`);
  const versions = useApi<{ versions: Version[] }>(
    opened.result?.ok && opened.result.data.mine
      ? `/v1/catalog/skills/${encodeURIComponent(name)}/versions`
      : null,
  );
  const [path, setPath] = useState(MAIN);
  const [view, setView] = useState<'page' | 'source'>('page');
  const [draft, setDraft] = useState<SkillFull | null>(null);
  const [reading, setReading] = useState<{ version: Version; skill: SkillFull } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const fr = getLocale() !== 'en';

  useEffect(() => {
    setPath(MAIN);
    setDraft(null);
    setReading(null);
  }, [name]);

  if (!opened.result) return <Loading />;
  if (!opened.result.ok)
    return (
      <>
        <BackLink />
        <p className="notice">{label('error', opened.result.error.code)}</p>
      </>
    );
  const { skill, mine, locked, hasBase } = opened.result.data;
  const shown = draft ?? reading?.skill ?? skill;
  const isMarkdown = /\.(md|markdown)$/i.test(path);
  const own = mine && skill.basedOn === 'pono';
  const saves = versions.result?.ok ? versions.result.data.versions : [];

  const reload = () => {
    opened.reload();
    versions.reload();
  };
  const save = async () => {
    if (!draft) return;
    setBusy(true);
    setError(null);
    // The API takes the skill as written: where it comes from is not part of it.
    const input: Partial<SkillFull> = { ...draft };
    delete input.scope;
    delete input.basedOn;
    const result = await api('/v1/catalog/skills', {
      method: 'POST',
      body: {
        ...input,
        ...(Object.keys(input.files ?? {}).length === 0 ? { files: undefined } : {}),
      },
    });
    setBusy(false);
    if (!result.ok) return setError(label('error', result.error.code));
    setDraft(null);
    reload();
  };
  const restore = async (id: string) => {
    setBusy(true);
    const result = await api(`/v1/catalog/skills/${encodeURIComponent(name)}/restore`, {
      method: 'POST',
      body: { id },
    });
    setBusy(false);
    if (!result.ok) return setError(label('error', result.error.code));
    setReading(null);
    reload();
  };
  const removeMine = async () => {
    const result = await api(`/v1/catalog/skills/${encodeURIComponent(name)}`, {
      method: 'DELETE',
    });
    setConfirming(false);
    if (!result.ok) return setError(label('error', result.error.code));
    if (hasBase) return reload();
    void navigate({ to: '/catalog', hash: 'mine' });
  };
  const readVersion = async (version: Version) => {
    const result = await api<{ skill: SkillFull }>(
      `/v1/catalog/skills/${encodeURIComponent(name)}/versions/${version.id}`,
    );
    if (!result.ok) return setError(label('error', result.error.code));
    setDraft(null);
    setReading({ version, skill: result.data.skill });
  };
  const edit = (text: string) =>
    setDraft((d) =>
      !d
        ? d
        : path === MAIN
          ? { ...d, body: text }
          : { ...d, files: { ...(d.files ?? {}), [path]: text } },
    );

  const description = (fr && shown.descriptionFr) || shown.description;
  const whose = mine
    ? own
      ? m.skill_whose_version()
      : label('scope', skill.scope ?? 'private')
    : label('scope', skill.scope ?? 'pono');

  return (
    <>
      <BackLink />
      <PageHead
        title={<span className="figures">{skill.name}</span>}
        intro={description}
        actions={
          draft ? (
            <>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDraft(null)}>
                {m.form_cancel()}
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={busy}
                onClick={save}
              >
                {busy ? m.skill_saving() : m.catalog_save()}
              </button>
            </>
          ) : mine ? (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => {
                setReading(null);
                setDraft({ ...skill, files: { ...(skill.files ?? {}) } });
              }}
            >
              {m.skill_edit()}
            </button>
          ) : !locked ? (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => {
                setReading(null);
                setDraft({ ...skill, files: { ...(skill.files ?? {}) } });
              }}
            >
              {m.skill_make_mine()}
            </button>
          ) : null
        }
      />

      <div className="skill-meta">
        <span className="tag">{label('family', skill.family)}</span>
        <span className="tag">{whose}</span>
        <span className="tiny mute">
          {Object.keys(shown.files ?? {}).length === 0
            ? m.skill_files_one()
            : m.skill_files_count({ count: String(1 + Object.keys(shown.files ?? {}).length) })}
        </span>
        {skill.license && <span className="tiny mute">{skill.license}</span>}
      </div>

      {locked && <p className="notice mt-md">{m.skill_locked_notice()}</p>}
      {draft && !mine && <p className="notice mt-md">{m.skill_make_mine_notice()}</p>}
      {own && !draft && <p className="tiny mute mt-sm">{m.skill_own_of_base()}</p>}
      {reading && (
        <div className="notice skill-reading mt-md">
          <span>
            {m.skill_reading_version({
              when: when(reading.version.savedAt),
              who: reading.version.savedBy ?? '—',
            })}
          </span>
          <div className="row">
            <button type="button" className="btn btn-ghost btn-xs" onClick={() => setReading(null)}>
              {m.skill_back_to_current()}
            </button>
            <button
              type="button"
              className="btn btn-primary btn-xs"
              disabled={busy}
              onClick={() => restore(reading.version.id)}
            >
              {m.skill_restore()}
            </button>
          </div>
        </div>
      )}
      {error && <p className="notice mt-md">{error}</p>}

      {draft && (
        <div className="skill-fields mt-md">
          <div className="field">
            <label htmlFor="skill-desc-fr">{m.skill_description_fr()}</label>
            <textarea
              id="skill-desc-fr"
              rows={2}
              value={draft.descriptionFr ?? ''}
              onChange={(e) => setDraft({ ...draft, descriptionFr: e.target.value })}
            />
          </div>
          <div className="field">
            <label htmlFor="skill-desc">{m.skill_description_en()}</label>
            <textarea
              id="skill-desc"
              rows={2}
              value={draft.description}
              onChange={(e) => setDraft({ ...draft, description: e.target.value })}
            />
            <small>{m.skill_description_en_help()}</small>
          </div>
        </div>
      )}

      <div className="skill-work mt-md">
        <nav className="skill-tree" aria-label={m.skill_files()}>
          {treeOf(shown).map(([folder, paths]) => (
            <div key={folder ?? '.'} className="skill-folder">
              {folder && <span className="skill-folder-name figures">{folder}/</span>}
              <ul>
                {paths.map((p) => (
                  <li key={p}>
                    <button
                      type="button"
                      className="figures"
                      aria-current={p === path ? 'true' : undefined}
                      onClick={() => setPath(p)}
                    >
                      {folder ? p.slice(folder.length + 1) : p}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>

        <section className="skill-file" aria-label={path}>
          <div className="skill-file-head">
            <span className="figures small">{path}</span>
            {isMarkdown && !draft && (
              <Segmented
                label={m.skill_view()}
                value={view}
                onChange={setView}
                options={[
                  ['page', m.skill_view_page()],
                  ['source', m.skill_view_source()],
                ]}
              />
            )}
          </div>
          {draft ? (
            <CodeFile
              key={`edit-${path}`}
              path={path}
              value={textOf(draft, path)}
              onChange={edit}
              label={m.skill_editor_label({ path })}
            />
          ) : isMarkdown && view === 'page' ? (
            <Markdown source={textOf(shown, path)} />
          ) : (
            <CodeFile path={path} value={textOf(shown, path)} label={path} />
          )}
        </section>
      </div>

      {mine && (
        <Card title={m.skill_history()} icon="list" foot={m.skill_history_foot()}>
          {saves.length === 0 ? (
            <p className="empty">{m.skill_history_none()}</p>
          ) : (
            <ul className="lines">
              {saves.map((v, i) => (
                <li key={v.id}>
                  <div className="line-top">
                    <span className="small">
                      {i === 0 ? m.skill_history_current() : when(v.savedAt)}
                      <span className="tiny mute">
                        {' '}
                        · {ago(v.savedAt)} · {v.savedBy ?? '—'}
                      </span>
                    </span>
                    {i > 0 && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        onClick={() => readVersion(v)}
                      >
                        {m.skill_history_read()}
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
          <div className="row mt-md">
            {confirming ? (
              <>
                <span className="small">
                  {hasBase ? m.skill_back_to_base_confirm() : m.skill_delete_confirm()}
                </span>
                <button type="button" className="btn btn-ghost btn-xs" onClick={removeMine}>
                  {m.skill_confirm()}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-xs"
                  onClick={() => setConfirming(false)}
                >
                  {m.form_cancel()}
                </button>
              </>
            ) : (
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                onClick={() => setConfirming(true)}
              >
                {hasBase ? m.skill_back_to_base() : m.skill_delete()}
              </button>
            )}
          </div>
        </Card>
      )}
    </>
  );
}

function BackLink() {
  return (
    <Link to="/catalog" hash="skills" className="back-link small">
      {m.skill_back()}
    </Link>
  );
}
