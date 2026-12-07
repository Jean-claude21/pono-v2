import { useEffect, useState } from 'react';
import { useToast } from '@/features/shell/toast';
import { api } from '@/lib/api';
import { label } from '@/lib/labels';
import * as m from '@/paraglide/messages.js';
import { Button, StateDot, StateText } from '@/ui/kit';
import type { TaskChecks } from './Tasks';

type Verdict = 'accept' | 'return' | 'later';

/**
 * The three answers to a finished task (068): accept, send back with a required note, or keep for
 * later. Shared by À décider and the task drawer so both say the same thing.
 */
export function DecideTask({
  projectId,
  number,
  onDone,
  keys = false,
}: Readonly<{ projectId: string; number: number; onDone: () => void; keys?: boolean }>) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [returning, setReturning] = useState(false);
  const [note, setNote] = useState('');
  const send = async (verdict: Verdict) => {
    setBusy(true);
    const r = await api(`/v1/projects/${projectId}/tasks/${number}/decide`, {
      method: 'POST',
      body: verdict === 'return' ? { verdict, note: note.trim() } : { verdict },
    });
    setBusy(false);
    if (!r.ok) return toast(label('error', r.error.code));
    toast(
      verdict === 'accept'
        ? m.decide_accepted()
        : verdict === 'return'
          ? m.decide_returned()
          : m.decide_put_later(),
    );
    setReturning(false);
    setNote('');
    onDone();
  };
  // À décider (070): A accepts, R opens the note to send back, L keeps it for later.
  useEffect(() => {
    if (!keys || returning) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.ctrlKey || e.metaKey || e.altKey || busy) return;
      if (el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)))
        return;
      const key = e.key.toLowerCase();
      if (key === 'a') {
        e.preventDefault();
        void send('accept');
      } else if (key === 'r') {
        e.preventDefault();
        setReturning(true);
      } else if (key === 'l') {
        e.preventDefault();
        void send('later');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  if (returning)
    return (
      <form
        className="decide-return"
        onSubmit={(e) => {
          e.preventDefault();
          if (note.trim()) void send('return');
        }}
      >
        <label className="field">
          <span>{m.decide_return_note()}</span>
          <textarea
            rows={3}
            required
            value={note}
            autoFocus
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
        <div className="row">
          <Button variant="primary" type="submit" disabled={busy || !note.trim()}>
            {m.decide_return_send()}
          </Button>
          <Button variant="ghost" onClick={() => setReturning(false)}>
            {m.form_cancel()}
          </Button>
        </div>
      </form>
    );
  return (
    <div className="row">
      <Button variant="primary" onClick={() => void send('accept')} disabled={busy}>
        {m.decide_accept()}
        {keys && <kbd>A</kbd>}
      </Button>
      <Button variant="secondary" onClick={() => setReturning(true)} disabled={busy}>
        {m.decide_return()}
        {keys && <kbd>R</kbd>}
      </Button>
      <Button variant="ghost" onClick={() => void send('later')} disabled={busy}>
        {m.decide_later()}
        {keys && <kbd>L</kbd>}
      </Button>
    </div>
  );
}

/** What the agent said about its attempt, and the criteria it worked against. */
export function TaskReport({
  report,
  criteria,
  returnNote,
}: Readonly<{
  report: { done?: string; doubts?: string; notDone?: string };
  criteria: { text: string; done: boolean }[];
  returnNote: string | null;
}>) {
  const lines: [string, string | undefined][] = [
    [m.task_report_done(), report.done],
    [m.task_report_doubts(), report.doubts],
    [m.task_report_not_done(), report.notDone],
  ];
  return (
    <>
      {lines.some(([, v]) => v) && (
        <dl className="drawer-facts report">
          {lines
            .filter(([, v]) => v)
            .map(([k, v]) => (
              <div key={k} className="contents">
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
        </dl>
      )}
      {criteria.length > 0 && (
        <section className="drawer-note">
          <h3>{m.task_criteria()}</h3>
          <ul className="criteria">
            {criteria.map((c) => (
              <li key={c.text} data-done={c.done || undefined}>
                {c.text}
              </li>
            ))}
          </ul>
        </section>
      )}
      {returnNote && (
        <section className="drawer-note">
          <h3>{m.task_return_note()}</h3>
          <p>{returnNote}</p>
        </section>
      )}
    </>
  );
}

const STEP: Record<string, () => string> = {
  install: m.task_step_install,
  typecheck: m.task_step_typecheck,
  lint: m.task_step_lint,
  build: m.task_step_build,
  test: m.task_step_test,
  audit: m.task_step_audit,
  secrets: m.task_step_secrets,
  design: m.task_step_design,
  criteria: m.task_step_criteria,
  verify: m.task_step_verify,
  malware: m.task_step_malware,
  runner: m.task_step_runner,
  project: m.task_step_project,
};
const STATUS = {
  passed: { tone: 'healthy', say: m.task_check_passed },
  failed: { tone: 'failing', say: m.task_check_failed },
  warning: { tone: 'warning', say: m.task_check_warning },
  skipped: { tone: 'idle', say: m.task_check_skipped },
} as const;

/** Pono's checks on the last attempt (069): one line per step, what failed in full. */
export function TaskChecksView({ checks }: Readonly<{ checks: TaskChecks }>) {
  return (
    <section className="drawer-note checks">
      <h3>
        {m.task_checks()} ·{' '}
        <StateText tone={checks.verdict === 'green' ? 'healthy' : 'failing'}>
          {checks.verdict === 'green' ? m.task_checks_green() : m.task_checks_red()}
        </StateText>
      </h3>
      <ul>
        {checks.steps.map((s) => (
          <li key={s.step}>
            <StateDot tone={STATUS[s.status].tone} />
            <span className="check-step">{STEP[s.step]?.() ?? s.step}</span>
            <span className="mute small">{STATUS[s.status].say()}</span>
            {(s.status === 'failed' || s.status === 'warning') && (
              <span className="check-why small">{s.summary}</span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
