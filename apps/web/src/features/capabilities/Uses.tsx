import { useState } from 'react';
import { Card, Icon, StateDot } from '@/features/shell/ui';
import { api, useApi, type ConnectionView } from '@/lib/api';
import { ago } from '@/lib/labels';
import { nameOf } from '@/lib/providers';
import { saidOr } from '@/lib/todo';
import * as m from '@/paraglide/messages.js';

/**
 * Where each switch acts (059): « guide » where the AI reads the service (visits, errors), « signal »
 * where Pono watches it (visits, errors, hosting). A switch that would act on nothing is not shown.
 */
const GUIDES = new Set(['analytics', 'errors']);
const SIGNALS = new Set(['analytics', 'errors', 'hosting']);
const acts = (use: 'guide' | 'signal', kind: string) =>
  (use === 'guide' ? GUIDES : SIGNALS).has(kind);

/**
 * Activatable tools (052): what the person lets Pono do with each connected service. « Guide »: the
 * AI may read it to orient its work. « Signal »: a change in it raises a signal. Their instructions
 * say how to handle what comes back; Pono hands them to the AI as a skill.
 */
export function ConnectionUses({
  connection,
  onChange,
}: Readonly<{ connection: ConnectionView; onChange: () => void }>) {
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState(connection.instructions);
  const [saved, setSaved] = useState(false);
  const put = async (body: Record<string, unknown>) => {
    setBusy(true);
    setSaved(false);
    const r = await api(`/v1/connections/${connection.id}/uses`, { method: 'PUT', body });
    setBusy(false);
    if (r.ok) {
      if ('instructions' in body) setSaved(true);
      onChange();
    }
  };
  const id = `uses-${connection.id}`;
  return (
    <div className="uses">
      {acts('guide', connection.kind) && (
        <Toggle
          id={`${id}-guide`}
          on={connection.uses.guide}
          busy={busy}
          label={m.uses_guide()}
          help={m.uses_guide_help()}
          onToggle={() => put({ guide: !connection.uses.guide })}
        />
      )}
      {acts('signal', connection.kind) && (
        <Toggle
          id={`${id}-signal`}
          on={connection.uses.signal}
          busy={busy}
          label={m.uses_signal()}
          help={m.uses_signal_help()}
          onToggle={() => put({ signal: !connection.uses.signal })}
        />
      )}
      <details className="fold small-fold">
        <summary>
          <Icon name="chevron" />
          <span>{connection.instructions ? m.uses_instructions_set() : m.uses_instructions()}</span>
        </summary>
        <div className="field">
          <label htmlFor={`${id}-text`}>{m.uses_instructions_label()}</label>
          <textarea
            id={`${id}-text`}
            rows={4}
            maxLength={4000}
            value={text}
            placeholder={m.uses_instructions_placeholder()}
            onChange={(e) => setText(e.target.value)}
          />
        </div>
        <div className="row mt-sm">
          <button
            type="button"
            className="btn btn-ghost btn-xs"
            disabled={busy || text === connection.instructions}
            onClick={() => put({ instructions: text })}
          >
            {m.uses_save()}
          </button>
          {saved && <span className="small mute">{m.uses_saved()}</span>}
        </div>
      </details>
    </div>
  );
}

function Toggle({
  id,
  on,
  busy,
  label,
  help,
  onToggle,
}: Readonly<{
  id: string;
  on: boolean;
  busy: boolean;
  label: string;
  help: string;
  onToggle: () => void;
}>) {
  return (
    <div className="uses-row">
      <div className="uses-text">
        <span id={id} className="uses-label">
          {label}
        </span>
        <span className="tiny mute">{help}</span>
      </div>
      <button
        type="button"
        role="switch"
        className="switch"
        aria-checked={on}
        aria-labelledby={id}
        disabled={busy}
        onClick={onToggle}
      />
    </div>
  );
}

interface Capability {
  provider: string;
  kind: string;
  guide: boolean;
  signal: boolean;
  instructions: string;
  overridden: boolean;
  own: { guide: boolean | null; signal: boolean | null; instructions: string | null };
  account: { guide: boolean; signal: boolean };
}

type Choice = 'account' | 'on' | 'off';
const choiceOf = (v: boolean | null): Choice => (v === null ? 'account' : v ? 'on' : 'off');
const valueOf = (c: Choice): boolean | null => (c === 'account' ? null : c === 'on');

/** A project that differs from the account, service by service (052). */
export function ProjectServices({ projectId }: Readonly<{ projectId: string }>) {
  const data = useApi<{ capabilities: Capability[] }>(`/v1/projects/${projectId}/capabilities`);
  const [busy, setBusy] = useState(false);
  const caps = data.result?.ok ? data.result.data.capabilities : [];
  const put = async (provider: string, body: Record<string, unknown>) => {
    setBusy(true);
    await api(`/v1/projects/${projectId}/capabilities/${provider}`, { method: 'PUT', body });
    setBusy(false);
    data.reload();
  };
  return (
    <Card title={m.project_services_title()} icon="plug" foot={m.project_services_foot()}>
      {caps.length === 0 ? (
        <p className="small mute">{m.project_services_none()}</p>
      ) : (
        <ul className="lines">
          {caps.map((c) => (
            <li key={c.provider}>
              <div className="line-top">
                <span className="name">{nameOf(c.provider)}</span>
                {c.overridden && <span className="tag">{m.project_services_own()}</span>}
              </div>
              <div className="row mt-sm" style={{ gap: 12, flexWrap: 'wrap' }}>
                {(['guide', 'signal'] as const)
                  .filter((use) => acts(use, c.kind))
                  .map((use) => (
                    <label key={use} className="small soft row" style={{ gap: 6 }}>
                      {use === 'guide' ? m.uses_guide() : m.uses_signal()}
                      <select
                        value={choiceOf(c.own[use])}
                        disabled={busy}
                        onChange={(e) =>
                          put(c.provider, { [use]: valueOf(e.target.value as Choice) })
                        }
                      >
                        <option value="account">
                          {m.project_services_account({
                            value: c.account[use] ? m.uses_on() : m.uses_off(),
                          })}
                        </option>
                        <option value="on">{m.uses_on()}</option>
                        <option value="off">{m.uses_off()}</option>
                      </select>
                    </label>
                  ))}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

interface SignalView {
  id: string;
  source: string;
  title: string;
  level: 'info' | 'warn' | 'bad';
  occurrences: number;
  lastSeen: string;
  kind: string;
  detail: Record<string, unknown>;
}

/** A signal in the person's language: Pono's own kinds are translated, an error keeps its message. */
function titleOf(s: SignalView): string {
  // A loop's engine says what it raised in both languages (123).
  if (s.detail.said) return `${String(s.detail.project ?? '')}: ${saidOr(s.detail.said, s.title)}`;
  if (s.kind === 'visits_drop' && typeof s.detail.drop === 'number')
    return m.signal_visits_drop({
      project: String(s.detail.project ?? ''),
      drop: String(Math.round(s.detail.drop * 100)),
    });
  if (s.kind === 'task' && typeof s.detail.number === 'number')
    return m.signal_task({
      project: String(s.detail.project ?? ''),
      number: String(s.detail.number),
    });
  if (s.kind === 'uptime') return m.signal_uptime({ project: String(s.detail.project ?? '') });
  if (s.kind === 'deploy_failed')
    return m.signal_deploy_failed({ project: String(s.detail.project ?? '') });
  if (s.kind === 'dependency' && typeof s.detail.package === 'string')
    return m.signal_dependency({
      project: String(s.detail.project ?? ''),
      package: s.detail.package,
      severity: String(s.detail.severity ?? ''),
    });
  return s.title;
}

/** What came back from the person's services, open ones only (052); nothing open: nothing shown. */
export function SignalsCard({ projectId }: Readonly<{ projectId?: string }>) {
  const data = useApi<{ signals: SignalView[] }>(
    `/v1/signals?open=1${projectId ? `&projectId=${projectId}` : ''}`,
  );
  const signals = data.result?.ok ? data.result.data.signals : [];
  if (!signals.length) return null;
  return (
    <Card
      title={m.signals_title({ count: String(signals.length) })}
      icon="alert"
      foot={m.signals_foot()}
    >
      <ul className="lines">
        {signals.slice(0, 8).map((s) => (
          <li key={s.id}>
            <div className="line-top">
              <StateDot
                state={s.level === 'bad' ? 'failing' : s.level === 'warn' ? 'warning' : 'idle'}
                text={titleOf(s)}
              />
            </div>
            <span className="small mute">
              {nameOf(s.source)} · {m.signals_seen({ count: String(s.occurrences) })} ·{' '}
              {ago(s.lastSeen)} ·{' '}
              <button
                type="button"
                className="link-btn small"
                onClick={async () => {
                  const r = await api(`/v1/signals/${s.id}/resolve`, { method: 'POST' });
                  if (r.ok) data.reload();
                }}
              >
                {m.signal_close()}
              </button>
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
