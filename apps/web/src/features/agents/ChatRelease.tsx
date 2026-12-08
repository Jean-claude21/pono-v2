import { useState } from 'react';
import { Card } from '@/features/shell/ui';
import { api, useApi } from '@/lib/api';
import * as m from '@/paraglide/messages.js';

/** 087: the person lets a chat validate or decline a release; off by default (D-093). */
export function ChatReleaseCard() {
  const data = useApi<{ chatRelease: boolean }>('/v1/agents');
  const [busy, setBusy] = useState(false);
  if (!data.result?.ok) return null;
  const on = data.result.data.chatRelease;
  const flip = async () => {
    setBusy(true);
    await api('/v1/agents/chat-release', { method: 'PUT', body: { on: !on } });
    setBusy(false);
    data.reload();
  };
  return (
    <Card title={m.chat_release_title()} icon="rocket" foot={m.chat_release_foot()}>
      <ul className="rules-list">
        <li className="rule-row">
          <div className="uses-text">
            <span id="chat-release" className="uses-label">
              {m.chat_release_on()}
            </span>
            <span className="tiny mute">{m.chat_release_help()}</span>
          </div>
          <button
            type="button"
            role="switch"
            className="switch"
            aria-checked={on}
            aria-labelledby="chat-release"
            disabled={busy}
            onClick={() => void flip()}
          />
        </li>
      </ul>
    </Card>
  );
}
