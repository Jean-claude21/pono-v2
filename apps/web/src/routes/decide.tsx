import { createFileRoute } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { Shell } from '@/features/shell/Shell';
import { Icon, PageHead, Loading } from '@/features/shell/ui';
import { useToast } from '@/features/shell/toast';
import { ReleaseCompare } from '@/features/home/ReleaseCompare';
import { QuotaBar, QuotaChoices, quotaFacts } from '@/features/home/Quota';
import { SitePicture } from '@/features/home/SitePicture';
import { ToolMark } from '@/features/shell/ToolMark';
import { DecideTask } from '@/features/tasks/DecideTask';
import { api, useApi } from '@/lib/api';
import { label } from '@/lib/labels';
import type { Gesture, TodoItem } from '@/lib/todo';
import { say } from '@/features/loops/words';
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

function typing(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));
}

/** One gesture (127): a page to open, or a POST the decision names, then its own words. */
function GestureButton({
  gesture,
  busy,
  run,
}: Readonly<{ gesture: Gesture; busy: boolean; run: (g: Gesture) => void }>) {
  const cls = gesture.primary ? 'btn btn-primary' : 'btn btn-secondary';
  if (gesture.href)
    return (
      <a
        className={cls}
        href={gesture.href}
        {...(gesture.external ? { target: '_blank', rel: 'noreferrer' } : {})}
      >
        {say(gesture.label)}
      </a>
    );
  return (
    <Button
      variant={gesture.primary ? 'primary' : 'secondary'}
      onClick={() => run(gesture)}
      disabled={busy}
      {...(gesture.hint ? { title: say(gesture.hint) } : {})}
    >
      {say(gesture.label)}
    </Button>
  );
}

/**
 * A decision, whatever its kind (127, D-132): its kind, its line, the project, why it waits, the
 * facts, a richer picture when it has one, and its gestures. Every word comes from the decision.
 */
function Detail({ item, onChanged }: Readonly<{ item: TodoItem; onChanged: () => void }>) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const d = item.decision;
  const run = async (g: Gesture) => {
    if (!g.post) return;
    setBusy(true);
    const r = await api<{ status?: string }>(g.post, {
      method: 'POST',
      ...(g.body ? { body: g.body } : {}),
    });
    setBusy(false);
    if (!r.ok) return toast(label('error', r.error.code));
    const failed = g.failed && r.data && r.data.status === 'failed';
    const words = failed ? g.failed : g.done;
    if (words) toast(say(words));
    onChanged();
  };
  return (
    <article className="decide-detail" aria-live="polite">
      <StateText tone={d.tone}>{say(d.kind)}</StateText>
      <h2>{say(d.title)}</h2>
      {item.projectName && item.projectId && (
        <a className="decide-project" href={`/projects/${item.projectId}`}>
          <ProjectMark name={item.projectName} hue={projectHue(item.projectId)} />
          {item.projectName}
        </a>
      )}
      <p className="soft">{say(d.why)}</p>
      {d.view === 'quota' && (
        <section className="drawer-note">
          <QuotaBar item={item} />
          <p className="small">{quotaFacts(item)}</p>
        </section>
      )}
      {d.notes.map((n) => (
        <section key={n.label.en} className="drawer-note">
          <h3>{say(n.label)}</h3>
          {n.mono ? <pre className="outside-args">{n.text}</pre> : <p>{n.text}</p>}
        </section>
      ))}
      {d.view === 'release' && item.projectId ? (
        // 094: the release as two pictures, what moved outlined, a refusal with a remark.
        <ReleaseCompare
          key={item.id}
          projectId={item.projectId}
          projectName={item.projectName ?? ''}
          number={Number(item.detail.number ?? 0)}
          before={typeof item.detail.before === 'string' ? item.detail.before : null}
          after={typeof item.detail.after === 'string' ? item.detail.after : null}
          onDone={onChanged}
          headless
        />
      ) : d.view === 'task' && item.projectId ? (
        // 068: accept, send back with a word, or later, with the A, R and L keys.
        <>
          <DecideTask
            projectId={item.projectId}
            number={Number(item.detail.number)}
            onDone={onChanged}
            keys
          />
          {d.gestures
            .filter((g) => g.href)
            .map((g) => (
              <a key={g.id} className="link small" href={g.href}>
                {say(g.label)}
              </a>
            ))}
        </>
      ) : d.view === 'quota' ? (
        <QuotaChoices item={item} />
      ) : (
        <div className="row">
          {d.gestures.map((g) => (
            <GestureButton key={g.id} gesture={g} busy={busy} run={(x) => void run(x)} />
          ))}
        </div>
      )}
    </article>
  );
}

/** What leads a row (094): the draft's picture for a release, a tool's mark, else its state. */
function Thumb({ item }: Readonly<{ item: TodoItem }>) {
  if (item.decision.view === 'release' && item.projectId)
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
  const tool = item.decision.tool;
  return (
    <span className="decide-mark">
      {tool ? <ToolMark name={tool} size={16} /> : <StateDot tone={item.decision.tone} />}
    </span>
  );
}

/**
 * À décider (066): the list on the left, the detail on the right. A blue dot marks what this person
 * has not opened yet; J and K move, Enter does the gesture.
 */
const WEEK = 7 * 24 * 3_600_000;
/** Opened more than a week ago and still waiting (139, N12). */
const isOlder = (seenAt: string | null | undefined) =>
  !!seenAt && Date.now() - new Date(seenAt).getTime() > WEEK;

function Decide() {
  const data = useApi<{ decisions: TodoItem[] }>('/v1/decisions');
  const [current, setCurrent] = useState<string | null>(() =>
    typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('d'),
  );
  const [seen, setSeen] = useState<Set<string>>(new Set());
  // 139: what was opened more than a week ago and still waits goes under « Plus ancien ».
  const all = data.result?.ok ? data.result.data.decisions : [];
  const older = all.filter((d) => isOlder(d.seenAt));
  const list = [...all.filter((d) => !isOlder(d.seenAt)), ...older];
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

  const row = (d: TodoItem) => {
    const unseen = !d.seen && !seen.has(d.id);
    return (
      <li key={d.id}>
        <button
          type="button"
          aria-current={d.id === selected?.id ? 'true' : undefined}
          onClick={() => setCurrent(d.id)}
        >
          <span className="decide-dot">
            {unseen && <span className="ui-unseen" title={m.decide_unseen()} />}
          </span>
          <Thumb item={d} />
          <span className="decide-line">
            <span className="decide-what">{say(d.decision.title)}</span>
            <span className="decide-kind">{say(d.decision.kind)}</span>
          </span>
        </button>
      </li>
    );
  };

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
          <div className="decide-lists">
            <ol className="decide-list" aria-label={m.nav_decide()}>
              {list.slice(0, list.length - older.length).map(row)}
            </ol>
            {older.length > 0 && (
              <details className="fold small-fold" open={older.some((d) => d.id === selected.id)}>
                <summary>
                  <Icon name="chevron" />
                  <span>{m.decide_older({ count: String(older.length) })}</span>
                </summary>
                <ol
                  className="decide-list"
                  aria-label={m.decide_older({ count: String(older.length) })}
                >
                  {older.map(row)}
                </ol>
              </details>
            )}
          </div>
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
