import { writeFileSync } from 'node:fs';
import { CARD_VIEW_HTML, deskCard, planningCard, taskCard } from '../src/features/agents/cards.js';

/** Writes the chat cards with sample facts, as an assistant that draws apps shows them (086). */
const out = process.argv[2] ?? '.';
const base = 'https://pono.example';
const deskFacts = {
  decisions: [
    {
      id: 'a',
      seen: false,
      kind: 'task_to_decide',
      projectId: 'p1',
      projectName: 'mihoney',
      detail: { number: 9, title: 'Formulaire de contact' },
      href: '/decide',
    },
    {
      id: 'b',
      seen: false,
      kind: 'release_waiting',
      projectId: 'p2',
      projectName: 'cabinet-test',
      detail: { number: 4 },
      href: '/decide',
    },
  ],
  projects: [
    {
      id: 'p1',
      name: 'mihoney',
      state: 'healthy',
      productionUrl: 'https://mihoney.netlify.app',
      lastCommitAt: null,
    },
    {
      id: 'p2',
      name: 'cabinet-test',
      state: 'healthy',
      productionUrl: 'https://cabinet-test.vercel.app',
      lastCommitAt: null,
    },
    { id: 'p3', name: 'site-cabinet', state: 'failing', productionUrl: null, lastCommitAt: null },
  ],
  activity: [],
  away: {
    done: [
      {
        projectId: 'p1',
        project: 'mihoney',
        number: 9,
        title: 'Formulaire de contact',
        note: null,
      },
    ],
    tried: [
      { projectId: 'p2', project: 'cabinet-test', number: 12, title: 'Page Tarifs', note: null },
    ],
    handedBack: [],
  },
  monthMicros: 60000,
  minutes: { used: 510, limit: 600, left: 90, level: 'warning' },
  autonomy: { sandbox: true, window: false, tools: 2 },
} as never;
const desk = deskCard(deskFacts, base);
// 087: the same desk once the person lets a chat release.
const deskRelease = deskCard(deskFacts, base, true);
const task = taskCard(
  {
    projectId: 'p1',
    project: 'mihoney',
    number: 9,
    ref: '#9',
    title: 'Formulaire de contact',
    body: '',
    url: '',
    due: null,
    source: 'person',
    attempts: 1,
    lastOutcome: 'done',
    lastNote: null,
    lastAttemptAt: null,
    handedBack: false,
    state: 'to_decide',
    criteria: [
      { text: 'Le formulaire envoie un mail', done: true },
      { text: 'Un test le couvre', done: true },
    ],
    report: {
      done: 'Formulaire ajouté sur /contact, envoi par Resend.',
      doubts: 'Le texte du mail de confirmation est provisoire.',
    },
    durationSeconds: 840,
    costMicros: null,
    commit: 'a1b2c3d',
    agentLogUrl: null,
    returnNote: null,
    checks: null,
    plan: {} as never,
    waiting: null,
  } as never,
  base,
);
const plan = planningCard(
  {
    today: '2026-12-08',
    timezone: 'Europe/Paris',
    projects: [],
    milestones: [],
    releases: [],
    tasks: [
      {
        projectId: 'p1',
        project: 'mihoney',
        number: 31,
        ref: '#31',
        title: 'Export PDF des factures',
        state: 'ready',
        plan: { due: '2026-12-10' },
      },
      {
        projectId: 'p2',
        project: 'cabinet-test',
        number: 14,
        ref: 'PRO-14',
        title: 'Prise de rendez-vous',
        state: 'scheduled',
        plan: { notBefore: '2026-12-12' },
      },
    ] as never,
    windows: [
      {
        id: 'w',
        name: 'Nuit',
        kind: 'night',
        days: [],
        startHour: 23,
        endHour: 7,
        startsAt: null,
        endsAt: null,
        enabled: true,
      } as never,
    ],
    pauses: [],
  },
  base,
);
for (const [name, card] of [
  ['desk', desk],
  ['desk-release', deskRelease],
  ['task', task],
  ['planning', plan],
] as const) {
  const html = CARD_VIEW_HTML.replace(
    '<script>',
    `<script>window.openai={toolOutput:${JSON.stringify({ card })}};</script><script>`,
  );
  writeFileSync(`${out}/${name}.html`, html);
}
