import { useEffect, useState } from 'react';
import { Card } from '@/features/shell/ui';
import { api, useApi } from '@/lib/api';
import { label } from '@/lib/labels';
import * as m from '@/paraglide/messages.js';

interface Lock {
  name: string;
  family: string;
  locked: boolean;
  /** Safety skills: always locked, nobody makes their own version. */
  fixed: boolean;
}

/**
 * Which base skills stay as Pono wrote them (114). A locked skill gets no « Créer ma version », and
 * a version made before it was locked stops applying; safety skills are locked for good.
 */
export function SkillLocks() {
  const locks = useApi<{ skills: Lock[] }>('/v1/admin/skill-locks');
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const all = locks.result?.ok ? locks.result.data.skills : [];

  useEffect(() => {
    if (locks.result?.ok)
      setChosen(
        new Set(locks.result.data.skills.filter((s) => s.locked && !s.fixed).map((s) => s.name)),
      );
  }, [locks.result]);

  const toggle = (name: string) => {
    setSaved(false);
    setChosen((c) => {
      const next = new Set(c);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  };
  const save = async () => {
    setError(null);
    const result = await api('/v1/admin/skill-locks', {
      method: 'PUT',
      body: { names: [...chosen] },
    });
    if (!result.ok) return setError(label('error', result.error.code));
    setSaved(true);
    locks.reload();
  };

  return (
    <Card title={m.admin_skill_locks()} icon="lock" foot={m.admin_skill_locks_foot()}>
      {locks.result && !locks.result.ok && (
        <p className="notice">{label('error', locks.result.error.code)}</p>
      )}
      <ul className="lock-list">
        {all.map((s) => (
          <li key={s.name}>
            <label className="row small">
              <input
                type="checkbox"
                checked={s.fixed || chosen.has(s.name)}
                disabled={s.fixed}
                onChange={() => toggle(s.name)}
              />
              <span className="figures">{s.name}</span>
              <span className="tiny mute">
                {s.fixed ? m.admin_skill_locks_fixed() : label('family', s.family)}
              </span>
            </label>
          </li>
        ))}
      </ul>
      {error && <p className="notice mt-md">{error}</p>}
      <div className="row mt-md">
        <button type="button" className="btn btn-primary btn-sm" onClick={save}>
          {m.admin_skill_locks_save()}
        </button>
        {saved && <span className="small ok">{m.admin_skill_locks_saved()}</span>}
      </div>
    </Card>
  );
}
