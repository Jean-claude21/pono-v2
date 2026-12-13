import { createFileRoute } from '@tanstack/react-router';
import { useState } from 'react';
import { PlanByUse, PlanPhases, type PlanProposal } from '@/features/plans/PlanByUse';
import { Shell } from '@/features/shell/Shell';
import { PageHead, Loading } from '@/features/shell/ui';
import { useToast } from '@/features/shell/toast';
import { api, useApi } from '@/lib/api';
import { label } from '@/lib/labels';
import * as m from '@/paraglide/messages.js';
import { Button } from '@/ui/kit';

export const Route = createFileRoute('/plans/$id')({
  component: () => (
    <Shell section="decide">
      <PlanPage />
    </Shell>
  ),
});

type Validated = PlanProposal & { pullRequestUrl: string };

/**
 * A plan proposed from the brief (130): read by use, the tasks to keep ticked, validated or let go.
 * Validated, Pono writes the plan in a pull request and gives the tasks to the routine, in order.
 */
function PlanPage() {
  const { id } = Route.useParams();
  const toast = useToast();
  const data = useApi<PlanProposal>(`/v1/plans/${id}`);
  const [unkept, setUnkept] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Validated | null>(null);

  if (!data.result) return <Loading />;
  if (!data.result.ok) return <p className="error">{label('error', data.result.error.code)}</p>;
  const plan = done ?? data.result.data;
  const ids = plan.uses.flatMap((u) => u.tasks.map((t) => t.id));
  const kept = new Set(ids.filter((x) => !unkept.has(x)));
  const draft = plan.status === 'draft';

  const validate = async () => {
    setBusy(true);
    const r = await api<Validated>(`/v1/plans/${plan.id}/validate`, {
      method: 'POST',
      body: { keep: [...kept] },
    });
    setBusy(false);
    if (!r.ok) return toast(label('error', r.error.code));
    toast(m.planprop_validated_toast());
    setDone(r.data);
  };
  const drop = async () => {
    setBusy(true);
    const r = await api(`/v1/plans/${plan.id}/drop`, { method: 'POST' });
    setBusy(false);
    if (!r.ok) return toast(label('error', r.error.code));
    toast(m.brief_dropped());
    data.reload();
  };

  return (
    <div className="brief">
      <PageHead
        title={plan.status === 'validated' ? m.planprop_page_title_done() : m.planprop_page_title()}
        intro={
          draft
            ? m.planprop_page_intro({ project: plan.projectName })
            : m.planprop_page_for({ project: plan.projectName })
        }
      />
      {plan.status === 'validated' && (
        <div className="ui-verdict" data-state="healthy" role="status">
          <div>
            <p className="small">{m.planprop_validated_next()}</p>
            <p className="small">
              {done ? (
                <a className="link" href={done.pullRequestUrl} target="_blank" rel="noreferrer">
                  {m.brief_see_pr({ number: String(done.pullRequest ?? '') })}
                </a>
              ) : plan.pullRequest ? (
                m.brief_see_pr({ number: String(plan.pullRequest) })
              ) : null}
              {' · '}
              <a className="link" href={`/projects/${plan.projectId}#tasks`}>
                {m.planprop_open_tasks()}
              </a>
            </p>
          </div>
        </div>
      )}
      {plan.status === 'dropped' && (
        <div className="ui-verdict" data-state="idle" role="status">
          <b>{m.planprop_dropped_state()}</b>
        </div>
      )}
      {plan.goal && (
        <section className="brief-part">
          <h2>{m.planprop_goal()}</h2>
          <p className="brief-idea">{plan.goal}</p>
        </section>
      )}
      {plan.next && (
        <p className="small phase-next" role="status">
          {m.planprop_next({
            phase: plan.phases.find((p) => p.id === plan.next)?.title ?? plan.next,
          })}
        </p>
      )}
      <section className="brief-part">
        <h2>{m.planprop_phases()}</h2>
        <PlanPhases phases={plan.phases} />
      </section>
      {draft && <p className="small soft plan-hint">{m.planprop_untick_hint()}</p>}
      <PlanByUse
        plan={plan}
        {...(draft
          ? {
              kept,
              onToggle: (task: string, keep: boolean) => {
                const next = new Set(unkept);
                if (keep) next.delete(task);
                else next.add(task);
                setUnkept(next);
              },
            }
          : {})}
      />
      {draft && (
        <div className="row brief-actions">
          <Button
            variant="primary"
            onClick={() => void validate()}
            disabled={busy || kept.size === 0}
          >
            {m.planprop_validate({ count: String(kept.size) })}
          </Button>
          <Button variant="ghost" onClick={() => void drop()} disabled={busy}>
            {m.brief_drop()}
          </Button>
        </div>
      )}
    </div>
  );
}
