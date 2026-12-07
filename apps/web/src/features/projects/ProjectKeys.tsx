import { useState } from 'react';
import { Card } from '@/features/shell/ui';
import { useToast } from '@/features/shell/toast';
import { api, useApi } from '@/lib/api';
import { label, whenDay } from '@/lib/labels';
import { nameOf } from '@/lib/providers';
import * as m from '@/paraglide/messages.js';
import { Button, StateText } from '@/ui/kit';

interface ProjectKey {
  provider: string;
  variable: string;
  connected: boolean;
  key: { createdAt: string } | null;
}

/** What each service's key may do, in the person's words. */
const SCOPE: Record<string, () => string> = {
  resend: m.keys_scope_resend,
  neon: m.keys_scope_neon,
  cloudflare: m.keys_scope_cloudflare,
};

const FAILURE: Record<string, () => string> = {
  'keys.refused': m.keys_refused,
  'keys.unreachable': m.keys_failed,
};

/**
 * Keys per project (079, D-085): one key per service with the least rights, made from the
 * person's own key, kept in the project's variable, revoked in one click. Never shown.
 */
export function ProjectKeys({
  projectId,
  onChange,
}: Readonly<{ projectId: string; onChange: () => void }>) {
  const data = useApi<{ keys: ProjectKey[] }>(`/v1/projects/${projectId}/keys`);
  if (!data.result?.ok || data.result.data.keys.length === 0) return null;
  const changed = () => {
    data.reload();
    onChange();
  };
  return (
    <Card title={m.keys_title()} icon="key">
      <p className="mute small mt-sm">{m.keys_lead()}</p>
      <ul className="project-keys">
        {data.result.data.keys.map((k) => (
          <KeyRow key={k.provider} projectId={projectId} item={k} onChange={changed} />
        ))}
      </ul>
    </Card>
  );
}

function KeyRow({
  projectId,
  item,
  onChange,
}: Readonly<{ projectId: string; item: ProjectKey; onChange: () => void }>) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const path = `/v1/projects/${projectId}/keys/${item.provider}`;
  const make = async () => {
    setBusy(true);
    const r = await api(path, { method: 'POST' });
    setBusy(false);
    if (!r.ok) return toast(FAILURE[r.error.code]?.() ?? label('error', r.error.code));
    onChange();
  };
  const revoke = async () => {
    setBusy(true);
    const r = await api<{ atService: boolean }>(path, { method: 'DELETE' });
    setBusy(false);
    setConfirming(false);
    if (!r.ok) return toast(label('error', r.error.code));
    if (!r.data.atService) toast(m.keys_not_service());
    onChange();
  };
  return (
    <li className="key-row">
      <div className="key-what">
        <strong>{nameOf(item.provider)}</strong>
        <span className="small soft">{SCOPE[item.provider]?.() ?? ''}</span>
        <code className="key-var">{item.variable}</code>
      </div>
      <div className="key-state small">
        {!item.connected ? (
          <StateText tone="idle">{m.keys_not_connected()}</StateText>
        ) : item.key ? (
          <StateText tone="healthy">
            {m.keys_since({ date: whenDay(item.key.createdAt.slice(0, 10)) })}
          </StateText>
        ) : (
          <span className="mute">{m.keys_none()}</span>
        )}
      </div>
      <div className="key-act">
        {!item.connected ? (
          <a href={`/connections?connect=${item.provider}`} className="btn btn-ghost btn-xs">
            {m.keys_connect()}
          </a>
        ) : confirming ? (
          <>
            <span className="small">{m.keys_revoke_confirm()}</span>
            <Button size="sm" disabled={busy} onClick={() => void revoke()}>
              {m.keys_revoke()}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>
              {m.form_cancel()}
            </Button>
          </>
        ) : item.key ? (
          <>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => void make()}>
              {m.keys_remake()}
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setConfirming(true)}>
              {m.keys_revoke()}
            </Button>
          </>
        ) : (
          <Button size="sm" disabled={busy} onClick={() => void make()}>
            {m.keys_make()}
          </Button>
        )}
      </div>
    </li>
  );
}
