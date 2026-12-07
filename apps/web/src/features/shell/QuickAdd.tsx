import { useState, type FormEvent } from 'react';
import { api, type ProjectView } from '@/lib/api';
import { label } from '@/lib/labels';
import * as m from '@/paraglide/messages.js';
import { Button } from '@/ui/kit';
import { Dialog, DialogBackdrop, DialogContent, DialogTitle } from '@/ui/parts';
import { useToast } from './toast';

/** « C » anywhere (065): a project, a title, and the task goes to the code host for the routine. */
export function QuickAdd({
  open,
  onOpenChange,
  projects,
  preferred,
}: Readonly<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projects: ProjectView[];
  preferred?: string | undefined;
}>) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const projectId = String(form.get('project') ?? '');
    const title = String(form.get('title') ?? '').trim();
    setBusy(true);
    setError(null);
    const r = await api<{ number: number }>(`/v1/projects/${projectId}/tasks`, {
      method: 'POST',
      body: { title },
    });
    setBusy(false);
    if (!r.ok) return setError(label('error', r.error.code));
    onOpenChange(false);
    const project = projects.find((p) => p.id === projectId)?.name ?? '';
    toast(m.quick_added(), {
      description: m.quick_added_body({ project, number: String(r.data.number) }),
      action: {
        label: m.quick_open(),
        onAction: () => window.location.assign(`?tache=${projectId}-${r.data.number}`),
      },
    });
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogBackdrop />
      <DialogContent className="ui-dialog">
        <div className="ui-dialog-head">
          <DialogTitle>{m.task_add()}</DialogTitle>
        </div>
        {projects.length === 0 ? (
          <p className="ui-dialog-body mute">{m.quick_no_project()}</p>
        ) : (
          <form className="ui-dialog-body quick" onSubmit={submit}>
            <label className="field">
              <span>{m.task_title_label()}</span>
              <input
                name="title"
                required
                minLength={3}
                maxLength={200}
                autoFocus
                placeholder={m.task_title_placeholder()}
              />
            </label>
            <label className="field">
              <span>{m.quick_project()}</span>
              <select name="project" defaultValue={preferred ?? projects[0]?.id}>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            {error && <p className="error small">{error}</p>}
            <div className="row">
              <Button variant="primary" type="submit" disabled={busy}>
                {m.task_add_go()}
              </Button>
              <span className="mute small">{m.quick_hint()}</span>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
