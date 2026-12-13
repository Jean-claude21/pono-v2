import type { TodoItem } from './index.js';

/**
 * One format for every decision (127, D-132): what it is, in one line, why it waits, the facts the
 * person reads, and the gestures. The console, the chat card and the assistant's sentence read this
 * same block; no screen keeps its own case per kind any more.
 */

export interface Words {
  fr: string;
  en: string;
}

export interface Gesture {
  id: string;
  label: Words;
  primary?: boolean;
  /** The console sends the gesture here (POST, with the body). */
  post?: string;
  body?: Record<string, unknown>;
  /** Or opens this page. */
  href?: string;
  external?: boolean;
  /** Said once it is done; `failed` when the answer says the call failed. */
  done?: Words;
  failed?: Words;
  hint?: Words;
  /** The Pono tool a chat calls for this gesture, when a chat may make it. */
  tool?: { name: string; args: Record<string, unknown> };
  /** A release is decided from a chat only once the person allowed it (087, D-093). */
  chatNeedsLeave?: boolean;
}

export interface Note {
  label: Words;
  text: string;
  mono?: boolean;
}

export interface Decision {
  /** The short name of the kind, above the line. */
  kind: Words;
  title: Words;
  why: Words;
  tone: 'warning' | 'failing';
  /** The tool the decision is about (a key, a service): its mark leads the row. */
  tool: string | null;
  notes: Note[];
  /** A richer picture the console draws (the release's two pictures, the task's verdict, the bar). */
  view: 'release' | 'task' | 'quota' | null;
  gestures: Gesture[];
}

const w = (fr: string, en: string): Words => ({ fr, en });
const s = (v: unknown) => (v === null || v === undefined ? '' : String(v));

const TOOL_NAMES: Record<string, string> = {
  neon: 'Neon',
  netlify: 'Netlify',
  cloudflare: 'Cloudflare',
  github: 'GitHub',
  vercel: 'Vercel',
  coolify: 'Coolify',
  resend: 'Resend',
  stripe: 'Stripe',
};
const toolName = (id: string) => TOOL_NAMES[id] ?? (id ? id[0]!.toUpperCase() + id.slice(1) : id);

const METERS: Record<string, Words> = {
  'hosting.bandwidth': w('Bande passante', 'Bandwidth'),
  'hosting.requests': w('Requêtes du jour', 'Requests today'),
  'database.storage': w('Stockage', 'Storage'),
  'database.compute': w('Calcul', 'Compute'),
  'database.transfer': w('Transfert', 'Transfer'),
  'code.actions_minutes': w('Minutes d’Actions', 'Actions minutes'),
  'servers.compute': w('Sandboxes de projet', 'Project sandboxes'),
  account: w('Compte', 'Account'),
};
const meterOf = (id: string) => METERS[id] ?? w(id, id);

const day = (iso: string, locale: string) => {
  const t = Date.parse(iso.length === 10 ? `${iso}T12:00:00Z` : iso);
  return Number.isNaN(t)
    ? iso
    : new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(t);
};

/** The week's proposal in words (084). */
function proposal(kind: string, d: Record<string, unknown>): Words {
  switch (kind) {
    case 'sales_drop':
      return w(
        `Les ventes ont baissé de ${s(d.percent)} % (${s(d.count)} contre ${s(d.previous)}) : chercher pourquoi.`,
        `Sales dropped ${s(d.percent)} % (${s(d.count)} against ${s(d.previous)}): find out why.`,
      );
    case 'no_sales':
      return w(
        `${s(d.visits)} visites et aucune vente : vérifier le parcours d'achat de bout en bout.`,
        `${s(d.visits)} visits and no sale: check the buying path end to end.`,
      );
    case 'visits_drop':
      return w(
        `Les visites ont baissé de ${s(d.percent)} % : chercher pourquoi.`,
        `Visits dropped ${s(d.percent)} %: find out why.`,
      );
    default:
      return w(
        `Les ventes ont monté de ${s(d.percent)} % : trouver ce qui a marché, et en refaire.`,
        `Sales rose ${s(d.percent)} %: find what worked, and do it again.`,
      );
  }
}

/** The tool a decision names (a key, a service), for its mark. */
function toolOf(d: Record<string, unknown>): string | null {
  const v = d.provider ?? d.service ?? d.tool ?? null;
  if (typeof v === 'string' && v) return v;
  // A missing key names its variable: « RESEND_API_KEY » is Resend's.
  const variable = typeof d.example === 'string' ? d.example.match(/^([A-Z0-9]+)_/u)?.[1] : null;
  return variable ? variable.toLowerCase() : null;
}

const LET_GO = w('Laisser', 'Let go');
const LET_GO_DONE = w('Laissé', 'Let go');
const MADE = w('Tâche créée', 'Task made');
const ALWAYS: Gesture = {
  id: 'always',
  label: w('Toujours faire ça', 'Always do this'),
  hint: w(
    'Fait la tâche maintenant, et la boucle agira seule dans un créneau la prochaine fois. Tu changes ça dans Boucles.',
    'Makes the task now, and the loop will act in a window next time. You change this in Loops.',
  ),
  done: w(
    'Tâche créée ; la boucle agira dans un créneau la prochaine fois',
    'Task made; the loop will act in a window next time',
  ),
};
const openTask = (projectId: string | null, n: unknown): Gesture => ({
  id: 'open',
  label: w('Ouvrir la tâche', 'Open the task'),
  href: `?tache=${projectId ?? ''}-${s(n)}`,
});

/** Builds the one block a decision is read from, wherever it is shown. */
export function decisionOf(item: TodoItem): Decision {
  const d = item.detail as Record<string, unknown>;
  const pf = item.projectName ?? 'Ton compte';
  const pe = item.projectName ?? 'Your account';
  const n = s(d.number);
  const title = d.title ? s(d.title) : '';
  const quoted = (lang: 'fr' | 'en') =>
    title ? (lang === 'fr' ? ` « ${title} »` : ` “${title}”`) : '';
  const base = { tool: toolOf(d), notes: [] as Note[], view: null as Decision['view'] };
  const look: Gesture = { id: 'look', label: w('Voir', 'See'), primary: true, href: item.href };

  switch (item.kind) {
    case 'release_waiting': {
      const args = { projectId: item.projectId, number: d.number };
      return {
        ...base,
        tool: null,
        view: 'release',
        tone: 'warning',
        kind: w('Mise en ligne à valider', 'Release to approve'),
        title: w(
          `${pf} : la mise en ligne n° ${n} attend ta validation`,
          `${pe}: release #${n} is waiting for your validation`,
        ),
        why: w(
          'Les vérifications sont passées. Rien ne part en production sans ton accord.',
          'Checks passed. Nothing goes to production without your approval.',
        ),
        gestures: [
          {
            id: 'approve',
            label: w('Mettre en ligne', 'Release'),
            primary: true,
            href: item.href,
            chatNeedsLeave: true,
            tool: { name: 'decide_release', args: { ...args, verdict: 'approve' } },
          },
          {
            id: 'decline',
            label: w('Refuser', 'Decline'),
            href: item.href,
            chatNeedsLeave: true,
            tool: { name: 'decide_release', args: { ...args, verdict: 'decline' } },
          },
        ],
      };
    }
    case 'release_not_live':
      return {
        ...base,
        tone: 'failing',
        kind: w('Production en retard', 'Production behind'),
        title: w(
          `${pf} : la dernière mise en ligne n’a pas été construite (la version précédente reste en ligne)`,
          `${pe}: the last release was not built (the previous version stays online)`,
        ),
        why: w(
          'La mise en ligne est fusionnée, mais la production ne la sert pas encore. Regarde le déploiement.',
          'The release is merged but production does not serve it yet. Look at the deployment.',
        ),
        gestures: [look],
      };
    case 'rollback_requested':
      return {
        ...base,
        tone: 'failing',
        kind: w('Retour en arrière demandé', 'Rollback requested'),
        title: w(`${pf} : ton IA demande un retour arrière`, `${pe}: your AI asks for a rollback`),
        why: w(
          'Un retour à la version précédente est proposé. Tu décides.',
          'Going back to the previous version is proposed. You decide.',
        ),
        notes: d.reason ? [{ label: w('Raison', 'Reason'), text: s(d.reason) }] : [],
        gestures: [{ ...look, label: w('Décider', 'Decide') }],
      };
    case 'production_rolled_back':
      return {
        ...base,
        tone: 'failing',
        kind: w('Production revenue en arrière', 'Production rolled back'),
        title: w(
          `${pf} : la production ne répondait plus, Pono a remis la version précédente`,
          `${pe}: production stopped answering, Pono put the previous version back`,
        ),
        why: w(
          "Pono a remis la version précédente après un échec. Regarde ce qui s'est passé.",
          'Pono put the previous version back after a failure. Look at what happened.',
        ),
        notes: d.reason ? [{ label: w('Raison', 'Reason'), text: s(d.reason) }] : [],
        gestures: [look],
      };
    case 'agent_stale':
      return {
        ...base,
        tool: null,
        tone: 'warning',
        kind: w('Connecteur à recréer', 'Connector to recreate'),
        title: w(
          `${s(d.agent)} utilise une ancienne liste d’outils de Pono`,
          `${s(d.agent)} uses an old list of Pono’s tools`,
        ),
        why: w(
          "Ton assistant utilise une ancienne liste d'outils : retire-le et ajoute-le de nouveau avec la même adresse.",
          'Your assistant uses an old list of tools: remove it and add it again with the same address.',
        ),
        gestures: [{ ...look, label: w('Recréer le connecteur', 'Reconnect it') }],
      };
    case 'key_missing': {
      const payments = d.need === 'payments';
      return {
        ...base,
        tone: 'warning',
        kind: w('Clé manquante', 'Missing key'),
        title: payments
          ? w(
              `${pf} : le paiement attend la clé du service de paiement`,
              `${pe}: payments are waiting for the payment service key`,
            )
          : w(
              `${pf} : le formulaire de contact attend une clé d’emails`,
              `${pe}: the contact form is waiting for an email key`,
            ),
        why: w(
          'Le projet en a besoin pour fonctionner en production. Donne-la dans ses variables.',
          'The project needs it to work in production. Set it in its variables.',
        ),
        notes: d.example
          ? [{ label: w('Par exemple', 'For example'), text: s(d.example), mono: true }]
          : [],
        gestures: [{ ...look, label: w('Donner la clé', 'Give the key') }],
      };
    }
    case 'task_to_decide': {
      const args = (verdict: string) => ({ projectId: item.projectId, number: d.number, verdict });
      const post = `/v1/projects/${item.projectId ?? ''}/tasks/${n}/decide`;
      return {
        ...base,
        tool: null,
        view: 'task',
        tone: 'warning',
        kind: w('Tâche à décider', 'Task to decide'),
        title: w(
          `${pf} : la tâche n° ${n}${quoted('fr')} est faite, à toi de décider`,
          `${pe}: task #${n}${quoted('en')} is done, your call`,
        ),
        why: w(
          "L'agent l'a faite et les vérifications sont passées. Accepte-la, renvoie-la avec un mot, ou garde-la pour plus tard.",
          'The agent did it and the checks passed. Accept it, send it back with a note, or keep it for later.',
        ),
        notes: [
          ...(d.note
            ? [{ label: w("Ce que l'agent a laissé", 'What the agent left'), text: s(d.note) }]
            : []),
          ...(d.doubts ? [{ label: w('Doutes', 'Doubts'), text: s(d.doubts) }] : []),
        ],
        gestures: [
          {
            id: 'accept',
            label: w('Accepter', 'Accept'),
            primary: true,
            post,
            body: { verdict: 'accept' },
            done: w('Tâche acceptée', 'Task accepted'),
            tool: { name: 'decide_task', args: args('accept') },
          },
          {
            id: 'later',
            label: w('Plus tard', 'Later'),
            post,
            body: { verdict: 'later' },
            done: w('Gardée pour plus tard', 'Kept for later'),
            tool: { name: 'decide_task', args: args('later') },
          },
          openTask(item.projectId, d.number),
        ],
      };
    }
    case 'task_handed_back':
      return {
        ...base,
        tool: null,
        tone: 'warning',
        kind: w('Tâche rendue', 'Task handed back'),
        title: w(
          `${pf} : la tâche n° ${n}${quoted('fr')} t'a été rendue`,
          `${pe}: task #${n}${quoted('en')} was handed back to you`,
        ),
        why: w(
          "L'agent s'est arrêté. Lève ce qui bloque, puis redonne-la à la routine.",
          'The agent stopped. Clear what blocks it, then give it back to the routine.',
        ),
        notes: d.note
          ? [{ label: w("Ce que l'agent a laissé", 'What the agent left'), text: s(d.note) }]
          : [],
        gestures: [
          {
            id: 'retry',
            label: w('La redonner à la routine', 'Give it back to the routine'),
            primary: true,
            post: `/v1/projects/${item.projectId ?? ''}/tasks/${n}/retry`,
            done: w(
              'Redonnée : elle repart au prochain créneau.',
              'Given back: it runs in the next slot.',
            ),
          },
          openTask(item.projectId, d.number),
        ],
      };
    case 'launch_paused':
      return {
        ...base,
        tone: 'failing',
        kind: w('Lancements suspendus', 'Launches paused'),
        title: w(`${pf} : Pono a suspendu les lancements`, `${pe}: Pono paused launches`),
        why: w(
          "Trois lancements de suite ont échoué. Pono ne lance plus rien sur ce projet tant que tu n'as pas regardé le journal et repris.",
          'Three launches in a row failed. Pono launches nothing more on this project until you look at the journal and resume.',
        ),
        gestures: [
          {
            id: 'resume',
            label: w('Reprendre les lancements', 'Resume launches'),
            primary: true,
            post: `/v1/projects/${item.projectId ?? ''}/launch/resume`,
            done: w('Lancements repris', 'Launches resumed'),
          },
          {
            id: 'journal',
            label: w('Voir le journal', 'Open the journal'),
            href: `/projects/${item.projectId ?? ''}#journal`,
          },
        ],
      };
    case 'minutes_warning':
      return {
        ...base,
        tone: 'warning',
        kind: w('Minutes bientôt épuisées', 'Minutes running low'),
        title: w(
          `${pf} : ${s(d.used)} min de sandbox sur ${s(d.limit)} ce mois-ci`,
          `${pe}: ${s(d.used)} of ${s(d.limit)} sandbox minutes this month`,
        ),
        why: w(
          '80 % des minutes du mois sont prises. À 100 %, Pono ne lance plus rien et met les sandboxes en veille.',
          "80 % of the month's minutes are used. At 100 %, Pono launches nothing more and puts the sandboxes to sleep.",
        ),
        gestures: [{ ...look, label: w('Voir la consommation', 'See usage') }],
      };
    case 'minutes_reached':
      return {
        ...base,
        tone: 'failing',
        kind: w('Minutes épuisées', 'Minutes spent'),
        title:
          d.tokens !== undefined && d.tokens !== null
            ? w('Le plafond de jetons du mois est atteint', "This month's token ceiling is reached")
            : w(
                `${pf} : les minutes de sandbox du mois sont épuisées`,
                `${pe}: this month's sandbox minutes are spent`,
              ),
        why: w(
          'Pono ne lance plus rien et a mis les sandboxes en veille. Relève ton plafond dans Consommation, change de forfait, ou attends le mois prochain.',
          'Pono launches nothing more and put the sandboxes to sleep. Raise your ceiling in Usage, change plan, or wait for next month.',
        ),
        gestures: [{ ...look, label: w('Voir la consommation', 'See usage') }],
      };
    case 'task_due_soon':
      return {
        ...base,
        tool: null,
        tone: 'warning',
        kind: w('Échéance proche', 'Due soon'),
        title: w(
          `${pf} : la tâche n° ${n}${quoted('fr')} est pour le ${day(s(d.due), 'fr-FR')} et n'est pas finie`,
          `${pe}: task #${n}${quoted('en')} is due on ${day(s(d.due), 'en-GB')} and is not done`,
        ),
        why: w(
          'Son échéance arrive dans deux jours au plus. Décale-la, ou donne-lui le premier rang.',
          'It is due within two days. Move its date, or give it the first rank.',
        ),
        gestures: [{ ...openTask(item.projectId, d.number), primary: true }],
      };
    case 'outside_proposal': {
      const post = (verdict: string) => `/v1/outside/proposals/${s(d.proposal)}/${verdict}`;
      return {
        ...base,
        tone: 'warning',
        kind: w('Appel proposé', 'Proposed call'),
        title: w(`Appeler ${s(d.tool)} sur ${s(d.server)}`, `Call ${s(d.tool)} on ${s(d.server)}`),
        why: w(
          "Le droit de ce serveur est « Proposer » : rien ne part sans toi. Autorise, et Pono fait l'appel maintenant ; refuse, et rien ne se passe.",
          "This server's right is “Propose”: nothing goes without you. Allow it and Pono makes the call now; decline and nothing happens.",
        ),
        tool: s(d.server) || null,
        notes: [
          {
            label: w('Ce qui serait envoyé', 'What would be sent'),
            text: s(d.arguments || '{}'),
            mono: true,
          },
          ...(d.task !== null && d.task !== undefined
            ? [{ label: w('Pour la tâche', 'For task'), text: `#${s(d.task)}` }]
            : []),
        ],
        gestures: [
          {
            id: 'approve',
            label: w('Autoriser cet appel', 'Allow this call'),
            primary: true,
            post: post('approve'),
            done: w('Appel fait', 'Call made'),
            failed: w("L'appel a échoué : regarde le journal", 'The call failed: see the journal'),
          },
          {
            id: 'decline',
            label: w('Refuser', 'Decline'),
            post: post('decline'),
            done: w('Appel refusé', 'Call declined'),
          },
        ],
      };
    }
    case 'loop_proposal': {
      const post = (g: string) => `/v1/loops/signals/${s(d.signal)}/${g}`;
      const said = d.said && d.saidEn ? w(s(d.said), s(d.saidEn)) : w(title, title);
      const dismiss: Gesture = {
        id: 'dismiss',
        label: w('Ignorer cette fois', 'Dismiss this time'),
        post: post('dismiss'),
        done: w('Ignoré cette fois', 'Dismissed this time'),
      };
      const loopNote: Note[] = d.loopName
        ? [{ label: w('Boucle', 'Loop'), text: s(d.loopName) }]
        : [];
      if (d.action === 'rollback')
        return {
          ...base,
          tone: 'warning',
          kind: w('Proposé par une boucle', 'Proposed by a loop'),
          title: w(
            `${pf} : la mise en ligne n° ${s(d.release)} a cassé la production`,
            `${pe}: release #${s(d.release)} broke production`,
          ),
          why: w(
            "Dans l'heure après cette mise en ligne, la production a cessé de répondre ou de nouvelles erreurs sont arrivées. Revenir remet la version d'avant en ligne ; la suivante l'annulera.",
            'In the hour after this release, production stopped answering or new errors arrived. Going back puts the previous version online; the next release undoes it.',
          ),
          gestures: [
            {
              id: 'rollback',
              label: w('Revenir à la version précédente', 'Go back to the previous version'),
              primary: true,
              post: post('rollback'),
              done: w('Version précédente remise en ligne', 'Previous version back online'),
            },
            dismiss,
          ],
        };
      if (d.action === 'call')
        return {
          ...base,
          tool: s(d.callServer) || null,
          tone: 'warning',
          kind: w('Proposé par une boucle', 'Proposed by a loop'),
          title: w(`${pf} : ${said.fr}`, `${pe}: ${said.en}`),
          why: w(
            "Une de tes boucles veut appeler un outil de ton serveur MCP. Le droit de ce serveur s'applique toujours.",
            "One of your loops wants to call a tool of your MCP server. That server's right still applies.",
          ),
          notes: [
            ...loopNote,
            {
              label: w('Outil', 'Tool'),
              text: `${s(d.callServer)} · ${s(d.callTool)}`,
              mono: true,
            },
          ],
          gestures: [
            {
              id: 'act',
              label: w('Appeler', 'Call'),
              primary: true,
              post: post('act'),
              done: w('Appel fait', 'Call made'),
            },
            dismiss,
          ],
        };
      return {
        ...base,
        tone: 'warning',
        kind: w('Proposé par une boucle', 'Proposed by a loop'),
        title: w(`${pf} : ${said.fr}`, `${pe}: ${said.en}`),
        why: w(
          "Une boucle l'a vu passer son seuil. En faire une tâche la donne à l'agent pour le prochain créneau ; ignorer la ferme jusqu'à la prochaine fois.",
          'A loop saw it pass its threshold. Making it a task gives it to the agent for the next window; dismissing closes it until next time.',
        ),
        notes: [
          ...loopNote,
          ...(Number(d.occurrences ?? 0) > 1
            ? [{ label: w('Vu', 'Seen'), text: `${s(d.occurrences)} ×` }]
            : []),
        ],
        gestures: [
          {
            id: 'task',
            label: w('En faire une tâche', 'Make it a task'),
            primary: true,
            post: post('task'),
            done: MADE,
          },
          { ...ALWAYS, post: post('always') },
          dismiss,
        ],
      };
    }
    case 'business_proposal': {
      const post = (g: string) => `/v1/business/proposals/${s(d.proposal)}/${g}`;
      const text = proposal(s(d.kind), d);
      return {
        ...base,
        tone: 'warning',
        kind: w('Proposé par la semaine', 'Proposed by the week'),
        title: w(`${pf} : ${text.fr}`, `${pe}: ${text.en}`),
        why: w(
          "Lu dans les ventes et les visites de la semaine passée. En faire une tâche la donne à l'agent ; Pono ne la lance jamais seul.",
          "Read in last week's sales and visits. Making it a task gives it to the agent; Pono never launches it alone.",
        ),
        gestures: [
          {
            id: 'task',
            label: w('En faire une tâche', 'Make it a task'),
            primary: true,
            post: post('task'),
            done: MADE,
          },
          { ...ALWAYS, post: post('always') },
          { id: 'dismiss', label: LET_GO, post: post('dismiss'), done: LET_GO_DONE },
        ],
      };
    }
    case 'note_proposal': {
      const post = (g: string) => `/v1/notes/${s(d.note)}/${g}`;
      return {
        ...base,
        tool: null,
        tone: 'warning',
        kind: w('Note pour les consignes', 'Note for the instructions'),
        title: w(
          `${pf} : note proposée pour les consignes, « ${s(d.text)} »`,
          `${pe}: note proposed for the instructions, “${s(d.text)}”`,
        ),
        why: w(
          "L'agent l'a appris sur sa dernière tâche. Ajoutée aux consignes du projet, la prochaine tâche la lira.",
          "The agent learnt it on its last task. Added to the project's instructions, the next task reads it.",
        ),
        gestures: [
          {
            id: 'accept',
            label: w('Ajouter aux consignes', 'Add to the instructions'),
            primary: true,
            post: post('accept'),
            done: w('Ajoutée aux consignes du projet', "Added to the project's instructions"),
          },
          { id: 'dismiss', label: LET_GO, post: post('dismiss'), done: LET_GO_DONE },
        ],
      };
    }
    case 'brief_to_validate':
      return {
        ...base,
        tool: null,
        tone: 'warning',
        kind: w('Fiche à valider', 'Brief to validate'),
        title: item.projectName
          ? w(`${pf} : nouvelle fiche, « ${s(d.idea)} »`, `${pe}: new brief, “${s(d.idea)}”`)
          : w(`Une idée à cadrer : « ${s(d.idea)} »`, `An idea to frame: “${s(d.idea)}”`),
        why: w(
          'Ton IA a résumé l’idée en une fiche : pour qui, ce qu’on doit pouvoir y faire, la réussite. Relis-la, corrige-la si besoin, puis valide : rien n’est lancé avant.',
          'Your AI summed up the idea in a brief: who it is for, what people must be able to do, how it works. Read it, correct it if needed, then validate: nothing is launched before.',
        ),
        notes: [{ label: w('Usages', 'Uses'), text: s(d.uses) }],
        gestures: [
          {
            id: 'open',
            label: w('Relire la fiche', 'Read the brief'),
            primary: true,
            href: item.href,
          },
          {
            id: 'drop',
            label: w('Laisser', 'Let go'),
            post: `/v1/briefs/${s(d.brief)}/drop`,
            done: w('Laissé', 'Let go'),
          },
        ],
      };
    case 'plan_to_validate':
      return {
        ...base,
        tool: null,
        tone: 'warning',
        kind: w('Plan à valider', 'Plan to validate'),
        title: w(
          `${pf} : plan proposé, ${s(d.tasks)} tâches pour ${s(d.uses)} usages`,
          `${pe}: plan proposed, ${s(d.tasks)} tasks for ${s(d.uses)} uses`,
        ),
        why: w(
          'Ton IA a découpé la fiche en tâches, chacune liée à un usage. Relis-le par usage, décoche ce qui attendra, puis valide : Pono écrit le plan dans une PR et donne les tâches à la routine.',
          'Your AI split the brief into tasks, each tied to a use. Read it by use, untick what will wait, then validate: Pono writes the plan in a pull request and gives the tasks to the routine.',
        ),
        gestures: [
          {
            id: 'open',
            label: w('Relire le plan', 'Read the plan'),
            primary: true,
            href: item.href,
          },
          {
            id: 'drop',
            label: w('Laisser', 'Let go'),
            post: `/v1/plans/${s(d.plan)}/drop`,
            done: w('Laissé', 'Let go'),
          },
        ],
      };
    case 'quota_warning': {
      const ratio = Number(d.ratio ?? 0);
      const percent = String(Math.round(ratio * 100));
      const tool = toolName(s(d.provider));
      const subject = s(d.subject || d.provider);
      const meter = meterOf(s(d.meter));
      const over = ratio >= 1;
      return {
        ...base,
        view: 'quota',
        tone: 'warning',
        kind: over
          ? w('Palier gratuit dépassé', 'Free tier exceeded')
          : w('Palier gratuit bientôt plein', 'Free tier nearly full'),
        title: over
          ? w(
              `${tool} · ${subject} : ${meter.fr.toLocaleLowerCase('fr')} au-delà du palier gratuit (${percent} %)`,
              `${tool} · ${subject}: ${meter.en.toLocaleLowerCase('en')} past the free tier (${percent} %)`,
            )
          : w(
              `${tool} · ${subject} : ${meter.fr.toLocaleLowerCase('fr')} à ${percent} % du palier gratuit`,
              `${tool} · ${subject}: ${meter.en.toLocaleLowerCase('en')} at ${percent} % of the free tier`,
            ),
        why: w(
          "Cet outil arrive au bout de ce qu'il offre gratuitement. Au-delà, il ralentit, coupe ou facture, selon son offre. Choisis : une offre payante chez lui, ou une tâche qui consomme moins.",
          'This tool is near the end of what it offers for free. Past it, it slows down, stops or charges, depending on its plan. Choose: a paid plan there, or a task that uses less.',
        ),
        gestures: [{ ...look, label: w('Voir les choix', 'See the choices') }],
      };
    }
  }
}

/** The decision for an assistant, in English (it speaks the person's language): line, why, tools. */
export function sentenceOf(item: TodoItem): string {
  const d = decisionOf(item);
  const tools = [...new Set(d.gestures.flatMap((g) => (g.tool ? [g.tool.name] : [])))];
  const notes = d.notes.map((n) => `${n.label.en}: ${n.text}`).join('; ');
  return [
    `${d.title.en}.`,
    notes ? `${notes}.` : '',
    d.why.en,
    tools.length ? `Tools: ${tools.join(', ')}.` : 'The person does it in the console.',
  ]
    .filter(Boolean)
    .join(' ');
}
