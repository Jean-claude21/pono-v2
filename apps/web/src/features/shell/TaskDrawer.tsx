import { useEffect, useState } from 'react';
import { DecideTask, TaskChecksView, TaskReport } from '@/features/tasks/DecideTask';
import { PlanTask } from '@/features/tasks/PlanTask';
import { DOT, STATE, type TaskView } from '@/features/tasks/Tasks';
import { api, useApi, type ProjectView } from '@/lib/api';
import { ago, figure, hour, label, when } from '@/lib/labels';
import * as m from '@/paraglide/messages.js';
import { Button, IconButton, ProjectMark, StateDot, StateText } from '@/ui/kit';
import { projectHue } from '@/ui/hue';
import {
  Drawer,
  DrawerBackdrop,
  DrawerContent,
  DrawerTitle,
  Menu,
  MenuContent,
  MenuItem,
  MenuTrigger,
  Tabs,
  TabsIndicator,
  TabsList,
  TabsPanel,
  TabsTab,
} from '@/ui/parts';
import { Icon, Loading } from './ui';
import { useToast } from './toast';

/** `?tache=<project id>-<number>`: the task the address points to, if any. */
export function readTaskParam(search: string): { projectId: string; number: number } | null {
  const raw = new URLSearchParams(search).get('tache');
  const cut = raw?.lastIndexOf('-') ?? -1;
  if (!raw || cut < 1) return null;
  const number = Number(raw.slice(cut + 1));
  return Number.isInteger(number) && number > 0 ? { projectId: raw.slice(0, cut), number } : null;
}

interface TaskEvent {
  from: TaskView['state'];
  to: TaskView['state'];
  move: string;
  channel: string;
  note: string | null;
  at: string;
}
interface ChangedFile {
  path: string;
  status: 'added' | 'modified' | 'removed' | 'renamed';
  patch: string | null;
  binary: boolean;
}
interface TaskDetail {
  task: TaskView;
  events: TaskEvent[];
  changes: ChangedFile[] | null;
  usage?: { minutes: number; tokensIn: number; tokensOut: number };
}
type DrawerTab = 'live' | 'summary' | 'changes' | 'checks' | 'log' | 'history';

interface LiveView {
  running: boolean;
  agent: string | null;
  startedAt: string | null;
  endsAt: string | null;
  alive: boolean;
  lines: { kind: 'say' | 'tool' | 'out' | 'end'; text: string }[];
}

/** How often the open « En direct » tab reads the sandbox again, only while the page is seen. */
const LIVE_EVERY_MS = 5000;

const FILE_STATUS: Record<ChangedFile['status'], () => string> = {
  added: m.drawer_file_added,
  modified: m.drawer_file_modified,
  removed: m.drawer_file_removed,
  renamed: m.drawer_file_renamed,
};
const CHANNEL: Record<string, () => string> = {
  console: m.drawer_by_console,
  mcp: m.drawer_by_assistant,
  system: m.drawer_by_pono,
};

/** A unified diff, one line per row, added and removed lines marked. */
function Diff({ patch }: Readonly<{ patch: string }>) {
  return (
    <pre className="diff">
      {patch.split('\n').map((line, i) => (
        <span
          key={i}
          data-line={
            line.startsWith('@@')
              ? 'hunk'
              : line.startsWith('+')
                ? 'add'
                : line.startsWith('-')
                  ? 'del'
                  : undefined
          }
        >
          {line}
          {'\n'}
        </span>
      ))}
    </pre>
  );
}

function Changes({ changes }: Readonly<{ changes: ChangedFile[] | null }>) {
  const [open, setOpen] = useState(0);
  if (!changes) return <p className="mute small">{m.drawer_no_commit()}</p>;
  if (changes.length === 0) return <p className="mute small">{m.drawer_no_change()}</p>;
  const file = changes[Math.min(open, changes.length - 1)]!;
  return (
    <div className="changes">
      <ul className="change-files" aria-label={m.drawer_tab_changes()}>
        {changes.map((f, i) => (
          <li key={f.path}>
            <button type="button" aria-current={i === open || undefined} onClick={() => setOpen(i)}>
              <span className="change-status" data-status={f.status}>
                {FILE_STATUS[f.status]()}
              </span>
              <span className="change-path">{f.path}</span>
            </button>
          </li>
        ))}
      </ul>
      {file.binary || file.patch === null ? (
        <p className="mute small">{m.drawer_no_diff()}</p>
      ) : (
        <Diff patch={file.patch} />
      )}
    </div>
  );
}

/** 104: the page online before the task, then the preview after it, on a computer and a phone. */
const shotLabel = (device: string) =>
  device === 'before'
    ? m.drawer_shot_before()
    : device === 'mobile'
      ? m.drawer_shot_mobile()
      : m.drawer_shot_desktop();

function Shots({ projectId, number }: Readonly<{ projectId: string; number: number }>) {
  const shots = useApi<{ shots: { device: string; image: string }[] }>(
    `/v1/projects/${projectId}/tasks/${number}/shots`,
  );
  const list = shots.result?.ok ? shots.result.data.shots.filter((s) => s.image) : [];
  if (list.length === 0) return null;
  return (
    <div className="task-shots">
      {list.map((s) => (
        <figure key={s.device} data-device={s.device}>
          <img
            src={s.image.startsWith('data:') ? s.image : `data:image/png;base64,${s.image}`}
            alt={shotLabel(s.device)}
          />
          <figcaption className="mute small">{shotLabel(s.device)}</figcaption>
        </figure>
      ))}
    </div>
  );
}

/**
 * En direct (073): what the agent does now, read from the sandbox each time, only while this tab is
 * open and the page is visible. Stop ends it; the task comes back to the person.
 */
function Live({
  projectId,
  number,
  onStopped,
}: Readonly<{ projectId: string; number: number; onStopped: () => void }>) {
  const data = useApi<LiveView>(`/v1/projects/${projectId}/tasks/${number}/live`);
  const toast = useToast();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const { reload } = data;
  useEffect(() => {
    const tick = window.setInterval(() => {
      if (!document.hidden) reload();
    }, LIVE_EVERY_MS);
    return () => window.clearInterval(tick);
  }, [reload]);
  if (!data.result) return <Loading shape="lines" />;
  if (!data.result.ok) return <p className="error">{label('error', data.result.error.code)}</p>;
  const live = data.result.data;
  if (!live.running) return <p className="mute small">{m.live_none()}</p>;
  const stop = async () => {
    setBusy(true);
    const r = await api(`/v1/projects/${projectId}/tasks/${number}/stop`, { method: 'POST' });
    setBusy(false);
    setConfirm(false);
    if (!r.ok) return toast(label('error', r.error.code));
    toast(m.live_stopped());
    onStopped();
  };
  return (
    <div className="live">
      <div className="live-head">
        <StateText tone={live.alive ? 'active' : 'idle'}>
          {live.alive ? m.live_working() : m.live_ending()}
        </StateText>
        <span className="mute small">
          {live.startedAt && m.live_since({ when: ago(live.startedAt) })}
          {live.endsAt && ` · ${m.live_until({ when: hour(live.endsAt) })}`}
        </span>
        {confirm ? (
          <span className="row">
            <Button variant="secondary" onClick={() => setConfirm(false)} disabled={busy}>
              {m.form_cancel()}
            </Button>
            <Button variant="primary" onClick={() => void stop()} disabled={busy}>
              {m.live_stop_confirm()}
            </Button>
          </span>
        ) : (
          <Button variant="secondary" onClick={() => setConfirm(true)}>
            {m.live_stop()}
          </Button>
        )}
      </div>
      {confirm && <p className="mute small">{m.live_stop_why()}</p>}
      {live.lines.length === 0 ? (
        <p className="mute small">{m.live_quiet()}</p>
      ) : (
        <ol className="live-feed" aria-live="polite">
          {live.lines.map((l, i) => (
            <li key={i} data-kind={l.kind}>
              {l.text}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function History({ events }: Readonly<{ events: TaskEvent[] }>) {
  if (events.length === 0) return <p className="mute small">{m.drawer_no_history()}</p>;
  return (
    <ol className="task-history">
      {[...events].reverse().map((e, i) => (
        <li key={i}>
          <StateDot tone={DOT[e.to]} />
          <span>
            <b>{STATE[e.to]()}</b>{' '}
            <span className="mute small">
              {(CHANNEL[e.channel] ?? m.drawer_by_pono)()} · {ago(e.at)}
            </span>
            {e.note && <span className="history-note">{e.note}</span>}
          </span>
        </li>
      ))}
    </ol>
  );
}

function Body({
  projectId,
  number,
  project,
}: Readonly<{ projectId: string; number: number; project: ProjectView | undefined }>) {
  const data = useApi<TaskDetail>(`/v1/projects/${projectId}/tasks/${number}`);
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<DrawerTab | null>(null);
  if (!data.result) return <Loading shape="lines" />;
  if (!data.result.ok)
    return data.result.error.code === 'task.not_found' ? (
      <p className="mute">{m.drawer_missing({ number: String(number) })}</p>
    ) : (
      <p className="error">{label('error', data.result.error.code)}</p>
    );
  const { task, events, changes, usage } = data.result.data;
  const running = task.state === 'running';
  const shown: DrawerTab = tab ?? (running ? 'live' : 'summary');
  const act = async (path: string, body?: unknown, done?: string) => {
    setBusy(true);
    const r = await api(`/v1/projects/${projectId}/tasks/${number}/${path}`, {
      method: 'POST',
      ...(body === undefined ? {} : { body }),
    });
    setBusy(false);
    if (!r.ok) return toast(label('error', r.error.code));
    if (done) toast(done);
    data.reload();
  };
  const canLater = ['ready', 'scheduled', 'to_decide', 'returned', 'handed_back'].includes(
    task.state,
  );
  return (
    <>
      <div className="drawer-lead">
        <h2 className="drawer-title">{task.title}</h2>
        <div className="drawer-status">
          <StateText tone={DOT[task.state]}>{STATE[task.state]()}</StateText>
          {task.checks && (
            <StateText tone={task.checks.verdict === 'green' ? 'healthy' : 'failing'}>
              {task.checks.verdict === 'green' ? m.task_checks_green() : m.task_checks_red()}
            </StateText>
          )}
          {project && (
            <span className="ds-inline mute">
              <ProjectMark name={project.name} hue={projectHue(project.id)} small />
              {project.name}
            </span>
          )}
          <span className="mute">
            {task.attempts
              ? m.task_attempts({
                  count: String(task.attempts),
                  when: task.lastAttemptAt ? ago(task.lastAttemptAt) : '',
                })
              : m.drawer_no_attempt()}
          </span>
          <Menu>
            <MenuTrigger className="btn btn-ghost btn-sm" aria-label={m.drawer_more()}>
              <Icon name="more" />
            </MenuTrigger>
            <MenuContent>
              <MenuItem value="github" onSelect={() => window.open(task.url, '_blank', 'noopener')}>
                <Icon name="external" /> {m.drawer_on_github()}
              </MenuItem>
              {task.state === 'handed_back' && (
                <MenuItem
                  value="retry"
                  onSelect={() => void act('retry', undefined, m.drawer_retried())}
                >
                  <Icon name="plus" /> {m.task_retry()}
                </MenuItem>
              )}
              {canLater && (
                <MenuItem
                  value="later"
                  onSelect={() => void act('decide', { verdict: 'later' }, m.decide_put_later())}
                >
                  <Icon name="calendar" /> {m.decide_later()}
                </MenuItem>
              )}
              {task.state === 'later' && (
                <MenuItem value="resume" onSelect={() => void act('decide', { verdict: 'resume' })}>
                  <Icon name="calendar" /> {m.drawer_resume()}
                </MenuItem>
              )}
            </MenuContent>
          </Menu>
        </div>
      </div>

      <Tabs
        value={shown}
        onValueChange={(v) => v && setTab(v as DrawerTab)}
        className="drawer-tabs"
      >
        <TabsList aria-label={m.drawer_task()}>
          {running && (
            <TabsTab value="live">
              <StateDot tone="active" /> {m.drawer_tab_live()}
            </TabsTab>
          )}
          <TabsTab value="summary">{m.drawer_tab_summary()}</TabsTab>
          <TabsTab value="changes">
            {m.drawer_tab_changes()}
            {changes && changes.length > 0 && (
              <span className="drawer-tab-count">{changes.length}</span>
            )}
          </TabsTab>
          <TabsTab value="checks">{m.drawer_tab_checks()}</TabsTab>
          <TabsTab value="log">{m.drawer_tab_log()}</TabsTab>
          <TabsTab value="history">{m.drawer_tab_history()}</TabsTab>
          <TabsIndicator />
        </TabsList>
        {running && (
          <TabsPanel value="live">
            {shown === 'live' && (
              <Live projectId={projectId} number={number} onStopped={data.reload} />
            )}
          </TabsPanel>
        )}
        <TabsPanel value="summary">
          <TaskReport report={task.report} criteria={task.criteria} returnNote={task.returnNote} />
          {task.lastNote && (
            <section className="drawer-note">
              <h3>{m.drawer_note()}</h3>
              <p>{task.lastNote}</p>
            </section>
          )}
          <dl className="drawer-facts">
            {task.due && (
              <>
                <dt>{m.drawer_due()}</dt>
                <dd>{when(task.due)}</dd>
              </>
            )}
            {task.durationSeconds !== null && (
              <>
                <dt>{m.drawer_duration()}</dt>
                <dd>
                  {m.drawer_minutes({
                    count: String(Math.max(1, Math.round(task.durationSeconds / 60))),
                  })}
                </dd>
              </>
            )}
            {/* 074: what Pono's launches of this task used. */}
            {usage && usage.minutes > 0 && (
              <>
                <dt>{m.drawer_sandbox_minutes()}</dt>
                <dd className="figures">{m.minutes_used({ count: String(usage.minutes) })}</dd>
              </>
            )}
            {usage && usage.tokensIn + usage.tokensOut > 0 && (
              <>
                <dt>{m.drawer_tokens()}</dt>
                <dd className="figures">
                  {m.drawer_tokens_value({
                    input: figure(usage.tokensIn),
                    output: figure(usage.tokensOut),
                  })}
                </dd>
              </>
            )}
            {task.commit && (
              <>
                <dt>{m.drawer_commit()}</dt>
                <dd className="figures">{task.commit.slice(0, 7)}</dd>
              </>
            )}
          </dl>
          {task.plan && !['accepted', 'running', 'verifying'].includes(task.state) && (
            <PlanTask
              projectId={projectId}
              number={number}
              plan={task.plan}
              waiting={task.waiting ?? null}
              onSaved={data.reload}
            />
          )}
        </TabsPanel>
        <TabsPanel value="changes">
          {shown === 'changes' && <Changes changes={changes} />}
        </TabsPanel>
        <TabsPanel value="checks">
          {shown === 'checks' &&
            (task.checks ? (
              <>
                <TaskChecksView checks={task.checks} />
                {task.checks.shots > 0 && <Shots projectId={projectId} number={number} />}
              </>
            ) : (
              <p className="mute small">{m.drawer_no_checks()}</p>
            ))}
        </TabsPanel>
        <TabsPanel value="log">
          {task.agentLogUrl ? (
            <a
              className="btn btn-secondary"
              href={task.agentLogUrl}
              target="_blank"
              rel="noreferrer"
            >
              {m.drawer_open_log()} <Icon name="external" />
            </a>
          ) : (
            <p className="mute small">{m.drawer_no_log()}</p>
          )}
        </TabsPanel>
        <TabsPanel value="history">{shown === 'history' && <History events={events} />}</TabsPanel>
      </Tabs>

      {(task.state === 'to_decide' || task.state === 'handed_back') && (
        <div className="drawer-foot">
          {task.state === 'to_decide' ? (
            <DecideTask projectId={projectId} number={number} onDone={data.reload} />
          ) : (
            <Button
              variant="primary"
              onClick={() => void act('retry', undefined, m.drawer_retried())}
              disabled={busy}
            >
              {m.task_retry()}
            </Button>
          )}
        </div>
      )}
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
            {project?.name ?? m.drawer_task()}
            {/* A tracker's task (080) is named by its source, inside the drawer. */}
            {target && target.number < 1_000_000 ? ` · #${target.number}` : ''}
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
