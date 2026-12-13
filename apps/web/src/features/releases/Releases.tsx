import { useState } from 'react';
import { api, useApi } from '@/lib/api';
import { ago, label, when } from '@/lib/labels';
import { Card, Icon } from '@/features/shell/ui';
import * as m from '@/paraglide/messages.js';

interface GuardResult {
  guard: string;
  passed: boolean;
  findings: { code: string; file?: string; line?: number; what?: string }[];
}

interface Release {
  id: string;
  number: number;
  title: string;
  headSha: string;
  url: string | null;
  verdict: string;
  guards: GuardResult[];
  status: string;
  createdAt: string;
  live: 'checking' | 'live' | 'not_live' | null;
  summary: string | null;
  /** 138: the plan tasks it finishes, closed once it reaches production. */
  tasks?: number[];
}

interface ReleasesView {
  /** 105: the branch dev goes into before production, or null. */
  releaseBranch: string | null;
  productionBranch: string;
  mode: 'ask' | 'auto' | 'bypass';
  /** « Sans validation » closed by the rules (055), by the person or locked by Pono. */
  bypass: { allowed: boolean; locked: boolean };
  modeUntil: string | null;
  protection: string;
  /** Whether an earlier production version exists to go back to. */
  canRollBack: boolean;
  releases: Release[];
}

const LIVE = {
  checking: m.releases_live_checking,
  live: m.releases_live_live,
  not_live: m.releases_live_not_live,
} as const;

const MODES = [
  ['ask', m.mode_ask, m.mode_ask_body],
  ['auto', m.mode_auto, m.mode_auto_body],
  ['bypass', m.mode_bypass, m.mode_bypass_body],
] as const;

/** The project's release: its mode, its proposals and their verdicts, and the person's gestures (phase 5). */
export function Releases({ projectId }: Readonly<{ projectId: string }>) {
  const data = useApi<ReleasesView>(`/v1/projects/${projectId}/releases`);
  const [hours, setHours] = useState(24);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  if (!data.result?.ok) return null;
  const { mode, modeUntil, protection, canRollBack, releases, bypass } = data.result.data;
  const { releaseBranch, productionBranch } = data.result.data;

  const act = async (path: string, method = 'POST', body?: unknown) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    const result = await api<{ commit?: string | null } | null>(path, {
      method,
      ...(body === undefined ? {} : { body }),
    });
    setBusy(false);
    if (!result.ok) setError(label('error', result.error.code));
    else if (path.endsWith('/rollback'))
      setNotice(
        m.releases_rolled_back({ commit: result.data?.commit ? ` (${result.data.commit})` : '' }),
      );
    data.reload();
  };

  return (
    <Card title={m.releases_title()} icon="rocket">
      {/* One line for the rule (045): the mode, what it means, and the way back. */}
      <div className="rule-line">
        <label className="rule-mode" htmlFor={`mode-${projectId}`}>
          <span className="small soft">{m.rule_mode()}</span>
          <select
            id={`mode-${projectId}`}
            value={mode}
            disabled={busy}
            onChange={(e) => {
              const next = e.target.value as 'ask' | 'auto' | 'bypass';
              void act(`/v1/projects/${projectId}/release-mode`, 'PUT', {
                mode: next,
                ...(next === 'bypass' ? { hours } : {}),
              });
            }}
          >
            {MODES.map(([id, name]) => (
              <option key={id} value={id} disabled={id === 'bypass' && !bypass.allowed}>
                {name()}
              </option>
            ))}
          </select>
        </label>
        {canRollBack && (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={busy}
            onClick={() => {
              if (window.confirm(m.releases_rollback_confirm()))
                void act(`/v1/projects/${projectId}/rollback`);
            }}
          >
            {m.releases_rollback()}
          </button>
        )}
      </div>
      <p className="small soft">
        {MODES.find(([id]) => id === mode)?.[2]()}
        {mode === 'bypass' && modeUntil ? ` · ${m.mode_until({ date: when(modeUntil) })}` : ''}
      </p>
      {mode !== 'bypass' && !bypass.allowed && (
        <p className="rule-lock tiny mt-sm">
          <Icon name="lock" />
          {bypass.locked ? m.rules_bypass_locked() : m.rules_bypass_closed()}{' '}
          <a href="/rules">{m.rules_see()}</a>
        </p>
      )}
      {mode !== 'bypass' && bypass.allowed && (
        <details className="fold small-fold">
          <summary>
            <Icon name="chevron" />
            <span>{m.rule_bypass_open()}</span>
          </summary>
          <div className="row" style={{ gap: 8, alignItems: 'end' }}>
            <div className="field" style={{ maxWidth: 200 }}>
              <label htmlFor={`hours-${projectId}`}>{m.mode_bypass_hours()}</label>
              <input
                id={`hours-${projectId}`}
                type="number"
                min={1}
                max={720}
                value={hours}
                onChange={(e) => setHours(Number(e.target.value))}
              />
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={busy}
              onClick={() =>
                act(`/v1/projects/${projectId}/release-mode`, 'PUT', { mode: 'bypass', hours })
              }
            >
              {m.rule_bypass_go()}
            </button>
          </div>
        </details>
      )}
      <ReleaseStep
        key={releaseBranch ?? ''}
        current={releaseBranch}
        production={productionBranch}
        busy={busy}
        save={(branch) => act(`/v1/projects/${projectId}/release-branch`, 'PUT', { branch })}
      />
      {error && <p className="notice warning">{error}</p>}
      {notice && <p className="notice healthy">{notice}</p>}

      {releases.length === 0 ? (
        <p className="mute small mt-md">{m.releases_none()}</p>
      ) : (
        releases.map((r) => (
          <div
            className={`release ${r.verdict === 'refused' ? 'release-failing' : r.status === 'merged' ? 'release-healthy' : ''}`}
            key={r.id}
          >
            <div className="release-head">
              <div>
                <h3>{r.summary ?? r.title}</h3>
                <p className="release-meta">
                  <strong>
                    {label('releaseStatus', r.status)}
                    {r.live ? ` · ${LIVE[r.live]()}` : ''}
                  </strong>
                  {` · ${label('verdict', r.verdict)} · ${m.release_number({ number: String(r.number) })} · `}
                  <span className="figures">{r.headSha.slice(0, 7)}</span>
                  {` · ${ago(r.createdAt)}`}
                </p>
                {r.tasks && r.tasks.length > 0 && (
                  <p className="small mute">
                    {m.release_finishes({ tasks: r.tasks.map((n) => `#${n}`).join(', ') })}
                  </p>
                )}
              </div>
              {r.status === 'waiting' && (
                <div className="release-actions">
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={busy}
                    onClick={() => act(`/v1/releases/${r.id}/decline`)}
                  >
                    {m.releases_decline()}
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={busy}
                    onClick={() => act(`/v1/releases/${r.id}/approve`)}
                  >
                    {m.releases_approve()}
                  </button>
                </div>
              )}
            </div>
            <ul className="guards">
              {r.guards.map((g) => (
                <li className="guard" key={g.guard}>
                  <span className="guard-name">{label('guard', g.guard)}</span>
                  <span className={`guard-status ${g.passed ? 'passed' : 'failed'}`}>
                    {g.passed ? m.guard_passed() : m.guard_failed()}
                  </span>
                  <span className="guard-detail">
                    {/* 138: what passed with remarks folds into one line; a refusal shows them all. */}
                    {g.passed && g.findings.length > 1 ? (
                      <details>
                        <summary>
                          {m.guard_remarks_folded({ count: String(g.findings.length) })}
                        </summary>
                        <Findings findings={g.findings} />
                      </details>
                    ) : (
                      <Findings findings={g.findings} />
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ))
      )}
      <div className="rule-foot">
        <span className={`protection ${protection} small`}>
          ● {label('protection', protection)}
        </span>
        {protection !== 'protected' && (
          <button
            type="button"
            className="link-btn small"
            disabled={busy}
            onClick={() => act(`/v1/projects/${projectId}/protect`)}
          >
            {m.releases_protect()}
          </button>
        )}
        <button
          type="button"
          className="link-btn small"
          disabled={busy}
          onClick={() => act(`/v1/projects/${projectId}/releases/evaluate`)}
        >
          {m.releases_evaluate()}
        </button>
      </div>
    </Card>
  );
}

/** 105: the branch dev goes through before production (staging), set by the person. */
function ReleaseStep({
  current,
  production,
  busy,
  save,
}: Readonly<{
  current: string | null;
  production: string;
  busy: boolean;
  save: (branch: string | null) => Promise<void>;
}>) {
  const [value, setValue] = useState(current ?? '');
  return (
    <form
      className="release-step mt-md"
      onSubmit={(e) => {
        e.preventDefault();
        void save(value.trim() || null);
      }}
    >
      <label className="field-inline">
        <span className="small">{m.releases_step_label()}</span>
        <input
          value={value}
          placeholder={m.releases_step_placeholder()}
          onChange={(e) => setValue(e.target.value)}
          disabled={busy}
        />
      </label>
      <button type="submit" className="btn btn-ghost btn-sm" disabled={busy}>
        {m.releases_step_save()}
      </button>
      <p className="mute small">
        {current ? m.releases_step_now({ branch: current, production }) : m.releases_step_direct()}
      </p>
    </form>
  );
}

function Findings({ findings }: Readonly<{ findings: GuardResult['findings'] }>) {
  return (
    <ul>
      {findings.map((f, i) => (
        <li key={i}>
          {label('finding', f.code)}
          {f.file ? ` · ${f.file}${f.line ? `:${f.line}` : ''}` : ''}
          {f.what ? ` · ${f.what}` : ''}
        </li>
      ))}
    </ul>
  );
}
