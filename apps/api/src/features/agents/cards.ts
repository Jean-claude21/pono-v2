import type { DeskView } from '../desk/index.js';
import { measureOf } from '../measures/catalog.js';
import type { PlanningView } from '../planning/index.js';
import type { TaskView } from '../tasks/index.js';
import type { TodoItem } from '../todo/index.js';
import { sayItem } from '../todo/index.js';

/**
 * Cards in the chat (086, D-092): one view for the desk, what waits, a task and the plan. Hosts that
 * show apps (MCP Apps, ChatGPT) draw it with its buttons; every other assistant reads the same facts
 * in the tool's text, with the tool to call for each gesture. A button calls a Pono tool with the
 * person's gesture, never more than the text allows.
 */

export const CARD_VIEW_URI = 'ui://pono/card.html';
export const CARD_VIEW_URI_OPENAI = 'ui://pono/card.skybridge.html';

export type Tone = 'healthy' | 'active' | 'warning' | 'failing' | 'idle';

export interface CardAction {
  label: string;
  /** The Pono tool the button calls, with its arguments. */
  tool: string;
  args: Record<string, unknown>;
}
export interface CardItem {
  text: string;
  sub?: string;
  tone?: Tone;
  href?: string;
  actions?: CardAction[];
}
export interface Card {
  title: string;
  lead?: string;
  tone?: Tone;
  sections: { title: string; items: CardItem[]; empty?: string }[];
  open?: { label: string; href: string };
}

const KIND_TONE: Partial<Record<TodoItem['kind'], Tone>> = {
  release_not_live: 'failing',
  rollback_requested: 'failing',
  production_rolled_back: 'failing',
  launch_paused: 'failing',
  minutes_reached: 'failing',
};

/** A decision in the person's words, for the card (the text keeps the assistant's sentence). */
export function phrase(i: TodoItem): string {
  const p = i.projectName ?? 'Ton compte';
  const d = i.detail as Record<string, unknown>;
  const n = String(d.number ?? '');
  const title = d.title ? ` « ${String(d.title)} »` : '';
  switch (i.kind) {
    case 'release_waiting':
      return `${p} : la mise en ligne n° ${n} attend ta validation`;
    case 'release_not_live':
      return `${p} : la dernière mise en ligne n'est pas servie en production`;
    case 'rollback_requested':
      return `${p} : un retour arrière est demandé`;
    case 'production_rolled_back':
      return `${p} : la production est revenue à la version d'avant`;
    case 'task_to_decide':
      return `${p} : la tâche n° ${n}${title} est faite, à toi de décider`;
    case 'task_handed_back':
      return `${p} : la tâche n° ${n}${title} t'a été rendue`;
    case 'task_due_soon':
      return `${p} : la tâche n° ${n}${title} est pour bientôt et n'est pas finie`;
    case 'launch_paused':
      return `${p} : Pono a arrêté les lancements après plusieurs échecs`;
    case 'key_missing':
      return `${p} : une clé manque dans les variables du projet`;
    case 'minutes_warning':
      return 'Tes minutes de sandbox sont bientôt épuisées';
    case 'minutes_reached':
      return 'Tes minutes de sandbox sont épuisées ce mois-ci';
    case 'agent_stale':
      return `${String(d.agent ?? 'Ton IA')} utilise une ancienne liste d'outils de Pono`;
    case 'outside_proposal':
      return `${p} : un appel à ${String(d.server ?? 'un outil')} attend ton accord`;
    case 'loop_proposal':
      if (d.action === 'call')
        return `${p} : ${String(d.title ?? '')} (appeler « ${String(d.callTool ?? '')} »)`;
      return d.action === 'rollback'
        ? `${p} : la mise en ligne n° ${String(d.release ?? '')} a cassé la production`
        : `${p} : ${String(d.title ?? '')}`;
    case 'business_proposal':
      return `${p} : une proposition de la semaine`;
    case 'note_proposal':
      return `${p} : note proposée pour les consignes, « ${String(d.text ?? '')} »`;
    case 'quota_warning':
      return `${String(d.provider ?? '')} à ${Math.round(Number(d.ratio ?? 0) * 100)} % du palier gratuit${d.subject ? ` (${String(d.subject)})` : ''}`;
    default:
      return sayItem(i);
  }
}

/** A decision as a card line: its sentence, and the buttons a chat may press for it. */
function decisionItem(i: TodoItem, base: string, chatRelease = false): CardItem {
  const d = i.detail as Record<string, unknown>;
  const actions: CardAction[] =
    // 087: a waiting release, once the person lets a chat decide it (D-093).
    i.kind === 'release_waiting' && chatRelease && i.projectId
      ? [
          {
            label: 'Mettre en ligne',
            tool: 'decide_release',
            args: { projectId: i.projectId, number: d.number, verdict: 'approve' },
          },
          {
            label: 'Refuser',
            tool: 'decide_release',
            args: { projectId: i.projectId, number: d.number, verdict: 'decline' },
          },
        ]
      : i.kind === 'task_to_decide' && i.projectId
        ? [
            {
              label: 'Accepter',
              tool: 'decide_task',
              args: { projectId: i.projectId, number: d.number, verdict: 'accept' },
            },
            {
              label: 'Plus tard',
              tool: 'decide_task',
              args: { projectId: i.projectId, number: d.number, verdict: 'later' },
            },
          ]
        : [];
  return {
    text: phrase(i),
    tone: KIND_TONE[i.kind] ?? 'warning',
    href: `${base}${i.href}`,
    ...(actions.length ? { actions } : {}),
  };
}

export function decisionsCard(items: TodoItem[], base: string, chatRelease = false): Card {
  return {
    title: 'À décider',
    lead: items.length
      ? `${items.length} chose(s) t'attendent, de la plus pressée à la moins pressée.`
      : 'Rien ne t’attend.',
    tone: items.length ? 'warning' : 'healthy',
    sections: [
      { title: 'En attente', items: items.map((i) => decisionItem(i, base, chatRelease)) },
    ],
    open: { label: 'Ouvrir À décider', href: `${base}/decide` },
  };
}

/** A project's state (healthy, active, warning, failing, idle) is already a tone. */
const PROJECT_STATE: Record<string, string> = {
  healthy: 'en ligne',
  active: 'en cours',
  warning: 'à surveiller',
  failing: 'en panne',
  idle: 'au repos',
};

export function deskCard(d: DeskView, base: string, chatRelease = false): Card {
  const away = [
    ...d.away.done.map((t) => ({ t, sub: 'faite, à valider', tone: 'healthy' as Tone })),
    ...d.away.tried.map((t) => ({ t, sub: 'essayée', tone: 'active' as Tone })),
    ...d.away.handedBack.map((t) => ({ t, sub: 'rendue', tone: 'warning' as Tone })),
  ];
  const missing = [
    !d.autonomy.sandbox && { text: 'Donner un sandbox à un projet', href: `${base}/servers` },
    !d.autonomy.window && { text: 'Choisir un créneau de travail', href: `${base}/windows` },
    d.autonomy.tools === 0 && { text: 'Brancher tes outils', href: `${base}/connections` },
  ].filter(Boolean) as CardItem[];
  return {
    title: 'Bureau',
    lead: d.decisions.length
      ? `${d.decisions.length} chose(s) attendent ta décision.`
      : 'Rien ne t’attend. Tout tourne.',
    tone: d.decisions.length ? 'warning' : 'healthy',
    sections: [
      {
        title: 'À décider',
        items: d.decisions.slice(0, 5).map((i) => decisionItem(i, base, chatRelease)),
        empty: 'Rien à décider.',
      },
      {
        title: 'Pendant ton absence',
        items: away.slice(0, 6).map(({ t, sub, tone }) => ({
          text: `${t.project} : #${t.number}${t.title ? ` « ${t.title} »` : ''}`,
          sub,
          tone,
        })),
        empty: 'Rien de neuf depuis hier.',
      },
      {
        title: 'Projets',
        items: d.projects.map((p) => ({
          text: p.name,
          sub: p.productionUrl ?? PROJECT_STATE[p.state] ?? '',
          tone: (p.state in PROJECT_STATE ? p.state : 'idle') as Tone,
          href: `${base}/projects/${p.id}`,
        })),
        empty: 'Aucun projet encore.',
      },
      ...(missing.length ? [{ title: 'Pour que ça avance sans toi', items: missing }] : []),
    ],
    open: { label: 'Ouvrir le Bureau', href: `${base}/` },
  };
}

const TASK_STATE: Record<string, string> = {
  ready: 'prête',
  scheduled: 'prévue',
  running: 'en cours',
  verifying: 'en vérification',
  to_decide: 'à décider',
  accepted: 'acceptée',
  returned: 'renvoyée',
  handed_back: 'rendue',
  later: 'plus tard',
};

const TASK_TONE: Record<string, Tone> = {
  to_decide: 'warning',
  running: 'active',
  verifying: 'active',
  handed_back: 'warning',
  accepted: 'healthy',
};

export function taskCard(task: TaskView, base: string): Card {
  const r = task.report;
  return {
    title: `${task.project} · ${task.ref} ${task.title}`,
    lead: `${TASK_STATE[task.state] ?? task.state}${task.attempts ? ` · ${task.attempts} essai(s)` : ''}`,
    tone: TASK_TONE[task.state] ?? 'idle',
    sections: [
      {
        title: 'Critères',
        items: task.criteria.map((c) => ({
          text: c.text,
          tone: c.done ? ('healthy' as Tone) : ('idle' as Tone),
        })),
        empty: 'Aucun critère écrit.',
      },
      {
        title: 'Rapport de l’agent',
        items: [
          r.done && { text: r.done, sub: 'Fait' },
          r.doubts && { text: r.doubts, sub: 'Doutes', tone: 'warning' as Tone },
          r.notDone && { text: r.notDone, sub: 'Non fait' },
        ].filter(Boolean) as CardItem[],
        empty: 'Pas encore de rapport.',
      },
      ...(task.state === 'to_decide'
        ? [
            {
              title: 'Ta décision',
              items: [
                {
                  text: 'Accepter le travail, ou le garder pour plus tard. Pour le renvoyer, dis ce qu’il faut changer.',
                  actions: [
                    {
                      label: 'Accepter',
                      tool: 'decide_task',
                      args: { projectId: task.projectId, number: task.number, verdict: 'accept' },
                    },
                    {
                      label: 'Plus tard',
                      tool: 'decide_task',
                      args: { projectId: task.projectId, number: task.number, verdict: 'later' },
                    },
                  ],
                },
              ],
            },
          ]
        : []),
    ],
    open: {
      label: 'Ouvrir la tâche',
      href: `${base}/projects/${task.projectId}?tache=${task.number}`,
    },
  };
}

const FAMILY: Record<string, string> = {
  safety: 'Sûreté',
  opinion: 'Architecture et stack',
  design: 'Design',
};

export interface SkillPreview {
  name: string;
  family: string;
  description: string;
  descriptionFr?: string | undefined;
  scope?: string | undefined;
  basedOn?: string | undefined;
  files?: Record<string, string> | undefined;
}

/**
 * A skill in the chat (114): what it is for, its files, the way to open it in Pono. Without a skill,
 * every skill by family, each one opening its page.
 */
export function skillCard(skills: SkillPreview[], base: string, one?: SkillPreview): Card {
  const open = (name: string) => `${base}/skills/${encodeURIComponent(name)}`;
  if (one) {
    const files = ['SKILL.md', ...Object.keys(one.files ?? {}).sort()];
    return {
      title: one.name,
      lead: one.descriptionFr ?? one.description,
      tone: 'active',
      sections: [
        {
          title: `${FAMILY[one.family] ?? one.family} · ${one.basedOn ? 'ta version' : one.scope === 'private' ? 'privé' : 'Pono'}`,
          items: files.slice(0, 12).map((f) => ({ text: f, href: open(one.name) })),
          ...(files.length > 12 ? { empty: '' } : {}),
        },
      ],
      open: { label: 'Ouvrir le skill dans Pono', href: open(one.name) },
    };
  }
  const families = [...new Set(skills.map((s) => s.family))];
  return {
    title: 'Skills',
    lead: `${skills.length} skills que ton IA peut suivre`,
    sections: families.map((f) => ({
      title: FAMILY[f] ?? f,
      items: skills
        .filter((s) => s.family === f)
        .map((s) => ({ text: s.name, sub: s.descriptionFr ?? s.description, href: open(s.name) })),
    })),
    open: { label: 'Ouvrir les skills dans Pono', href: `${base}/catalog#skills` },
  };
}

/**
 * Skills that would help with a task (118), for the person to decide: Pono's ones turn on in a pull
 * request with « Ajouter », « Non » drops one from the card; a directory one opens its review page in
 * Pono, where it is read before it is imported. Nothing is added without a click.
 */
export function suggestionCard(input: {
  task: string;
  projectId: string | null;
  pono: SkillPreview[];
  directory: { id: string; name: string; source: string; skill: string; installs: number }[];
  directoryAvailable: boolean;
  declined: string[];
  base: string;
}): Card {
  const again = (name: string): CardAction => ({
    label: 'Non',
    tool: 'get_skill',
    args: {
      task: input.task,
      ...(input.projectId ? { projectId: input.projectId } : {}),
      declined: [...input.declined, name],
    },
  });
  const installs = (n: number) =>
    n >= 1000 ? `${Math.round(n / 1000)} k installations` : `${n} installations`;
  return {
    title: 'Skills proposés',
    lead: `Pour « ${input.task} ». Rien n'est ajouté sans ton accord.`,
    tone: 'active',
    sections: [
      {
        title: 'Dans Pono',
        items: input.pono.map((s) => ({
          text: s.name,
          sub: s.descriptionFr ?? s.description,
          href: `${input.base}/skills/${encodeURIComponent(s.name)}`,
          ...(input.projectId
            ? {
                actions: [
                  {
                    label: 'Ajouter',
                    tool: 'set_skills',
                    args: { projectId: input.projectId, use: [s.name], off: [] },
                  },
                  again(s.name),
                ],
              }
            : {}),
        })),
        empty: 'Aucun skill de Pono ne correspond.',
      },
      {
        title: 'Annuaire public (skills.sh)',
        items: input.directory.map((d) => ({
          text: d.name,
          sub: `${d.source} · ${installs(d.installs)} · à lire dans Pono avant de l'importer`,
          href: `${input.base}/catalog?skill=${encodeURIComponent(d.id)}#skills`,
          actions: [again(d.id)],
        })),
        empty: input.directoryAvailable
          ? 'Rien de proche dans l’annuaire.'
          : 'L’annuaire ne répond pas pour l’instant.',
      },
    ],
    open: { label: 'Ouvrir les skills dans Pono', href: `${input.base}/catalog#skills` },
  };
}

/** The next seven days of the plan: what is due or starts, the windows, the pauses. */
export function planningCard(p: PlanningView, base: string): Card {
  const end = new Date(`${p.today}T00:00:00Z`);
  end.setUTCDate(end.getUTCDate() + 7);
  const horizon = end.toISOString().slice(0, 10);
  const soon = p.tasks.filter((t) => {
    const day = t.plan.due ?? t.plan.notBefore ?? t.plan.periodStart ?? null;
    return day !== null && day <= horizon && !['accepted', 'later'].includes(t.state);
  });
  const next = p.tasks.filter((t) => ['ready', 'scheduled'].includes(t.state)).slice(0, 5);
  const day = (t: TaskView) =>
    t.plan.due
      ? `pour le ${t.plan.due}`
      : t.plan.notBefore
        ? `pas avant le ${t.plan.notBefore}`
        : '';
  return {
    title: 'Planning',
    lead: `Aujourd’hui ${p.today}${p.timezone ? ` (${p.timezone})` : ''}.`,
    sections: [
      {
        title: 'Les 7 prochains jours',
        items: soon.map((t) => ({
          text: `${t.project} · ${t.ref} ${t.title}`,
          sub: day(t),
          tone: t.plan.due && t.plan.due <= p.today ? ('failing' as Tone) : ('idle' as Tone),
        })),
        empty: 'Rien de daté cette semaine.',
      },
      {
        title: 'Ce que l’agent prendra ensuite',
        items: next.map((t) => ({
          text: `${t.project} · ${t.ref} ${t.title}`,
          sub: TASK_STATE[t.state] ?? t.state,
        })),
        empty: 'Aucune tâche prête.',
      },
      {
        title: 'Créneaux',
        items: p.windows.map((w) => ({
          text: w.name,
          sub:
            w.startHour !== null && w.endHour !== null
              ? `${w.startHour} h – ${w.endHour} h`
              : (w.endsAt ?? ''),
          tone: w.enabled ? ('active' as Tone) : ('idle' as Tone),
        })),
        empty: 'Aucun créneau : Pono ne lance rien seul.',
      },
      ...(p.pauses.length
        ? [
            {
              title: 'Pauses',
              items: p.pauses.map((x) => ({
                text: `${x.startsOn} → ${x.endsOn}`,
                sub: x.note ?? '',
              })),
            },
          ]
        : []),
    ],
    open: { label: 'Ouvrir le Planning', href: `${base}/planning` },
  };
}

/** The view: draws `structuredContent.card`; its buttons call Pono's tools through the host. */
export const CARD_VIEW_HTML = `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Pono</title>
<style>
:root{--bg:#f8f6f2;--paper:#fff;--ink:#1d1c1a;--soft:#5f5c56;--line:#e3e1dc;--accent:#4553cf;
--ok:#1f7a4d;--run:#2f5f9e;--warn:#8a5a0e;--bad:#a3261c;--idle:#8a8f95;font-family:Geist,"Inter Tight",system-ui,sans-serif}
@media (prefers-color-scheme:dark){:root{--bg:#161615;--paper:#1f1f1e;--ink:#ecebe7;--soft:#a8a59f;--line:#2e2d2b;--accent:#8b93ff;
--ok:#5cc28e;--run:#7aa7e0;--warn:#d9a645;--bad:#e3715f;--idle:#6e7176}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);padding:14px;font-size:14px;line-height:1.45}
h1{font-size:17px;margin:0 0 2px}.lead{color:var(--soft);margin:0 0 12px}
section{background:var(--paper);border:1px solid var(--line);border-radius:10px;padding:10px 12px;margin-bottom:10px}
h2{font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:var(--soft);margin:0 0 6px;font-weight:600}
ul{list-style:none;margin:0;padding:0}li{padding:7px 0;border-top:1px solid var(--line)}li:first-child{border-top:0}
.row{display:flex;gap:8px;align-items:baseline}.dot{width:8px;height:8px;border-radius:50%;background:var(--idle);flex:none;transform:translateY(-1px)}
.healthy .dot{background:var(--ok)}.active .dot{background:var(--run)}.warning .dot{background:var(--warn)}.failing .dot{background:var(--bad)}
.sub{color:var(--soft);font-size:12.5px}.empty{color:var(--soft);font-size:13px;margin:0}
a{color:inherit}.acts{display:flex;gap:6px;margin:6px 0 0 16px;flex-wrap:wrap}
button{font:inherit;font-size:13px;font-weight:600;border-radius:7px;border:1px solid var(--line);background:var(--paper);color:var(--ink);padding:5px 10px;cursor:pointer}
button.p{background:var(--accent);border-color:var(--accent);color:#fff}button:disabled{opacity:.55;cursor:default}
.done{color:var(--ok);font-size:12.5px;margin-left:16px}.err{color:var(--bad);font-size:12.5px;margin-left:16px}
.open{display:inline-block;margin-top:2px;font-weight:600;color:var(--accent)}
</style></head><body><div id="root"></div>
<script>
function esc(s){return String(s==null?"":s).replace(/[&<>"]/g,function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]})}
var acts=[];var seq=1;var pending={};
function send(m,p){var id=++seq;window.parent.postMessage({jsonrpc:"2.0",id:id,method:m,params:p},"*");return id}
function callTool(name,args){
 if(window.openai&&window.openai.callTool)return window.openai.callTool(name,args);
 return new Promise(function(ok,ko){var id=send("tools/call",{name:name,arguments:args});pending[id]={ok:ok,ko:ko};
  setTimeout(function(){if(pending[id]){delete pending[id];ko(new Error("timeout"))}},20000)})}
function openLink(href){if(window.openai&&window.openai.openExternal)return window.openai.openExternal({href:href});
 send("ui/open-link",{url:href})}
function render(d){var c=d&&d.card;if(!c)return;acts=[];
 var h='<h1>'+esc(c.title)+'</h1>'+(c.lead?'<p class="lead">'+esc(c.lead)+'</p>':'');
 c.sections.forEach(function(s){h+='<section><h2>'+esc(s.title)+'</h2>';
  if(!s.items.length){h+='<p class="empty">'+esc(s.empty||"")+'</p></section>';return}
  h+='<ul>';s.items.forEach(function(i){h+='<li class="'+esc(i.tone||"idle")+'"><div class="row"><span class="dot"></span><span>'+
   (i.href?'<a href="#" data-href="'+esc(i.href)+'">'+esc(i.text)+'</a>':esc(i.text))+(i.sub?' <span class="sub">· '+esc(i.sub)+'</span>':'')+'</span></div>';
   if(i.actions&&i.actions.length){h+='<div class="acts">';i.actions.forEach(function(a,k){var n=acts.push(a)-1;
    h+='<button data-act="'+n+'"'+(k===0?' class="p"':'')+'>'+esc(a.label)+'</button>'});h+='</div>'}
   h+='</li>'});h+='</ul></section>'});
 if(c.open)h+='<a class="open" href="#" data-href="'+esc(c.open.href)+'">'+esc(c.open.label)+' →</a>';
 document.getElementById("root").innerHTML=h}
document.addEventListener("click",function(e){var t=e.target;
 var l=t.closest&&t.closest("[data-href]");if(l){e.preventDefault();openLink(l.getAttribute("data-href"));return}
 var b=t.closest&&t.closest("[data-act]");if(!b)return;var a=acts[+b.getAttribute("data-act")];
 var box=b.parentNode;Array.prototype.forEach.call(box.querySelectorAll("button"),function(x){x.disabled=true});
 callTool(a.tool,a.args).then(function(r){var bad=r&&(r.isError||(r.result&&r.result.isError));
  box.outerHTML=bad?'<p class="err">Refusé : regarde le message dans la conversation.</p>':'<p class="done">✓ '+esc(a.label)+' : fait.</p>'},
  function(){box.outerHTML='<p class="err">Pas de réponse : dis-le à ton IA, elle le fera.</p>'})});
window.addEventListener("message",function(e){var m=e.data||{};
 if(m.id&&pending[m.id]){var p=pending[m.id];delete pending[m.id];if(m.error)p.ko(m.error);else p.ok(m.result);return}
 if(m.method==="ui/notifications/tool-result"&&m.params)render(m.params.structuredContent);
 if(m.id===2&&m.result)window.parent.postMessage({jsonrpc:"2.0",method:"ui/notifications/initialized",params:{}},"*")});
send("ui/initialize",{appInfo:{name:"pono",version:"1"},appCapabilities:{},protocolVersion:"2025-11-21"});
if(window.openai&&window.openai.toolOutput)render(window.openai.toolOutput);
window.addEventListener("openai:set_globals",function(){if(window.openai)render(window.openai.toolOutput)});
</script></body></html>`;

const OP_FR: Record<string, string> = {
  eq: 'vaut',
  lt: 'passe sous',
  lte: 'est au plus',
  gt: 'dépasse',
  gte: 'atteint',
};

type LoopCondition =
  | { kind: 'value'; measure?: string | undefined; op: string; value: number }
  | {
      kind: 'change';
      measure?: string | undefined;
      direction: 'down' | 'up';
      percent: number;
      compare: number;
    }
  | { kind: 'event'; signal: string; count: number }
  | { kind: 'all'; of: LoopCondition[] };

const measureFr = (id: string) => `« ${measureOf(id)?.name.fr ?? id} »`;
const days = (n: number) => `${n} jour${n > 1 ? 's' : ''}`;

/** A condition in words (123): the same sentence for every loop, from its path alone. */
export function conditionFr(
  c: LoopCondition,
  own: string,
  windowDays: number,
  windowed: boolean,
): string {
  if (c.kind === 'all')
    return c.of.map((x) => conditionFr(x, own, windowDays, windowed)).join(' et ');
  if (c.kind === 'event')
    return `${measureFr(own)} arrive${c.count > 1 ? ` ${c.count} fois ou plus` : ''}`;
  const m = measureFr(c.measure ?? own);
  const over = windowed ? ` sur ${days(windowDays)}` : '';
  if (c.kind === 'value') return `${m} ${OP_FR[c.op] ?? c.op} ${c.value}${over}`;
  const against =
    c.compare === 1 ? 'la période d’avant' : `la moyenne des ${c.compare} périodes d’avant`;
  return `${m}${over} ${c.direction === 'down' ? 'baisse' : 'monte'} de ${c.percent} % ou plus par rapport à ${against}`;
}

/** A loop's name, sentence and test in French: Pono's from its file, the person's from its path. */
function loopFr(l: LoopCardInput): { name: string; when: string; test: string } {
  const n = l.threshold ? String(l.threshold.value) : '';
  const when = l.says
    ? l.says.fr.replace('{n}', n)
    : conditionFr(l.path.condition, l.path.measure, l.path.windowDays, l.path.windowed);
  return { name: l.name.fr, when, test: l.test?.fr ?? `${when} ?` };
}

const LEVEL_FR: Record<string, string> = {
  observe: 'Observer',
  propose: 'Proposer',
  act_window: 'Agir dans un créneau',
  act_alone: 'Agir seul',
};
const RHYTHM_FR: Record<string, string> = {
  hourly: 'lu chaque heure',
  daily: 'lu chaque jour',
  webhook: 'dès que la source le dit',
  weekly: 'lu le lundi matin',
};

export interface LoopCardInput {
  id: string;
  name: { fr: string; en: string };
  says: { fr: string; en: string } | null;
  test: { fr: string; en: string } | null;
  path: {
    measure: string;
    windowed: boolean;
    windowDays: number;
    condition: LoopCondition;
    projects: string[] | null;
  };
  threshold?: { value: number } | null;
  source?: string;
  trigger: string;
  action: string;
  /** 125: the tool it calls. */
  call?: { server: string; tool: string } | null;
  level: string;
  providers: string[];
  history: { at: string; project: string | null; title: string; resolved: boolean }[];
  month: { fired: number; projects: number };
}

/** Whether a loop reads something now: a linked tool, or Pono's own records (121). */
const watches = (l: LoopCardInput) => l.providers.length > 0 || l.source === 'pono';

/** The loop's « then », by level: what Pono does when it fires. */
function loopThen(l: LoopCardInput): string {
  const rollback = l.action === 'rollback';
  if (l.action === 'call' && l.call) {
    const what = `« ${l.call.tool} » sur ${l.call.server}`;
    if (l.level === 'propose') return `propose d’appeler ${what}, dans À décider`;
    if (l.level === 'act_window')
      return `appelle ${what} ; le droit de ce serveur décide (proposer attend ton accord)`;
  }
  switch (l.level) {
    case 'propose':
      return rollback
        ? 'propose de revenir à la version précédente, dans À décider'
        : 'propose d’en faire une tâche, dans À décider';
    case 'act_window':
      return rollback
        ? 'revient à la version précédente si un créneau est ouvert'
        : 'en fait une tâche, faite au prochain créneau';
    case 'act_alone':
      return 'revient seul à la version précédente, une fois, et te le dit';
    default:
      return 'le note : tu le vois dans les signaux et tes chats';
  }
}

const SOURCE_FR: Record<string, string> = {
  hosting: 'ton hébergeur',
  code_host: 'ton hébergeur de code',
  analytics: 'ton outil de statistiques',
  errors: 'ton outil de suivi des erreurs',
  sales: 'ton outil de paiement',
  pono: 'Pono',
};

/**
 * A loop drawn from the person's words, checked by Pono (122): yes with its sentence and the link to
 * validate it in Pono; a tool to connect first; or no, with the closest measures Pono can read.
 */
export function pathProposalCard(
  f:
    | {
        verdict: 'yes' | 'missing_tool';
        measure: { id: string; source: string; providers: string[] };
        link: string;
        connect?: string | undefined;
      }
    | { verdict: 'no'; reason: string; closest: { id: string; name: { fr: string } }[] },
  input: {
    name: string;
    measure: string;
    condition: LoopCondition;
    windowDays: number;
    rhythm: string;
    projects?: string[] | null | undefined;
    level?: string | undefined;
    action?: string | undefined;
    call?: { server: string; tool: string } | undefined;
  } | null,
  projects: number,
): Card {
  // 125: the tool to call is missing, or its server lets Pono only read.
  const CALL_NO: Record<string, string> = {
    call_server: 'Ce serveur MCP n’est pas relié à Pono : ajoute-le dans Outils, puis redemande.',
    call_tool: 'Ce serveur n’a pas cet outil : choisis un outil qu’il propose.',
    call_refused:
      'Ce serveur ne laisse que lire : cet outil change quelque chose. Donne-lui le droit de proposer ou d’agir dans Outils.',
  };
  if (f.verdict === 'no' && CALL_NO[f.reason])
    return {
      title: 'Pono ne peut pas appeler cet outil',
      lead: CALL_NO[f.reason]!,
      tone: 'idle',
      sections: [],
    };
  if (f.verdict === 'no')
    return {
      title: 'Pono ne sait pas lire ça',
      lead:
        f.reason === 'invalid'
          ? 'La boucle est incomplète : il faut une mesure, une condition et une valeur.'
          : 'Aucune mesure de Pono ne correspond. Voici les plus proches qu’il sait lire.',
      tone: 'idle',
      sections: [
        {
          title: 'Mesures lisibles',
          items: f.closest.slice(0, 6).map((m) => ({ text: m.name.fr, sub: m.id })),
          empty: 'Relie un outil pour que Pono lise ses chiffres.',
        },
      ],
    };
  const one: LoopCardInput = {
    id: 'new',
    name: { fr: input!.name, en: input!.name },
    says: null,
    test: null,
    source: f.measure.source,
    path: {
      measure: input!.measure,
      windowed: measureOf(input!.measure)?.windowed ?? true,
      windowDays: input!.windowDays,
      condition: input!.condition,
      projects: input!.projects ?? null,
    },
    trigger: input!.rhythm,
    action: input!.action ?? 'task',
    call: input!.call ?? null,
    level: input!.level ?? 'propose',
    providers: f.measure.providers,
    history: [],
    month: { fired: 0, projects: 0 },
  };
  const fr = loopFr(one);
  const scope = one.path.projects
    ? `${one.path.projects.length} projet${one.path.projects.length > 1 ? 's' : ''}`
    : `tous les projets (${projects})`;
  const lines: CardItem[] = [
    { text: `Quand ${fr.when}`, sub: RHYTHM_FR[one.trigger] ?? one.trigger },
    { text: `Alors Pono ${loopThen(one)}` },
    { text: `Jusqu’où : ${LEVEL_FR[one.level] ?? one.level}` },
    { text: `Sur : ${scope}` },
  ];
  if (f.verdict === 'missing_tool')
    return {
      title: `Boucle possible : ${fr.name}`,
      lead: `Pono saura la lire dès que ${SOURCE_FR[f.measure.source] ?? f.measure.source} sera relié. Relie-le, puis valide la boucle dans Pono.`,
      tone: 'warning',
      sections: [
        { title: 'La boucle', items: lines },
        {
          title: 'Avant',
          items: [
            {
              text: 'Relier l’outil',
              sub: 'MCP officiel d’abord, sinon une clé',
              href: f.connect ?? '/connections',
              tone: 'warning',
            },
          ],
        },
      ],
      open: { label: 'Vérifier et valider dans Pono', href: f.link },
    };
  return {
    title: `Boucle proposée : ${fr.name}`,
    lead: 'Pono sait la lire. Rien n’est enregistré : vérifie-la dans Pono, corrige un mot si besoin, puis valide.',
    tone: 'active',
    sections: [{ title: 'La boucle', items: lines }],
    open: { label: 'Vérifier et valider dans Pono', href: f.link },
  };
}

/**
 * The loops as cards (119): without an id, every loop as its sentence; with one, its sentence, its
 * circuit with the last run lit, and its last 30 days. Changing a level stays in the console.
 */
export function loopsCard(
  loops: LoopCardInput[],
  projects: number,
  base: string,
  id?: string,
  templates: { id: string; name: { fr: string }; description: { fr: string } }[] = [],
): Card {
  const sentence = (l: LoopCardInput) => {
    const fr = loopFr(l);
    const from = l.providers.length
      ? l.providers.join(', ')
      : watches(l)
        ? 'Pono'
        : 'sa source (pas reliée)';
    const scope = l.path.projects
      ? `${l.path.projects.length} projet${l.path.projects.length > 1 ? 's' : ''}`
      : `tous les projets (${projects})`;
    return `Quand ${from} dit que ${fr.when}, alors Pono ${loopThen(l)}. Jusqu’où : ${LEVEL_FR[l.level] ?? l.level}. Sur : ${scope}.`;
  };
  const one = id ? loops.find((l) => l.id === id) : undefined;
  if (!one)
    return {
      title: 'Boucles',
      lead: `${loops.length} boucles · ${loops.filter(watches).length} surveillent · ${loops.filter((l) => !watches(l)).length} attendent leur source.`,
      tone: 'active',
      sections: [
        {
          title: 'Ce que Pono surveille',
          items: loops.map((l) => ({
            text: loopFr(l).name,
            sub: sentence(l),
            tone: watches(l) ? ('healthy' as const) : ('idle' as const),
            href: `${base}/loops?loop=${l.id}`,
          })),
        },
        // 120: a template proposed in the chat opens in Pono, where the person applies it.
        ...(templates.length
          ? [
              {
                title: 'Modèles à appliquer dans Pono',
                items: templates.map((t) => ({
                  text: t.name.fr,
                  sub: t.description.fr,
                  href: `${base}/loops?template=${t.id}#loop-templates-title`,
                })),
              },
            ]
          : []),
      ],
      open: { label: 'Ouvrir la carte des boucles', href: `${base}/loops` },
    };
  const fr = loopFr(one);
  const last = one.history[0];
  const lit = (on: boolean): Tone => (on ? 'active' : 'idle');
  return {
    title: `Boucle : ${fr.name}`,
    lead: sentence(one),
    tone: watches(one) ? 'healthy' : 'idle',
    sections: [
      {
        title: last
          ? `Le circuit · dernier passage le ${last.at.slice(0, 10)}`
          : 'Le circuit · jamais déclenchée',
        items: [
          {
            text: `Source : ${one.providers.join(', ') || (watches(one) ? 'Pono' : 'pas reliée')}`,
            sub: RHYTHM_FR[one.trigger] ?? one.trigger,
            tone: watches(one) ? 'healthy' : 'idle',
          },
          {
            text: `Test : ${fr.test}`,
            sub: last ? 'non, la dernière fois' : 'oui jusqu’ici',
            tone: lit(!!last),
          },
          {
            text:
              one.action === 'rollback'
                ? 'Action : retour arrière'
                : one.action === 'call' && one.call
                  ? `Action : appeler « ${one.call.tool} » (${one.call.server})`
                  : 'Action : une tâche',
            sub: loopThen(one),
            tone: lit(!!last && one.level !== 'observe'),
          },
          {
            text: 'Toi',
            sub: one.level === 'propose' ? 'tu décides dans À décider' : 'tu le vois au journal',
            tone: lit(!!last && one.level === 'propose'),
          },
          {
            text: 'Effet mesuré',
            sub: last ? (last.resolved ? 'réglé' : 'pas encore réglé') : 'rien à mesurer',
            tone: last ? (last.resolved ? 'healthy' : 'warning') : 'idle',
          },
        ],
      },
      {
        title: 'Les 30 derniers jours',
        items: [
          {
            text: one.month.fired
              ? `Déclenchée ${one.month.fired} fois sur ${one.month.projects} projet(s)`
              : 'Jamais déclenchée',
          },
          ...one.history.slice(0, 5).map((h) => ({
            text: h.title,
            sub: `${h.project ?? 'compte'} · ${h.at.slice(0, 10)} · ${h.resolved ? 'réglé' : 'ouvert'}`,
            tone: h.resolved ? ('healthy' as const) : ('warning' as const),
          })),
        ],
      },
    ],
    open: { label: 'Régler cette boucle dans Pono', href: `${base}/loops?loop=${one.id}` },
  };
}

/** What came back from the person's services, as a card (119: the same tool shows the loops). */
export function signalsCard(
  signals: {
    title: string;
    level: string;
    occurrences: number;
    lastSeen: string;
    resolved: boolean;
  }[],
  open: boolean,
  base: string,
): Card {
  return {
    title: open ? 'Signaux ouverts' : 'Signaux',
    lead: signals.length
      ? `${signals.length} retour(s) de tes services.`
      : 'Rien n’est revenu de tes services.',
    tone: signals.some((s) => !s.resolved && s.level === 'bad') ? 'failing' : 'healthy',
    sections: [
      {
        title: 'Les plus récents',
        items: signals.slice(0, 12).map((s) => ({
          text: s.title,
          sub: `${s.occurrences > 1 ? `${s.occurrences} fois · ` : ''}vu le ${s.lastSeen.slice(0, 10)}${s.resolved ? ' · réglé' : ''}`,
          tone: s.resolved ? ('healthy' as const) : s.level === 'bad' ? 'failing' : 'warning',
        })),
        empty: 'Aucun signal.',
      },
    ],
    open: { label: 'Voir ce que Pono surveille', href: `${base}/loops` },
  };
}
