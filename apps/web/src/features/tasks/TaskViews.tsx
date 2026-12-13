import { useState } from 'react';
import { useApi } from '@/lib/api';
import { label, when } from '@/lib/labels';
import { Loading } from '@/features/shell/ui';
import * as m from '@/paraglide/messages.js';
import { Segments, StateText, type Tone } from '@/ui/kit';
import { DOT, STATE, TasksCard, type TaskView } from './Tasks';

type View = 'list' | 'board' | 'table';
const COLUMNS: { state: TaskView['state'][]; title: () => string }[] = [
  { state: ['ready', 'scheduled', 'returned'], title: m.task_col_ready },
  { state: ['running', 'verifying'], title: m.task_col_running },
  { state: ['to_decide'], title: m.task_col_done },
  { state: ['handed_back'], title: m.task_col_back },
  { state: ['later'], title: m.task_col_later },
];

function open(projectId: string, number: number) {
  return `?tache=${projectId}-${number}`;
}

function Board({ projectId, tasks }: Readonly<{ projectId: string; tasks: TaskView[] }>) {
  return (
    <div className="board">
      {COLUMNS.map((c) => {
        const inColumn = tasks.filter((t) => c.state.includes(t.state));
        return (
          <section key={c.title()} className="board-col" aria-label={c.title()}>
            <h3>
              {c.title()} <span className="mute">{inColumn.length}</span>
            </h3>
            {inColumn.map((t) => (
              <a key={t.number} className="board-card" href={open(projectId, t.number)}>
                <span className="figures mute small">{t.ref ?? `#${t.number}`}</span>
                <span>{t.title}</span>
                {t.due && <span className="mute small">{when(t.due)}</span>}
              </a>
            ))}
          </section>
        );
      })}
    </div>
  );
}

function Table({ projectId, tasks }: Readonly<{ projectId: string; tasks: TaskView[] }>) {
  return (
    <div className="table-wrap">
      <table className="desk-table">
        <thead>
          <tr>
            <th>#</th>
            <th>{m.task_col_title()}</th>
            <th>{m.desk_col_state()}</th>
            <th>{m.drawer_due()}</th>
            <th>{m.drawer_attempts()}</th>
          </tr>
        </thead>
        <tbody>
          {tasks.map((t) => (
            <tr key={t.number}>
              <td className="figures mute">{t.number}</td>
              <td>
                <a className="link-plain" href={open(projectId, t.number)}>
                  {t.title}
                </a>
              </td>
              <td>
                <StateText tone={DOT[t.state] as Tone}>{STATE[t.state]()}</StateText>
              </td>
              <td className="mute">{t.due ? when(t.due) : '—'}</td>
              <td className="mute">{t.attempts}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** A project's tasks (067): the list with its add form, the board by state, or the table. */
/** 139: inside the roadmap, whose own board already shows the plan's tasks, without a second board. */
export function TaskViews({
  projectId,
  board = true,
}: Readonly<{ projectId: string; board?: boolean }>) {
  const [view, setView] = useState<View>('list');
  const data = useApi<{ tasks: TaskView[] }>(`/v1/projects/${projectId}/tasks`);
  return (
    <>
      <div className="view-bar">
        <Segments
          label={m.ds_view()}
          value={view}
          onChange={setView}
          items={[
            { value: 'list', label: m.ds_view_list() },
            ...(board ? [{ value: 'board' as const, label: m.ds_view_board() }] : []),
            { value: 'table', label: m.task_view_table() },
          ]}
        />
      </div>
      {view === 'list' && <TasksCard projectId={projectId} />}
      {view !== 'list' && !data.result && <Loading shape="rows" />}
      {view !== 'list' && data.result && !data.result.ok && (
        <p className="notice">{label('error', data.result.error.code)}</p>
      )}
      {view === 'board' && data.result?.ok && (
        <Board projectId={projectId} tasks={data.result.data.tasks} />
      )}
      {view === 'table' && data.result?.ok && (
        <Table projectId={projectId} tasks={data.result.data.tasks} />
      )}
    </>
  );
}
