import { useEffect, useState } from 'react';
import { Card, Icon, Segmented } from '@/features/shell/ui';
import { api, useApi } from '@/lib/api';
import { label } from '@/lib/labels';
import * as m from '@/paraglide/messages.js';

/**
 * The rules of the game (055): Pono's base (never turned off, shown with its lock), the criteria the
 * operator fixed or left to the person, and the person's instructions on three levels (general,
 * project, service). The AI receives them all, in that order, as one skill.
 */

type Criterion =
  | { kind: 'boolean'; default: boolean }
  | { kind: 'number'; min: number; max: number; default: number }
  | { kind: 'choice'; options: readonly string[]; default: string };
type Value = string | number | boolean;

export interface PolicyEntry {
  key: string;
  value: Value;
  source: 'pono' | 'operator' | 'client';
  locked: boolean;
  criterion: Criterion;
}

/**
 * What each criterion is called and what it means, for the person. Only the criteria Pono already
 * applies are shown.
 */
const TEXT: Record<string, [() => string, () => string]> = {
  critical_flaws: [m.rule_critical_flaws, m.rule_critical_flaws_help],
  bypass_allowed: [m.rule_bypass_allowed, m.rule_bypass_allowed_help],
  max_attempts: [m.rule_max_attempts, m.rule_max_attempts_help],
  external_sources: [m.rule_external_sources, m.rule_external_sources_help],
  auto_accept: [m.rule_auto_accept, m.rule_auto_accept_help],
};
const shown = <T extends { key: string }>(list: T[]) => list.filter((c) => c.key in TEXT);
const OPTION: Record<string, () => string> = {
  auto_only: m.rule_option_auto_only,
  all_modes: m.rule_option_all_modes,
};
const BASE_TEXT: Record<string, [() => string, () => string]> = {
  secrets_refused: [m.base_secrets, m.base_secrets_why],
  malicious_refused: [m.base_malicious, m.base_malicious_why],
  ai_never_validates: [m.base_ai_never_validates, m.base_ai_never_validates_why],
  clients_isolated: [m.base_clients_isolated, m.base_clients_isolated_why],
};

/** One criterion's control: a switch, a choice or a number, the same in the console and the admin. */
export function CriterionControl({
  id,
  criterion,
  value,
  disabled,
  onChange,
}: Readonly<{
  id: string;
  criterion: Criterion;
  value: Value;
  disabled: boolean;
  onChange: (v: Value) => void;
}>) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  if (criterion.kind === 'boolean')
    return (
      <button
        type="button"
        role="switch"
        className="switch"
        aria-checked={value === true}
        aria-labelledby={id}
        disabled={disabled}
        onClick={() => onChange(value !== true)}
      />
    );
  if (criterion.kind === 'choice')
    return disabled ? (
      <span className="small">{OPTION[String(value)]?.() ?? String(value)}</span>
    ) : (
      <Segmented
        value={String(value)}
        label={TEXT[id.split(':')[1] ?? '']?.[0]() ?? ''}
        options={criterion.options.map((o) => [o, OPTION[o]?.() ?? o] as const)}
        onChange={(v) => onChange(v)}
      />
    );
  const commit = () => {
    const n = Number(draft);
    if (Number.isInteger(n) && n >= criterion.min && n <= criterion.max && n !== value) onChange(n);
    else setDraft(String(value));
  };
  return (
    <input
      type="number"
      className="rule-number"
      aria-labelledby={id}
      min={criterion.min}
      max={criterion.max}
      value={draft}
      disabled={disabled}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && commit()}
    />
  );
}

/** Pono's base: what no one turns off, each with its reason. */
export function BaseRules({ base }: Readonly<{ base: readonly string[] }>) {
  return (
    <Card title={m.rules_base_title()} icon="shield" foot={m.rules_base_foot()}>
      <ul className="rules-list">
        {base.map((key) => {
          const [name, why] = BASE_TEXT[key] ?? [() => key, () => ''];
          return (
            <li key={key} className="rule-row locked">
              <div className="uses-text">
                <span className="uses-label">{name()}</span>
                <span className="tiny mute">{why()}</span>
              </div>
              <span className="rule-lock" title={m.rules_lock_base()}>
                <Icon name="lock" />
                <span className="tiny">{m.rules_lock_base()}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

/** The criteria as the person sees them: open ones editable, locked ones greyed with the reason. */
export function PersonRules({
  criteria,
  onChange,
}: Readonly<{ criteria: PolicyEntry[]; onChange: (criteria: PolicyEntry[]) => void }>) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const put = async (key: string, value: Value | null) => {
    setBusy(key);
    setError(null);
    const r = await api<{ criteria: PolicyEntry[] }>(`/v1/policy/${key}`, {
      method: 'PUT',
      body: { value },
    });
    setBusy(null);
    if (r.ok) onChange(r.data.criteria);
    else setError(label('error', r.error.code));
  };
  return (
    <Card title={m.rules_criteria_title()} icon="settings" foot={m.rules_criteria_foot()}>
      <ul className="rules-list">
        {shown(criteria).map((c) => {
          const [name, help] = TEXT[c.key] ?? [() => c.key, () => ''];
          const id = `rule:${c.key}`;
          return (
            <li key={c.key} className={`rule-row${c.locked ? ' locked' : ''}`}>
              <div className="uses-text">
                <span id={id} className="uses-label">
                  {name()}
                </span>
                <span className="tiny mute">{help()}</span>
                {c.locked ? (
                  <span className="rule-lock tiny">
                    <Icon name="lock" />
                    {m.rules_lock_operator()}
                  </span>
                ) : (
                  c.source === 'client' && (
                    <button
                      type="button"
                      className="link-btn tiny"
                      disabled={busy !== null}
                      onClick={() => put(c.key, null)}
                    >
                      {m.rules_reset()}
                    </button>
                  )
                )}
              </div>
              <CriterionControl
                id={id}
                criterion={c.criterion}
                value={c.value}
                disabled={c.locked || busy !== null}
                onChange={(v) => put(c.key, v)}
              />
            </li>
          );
        })}
      </ul>
      {error && <p className="notice warning">{error}</p>}
    </Card>
  );
}

/** Instructions, saved on demand: general (the account) or for one project. */
export function InstructionsCard({
  path,
  title,
  help,
  placeholder,
}: Readonly<{ path: string; title: string; help: string; placeholder: string }>) {
  const data = useApi<{ instructions: string }>(path);
  const [text, setText] = useState<string | null>(null);
  const [state, setState] = useState<'idle' | 'busy' | 'saved' | 'error'>('idle');
  if (!data.result?.ok) return null;
  const saved = data.result.data.instructions;
  const value = text ?? saved;
  const save = async () => {
    setState('busy');
    const r = await api(path, { method: 'PUT', body: { instructions: value } });
    setState(r.ok ? 'saved' : 'error');
    if (r.ok) {
      setText(null);
      data.reload();
    }
  };
  const id = `instructions-${path}`;
  return (
    <Card title={title} icon="book" foot={help}>
      <div className="field">
        <label htmlFor={id} className="sr-only">
          {title}
        </label>
        <textarea
          id={id}
          rows={6}
          maxLength={6000}
          value={value}
          placeholder={placeholder}
          onChange={(e) => {
            setText(e.target.value);
            setState('idle');
          }}
        />
      </div>
      <div className="row" style={{ gap: 8, justifyContent: 'space-between' }}>
        <span className="tiny mute">{m.rules_chars({ count: value.length })}</span>
        <span className="row" style={{ gap: 8 }}>
          {state === 'saved' && <span className="small text-healthy">{m.uses_saved()}</span>}
          {state === 'error' && <span className="small text-warning">{m.rules_save_failed()}</span>}
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={state === 'busy' || value === saved}
            onClick={save}
          >
            {m.rules_save()}
          </button>
        </span>
      </div>
    </Card>
  );
}

interface AdminCriterion {
  key: string;
  criterion: Criterion;
  value: Value;
  locked: boolean;
  set: boolean;
}

/** The operator's side: each criterion's value, imposed (locked) or left to each person. */
export function AdminPolicy() {
  const data = useApi<{ base: string[]; criteria: AdminCriterion[] }>('/v1/admin/policy');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!data.result?.ok) return null;
  const put = async (key: string, value: Value, locked: boolean) => {
    setBusy(true);
    setError(null);
    const r = await api(`/v1/admin/policy/${key}`, { method: 'PUT', body: { value, locked } });
    setBusy(false);
    if (!r.ok) setError(label('error', r.error.code));
    data.reload();
  };
  return (
    <Card title={m.admin_policy_title()} icon="shield" foot={m.admin_policy_foot()}>
      <ul className="rules-list">
        {shown(data.result.data.criteria).map((c) => {
          const [name, help] = TEXT[c.key] ?? [() => c.key, () => ''];
          const id = `admin:${c.key}`;
          return (
            <li key={c.key} className="rule-row">
              <div className="uses-text">
                <span id={id} className="uses-label">
                  {name()}
                </span>
                <span className="tiny mute">{help()}</span>
              </div>
              <div className="row" style={{ gap: 12 }}>
                <CriterionControl
                  id={id}
                  criterion={c.criterion}
                  value={c.value}
                  disabled={busy}
                  onChange={(v) => put(c.key, v, c.locked)}
                />
                <Segmented
                  value={c.locked ? 'locked' : 'open'}
                  label={m.admin_policy_who()}
                  options={[
                    ['open', m.admin_policy_open()],
                    ['locked', m.admin_policy_locked()],
                  ]}
                  onChange={(v) => put(c.key, c.value, v === 'locked')}
                />
              </div>
            </li>
          );
        })}
      </ul>
      {error && <p className="notice warning">{error}</p>}
    </Card>
  );
}
