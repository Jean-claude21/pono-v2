import type { Client } from '../../platform/db.js';
import { declaredTools } from '../measures/tools.js';
import { kindOfUse, knownUseName, ownUses, USES } from '../tools/index.js';

/**
 * What a project needs (133, D-138): not a list of its own, but the uses of the tools catalogue —
 * the uses Pono knows, the kinds a declared tool brings (124), and the person's own uses (092). A
 * need's kind is the kind of tool that answers it; the loops that read that kind come with it.
 */

type Words = { fr: string; en: string };

export interface NeedDef {
  id: string;
  /** The kind of tool that answers it; null when no tool kind is known for it yet. */
  kind: string | null;
  name: Words | null;
  /** The person's own wording, for a use of their own. */
  label: string | null;
}

/** The uses every Pono project has from its launch: its code host, its hosting, its errors. */
export const BASE_NEEDS = ['tasks', 'deploys', 'errors'] as const;

/** Briefs written before 133 named two needs differently. */
const FORMER: Record<string, string> = { emails: 'mail' };
export const currentNeed = (need: string): string => FORMER[need] ?? need;

/** A need: a use slug, or a declared tool kind (which may hold an underscore). */
export const needSlug = /^[a-z0-9][a-z0-9_-]{0,39}$/u;

export async function needCatalog(client: Client): Promise<NeedDef[]> {
  const out: NeedDef[] = USES.map((id) => ({
    id,
    kind: kindOfUse(id),
    name: knownUseName(id),
    label: null,
  }));
  for (const t of declaredTools())
    if (!out.some((n) => n.id === t.kind))
      out.push({ id: t.kind, kind: t.kind, name: t.kind_name, label: null });
  for (const own of await ownUses(client))
    if (!out.some((n) => n.id === own.id))
      out.push({ id: own.id, kind: null, name: null, label: own.label });
  return out;
}

/** A need's name in a language: Pono's words, the person's own, or its slug. */
export function needName(need: string, catalog: NeedDef[], lang: 'fr' | 'en'): string {
  const def = catalog.find((n) => n.id === need);
  return def?.name?.[lang] ?? def?.label ?? need;
}

/** A need's words without the database: Pono's known uses and declared tools, else its slug. */
export function needWords(need: string, lang: 'fr' | 'en'): string {
  const id = currentNeed(need);
  return (
    knownUseName(id)?.[lang] ?? declaredTools().find((t) => t.kind === id)?.kind_name[lang] ?? id
  );
}
