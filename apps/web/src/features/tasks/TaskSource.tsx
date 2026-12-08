import { useState } from 'react';
import { Card } from '@/features/shell/ui';
import { useToast } from '@/features/shell/toast';
import { api, useApi } from '@/lib/api';
import { label } from '@/lib/labels';
import { nameOf } from '@/lib/providers';
import * as m from '@/paraglide/messages.js';
import { Button, Toggle } from '@/ui/kit';

interface SourceView {
  source: string;
  team: string | null;
  trackers: {
    provider: string;
    connected: boolean;
    teams: { id: string; name: string; key: string }[] | null;
  }[];
}

const FAILURE: Record<string, () => string> = {
  'tasks.busy': m.source_busy,
  'tasks.source_unreachable': m.source_tracker_away,
};

/** `code_host`, or `provider::team`: one value per place the tasks can live. */
const valueOf = (source: string, team: string | null) =>
  source === 'code_host' ? 'code_host' : `${source}::${team ?? ''}`;

/**
 * Where the project's tasks live (080, D-086): the repository's issues or a tracker's team. The
 * person may move the open tasks once; Pono never syncs the two afterwards.
 */
export function TaskSource({
  projectId,
  onChange,
}: Readonly<{ projectId: string; onChange?: () => void }>) {
  const toast = useToast();
  const data = useApi<SourceView>(`/v1/projects/${projectId}/task-source`);
  const [choice, setChoice] = useState<string | null>(null);
  const [move, setMove] = useState(true);
  const [busy, setBusy] = useState(false);
  if (!data.result?.ok) return null;
  const view = data.result.data;
  const current = valueOf(view.source, view.team);
  const places = [
    { value: 'code_host', label: m.source_code_host() },
    ...view.trackers.flatMap((t) =>
      (t.teams ?? []).map((team) => ({
        value: `${t.provider}::${team.id}`,
        label: m.source_team({ tracker: nameOf(t.provider), team: `${team.name} (${team.key})` }),
      })),
    ),
  ];
  const now =
    places.find((p) => p.value === current)?.label ??
    (view.source === 'code_host' ? m.source_code_host() : nameOf(view.source));
  const picked = choice ?? current;
  const connected = view.trackers.some((t) => t.connected);

  const save = async () => {
    const [source, team] = picked.split('::');
    setBusy(true);
    const r = await api<{ moved: number; failed: number }>(
      `/v1/projects/${projectId}/task-source`,
      { method: 'PUT', body: { source, ...(team ? { team } : {}), move } },
    );
    setBusy(false);
    if (!r.ok) return toast(FAILURE[r.error.code]?.() ?? label('error', r.error.code));
    toast(
      !move
        ? m.source_switched()
        : r.data.failed
          ? m.source_done_failed({ count: r.data.moved, failed: r.data.failed })
          : m.source_done({ count: r.data.moved }),
    );
    setChoice(null);
    data.reload();
    onChange?.();
  };

  return (
    <Card title={m.source_title()} icon="list">
      <p className="mute small mt-sm">{m.source_lead()}</p>
      <p className="small">{m.source_now({ where: now })}</p>
      {!connected ? (
        <p className="small soft">
          <a href="/connections?connect=tasks">{m.source_connect()}</a>
        </p>
      ) : (
        <div className="source-form">
          <div className="field">
            <label htmlFor={`source-${projectId}`}>{m.source_choose()}</label>
            <select
              id={`source-${projectId}`}
              value={picked}
              disabled={busy}
              onChange={(e) => setChoice(e.target.value)}
            >
              {places.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>
          {picked !== current && (
            <>
              <label className="source-move small">
                <Toggle label={m.source_move()} checked={move} onChange={setMove} />
                <span>{m.source_move()}</span>
              </label>
              <Button size="sm" disabled={busy} onClick={() => void save()}>
                {m.source_save()}
              </Button>
            </>
          )}
        </div>
      )}
    </Card>
  );
}
