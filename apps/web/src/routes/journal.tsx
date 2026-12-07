import { createFileRoute } from '@tanstack/react-router';
import { useState } from 'react';
import { Shell } from '@/features/shell/Shell';
import { PageHead } from '@/features/shell/ui';
import { useApi } from '@/lib/api';
import { ago, label } from '@/lib/labels';
import * as m from '@/paraglide/messages.js';
import { ProjectMark, Segments } from '@/ui/kit';
import { projectHue } from '@/ui/hue';

export const Route = createFileRoute('/journal')({
  component: () => (
    <Shell section="journal">
      <Journal />
    </Shell>
  ),
});

interface Line {
  id: string;
  projectId: string | null;
  project: string | null;
  action: string;
  channel: string;
  createdAt: string;
}

/** Journal (065): every gesture of the organisation, newest first, with who did it through what. */
function Journal() {
  const data = useApi<{ lines: Line[] }>('/v1/journal?limit=100');
  // Pono's own hourly readings would bury the people's gestures: shown only on demand.
  const [who, setWho] = useState<'people' | 'all'>('people');
  const lines = data.result?.ok
    ? data.result.data.lines.filter((l) => who === 'all' || l.channel !== 'system')
    : [];
  return (
    <>
      <PageHead
        title={m.nav_journal()}
        intro={m.journal_intro()}
        actions={
          <Segments
            label={m.journal_filter()}
            value={who}
            onChange={setWho}
            items={[
              { value: 'people', label: m.journal_people() },
              { value: 'all', label: m.journal_all() },
            ]}
          />
        }
      />
      {!data.result && <p className="mute">{m.loading()}</p>}
      {data.result && !data.result.ok && (
        <p className="error">{label('error', data.result.error.code)}</p>
      )}
      {data.result?.ok && lines.length === 0 && <p className="notice">{m.journal_empty()}</p>}
      {lines.length > 0 && (
        <ul className="activity journal-lines">
          {lines.map((j) => (
            <li key={j.id}>
              <span className="figures">{ago(j.createdAt)}</span>
              <span>
                {label('action', j.action)}{' '}
                <span className="mute">· {label('channel', j.channel)}</span>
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
    </>
  );
}
