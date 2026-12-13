import { createFileRoute } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { Shell } from '@/features/shell/Shell';
import { PageHead, Loading } from '@/features/shell/ui';
import { api, useApi } from '@/lib/api';
import { ago, label } from '@/lib/labels';
import * as m from '@/paraglide/messages.js';
import { ProjectMark, Segments } from '@/ui/kit';
import { projectHue } from '@/ui/hue';
import { say, type Words } from '@/features/loops/words';
import { groupLines, reasonOf } from '@/features/journal/group';

export const Route = createFileRoute('/journal')({
  component: () => (
    <Shell section="journal">
      <Journal />
    </Shell>
  ),
});

type From = 'console' | 'chat' | 'agent' | 'loop' | 'pono';
type Filter = From | 'gestures';

interface Line {
  id: string;
  projectId: string | null;
  project: string | null;
  action: string;
  channel: string;
  origin: string | null;
  from: From;
  detail?: Record<string, unknown>;
  createdAt: string;
}

const PAGE = 50;

/** Where a line comes from, in words (088): the chat's own name, the agent, the loop, Pono. */
function originText(l: Line, loops: Map<string, Words>): string {
  if (l.from === 'chat')
    return m.journal_by_chat({ name: l.origin?.slice(5) || label('channel', l.channel) });
  if (l.from === 'agent') return m.journal_by_agent();
  if (l.from === 'loop') {
    const id = l.origin?.slice(5) ?? '';
    const name = loops.get(id);
    return m.journal_by_loop({ name: name ? say(name) : id });
  }
  return l.from === 'console' ? m.journal_by_console() : m.journal_by_pono();
}

/** Journal (065, 088): every gesture, newest first, with where it came from; filters and pages. */
function Journal() {
  const projects = useApi<{ projects: { id: string; name: string }[] }>('/v1/projects');
  const loopList = useApi<{ loops: { id: string; name: Words }[] }>('/v1/loops');
  const loops = new Map(
    (loopList.result?.ok ? loopList.result.data.loops : []).map((l) => [l.id, l.name]),
  );
  const [from, setFrom] = useState<Filter>('gestures');
  const [project, setProject] = useState('');
  const [lines, setLines] = useState<Line[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [more, setMore] = useState(false);

  const load = async (before?: string) => {
    const q = new URLSearchParams({ limit: String(PAGE), from });
    if (project) q.set('project', project);
    if (before) q.set('before', before);
    const r = await api<{ lines: Line[] }>(`/v1/journal?${q.toString()}`);
    if (!r.ok) return setError(label('error', r.error.code));
    setError(null);
    setMore(r.data.lines.length === PAGE);
    setLines((now) => (before && now ? [...now, ...r.data.lines] : r.data.lines));
  };
  useEffect(() => {
    setLines(null);
    void load();
  }, [from, project]);

  const list = projects.result?.ok ? projects.result.data.projects : [];
  return (
    <>
      <PageHead
        title={m.nav_journal()}
        intro={m.journal_intro()}
        actions={
          <div className="journal-filters">
            <Segments
              label={m.journal_filter()}
              value={from}
              onChange={setFrom}
              items={[
                { value: 'gestures', label: m.journal_from_all() },
                { value: 'console', label: m.journal_from_console() },
                { value: 'chat', label: m.journal_from_chat() },
                { value: 'agent', label: m.journal_from_agent() },
                { value: 'loop', label: m.journal_from_loop() },
                { value: 'pono', label: m.journal_from_pono() },
              ]}
            />
            {list.length > 1 && (
              <select
                aria-label={m.journal_project()}
                value={project}
                onChange={(e) => setProject(e.target.value)}
              >
                <option value="">{m.journal_all_projects()}</option>
                {list.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            )}
          </div>
        }
      />
      {!lines && !error && <Loading shape="rows" />}
      {error && <p className="error">{error}</p>}
      {lines?.length === 0 && <p className="notice">{m.journal_empty()}</p>}
      {lines && lines.length > 0 && (
        <ul className="activity journal-lines">
          {/* 139: the same gesture in a row shows once, with how many times and why it was refused. */}
          {groupLines(lines).map((j) => (
            <li key={j.id}>
              <span className="figures">{ago(j.createdAt)}</span>
              <span>
                {label('action', j.action)}
                {j.times > 1 && <span className="figures"> × {j.times}</span>}{' '}
                <span className="mute">· {originText(j, loops)}</span>
                {reasonOf(j).length > 0 && (
                  <span className="small soft journal-reason">
                    {m.journal_refused_because({
                      reasons: reasonOf(j)
                        .map((g) => label('guard', g))
                        .join(', '),
                    })}
                  </span>
                )}
              </span>
              {j.project && j.projectId && (
                <a className="journal-project" href={`/projects/${j.projectId}`}>
                  <ProjectMark name={j.project} hue={projectHue(j.projectId)} small />
                  {j.project}
                </a>
              )}
            </li>
          ))}
        </ul>
      )}
      {more && lines && (
        <p>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => void load(lines.at(-1)?.id)}
          >
            {m.journal_more()}
          </button>
        </p>
      )}
    </>
  );
}
