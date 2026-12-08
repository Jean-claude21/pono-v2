import type { TaskPlan, Waiting } from './PlanTask';
import { useState, type FormEvent } from 'react';
import { Card, Icon, StateDot } from '@/features/shell/ui';
import { api, useApi } from '@/lib/api';
import { nameOf } from '@/lib/providers';
import { ago, label, when } from '@/lib/labels';
import * as m from '@/paraglide/messages.js';

/**
 * Tasks (056): the project's issues labelled « pono », in the order the night routine takes them,
 * with how each attempt went. The person adds one here or on the code host, and gives back to the
 * routine a task it handed back.
 */

export interface TaskView {
  /** The project it belongs to, as the API sends it. */
  projectId: string;
  project: string;
  number: number;
  /** How its source names it: « #12 », or « PRO-12 » in a tracker (080). */
  ref?: string;
  title: string;
  url: string;
  due: string | null;
  source: string;
  attempts: number;
  lastOutcome: 'done' | 'failed' | 'blocked' | null;
  lastNote: string | null;
  lastAttemptAt: string | null;
  /** Where the task stands (068). */
  state:
    | 'ready'
    | 'scheduled'
    | 'running'
    | 'verifying'
    | 'to_decide'
    | 'accepted'
    | 'returned'
    | 'handed_back'
    | 'later';
  criteria: { text: string; done: boolean }[];
  report: { done?: string; doubts?: string; notDone?: string };
  durationSeconds: number | null;
  commit: string | null;
  agentLogUrl: string | null;
  returnNote: string | null;
  checks: TaskChecks | null;
  /** When the agent may take it (075), and what it waits for. */
  plan?: TaskPlan;
  waiting?: Waiting | null;
}

/** Pono's checks on the last attempt (069); the captures are read apart. */
export interface TaskChecks {
  verdict: 'green' | 'red';
  steps: { step: string; status: 'passed' | 'failed' | 'warning' | 'skipped'; summary: string }[];
  shots: number;
  at: string;
}

export const DOT: Record<TaskView['state'], 'idle' | 'active' | 'warning' | 'healthy' | 'failing'> =
  {
    ready: 'idle',
    scheduled: 'idle',
    running: 'active',
    verifying: 'active',
    to_decide: 'warning',
    accepted: 'healthy',
    returned: 'idle',
    handed_back: 'failing',
    later: 'idle',
  };
export const STATE: Record<TaskView['state'], () => string> = {
  ready: m.task_state_ready,
  scheduled: m.task_state_scheduled,
  running: m.task_state_running,
  verifying: m.task_state_verifying,
  to_decide: m.task_state_to_decide,
  accepted: m.task_state_accepted,
  returned: m.task_state_returned,
  handed_back: m.task_state_handed_back,
  later: m.task_state_later,
};
/** The states still waiting for work or a decision. */
export const OPEN_STATES: TaskView['state'][] = [
  'ready',
  'scheduled',
  'running',
  'verifying',
  'to_decide',
  'returned',
  'handed_back',
  'later',
];

export function TasksCard({ projectId }: Readonly<{ projectId: string }>) {
  const data = useApi<{ tasks: TaskView[] }>(`/v1/projects/${projectId}/tasks`);
  // Where the tasks live (080): the foot says the code host's words only when it holds them.
  const source = useApi<{ source: string }>(`/v1/projects/${projectId}/task-source`);
  const tracker =
    source.result?.ok && source.result.data.source !== 'code_host'
      ? nameOf(source.result.data.source)
      : null;
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<TaskView[]>([]);
  // A code host that holds no tasks, or none connected: the card has nothing to say.
  if (!data.result?.ok) return null;
  const listed = data.result.data.tasks;
  const tasks = [...listed, ...added.filter((a) => !listed.some((t) => t.number === a.number))];

  const add = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const title = String(form.get('title') ?? '').trim();
    const detail = String(form.get('detail') ?? '').trim();
    setBusy(true);
    setError(null);
    const r = await api<TaskView>(`/v1/projects/${projectId}/tasks`, {
      method: 'POST',
      body: { title, ...(detail ? { detail } : {}) },
    });
    setBusy(false);
    if (!r.ok) return setError(label('error', r.error.code));
    setAdding(false);
    setAdded((list) => [...list, r.data]);
    data.reload();
  };
  const retry = async (number: number) => {
    setBusy(true);
    const r = await api(`/v1/projects/${projectId}/tasks/${number}/retry`, { method: 'POST' });
    setBusy(false);
    if (!r.ok) setError(label('error', r.error.code));
    data.reload();
  };

  return (
    <Card
      title={m.tasks_title({ count: String(tasks.filter((t) => t.state !== 'accepted').length) })}
      icon="list"
      foot={tracker ? m.tasks_foot_tracker({ tracker }) : m.tasks_foot()}
    >
      {tasks.length === 0 && !adding && <p className="mute small">{m.tasks_none()}</p>}
      {tasks.length > 0 && (
        <ol className="lines tasks">
          {tasks.map((t) => (
            <li key={t.number}>
              <div className="line-top">
                <a className="name" href={t.url} target="_blank" rel="noreferrer">
                  {t.ref ?? `#${t.number}`} {t.title}
                </a>
                <StateDot state={DOT[t.state]} text={STATE[t.state]()} />
              </div>
              <div className="tiny mute">
                {[
                  t.due ? m.task_due({ date: when(t.due) }) : null,
                  t.source === 'person'
                    ? null
                    : t.source === 'chat'
                      ? m.task_source_chat()
                      : t.source === 'signal'
                        ? m.task_source_signal()
                        : m.task_source({ source: t.source }),
                  t.attempts
                    ? m.task_attempts({
                        count: String(t.attempts),
                        when: t.lastAttemptAt ? ago(t.lastAttemptAt) : '',
                      })
                    : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </div>
              {t.lastNote && <p className="small soft task-note">{t.lastNote}</p>}
              {t.state === 'handed_back' && (
                <button
                  type="button"
                  className="link-btn small"
                  disabled={busy}
                  onClick={() => retry(t.number)}
                >
                  {m.task_retry()}
                </button>
              )}
            </li>
          ))}
        </ol>
      )}
      {adding ? (
        <form className="task-add" onSubmit={add}>
          <div className="field">
            <label htmlFor={`task-title-${projectId}`}>{m.task_title_label()}</label>
            <input
              id={`task-title-${projectId}`}
              name="title"
              required
              minLength={3}
              maxLength={200}
              placeholder={m.task_title_placeholder()}
            />
          </div>
          <div className="field">
            <label htmlFor={`task-detail-${projectId}`}>{m.task_detail_label()}</label>
            <textarea id={`task-detail-${projectId}`} name="detail" rows={3} maxLength={6000} />
          </div>
          <div className="row" style={{ gap: 8 }}>
            <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
              {m.task_add_go()}
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAdding(false)}>
              {m.task_add_cancel()}
            </button>
          </div>
        </form>
      ) : (
        <button
          type="button"
          className="btn btn-ghost btn-sm mt-sm"
          onClick={() => setAdding(true)}
        >
          <Icon name="plus" />
          {m.task_add()}
        </button>
      )}
      {error && <p className="notice warning">{error}</p>}
    </Card>
  );
}

/**
 * The night routine (056): the prompt the person pastes into their assistant's scheduled task.
 * Pono writes it from its own tools, so it never names one that does not exist.
 */
export function RoutineCard() {
  const prompt = m.routine_prompt();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // The text stays selectable by hand.
    }
  };
  return (
    <Card title={m.routine_title()} icon="moon" foot={m.routine_foot()}>
      <p className="small soft">{m.routine_intro()}</p>
      <pre className="routine-prompt">{prompt}</pre>
      <div className="row" style={{ gap: 8, justifyContent: 'space-between' }}>
        <span className="tiny mute">{m.routine_where()}</span>
        <button type="button" className="btn btn-primary btn-sm" onClick={copy}>
          {copied ? m.connect_copied() : m.routine_copy()}
        </button>
      </div>
    </Card>
  );
}
