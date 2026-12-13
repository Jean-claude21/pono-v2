import { DOT, STATE, type TaskView } from '@/features/tasks/Tasks';
import { useApi } from '@/lib/api';
import * as m from '@/paraglide/messages.js';
import { StateText } from '@/ui/kit';

export interface UseProgress {
  use: string;
  tasks: {
    id: string;
    title: string;
    phase: string;
    criteria: string[];
    number: number | null;
    state: string | null;
  }[];
  done: number;
}

export interface PlanProposal {
  id: string;
  projectId: string;
  projectName: string;
  briefId: string | null;
  goal: string | null;
  status: 'draft' | 'validated' | 'dropped';
  pullRequest: number | null;
  uses: UseProgress[];
  phases: PhaseView[];
  current: string | null;
  next: string | null;
}

/** A phase (132): what changes, its features, its exit criteria; its state once the plan runs. */
export interface PhaseView {
  id: string;
  title: string;
  outcome?: string | null;
  features?: string[];
  exit?: string[];
  tools?: string[];
  state?: 'done' | 'running' | 'planned';
  tasks?: number | { id: string }[];
  done?: number;
}

const PHASE_STATE: Record<NonNullable<PhaseView['state']>, { tone: Tone; text: () => string }> = {
  done: { tone: 'healthy', text: m.planprop_phase_done },
  running: { tone: 'active', text: m.planprop_phase_running },
  planned: { tone: 'idle', text: m.planprop_phase_planned },
};

/**
 * The plan by phase (132): each phase numbered, what changes for the person, its features, the
 * criteria checked before the next one, and its state once the plan runs.
 */
export function PlanPhases({ phases }: Readonly<{ phases: PhaseView[] }>) {
  return (
    <ol className="plan-phases">
      {phases.map((ph, i) => {
        const state = ph.state ? PHASE_STATE[ph.state] : null;
        const count = typeof ph.tasks === 'number' ? ph.tasks : (ph.tasks?.length ?? 0);
        return (
          <li key={ph.id} className="plan-phase" data-state={ph.state ?? 'planned'}>
            <div className="plan-use-head">
              <h3>
                <span className="mute">
                  {m.planprop_phase_n({ n: String(i + 1), total: String(phases.length) })}
                </span>{' '}
                {ph.title}
              </h3>
              {state ? (
                <StateText tone={state.tone}>{state.text()}</StateText>
              ) : (
                <span className="small soft">{m.planprop_use_tasks({ count: String(count) })}</span>
              )}
            </div>
            {ph.outcome && <p className="small">{ph.outcome}</p>}
            {!!ph.features?.length && (
              <ul className="plan-criteria small">
                {ph.features.map((f) => (
                  <li key={f}>{f}</li>
                ))}
              </ul>
            )}
            {!!ph.exit?.length && (
              <div className="plan-exit small soft">
                <b>{m.planprop_phase_exit()}</b>
                <ul>
                  {ph.exit.map((x) => (
                    <li key={x}>{x}</li>
                  ))}
                </ul>
              </div>
            )}
            {!!ph.tools?.length && (
              <p className="small soft">
                {m.planprop_phase_tools()} {ph.tools.join(' · ')}
              </p>
            )}
            {state && typeof ph.tasks === 'number' && ph.tasks > 0 && (
              <p className="small mute">
                {m.planprop_use_done({ done: String(ph.done ?? 0), total: String(ph.tasks) })}
              </p>
            )}
          </li>
        );
      })}
    </ol>
  );
}

type Tone = 'idle' | 'active' | 'warning' | 'healthy' | 'failing';

/** A task's state in words: its state in the project, « done » once closed. */
function stateOf(state: string | null): { tone: Tone; text: string } | null {
  if (state === null) return null;
  if (state === 'done') return { tone: 'healthy', text: m.planprop_task_done() };
  const s = state as TaskView['state'];
  return STATE[s] ? { tone: DOT[s], text: STATE[s]() } : null;
}

/**
 * The plan read by use (130): each use of the brief, the tasks that serve it, their criteria, and
 * once validated how far each one is. A use without a task says so.
 */
export function PlanByUse({
  plan,
  kept,
  onToggle,
}: Readonly<{
  plan: PlanProposal;
  kept?: Set<string>;
  onToggle?: (taskId: string, keep: boolean) => void;
}>) {
  return (
    <ol className="plan-uses">
      {plan.uses.map((u) => (
        <li key={u.use} className="plan-use">
          <div className="plan-use-head">
            <h2>{u.use}</h2>
            <span className="small soft">
              {plan.status === 'validated'
                ? m.planprop_use_done({ done: String(u.done), total: String(u.tasks.length) })
                : m.planprop_use_tasks({ count: String(u.tasks.length) })}
            </span>
          </div>
          {u.tasks.length === 0 ? (
            <p className="small soft">{m.planprop_use_none()}</p>
          ) : (
            <ul className="plan-tasks">
              {u.tasks.map((task) => {
                const state = stateOf(task.state);
                return (
                  <li key={task.id}>
                    <div className="plan-task-head">
                      {onToggle && kept ? (
                        <label>
                          <input
                            type="checkbox"
                            checked={kept.has(task.id)}
                            onChange={(e) => onToggle(task.id, e.target.checked)}
                          />
                          <span className="plan-task-title">{task.title}</span>
                        </label>
                      ) : (
                        <span className="plan-task-title">
                          {task.number !== null && <span className="mute">#{task.number} </span>}
                          {task.title}
                        </span>
                      )}
                      {state ? (
                        <StateText tone={state.tone}>{state.text}</StateText>
                      ) : (
                        <span className="small mute">{task.phase}</span>
                      )}
                    </div>
                    <ul className="plan-criteria small soft">
                      {task.criteria.map((c) => (
                        <li key={c}>{c}</li>
                      ))}
                    </ul>
                  </li>
                );
              })}
            </ul>
          )}
        </li>
      ))}
    </ol>
  );
}

/**
 * The project's build (130): its last validated plan, read by use. Nothing when there is none.
 * 136: above the task list, its detail is folded (the roadmap shows the same phases): one line of
 * progress, the detail on demand.
 */
export function BuildCard({
  projectId,
  inRoadmap = false,
}: Readonly<{ projectId: string; inRoadmap?: boolean }>) {
  const data = useApi<{ build: PlanProposal | null }>(`/v1/projects/${projectId}/build`);
  const build = data.result?.ok ? data.result.data.build : null;
  if (!build) return null;
  const total = build.uses.reduce((n, u) => n + u.tasks.length, 0);
  const done = build.uses.reduce((n, u) => n + u.done, 0);
  return (
    <section className="card build-card">
      <div className="plan-use-head">
        <h3>{m.build_title()}</h3>
        <span className="small soft">
          {done === total && total > 0
            ? m.build_finished()
            : m.build_progress({ done: String(done), total: String(total) })}
        </span>
      </div>
      {build.goal && <p className="small soft">{build.goal}</p>}
      {build.next && (
        <p className="small phase-next" role="status">
          {m.planprop_next({
            phase: build.phases.find((p) => p.id === build.next)?.title ?? build.next,
          })}
        </p>
      )}
      <details className="build-more">
        <summary className="small">{m.build_show_detail()}</summary>
        {build.phases.length > 1 && <PlanPhases phases={build.phases} />}
        <PlanByUse plan={build} />
      </details>
      <p className="small">
        {!inRoadmap && (
          <>
            <a className="link" href={`/projects/${projectId}#roadmap`}>
              {m.build_roadmap()}
            </a>
            {' · '}
          </>
        )}
        <a className="link" href={`/plans/${build.id}`}>
          {m.build_open()}
        </a>
      </p>
    </section>
  );
}
