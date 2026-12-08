import { useState } from 'react';
import { api } from '@/lib/api';
import { label } from '@/lib/labels';
import * as m from '@/paraglide/messages.js';
import { Button } from '@/ui/kit';
import { Dialog, DialogBackdrop, DialogContent, DialogTitle } from '@/ui/parts';

/**
 * Takes a project out of Pono (091), after a confirmation: its
 * sandboxes are released; the repository and the site stay where they are.
 */
export function RemoveProject({
  projectId,
  name,
  open,
  onOpenChange,
}: Readonly<{
  projectId: string;
  name: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}>) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const remove = async () => {
    setBusy(true);
    setError(null);
    const r = await api(`/v1/projects/${projectId}/remove`, { method: 'POST' });
    setBusy(false);
    if (!r.ok) {
      setError(label('error', r.error.code));
      return;
    }
    window.location.assign('/');
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogBackdrop />
      <DialogContent className="ui-dialog">
        <div className="ui-dialog-head">
          <DialogTitle>{m.project_remove_title({ name })}</DialogTitle>
        </div>
        <div className="ui-dialog-body">
          <p>{m.project_remove_body()}</p>
          {error && <p className="error small">{error}</p>}
          <div className="row">
            <Button variant="danger" onClick={remove} disabled={busy}>
              {m.project_remove_go()}
            </Button>
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              {m.form_cancel()}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
