import { useState } from 'react';
import { ToolMark } from '@/features/shell/ToolMark';
import { useToast } from '@/features/shell/toast';
import { api, useApi } from '@/lib/api';
import { label } from '@/lib/labels';
import { nameOf } from '@/lib/providers';
import * as m from '@/paraglide/messages.js';
import { Button } from '@/ui/kit';
import { pathCondition, say, type LoopPathView, type Words } from './words';

type Level = 'observe' | 'propose' | 'act_window' | 'act_alone';

interface BriefLoop {
  id: string;
  name: Words;
  says: Words | null;
  path: LoopPathView;
  source: string;
  providers: string[];
  level: Level;
  threshold: { value: number } | null;
  /** always, or the need (a use of the tools catalogue) that brings it. */
  why: string;
}

const LEVEL: Record<Level, () => string> = {
  observe: m.loops_level_observe,
  propose: m.loops_level_propose,
  act_window: m.loops_level_act_window,
  act_alone: m.loops_level_act_alone,
};
type Name = Words | string;
/** A need's name as Pono answers it: its words in the person's language, or their own label. */
const nameIn = (n: Name | undefined, fallback: string) =>
  n === undefined ? fallback : typeof n === 'string' ? n : say(n);

/** A loop reads when its tool is linked, or when it reads Pono's own records (121). */
const reads = (l: BriefLoop) => l.providers.length > 0 || l.source === 'pono';
const sentence = (l: BriefLoop) =>
  l.says
    ? m.briefloops_when({ says: say(l.says).replace('{n}', String(l.threshold?.value ?? '')) })
    : pathCondition(l.path);

/**
 * 131: the loops this project should run, read from its brief. Turning one on is the loops page's
 * own gesture (account-wide), said next to the button.
 */
export function BriefLoops({ briefId }: Readonly<{ briefId: string }>) {
  const toast = useToast();
  const data = useApi<{ loops: BriefLoop[]; uncovered: string[]; names: Record<string, Name> }>(
    `/v1/briefs/${briefId}/loops`,
  );
  const [busy, setBusy] = useState<string | null>(null);
  if (!data.result?.ok) return null;
  const { loops, uncovered, names } = data.result.data;
  const why = (w: string) => (w === 'always' ? m.briefloops_why_always() : nameIn(names[w], w));

  const propose = async (l: BriefLoop) => {
    setBusy(l.id);
    const r = await api(`/v1/loops/${l.id}`, { method: 'PUT', body: { level: 'propose' } });
    setBusy(null);
    if (!r.ok) return toast(label('error', r.error.code));
    toast(m.loops_saved());
    data.reload();
  };

  return (
    <section className="brief-part brief-loops" id="loops">
      <h2>{m.briefloops_title()}</h2>
      <p className="small soft">{m.briefloops_intro()}</p>
      <ul className="brief-loop-list">
        {loops.map((l) => (
          <li key={l.id} className="brief-loop">
            <div className="brief-loop-main">
              <span className="brief-loop-name">{say(l.name)}</span>
              <span className="small soft">{sentence(l)}</span>
              <span className="small brief-loop-tool">
                {reads(l) ? (
                  <>
                    {l.providers.map((p) => (
                      <ToolMark key={p} name={p} size={14} />
                    ))}
                    {l.providers.length
                      ? m.briefloops_reads({ tools: l.providers.map(nameOf).join(', ') })
                      : m.briefloops_reads_pono()}
                  </>
                ) : (
                  <a className="link" href="/tools">
                    {m.briefloops_link_tool()}
                  </a>
                )}
                <span className="mute"> · {why(l.why)}</span>
              </span>
            </div>
            <div className="brief-loop-level">
              {l.level === 'observe' ? (
                <Button size="sm" onClick={() => void propose(l)} disabled={busy !== null}>
                  {m.briefloops_turn_on()}
                </Button>
              ) : (
                <span className="small soft">
                  {m.briefloops_level({ level: LEVEL[l.level]() })}
                </span>
              )}
            </div>
          </li>
        ))}
      </ul>
      {uncovered.length > 0 && (
        <p className="small soft">
          {m.briefloops_uncovered({ needs: uncovered.map((n) => nameIn(names[n], n)).join(', ') })}
        </p>
      )}
      <p className="small soft">
        {m.briefloops_account_wide()}{' '}
        <a className="link" href="/loops">
          {m.briefloops_all()}
        </a>
      </p>
      <p className="small soft">{m.briefloops_own_measures()}</p>
    </section>
  );
}
