import { useState } from 'react';
import { useToast } from '@/features/shell/toast';
import { api } from '@/lib/api';
import { label } from '@/lib/labels';
import * as m from '@/paraglide/messages.js';
import { Button } from '@/ui/kit';

type Verdict = 'accept' | 'return' | 'later';

/**
 * The three answers to a finished task (068): accept, send back with a required note, or keep for
 * later. Shared by À décider and the task drawer so both say the same thing.
 */
export function DecideTask({
  projectId,
  number,
  onDone,
}: Readonly<{ projectId: string; number: number; onDone: () => void }>) {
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
      </Button>
      <Button variant="secondary" onClick={() => setReturning(true)} disabled={busy}>
        {m.decide_return()}
      </Button>
      <Button variant="ghost" onClick={() => void send('later')} disabled={busy}>
        {m.decide_later()}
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
