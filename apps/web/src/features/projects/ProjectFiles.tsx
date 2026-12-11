import { useState } from 'react';
import { CodeFile, Markdown } from '@/features/catalog/SkillView';
import { Card, Loading, Segmented } from '@/features/shell/ui';
import { api, useApi } from '@/lib/api';
import { label, whenDay } from '@/lib/labels';
import * as m from '@/paraglide/messages.js';

type Kind = 'manifest' | 'plan' | 'brief' | 'agents' | 'design';

interface Task {
  id: string;
  title: string;
  use_case?: string;
  criteria?: string[];
  not_before?: string;
  due?: string;
  after?: string[];
  issue?: number;
}
interface Plan {
  goal?: string;
  phases: { id: string; title: string; milestone?: string; tasks?: Task[] }[];
}
interface ProjectFile {
  path: string;
  kind: Kind;
  exists: boolean;
  content: string | null;
  problems: { path: string; message: string; code?: string; task?: string }[];
  manifest?: { key: string; values: Record<string, string> }[] | null;
  plan?: Plan | null;
  brief?: { title: string | null; sections: { heading: string; body: string }[] } | null;
  design?: { world: string | null; worlds: string[]; previews: string | null } | null;
  starter: string | null;
  unreachable?: boolean;
}

const TABS: [Kind, () => string][] = [
  ['brief', m.files_tab_brief],
  ['plan', m.files_tab_plan],
  ['manifest', m.files_tab_manifest],
  ['agents', m.files_tab_agents],
  ['design', m.files_tab_design],
];

/** The words of each visual world (117); the files themselves live in the project. */
const WORLD_WORDS: Record<string, [() => string, () => string]> = {
  classique: [m.world_classique, m.world_classique_idea],
  nuancier: [m.world_nuancier, m.world_nuancier_idea],
  vitrine: [m.world_vitrine, m.world_vitrine_idea],
};

const KEYS: Record<string, () => string> = {
  identity: m.files_key_identity,
  production: m.files_key_production,
  development: m.files_key_development,
  database: m.files_key_database,
  skills: m.files_key_skills,
  release: m.files_key_release,
  rules: m.files_key_rules,
  analytics: m.files_key_analytics,
  dev: m.files_key_dev,
  mcp: m.files_key_mcp,
};
const keyLabel = (key: string) => KEYS[key]?.() ?? key;

/** One sentence per section of `pono.yaml`, in the person's words. */
function manifestSentence(key: string, v: Record<string, string>): string {
  switch (key) {
    case 'identity':
      return [
        m.files_manifest_identity({ name: v.name ?? '' }),
        v.stack
          ? m.files_manifest_stack({ stack: v.stack === 'pono' ? m.files_stack_pono() : v.stack })
          : '',
        v.agent ? m.files_manifest_agent({ agent: label('agent', v.agent) }) : '',
      ]
        .filter(Boolean)
        .join(' ');
    case 'production':
      return v.hosting
        ? m.files_manifest_production({ branch: v.branch || 'main', hosting: v.hosting })
        : m.files_manifest_production_branch({ branch: v.branch || 'main' });
    case 'development':
      return m.files_manifest_development({ branch: v.branch ?? '' });
    case 'database':
      return m.files_manifest_database({ provider: v.provider ?? '', project: v.project ?? '' });
    case 'skills':
      return m.files_manifest_skills({ use: v.use ?? '0', off: v.off ?? '0' });
    case 'release':
      return m.files_manifest_release({
        migrations: v.migrations ?? '0',
        destructions: v.destructions ?? '0',
      });
    case 'rules':
      return v.release === 'ask' ? m.files_manifest_rules_ask() : m.files_manifest_rules_auto();
    case 'analytics':
      return m.files_manifest_analytics({ provider: v.provider ?? '' });
    case 'dev':
      return m.files_manifest_dev({ command: v.command ?? '', port: v.port ?? '' });
    case 'mcp':
      return m.files_manifest_mcp({ list: v.list ?? '' });
    default:
      return key;
  }
}

/**
 * The project's files (115, D-119; 117): the brief, the plan, `pono.yaml`, `AGENTS.md` and
 * `DESIGN.md` with the visual world, each read two
 * ways — « Visuel » says what it means, « Texte » shows what Pono and the agents read. A change is
 * proposed in a pull request: the file in the repository stays the truth.
 */
export function ProjectFiles({ projectId }: Readonly<{ projectId: string }>) {
  const loaded = useApi<{ files: ProjectFile[]; repository: string; branch: string }>(
    `/v1/projects/${projectId}/files`,
  );
  const [kind, setKind] = useState<Kind>('brief');
  const [view, setView] = useState<'visual' | 'text'>('visual');
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; problems: ProjectFile['problems'] } | null>(
    null,
  );
  const [proposed, setProposed] = useState<{ path: string; url: string } | null>(null);

  if (!loaded.result)
    return (
      <Card title={m.files_title()} icon="file">
        <Loading shape="lines" />
      </Card>
    );
  if (!loaded.result.ok)
    return (
      <Card title={m.files_title()} icon="file">
        <p className="notice">{label('error', loaded.result.error.code)}</p>
      </Card>
    );
  const file = loaded.result.data.files.find((f) => f.kind === kind)!;
  const text = file.content ?? file.starter ?? '';
  const choose = (k: Kind) => {
    setKind(k);
    setDraft(null);
    setError(null);
    setProposed(null);
  };
  const chooseWorld = async (world: string) => {
    setBusy(true);
    setError(null);
    const result = await api<{ url: string }>(`/v1/projects/${projectId}/design`, {
      method: 'POST',
      body: { world },
    });
    setBusy(false);
    if (!result.ok) return setError({ text: label('error', result.error.code), problems: [] });
    setProposed({ path: 'src/design/world.css', url: result.data.url });
  };
  const propose = async () => {
    setBusy(true);
    setError(null);
    const result = await api<{ url: string }>(`/v1/projects/${projectId}/files`, {
      method: 'POST',
      body: { path: file.path, content: draft ?? text },
    });
    setBusy(false);
    if (!result.ok)
      return setError({
        text: label('error', result.error.code),
        problems: (result.error.detail?.problems as ProjectFile['problems']) ?? [],
      });
    setDraft(null);
    setProposed({ path: file.path, url: result.data.url });
  };

  return (
    <Card title={m.files_title()} icon="file" foot={m.files_foot()}>
      <div className="files-bar">
        <div className="files-tabs" role="tablist" aria-label={m.files_title()}>
          {TABS.map(([k, name]) => {
            const f = loaded.result?.ok ? loaded.result.data.files.find((x) => x.kind === k) : null;
            return (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={kind === k}
                onClick={() => choose(k)}
              >
                <span>{name()}</span>
                <span className="figures tiny mute">{f?.path}</span>
                {f && !f.exists && <span className="tag">{m.files_missing()}</span>}
                {f && f.problems.length > 0 && (
                  <span className="tag tag-bad">{m.files_unreadable()}</span>
                )}
              </button>
            );
          })}
        </div>
        {draft === null && (
          <Segmented
            label={m.files_view()}
            value={view}
            onChange={setView}
            options={[
              ['visual', m.files_view_visual()],
              ['text', m.files_view_text()],
            ]}
          />
        )}
      </div>

      {file.unreachable ? (
        <p className="notice warning mt-md">{m.files_unreachable({ path: file.path })}</p>
      ) : (
        !file.exists && <p className="notice mt-md">{m.files_missing_body({ path: file.path })}</p>
      )}
      {file.problems.length > 0 && (
        <Problems text={m.files_problems({ path: file.path })} problems={file.problems} />
      )}
      {proposed && (
        <p className="notice mt-md">
          {m.files_proposed({ path: proposed.path })}{' '}
          <a href={proposed.url} target="_blank" rel="noreferrer">
            {m.manifest_open_proposal()}
          </a>
        </p>
      )}
      {error && <Problems text={error.text} problems={error.problems} />}

      {file.design && draft === null && (
        <Worlds design={file.design} busy={busy} onChoose={chooseWorld} />
      )}

      <div className="files-body mt-md">
        {draft !== null ? (
          <CodeFile
            key={`edit-${file.path}`}
            path={file.path}
            value={draft}
            onChange={setDraft}
            label={m.skill_editor_label({ path: file.path })}
          />
        ) : view === 'text' || !file.exists ? (
          <CodeFile
            key={`read-${file.path}-${text.length}`}
            path={file.path}
            value={text}
            label={file.path}
          />
        ) : (
          <Visual file={file} />
        )}
      </div>

      <div className="row mt-md" hidden={file.unreachable}>
        {draft === null ? (
          <>
            <button
              type="button"
              className={`btn btn-sm ${file.exists ? 'btn-ghost' : 'btn-primary'}`}
              onClick={() => (file.exists ? setDraft(text) : propose())}
              disabled={busy}
            >
              {file.exists ? m.files_edit() : m.files_propose_new()}
            </button>
            {!file.exists && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDraft(text)}>
                {m.files_edit_first()}
              </button>
            )}
          </>
        ) : (
          <>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={busy}
              onClick={propose}
            >
              {busy ? m.skill_saving() : m.files_propose()}
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDraft(null)}>
              {m.form_cancel()}
            </button>
          </>
        )}
      </div>
    </Card>
  );
}

/**
 * The visual worlds of the project (117), as a contact sheet of real captures of its starter: the
 * one in use is marked, another is proposed in a pull request that changes one line.
 */
function Worlds({
  design,
  busy,
  onChoose,
}: Readonly<{
  design: NonNullable<ProjectFile['design']>;
  busy: boolean;
  onChoose: (world: string) => void;
}>) {
  if (design.world === null) return <p className="notice mt-md">{m.world_none()}</p>;
  return (
    <section className="files-worlds mt-md" aria-label={m.world_title()}>
      <p className="tiny mute">{m.world_lead()}</p>
      <ul>
        {design.worlds.map((w) => {
          const [name, idea] = WORLD_WORDS[w] ?? [() => w, () => ''];
          const current = w === design.world;
          return (
            <li key={w} aria-current={current || undefined}>
              {design.previews && (
                <img
                  src={`/worlds/${design.previews}-${w}.webp`}
                  alt={m.world_preview_alt({ world: name() })}
                  width={960}
                  height={600}
                  loading="lazy"
                />
              )}
              <div className="files-world-text">
                <strong>{name()}</strong>
                <span className="tiny mute">{idea()}</span>
              </div>
              {current ? (
                <span className="tag">{m.world_current()}</span>
              ) : (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  disabled={busy}
                  onClick={() => onChoose(w)}
                >
                  {m.world_choose()}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Problems({
  text,
  problems,
}: Readonly<{ text: string; problems: ProjectFile['problems'] }>) {
  return (
    <div className="notice warning mt-md">
      <p>{text}</p>
      {problems.length > 0 && (
        <ul className="files-problems">
          {problems.map((p) => (
            <li key={`${p.path}-${p.message}`}>
              {p.path && <span className="figures">{p.path}</span>} {problemText(p)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** A problem in the person's words: the plan's own checks by their code, the rest by place. */
function problemText(p: ProjectFile['problems'][number]): string {
  const task = p.task ?? '';
  switch (p.code) {
    case 'plan.twice':
      return m.files_problem_twice({ task });
    case 'plan.unknown_task':
      return m.files_problem_unknown_task({ task });
    case 'plan.waits_itself':
      return m.files_problem_waits_itself({ task });
    case 'plan.due_before_start':
      return m.files_problem_due_before_start({ task });
    case 'file.not_yaml':
      return m.files_problem_not_yaml();
    default:
      return m.files_problem_format();
  }
}

/** The « Visuel » reading of each file. */
function Visual({ file }: Readonly<{ file: ProjectFile }>) {
  if (file.kind === 'manifest')
    return file.manifest ? (
      <ul className="files-lines">
        {file.manifest.map((l) => (
          <li key={l.key}>
            <span className="files-key">{keyLabel(l.key)}</span>
            <span>{manifestSentence(l.key, l.values)}</span>
          </li>
        ))}
        <StackSupport stack={file.manifest.find((l) => l.key === 'identity')?.values.stack} />
      </ul>
    ) : null;
  if (file.kind === 'plan') return file.plan ? <PlanView plan={file.plan} /> : null;
  if (file.kind === 'brief')
    return file.brief ? (
      <div className="files-brief">
        {file.brief.title && <h3>{file.brief.title}</h3>}
        {file.brief.sections.map((s, i) => (
          <section key={`${s.heading}-${i}`}>
            {s.heading && <h4>{s.heading}</h4>}
            {s.body ? (
              <Markdown source={s.body} />
            ) : (
              <p className="tiny mute">{m.files_empty_section()}</p>
            )}
          </section>
        ))}
      </div>
    ) : null;
  return <Markdown source={file.content ?? ''} />;
}

/** « Ce que Pono fait avec ta stack » (116): what Pono's own stack adds, said for this project. */
function StackSupport({ stack }: Readonly<{ stack?: string }>) {
  const own = stack === 'pono';
  const does = own
    ? [m.files_stack_does_start(), m.files_stack_does_shape(), m.files_stack_does_skills()]
    : [];
  return (
    <li className="files-stack">
      <span className="files-key">{m.files_stack_title()}</span>
      <div>
        <p>
          {own
            ? m.files_stack_own()
            : stack
              ? m.files_stack_other({ stack })
              : m.files_stack_unsaid()}
        </p>
        <ul>
          {[...does, m.files_stack_does_common()].map((line) => (
            <li key={line}>{line}</li>
          ))}
          {!own && <li className="mute">{m.files_stack_not_other()}</li>}
        </ul>
      </div>
    </li>
  );
}

function PlanView({ plan }: Readonly<{ plan: Plan }>) {
  const tasks = plan.phases.flatMap((p) => p.tasks ?? []);
  return (
    <div className="files-plan">
      {plan.goal && (
        <p className="files-goal">
          <span className="tiny mute">{m.files_plan_goal()}</span> {plan.goal}
        </p>
      )}
      <p className="tiny mute">
        {m.files_plan_count({ phases: String(plan.phases.length), tasks: String(tasks.length) })}
      </p>
      <ol className="files-phases">
        {plan.phases.map((p) => (
          <li key={p.id}>
            <div className="files-phase-head">
              <strong>{p.title}</strong>
              {p.milestone && (
                <span className="tiny mute">
                  {m.files_plan_milestone({ day: whenDay(p.milestone) })}
                </span>
              )}
            </div>
            {(p.tasks ?? []).length === 0 ? (
              <p className="tiny mute">{m.files_plan_no_task()}</p>
            ) : (
              <ul className="files-tasks">
                {(p.tasks ?? []).map((t) => (
                  <li key={t.id}>
                    <span className="small">{t.title}</span>
                    <span className="tiny mute">
                      {[
                        t.not_before && m.files_plan_not_before({ day: whenDay(t.not_before) }),
                        t.due && m.files_plan_due({ day: whenDay(t.due) }),
                        t.after?.length &&
                          m.files_plan_after({
                            list: t.after
                              .map((a) => tasks.find((x) => x.id === a)?.title ?? a)
                              .join(', '),
                          }),
                        t.criteria?.length &&
                          (t.criteria.length === 1
                            ? m.files_plan_criterion()
                            : m.files_plan_criteria({ count: String(t.criteria.length) })),
                        t.issue && `#${t.issue}`,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}
