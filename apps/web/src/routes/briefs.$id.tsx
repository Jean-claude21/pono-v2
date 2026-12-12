import { createFileRoute } from '@tanstack/react-router';
import { useState } from 'react';
import { BriefLoops } from '@/features/loops/BriefLoops';
import { PlanPhases, type PhaseView } from '@/features/plans/PlanByUse';
import { Shell } from '@/features/shell/Shell';
import { PageHead, Loading } from '@/features/shell/ui';
import { useToast } from '@/features/shell/toast';
import { CopyField } from '@/features/start/Start';
import { api, useApi } from '@/lib/api';
import { label } from '@/lib/labels';
import * as m from '@/paraglide/messages.js';
import { getLocale } from '@/paraglide/runtime.js';
import { Button } from '@/ui/kit';

export const Route = createFileRoute('/briefs/$id')({
  component: () => (
    <Shell section="decide">
      <BriefPage />
    </Shell>
  ),
});

/** A need: a use of the tools catalogue (133), named by Pono or by the person. */
interface NeedDef {
  id: string;
  name: { fr: string; en: string } | null;
  label: string | null;
}
const needName = (id: string, catalog: NeedDef[]) => {
  const d = catalog.find((n) => n.id === id);
  return d?.name ? (getLocale() === 'en' ? d.name.en : d.name.fr) : (d?.label ?? id);
};

type Text = string | null;

interface Brief {
  id: string;
  projectId: string | null;
  projectName: string | null;
  idea: string;
  who: Text;
  uses: string[];
  criteria: string[];
  needs: string[];
  tone: Text;
  avoid: Text;
  status: 'draft' | 'validated' | 'dropped';
  problem: Text;
  never: string[];
  assumptions: string[];
  plan: { goal?: string; phases: PhaseView[] } | null;
  /** 132: what the draft still lacks; the chat asks it or marks an assumption. */
  coverage?: { missing: { field: string; ask: { fr: string; en: string } }[] };
}

type Validated = Brief & { pullRequest: { url: string; number: number } | null };

const lines = (s: string) =>
  s
    .split('\n')
    .map((x) => x.trim())
    .filter(Boolean);

/** A section of the brief: its heading, then what was said, or that nothing was. */
function Part({ title, children }: Readonly<{ title: string; children: React.ReactNode }>) {
  return (
    <section className="brief-part">
      <h2>{title}</h2>
      {children}
    </section>
  );
}

/** The person's corrections: every field, uses and criteria one per line. */
function Correct({
  brief,
  onSaved,
  onCancel,
  catalog,
}: Readonly<{ brief: Brief; onSaved: () => void; onCancel: () => void; catalog: NeedDef[] }>) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState({
    idea: brief.idea,
    who: brief.who ?? '',
    uses: brief.uses.join('\n'),
    criteria: brief.criteria.join('\n'),
    needs: brief.needs,
    tone: brief.tone ?? '',
    avoid: brief.avoid ?? '',
  });
  const save = async () => {
    setBusy(true);
    const r = await api(`/v1/briefs/${brief.id}`, {
      method: 'PATCH',
      body: { ...f, uses: lines(f.uses), criteria: lines(f.criteria) },
    });
    setBusy(false);
    if (!r.ok) return toast(label('error', r.error.code));
    toast(m.brief_saved());
    onSaved();
  };
  const area = (
    key: 'idea' | 'who' | 'uses' | 'criteria' | 'avoid',
    title: string,
    hint?: string,
  ) => (
    <div className="field">
      <label htmlFor={`brief-${key}`}>{title}</label>
      <textarea
        id={`brief-${key}`}
        rows={key === 'uses' || key === 'criteria' ? 5 : 3}
        value={f[key]}
        onChange={(e) => setF({ ...f, [key]: e.target.value })}
      />
      {hint && <small>{hint}</small>}
    </div>
  );
  return (
    <form
      className="brief-correct"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      {area('idea', m.brief_idea())}
      {area('who', m.brief_who())}
      {area('uses', m.brief_uses(), m.brief_one_per_line())}
      {area('criteria', m.brief_criteria(), m.brief_one_per_line())}
      <fieldset className="brief-needs">
        <legend>{m.brief_needs()}</legend>
        {[...new Set([...catalog.map((n) => n.id), ...brief.needs])].map((n) => (
          <label key={n}>
            <input
              type="checkbox"
              checked={f.needs.includes(n)}
              onChange={(e) =>
                setF({
                  ...f,
                  needs: e.target.checked ? [...f.needs, n] : f.needs.filter((x) => x !== n),
                })
              }
            />
            {needName(n, catalog)}
          </label>
        ))}
      </fieldset>
      <div className="field">
        <label htmlFor="brief-tone">{m.brief_tone()}</label>
        <input
          id="brief-tone"
          value={f.tone}
          onChange={(e) => setF({ ...f, tone: e.target.value })}
        />
      </div>
      {area('avoid', m.brief_avoid())}
      <div className="row">
        <Button variant="primary" disabled={busy || lines(f.uses).length === 0}>
          {m.brief_save()}
        </Button>
        <Button onClick={onCancel} disabled={busy}>
          {m.brief_cancel()}
        </Button>
      </div>
    </form>
  );
}

/**
 * A brief to validate (129): what the chat understood, read by the person, the uses to keep ticked,
 * corrected if needed, then validated. Nothing is launched before.
 */
function BriefPage() {
  const { id } = Route.useParams();
  const toast = useToast();
  const data = useApi<Brief>(`/v1/briefs/${id}`);
  const needs = useApi<{ needs: NeedDef[] }>('/v1/needs');
  const catalog = needs.result?.ok ? needs.result.data.needs : [];
  const [editing, setEditing] = useState(false);
  const [dropped, setDropped] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Validated | null>(null);

  if (!data.result) return <Loading />;
  if (!data.result.ok) return <p className="error">{label('error', data.result.error.code)}</p>;
  const b = done ?? data.result.data;
  const kept = b.uses.filter((_, i) => !dropped.has(i));

  const validate = async () => {
    setBusy(true);
    if (kept.length !== b.uses.length) {
      const r = await api(`/v1/briefs/${b.id}`, { method: 'PATCH', body: { uses: kept } });
      if (!r.ok) {
        setBusy(false);
        return toast(label('error', r.error.code));
      }
    }
    const r = await api<Validated>(`/v1/briefs/${b.id}/validate`, { method: 'POST' });
    setBusy(false);
    if (!r.ok) return toast(label('error', r.error.code));
    toast(m.brief_validated_toast());
    setDropped(new Set());
    setDone(r.data);
  };
  const drop = async () => {
    setBusy(true);
    const r = await api(`/v1/briefs/${b.id}/drop`, { method: 'POST' });
    setBusy(false);
    if (!r.ok) return toast(label('error', r.error.code));
    toast(m.brief_dropped());
    data.reload();
  };

  const draft = b.status === 'draft';
  return (
    <div className="brief">
      <PageHead
        title={b.status === 'validated' ? m.brief_title_done() : m.brief_title()}
        intro={
          b.projectName
            ? m.brief_for_project({ project: b.projectName })
            : draft
              ? m.brief_intro()
              : undefined
        }
      />
      {b.status === 'validated' && (
        <div className="ui-verdict" data-state="healthy" role="status">
          <div>
            {done?.pullRequest ? (
              <p className="small">
                {m.brief_done_pr()}{' '}
                <a className="link" href={done.pullRequest.url} target="_blank" rel="noreferrer">
                  {m.brief_see_pr({ number: String(done.pullRequest.number) })}
                </a>
              </p>
            ) : b.projectId ? null : (
              <>
                <p className="small">{m.brief_done_launch()}</p>
                <CopyField value={m.brief_say()} label={m.brief_done_launch()} />
              </>
            )}
          </div>
        </div>
      )}
      {b.status === 'dropped' && (
        <div className="ui-verdict" data-state="idle" role="status">
          <b>{m.brief_dropped_state()}</b>
        </div>
      )}
      {editing ? (
        <Correct
          brief={b}
          catalog={catalog}
          onCancel={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            setDropped(new Set());
            data.reload();
          }}
        />
      ) : (
        <>
          <Part title={m.brief_idea()}>
            <p className="brief-idea">{b.idea}</p>
          </Part>
          {b.problem && (
            <Part title={m.brief_problem()}>
              <p>{b.problem}</p>
            </Part>
          )}
          <Part title={m.brief_who()}>
            <p className={b.who ? undefined : 'soft'}>{b.who ?? m.brief_none()}</p>
          </Part>
          <Part title={m.brief_uses()}>
            {draft && <p className="small soft">{m.brief_uses_hint()}</p>}
            <ol className="brief-uses">
              {b.uses.map((u, i) => (
                <li key={u}>
                  {draft ? (
                    <label>
                      <input
                        type="checkbox"
                        checked={!dropped.has(i)}
                        onChange={(e) => {
                          const next = new Set(dropped);
                          if (e.target.checked) next.delete(i);
                          else next.add(i);
                          setDropped(next);
                        }}
                      />
                      <span>{u}</span>
                    </label>
                  ) : (
                    u
                  )}
                </li>
              ))}
            </ol>
          </Part>
          <Part title={m.brief_criteria()}>
            {b.criteria.length ? (
              <ul className="brief-list">
                {b.criteria.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
            ) : (
              <p className="soft">{m.brief_none()}</p>
            )}
          </Part>
          <Part title={m.brief_needs()}>
            {b.needs.length ? (
              <p>{b.needs.map((n) => needName(n, catalog)).join(' · ')}</p>
            ) : (
              <p className="soft">{m.brief_none()}</p>
            )}
          </Part>
          <Part title={m.brief_tone()}>
            <p className={b.tone ? undefined : 'soft'}>{b.tone ?? m.brief_none()}</p>
          </Part>
          <Part title={m.brief_avoid()}>
            <p className={b.avoid ? undefined : 'soft'}>{b.avoid ?? m.brief_none()}</p>
          </Part>
          {b.never.length > 0 && (
            <Part title={m.brief_never()}>
              <ul className="brief-list">
                {b.never.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            </Part>
          )}
          {b.plan && (
            <Part title={m.planprop_phases()}>
              {b.plan.goal && <p className="small soft">{b.plan.goal}</p>}
              <PlanPhases phases={b.plan.phases} />
            </Part>
          )}
          {b.assumptions.length > 0 && (
            <Part title={m.brief_assumptions()}>
              <ul className="brief-list">
                {b.assumptions.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            </Part>
          )}
          {draft && !!b.coverage?.missing.length && (
            <Part title={m.brief_missing()}>
              <p className="small soft">{m.brief_missing_hint()}</p>
              <ul className="brief-list">
                {b.coverage.missing.map((g) => (
                  <li key={g.field}>{getLocale() === 'en' ? g.ask.en : g.ask.fr}</li>
                ))}
              </ul>
            </Part>
          )}
          {draft && (
            <div className="row brief-actions">
              <Button
                variant="primary"
                onClick={() => void validate()}
                disabled={busy || kept.length === 0}
              >
                {m.brief_validate()}
              </Button>
              <Button onClick={() => setEditing(true)} disabled={busy}>
                {m.brief_correct()}
              </Button>
              <Button variant="ghost" onClick={() => void drop()} disabled={busy}>
                {m.brief_drop()}
              </Button>
            </div>
          )}
          {b.status !== 'dropped' && <BriefLoops key={b.needs.join()} briefId={b.id} />}
        </>
      )}
    </div>
  );
}
