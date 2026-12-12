import { createFileRoute } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { Shell } from '@/features/shell/Shell';
import { PageHead, Loading } from '@/features/shell/ui';
import { useToast } from '@/features/shell/toast';
import { ReleaseCompare } from '@/features/home/ReleaseCompare';
import { QuotaBar, QuotaChoices, quotaFacts } from '@/features/home/Quota';
import { SitePicture } from '@/features/home/SitePicture';
import { ToolMark } from '@/features/shell/ToolMark';
import { DecideTask } from '@/features/tasks/DecideTask';
import { api, useApi } from '@/lib/api';
import { label } from '@/lib/labels';
import { say, toolOf, TONE, type TodoItem } from '@/lib/todo';
import * as m from '@/paraglide/messages.js';
import { Button, ProjectMark, StateDot, StateText } from '@/ui/kit';
import { projectHue } from '@/ui/hue';

export const Route = createFileRoute('/decide')({
  component: () => (
    <Shell section="decide">
      <Decide />
    </Shell>
  ),
});

const KIND: Record<TodoItem['kind'], () => string> = {
  release_waiting: m.decide_kind_release_waiting,
  release_not_live: m.decide_kind_release_not_live,
  rollback_requested: m.decide_kind_rollback_requested,
  production_rolled_back: m.decide_kind_production_rolled_back,
  agent_stale: m.decide_kind_agent_stale,
  key_missing: m.decide_kind_key_missing,
  task_handed_back: m.decide_kind_task_handed_back,
  task_to_decide: m.decide_kind_task_to_decide,
  launch_paused: m.decide_kind_launch_paused,
  minutes_warning: m.decide_kind_minutes_warning,
  minutes_reached: m.decide_kind_minutes_reached,
  task_due_soon: m.decide_kind_task_due_soon,
  outside_proposal: m.decide_kind_outside_proposal,
  loop_proposal: m.decide_kind_loop_proposal,
  business_proposal: m.decide_kind_business_proposal,
  note_proposal: m.decide_kind_note_proposal,
  quota_warning: m.decide_kind_quota_warning,
};
const WHY: Record<TodoItem['kind'], () => string> = {
  release_waiting: m.decide_why_release_waiting,
  release_not_live: m.decide_why_release_not_live,
  rollback_requested: m.decide_why_rollback_requested,
  production_rolled_back: m.decide_why_production_rolled_back,
  agent_stale: m.decide_why_agent_stale,
  key_missing: m.decide_why_key_missing,
  task_handed_back: m.decide_why_task_handed_back,
  task_to_decide: m.decide_why_task_to_decide,
  launch_paused: m.decide_why_launch_paused,
  minutes_warning: m.decide_why_minutes_warning,
  minutes_reached: m.decide_why_minutes_reached,
  task_due_soon: m.decide_why_task_due_soon,
  outside_proposal: m.decide_why_outside_proposal,
  loop_proposal: m.decide_why_loop_proposal,
  business_proposal: m.decide_why_business_proposal,
  note_proposal: m.decide_why_note_proposal,
  quota_warning: m.decide_why_quota_warning,
};

/** 098: a free tier already past says so. */
function kindOf(item: TodoItem): string {
  return item.kind === 'quota_warning' && Number(item.detail.ratio ?? 0) >= 1
    ? m.decide_kind_quota_over()
    : KIND[item.kind]();
}

function typing(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));
}

function Detail({ item, onChanged }: Readonly<{ item: TodoItem; onChanged: () => void }>) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const { what, action } = say(item);
  const d = item.detail;
  const retry = async () => {
    setBusy(true);
    const r = await api(`/v1/projects/${item.projectId}/tasks/${d.number}/retry`, {
      method: 'POST',
    });
    setBusy(false);
    if (!r.ok) return toast(label('error', r.error.code));
    toast(m.drawer_retried());
    onChanged();
  };
  const resume = async () => {
    setBusy(true);
    const r = await api(`/v1/projects/${item.projectId}/launch/resume`, { method: 'POST' });
    setBusy(false);
    if (!r.ok) return toast(label('error', r.error.code));
    toast(m.decide_launch_resumed());
    onChanged();
  };
  // 078: a call to one of the person's own tools, proposed by the agent or a chat.
  const answer = async (verdict: 'approve' | 'decline') => {
    setBusy(true);
    const r = await api<{ status: string }>(`/v1/outside/proposals/${d.proposal}/${verdict}`, {
      method: 'POST',
    });
    setBusy(false);
    if (!r.ok) return toast(label('error', r.error.code));
    toast(
      verdict === 'decline'
        ? m.decide_outside_declined()
        : r.data.status === 'done'
          ? m.decide_outside_done()
          : m.decide_outside_failed(),
    );
    onChanged();
  };
  // 081: a loop proposes a task from a signal; the person makes it, or lets it go this time.
  // 083: the « after » loop proposes going back to the previous version instead.
  const loop = async (gesture: 'task' | 'rollback' | 'dismiss' | 'always' | 'act') => {
    setBusy(true);
    const r = await api(`/v1/loops/signals/${d.signal}/${gesture}`, { method: 'POST' });
    setBusy(false);
    if (!r.ok) return toast(label('error', r.error.code));
    toast(
      gesture === 'always'
        ? m.decide_always_done()
        : gesture === 'task'
          ? m.decide_loop_made()
          : gesture === 'rollback'
            ? m.decide_loop_rolled_back()
            : m.decide_loop_dismissed(),
    );
    onChanged();
  };
  // 084: a proposal of the week becomes a task; a note joins the project's instructions.
  const business = async (gesture: 'task' | 'dismiss' | 'always') => {
    setBusy(true);
    const r = await api(`/v1/business/proposals/${d.proposal}/${gesture}`, { method: 'POST' });
    setBusy(false);
    if (!r.ok) return toast(label('error', r.error.code));
    toast(
      gesture === 'always'
        ? m.decide_always_done()
        : gesture === 'task'
          ? m.decide_loop_made()
          : m.business_let_go_done(),
    );
    onChanged();
  };
  const note = async (gesture: 'accept' | 'dismiss') => {
    setBusy(true);
    const r = await api(`/v1/notes/${d.note}/${gesture}`, { method: 'POST' });
    setBusy(false);
    if (!r.ok) return toast(label('error', r.error.code));
    toast(gesture === 'accept' ? m.decide_note_added() : m.business_let_go_done());
    onChanged();
  };
  return (
    <article className="decide-detail" aria-live="polite">
      <StateText tone={TONE[item.kind]}>{kindOf(item)}</StateText>
      <h2>{what}</h2>
      {item.projectName && item.projectId && (
        <a className="decide-project" href={`/projects/${item.projectId}`}>
          <ProjectMark name={item.projectName} hue={projectHue(item.projectId)} />
          {item.projectName}
        </a>
      )}
      <p className="soft">
        {item.kind === 'loop_proposal' && d.action === 'rollback'
          ? m.decide_why_loop_rollback()
          : item.kind === 'loop_proposal' && d.action === 'call'
            ? m.decide_why_loop_call()
            : WHY[item.kind]()}
      </p>
      {item.kind === 'quota_warning' && (
        <section className="drawer-note">
          <QuotaBar item={item} />
          <p className="small">{quotaFacts(item)}</p>
        </section>
      )}
      {item.kind === 'outside_proposal' && (
        <section className="drawer-note">
          <h3>{m.decide_outside_arguments()}</h3>
          <pre className="outside-args">{String(d.arguments ?? '{}')}</pre>
          {d.task !== null && d.task !== undefined && (
            <p className="small soft">{m.decide_outside_task({ number: String(d.task) })}</p>
          )}
        </section>
      )}
      {(item.kind === 'task_handed_back' || item.kind === 'task_to_decide') && d.note && (
        <section className="drawer-note">
          <h3>{m.drawer_note()}</h3>
          <p>{String(d.note)}</p>
        </section>
      )}
      {item.kind === 'task_to_decide' && d.doubts && (
        <section className="drawer-note">
          <h3>{m.task_report_doubts()}</h3>
          <p>{String(d.doubts)}</p>
        </section>
      )}
      {item.kind === 'release_waiting' && item.projectId ? (
        // 094: the release as two pictures, what moved outlined, a refusal with a remark.
        <ReleaseCompare
          key={item.id}
          projectId={item.projectId}
          projectName={item.projectName ?? ''}
          number={Number(d.number ?? 0)}
          before={typeof d.before === 'string' ? d.before : null}
          after={typeof d.after === 'string' ? d.after : null}
          onDone={onChanged}
          headless
        />
      ) : item.kind === 'task_to_decide' && item.projectId ? (
        <>
          <DecideTask
            projectId={item.projectId}
            number={Number(d.number)}
            onDone={onChanged}
            keys
          />
          <a className="link small" href={`?tache=${item.projectId}-${d.number}`}>
            {m.decide_open_task()}
          </a>
        </>
      ) : (
        <div className="row">
          {item.kind === 'task_handed_back' ? (
            <>
              <Button variant="primary" onClick={retry} disabled={busy}>
                {m.task_retry()}
              </Button>
              <a className="btn btn-secondary" href={`?tache=${item.projectId}-${d.number}`}>
                {m.decide_open_task()}
              </a>
            </>
          ) : item.kind === 'outside_proposal' ? (
            <>
              <Button variant="primary" onClick={() => void answer('approve')} disabled={busy}>
                {action}
              </Button>
              <Button onClick={() => void answer('decline')} disabled={busy}>
                {m.decide_outside_decline()}
              </Button>
            </>
          ) : item.kind === 'loop_proposal' ? (
            <>
              <Button
                variant="primary"
                onClick={() =>
                  void loop(
                    d.action === 'rollback' ? 'rollback' : d.action === 'call' ? 'act' : 'task',
                  )
                }
                disabled={busy}
              >
                {action}
              </Button>
              {d.action === 'task' && (
                <Button
                  onClick={() => void loop('always')}
                  disabled={busy}
                  title={m.decide_always_hint()}
                >
                  {m.decide_always()}
                </Button>
              )}
              <Button onClick={() => void loop('dismiss')} disabled={busy}>
                {m.decide_loop_dismiss()}
              </Button>
            </>
          ) : item.kind === 'business_proposal' ? (
            <>
              <Button variant="primary" onClick={() => void business('task')} disabled={busy}>
                {action}
              </Button>
              <Button
                onClick={() => void business('always')}
                disabled={busy}
                title={m.decide_always_hint()}
              >
                {m.decide_always()}
              </Button>
              <Button onClick={() => void business('dismiss')} disabled={busy}>
                {m.business_let_go()}
              </Button>
            </>
          ) : item.kind === 'note_proposal' ? (
            <>
              <Button variant="primary" onClick={() => void note('accept')} disabled={busy}>
                {action}
              </Button>
              <Button onClick={() => void note('dismiss')} disabled={busy}>
                {m.business_let_go()}
              </Button>
            </>
          ) : item.kind === 'quota_warning' ? (
            <QuotaChoices item={item} />
          ) : item.kind === 'launch_paused' ? (
            <>
              <Button variant="primary" onClick={resume} disabled={busy}>
                {action}
              </Button>
              <a className="btn btn-secondary" href={`/projects/${item.projectId}#journal`}>
                {m.decide_open_journal()}
              </a>
            </>
          ) : (
            <a className="btn btn-primary" href={item.href}>
              {action}
            </a>
          )}
        </div>
      )}
    </article>
  );
}

/** What leads a row (094): the draft's picture for a release, a tool's mark, else its state. */
function Thumb({ item }: Readonly<{ item: TodoItem }>) {
  if (item.kind === 'release_waiting' && item.projectId)
    return (
      <span className="decide-thumb">
        <SitePicture
          projectId={item.projectId}
          name={item.projectName ?? ''}
          deployment={typeof item.detail.after === 'string' ? item.detail.after : null}
          available={typeof item.detail.after === 'string'}
          alt=""
        />
      </span>
    );
  const tool = toolOf(item);
  return (
    <span className="decide-mark">
      {tool ? <ToolMark name={tool} size={16} /> : <StateDot tone={TONE[item.kind]} />}
    </span>
  );
}

/**
 * À décider (066): the list on the left, the detail on the right. A blue dot marks what this person
 * has not opened yet; J and K move, Enter does the gesture.
 */
function Decide() {
  const data = useApi<{ decisions: TodoItem[] }>('/v1/decisions');
  const [current, setCurrent] = useState<string | null>(() =>
    typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('d'),
  );
  const [seen, setSeen] = useState<Set<string>>(new Set());
  const list = data.result?.ok ? data.result.data.decisions : [];
  const selected = list.find((d) => d.id === current) ?? list[0];

  useEffect(() => {
    if (!selected || selected.seen || seen.has(selected.id)) return;
    setSeen((s) => new Set(s).add(selected.id));
    void api('/v1/decisions/seen', { method: 'POST', body: { ids: [selected.id] } });
  }, [selected, seen]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (typing(e.target) || e.ctrlKey || e.metaKey || e.altKey || list.length === 0) return;
      const at = Math.max(
        0,
        list.findIndex((d) => d.id === selected?.id),
      );
      if (e.key === 'j' || e.key === 'ArrowDown') {
        e.preventDefault();
        setCurrent(list[Math.min(list.length - 1, at + 1)]!.id);
      } else if (e.key === 'k' || e.key === 'ArrowUp') {
        e.preventDefault();
        setCurrent(list[Math.max(0, at - 1)]!.id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [list, selected]);

  return (
    <>
      <PageHead title={m.nav_decide()} intro={m.decide_intro()} />
      {!data.result && <Loading shape="rows" />}
      {data.result && !data.result.ok && (
        <p className="error">{label('error', data.result.error.code)}</p>
      )}
      {data.result?.ok && list.length === 0 && (
        <div className="ui-verdict" data-state="healthy" role="status">
          <b>{m.todo_none()}</b>
        </div>
      )}
      {list.length > 0 && selected && (
        <div className="decide">
          <ol className="decide-list" aria-label={m.nav_decide()}>
            {list.map((d) => {
              const unseen = !d.seen && !seen.has(d.id);
              return (
                <li key={d.id}>
                  <button
                    type="button"
                    aria-current={d.id === selected.id ? 'true' : undefined}
                    onClick={() => setCurrent(d.id)}
                  >
                    <span className="decide-dot">
                      {unseen && <span className="ui-unseen" title={m.decide_unseen()} />}
                    </span>
                    <Thumb item={d} />
                    <span className="decide-line">
                      <span className="decide-what">{say(d).what}</span>
                      <span className="decide-kind">{KIND[d.kind]()}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
          <Detail
            item={selected}
            onChanged={() => {
              // The next decision comes up by itself, so three can be made in a row.
              const at = list.findIndex((d) => d.id === selected.id);
              setCurrent(list[at + 1]?.id ?? list[at - 1]?.id ?? null);
              data.reload();
            }}
          />
        </div>
      )}
      {list.length > 0 && <p className="mute small decide-keys">{m.decide_keys()}</p>}
    </>
  );
}
