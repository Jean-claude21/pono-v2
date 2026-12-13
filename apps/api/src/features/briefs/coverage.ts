import type { PlanGaps, ProposedPlan } from '../plan-build/index.js';

/**
 * What a live draft covers and what it still lacks (132, D-137): a reading without AI, the same
 * for every assistant. It never refuses: the chat asks only what is missing and matters now, makes
 * a marked assumption for the rest, and the person may launch at any time.
 */

type Words = { fr: string; en: string };
export interface Gap {
  field: string;
  ask: Words;
}

export interface DraftShape {
  problem?: string | null;
  who?: string | null;
  uses?: string[];
  criteria?: string[];
  never?: string[];
  assumptions?: string[];
  track?: 'quick' | 'complete' | null;
  plan?: ProposedPlan | null;
}

export interface Coverage {
  track: 'quick' | 'complete';
  covered: string[];
  missing: Gap[];
  assumptions: string[];
}

const ASK: Record<string, Words> = {
  problem: {
    fr: 'Quel problème l’app règle-t-elle, et pour qui, dans les mots de la personne ?',
    en: 'What problem does the app solve, and for whom, in the person’s words?',
  },
  who: {
    fr: 'Qui s’en sert, et dans quelle situation ?',
    en: 'Who uses it, and in what situation?',
  },
  uses: {
    fr: 'Les cas d’usage, classés P1, P2, P3 : chacun utile à lui seul.',
    en: 'The use cases, ranked P1, P2, P3: each one useful on its own.',
  },
  criteria: {
    fr: 'À quoi verra-t-on que c’est réussi ? Un chiffre, un délai, une date.',
    en: 'How will we see it works? A number, a time, a date.',
  },
  never: {
    fr: 'Qu’est-ce qu’on ne fera pas ? Écrit, pour que ça ne revienne pas.',
    en: 'What will we not build? Written, so it does not come back.',
  },
  plan: {
    fr: 'Les phases : la première fait marcher tout le parcours P1, en simple.',
    en: 'The phases: the first one makes the whole P1 journey work, simply.',
  },
  first_tasks: {
    fr: 'Les tâches de la première phase, chacune avec ses critères.',
    en: 'The first phase’s tasks, each with its criteria.',
  },
  exit: {
    fr: 'Les critères de sortie de chaque phase : ce qu’on vérifie avant de passer à la suivante.',
    en: 'Each phase’s exit criteria: what is checked before moving on.',
  },
  task_criteria: {
    fr: 'Des critères vérifiables pour chaque tâche (un nombre, un temps, un état visible).',
    en: 'Verifiable criteria for every task (a count, a time, a visible state).',
  },
  uncovered: {
    fr: 'Des cas d’usage n’ont encore aucune tâche ni phase : à planifier, ou à dire « plus tard ».',
    en: 'Some use cases have no task or phase yet: plan them, or say « later ».',
  },
};

const gap = (field: string, detail?: string[]): Gap => ({
  field,
  ask: detail?.length
    ? {
        fr: `${ASK[field]!.fr} (${detail.join(', ')})`,
        en: `${ASK[field]!.en} (${detail.join(', ')})`,
      }
    : ASK[field]!,
});

/** Reads a draft: a quick track asks less (one page, a showcase site, a small change). */
export function coverage(d: DraftShape, gaps: PlanGaps | null): Coverage {
  const track = d.track ?? (d.plan && d.plan.phases.length > 1 ? 'complete' : 'quick');
  const covered: string[] = [];
  const missing: Gap[] = [];
  const check = (field: string, ok: boolean, detail?: string[]) =>
    ok ? covered.push(field) : missing.push(gap(field, detail));
  check('who', !!d.who?.trim());
  check('uses', (d.uses?.length ?? 0) > 0);
  check('criteria', (d.criteria?.length ?? 0) > 0);
  if (track === 'complete') {
    check('problem', !!d.problem?.trim());
    check('never', (d.never?.length ?? 0) > 0);
  }
  const plan = d.plan;
  check('plan', !!plan?.phases.length);
  if (plan?.phases.length) {
    check('first_tasks', (plan.phases[0]!.tasks.length ?? 0) > 0);
    if (track === 'complete') check('exit', !gaps?.withoutExit.length, gaps?.withoutExit);
    // Only the current (first) phase needs detailed tasks: the later ones come when their turn does.
    const first = new Set(plan.phases[0]!.tasks.map((t) => t.id));
    const loose = (gaps?.withoutCriteria ?? []).filter((t) => first.has(t));
    check('task_criteria', loose.length === 0, loose);
    if (gaps?.uncovered.length) missing.push(gap('uncovered', gaps.uncovered));
  }
  return { track, covered, missing, assumptions: d.assumptions ?? [] };
}
