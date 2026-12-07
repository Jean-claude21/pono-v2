import { useState } from 'react';
import { DecideTask, TaskChecksView, TaskReport } from '@/features/tasks/DecideTask';
import { DOT, STATE, type TaskView } from '@/features/tasks/Tasks';
import { api, useApi, type ProjectView } from '@/lib/api';
import { ago, label, when } from '@/lib/labels';
import * as m from '@/paraglide/messages.js';
import { Button, IconButton, ProjectMark, StateText } from '@/ui/kit';
import { projectHue } from '@/ui/hue';
import { Drawer, DrawerBackdrop, DrawerContent, DrawerTitle } from '@/ui/parts';
import { Icon } from './ui';
import { useToast } from './toast';

/** `?tache=<project id>-<number>`: the task the address points to, if any. */
export function readTaskParam(search: string): { projectId: string; number: number } | null {
  const raw = new URLSearchParams(search).get('tache');
  const cut = raw?.lastIndexOf('-') ?? -1;
  if (!raw || cut < 1) return null;
  const number = Number(raw.slice(cut + 1));
  return Number.isInteger(number) && number > 0 ? { projectId: raw.slice(0, cut), number } : null;
}

function Body({
  projectId,
  number,
  project,
}: Readonly<{ projectId: string; number: number; project: ProjectView | undefined }>) {
  const data = useApi<{ tasks: TaskView[] }>(`/v1/projects/${projectId}/tasks`);
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  if (!data.result) return <p className="mute">{m.loading()}</p>;
  if (!data.result.ok) return <p className="error">{label('error', data.result.error.code)}</p>;
  const task = data.result.data.tasks.find((t) => t.number === number);
  if (!task) return <p className="mute">{m.drawer_missing({ number: String(number) })}</p>;
  const retry = async () => {
    setBusy(true);
    const r = await api(`/v1/projects/${projectId}/tasks/${number}/retry`, { method: 'POST' });
    setBusy(false);
    if (!r.ok) return toast(label('error', r.error.code));
    toast(m.drawer_retried());
    data.reload();
  };
  return (
    <>
      <h2 className="drawer-title">{task.title}</h2>
      <dl className="drawer-facts">
        <dt>{m.drawer_state()}</dt>
        <dd>
          <StateText tone={DOT[task.state]}>{STATE[task.state]()}</StateText>
        </dd>
        <dt>{m.drawer_project()}</dt>
        <dd className="ds-inline">
          {project && <ProjectMark name={project.name} hue={projectHue(project.id)} small />}
          {project?.name ?? '—'}
        </dd>
        {task.due && (
          <>
            <dt>{m.drawer_due()}</dt>
            <dd>{when(task.due)}</dd>
          </>
        )}
        <dt>{m.drawer_attempts()}</dt>
        <dd>
          {task.attempts
            ? m.task_attempts({
                count: String(task.attempts),
                when: task.lastAttemptAt ? ago(task.lastAttemptAt) : '',
              })
            : m.drawer_no_attempt()}
        </dd>
      </dl>
      {task.lastNote && (
        <section className="drawer-note">
          <h3>{m.drawer_note()}</h3>
          <p>{task.lastNote}</p>
        </section>
      )}
      <TaskReport report={task.report} criteria={task.criteria} returnNote={task.returnNote} />
      {task.checks && <TaskChecksView checks={task.checks} />}
      {task.state === 'to_decide' && (
        <DecideTask projectId={projectId} number={number} onDone={data.reload} />
      )}
      <div className="row">
        {task.state === 'handed_back' && (
          <Button variant="primary" onClick={retry} disabled={busy}>
            {m.task_retry()}
          </Button>
        )}
        <a className="btn btn-secondary" href={task.url} target="_blank" rel="noreferrer">
          {m.drawer_on_github()} <Icon name="external" />
        </a>
      </div>
    </>
  );
}

/** The task drawer (065): opens from the address, so a task can be shared and reloaded. */
export function TaskDrawer({ projects }: Readonly<{ projects: ProjectView[] }>) {
  const [target, setTarget] = useState(() =>
    typeof window === 'undefined' ? null : readTaskParam(window.location.search),
  );
  const [full, setFull] = useState(false);
  const close = () => {
    const url = new URL(window.location.href);
    url.searchParams.delete('tache');
    window.history.replaceState(null, '', url);
    setTarget(null);
  };
  const project = target ? projects.find((p) => p.id === target.projectId) : undefined;
  return (
    <Drawer side="right" open={target !== null} onOpenChange={(o) => !o && close()}>
      <DrawerBackdrop />
      <DrawerContent initialFocus="content" className={full ? 'full' : undefined}>
        <div className="drawer-head">
          <DrawerTitle className="drawer-crumb">
            {project?.name ?? m.drawer_task()} · #{target?.number}
          </DrawerTitle>
          <span className="drawer-tools">
            <IconButton
              label={full ? m.drawer_side() : m.drawer_full()}
              onClick={() => setFull(!full)}
            >
              <Icon name="expand" />
            </IconButton>
            <IconButton label={m.drawer_close()} shortcut="Escape" onClick={close}>
              <Icon name="close" />
            </IconButton>
          </span>
        </div>
        <div className="drawer-body">
          {target && <Body projectId={target.projectId} number={target.number} project={project} />}
        </div>
      </DrawerContent>
    </Drawer>
  );
}
