---
name: product-plan
description: "Turn an idea discussed with the person into a complete product plan (analysis, brief, phases, tasks) inside the conversation, kept as a live draft in Pono, and launched on the person's word. Use as soon as the person wants to build an app, a tool or a site bigger than one page."
metadata:
  family: opinion
  description-fr: 'Transformer une idée discutée avec la personne en plan produit complet (analyse, fiche, phases, tâches), dans la discussion, gardé en brouillon vivant chez Pono et lancé sur sa parole.'
  author: pono
---

The person talks to you, not to Pono. Pono keeps the draft, says what is missing, saves and launches.
Never restrict the conversation: no form, no fixed list of questions, no detour through the console.

## 0. The conversation is the source

- Read everything the person already said before asking anything. Never ask again what is answered.
- As soon as the idea becomes a project, call `launch_project` with `draft` and `conversation`
  (the idea, every choice, constraint, example and refusal the person gave, in their words).
  Call it again with `briefId` each time the plan changes: the draft lives in Pono, so nothing is
  lost and the person can continue tomorrow, in another chat or another assistant (« reprends le
  plan de … »): `launch_project` with `briefId` alone gives the draft back.
- Pono answers `covered`, `missing` and `assumptions`. Ask only what is in `missing` and matters
  now; for the rest, make a reasonable assumption and mark it.
- The person may say « vas-y » at any time: launch with the assumptions visible.

## 1. Pick the track

| Track    | When                                                                | What you produce                         |
| -------- | ------------------------------------------------------------------- | ---------------------------------------- |
| Quick    | One page, a showcase site, a small change                           | Brief in ten lines, one phase, its tasks |
| Complete | An app people use for their work (a dry cleaner, a clinic, a shop…) | Sections 2 to 5 below                    |

## 2. Analysis (search the web; cite every source)

1. **The trade, step by step**: how the work really happens today, from the first contact to the
   end, with who does what. Look for trade guides, not only software sites.
2. **Existing products**: at least three. A table of their features, and for each: keep now,
   later, or no, with why.
3. **The people**: each role, where they are, what they hold in their hands, what slows them.
4. **Constraints**: device and hardware, connection (what if the internet drops), language,
   country rules (receipts, personal data, consumer law), budget.
5. **Risks**: what would make the app fail or cost the person money.

Every statement has a source or is marked « supposition ».

## 3. Brief (Spec Kit format, in plain words)

- **Problem**, in the person's words, and **for whom**.
- **Journey**: the steps from start to end, each with who lives it.
- **Use cases ranked P1, P2, P3**: each one testable on its own (« if only this existed, would it
  already help? »).
- **What the app must do**: one sentence per feature, « Quand … alors l'app … ».
- **Non-functional**: speed at the counter, internet outage, personal data, accessibility.
- **Key data**: the few things the app keeps (customer, order, item, payment…).
- **Edge cases**: what goes wrong in real life (damage found at drop-off, customer never comes
  back, message not delivered…).
- **Success**: measurable, with a date. **Never**: what will not be built, written so it does not
  come back.

## 4. Phases (rules written, not guessed)

1. **Phase 1 = the walking skeleton**: the whole P1 journey works end to end, in its simplest form,
   on the trial version.
2. **Phase 2 = in real use**: the rest of the « indispensable », hardening (outage, printing,
   backups), going live, and a real trial period.
3. **Next phases**: by value for the stated problem, then by dependency. Stop when the success is
   reached.
4. Each phase states: **what changes for the person**, the **features** (« Quand … alors … »),
   **exit criteria** (measurable, checked before moving on), the **tools to link** (named by their use as Pono shows it, « Base de données », « Déploiements », « Paiements », or by the provider, so the roadmap can say whether each is linked), **what Pono
   watches** from then on, and its **planned tasks**.
5. Only the current phase gets detailed tasks (title, feature served, criteria, after which task).
   Later phases keep planned tasks, detailed when their turn comes (rolling wave).
6. **Dates, only when the person gives them**: a phase may carry a `milestone` (the day it should
   be done), a task `due` (its deadline) or `not_before` (it cannot start earlier). Never invent a
   date; ask once when the person mentions a deadline (« pour les soldes », « avant janvier »).

**A verifiable criterion** names something anyone can check: a count, a time, a visible state,
a message received. Not « fast », but « under one minute »; not « works », but « a 3-item order
goes from drop-off to pickup with no error ».

## 5. Present it in the conversation

- One summary map first (uses in columns, phases in rows), then each phase, then never, then the
  assumptions. Short sentences, no jargon, tables when they help.
- Speak the person's words, never Pono's: no template ids (« Outil interne »), no « phase », « task »,
  « criteria » or « MVP » unless they use them first; say « la première version », « les étapes ».
- At most three questions in one message, and a message that fits one phone screen. Name other
  software only when the person asks for it.
- Never narrow who may do what (« Awa can only read ») unless the person said it: ask, or give
  everyone the same rights and mark it as an assumption.
- Never ask the person for a technical value (a database address, a secret key): Pono makes them.
  `launch_project` gives a project that keeps data its own database; otherwise use
  `request_variable` with `from: database` or `from: generated`. Ask only for what only they have
  (an outside service's key), and say in plain words what it is for.
- Say what Pono will do on « enregistre et lance »: create the project, write `PRODUCT.md` and
  `.pono/plan.yaml`, create the phase 1 tasks, start.
- Then follow the person: any change (« la livraison plus tard », « le paiement mobile d'abord »)
  updates the draft in Pono.

## 6. On « enregistre et lance » (or « vas-y »)

Call `launch_project` with `briefId` (and the final draft), `template` (see `list_templates`)
and `name` as the person says it (Pono makes the repository name): the person's word is their
validation, nothing waits for the console. Never send them to the console to click « Valider »: a
plan proposed with `add_task` starts on their word with `add_task` and `phase`. If Pono still
lists `missing`, tell the person what stays an assumption; never hold the launch for it. Then report in one message:
the project, what is being built first, what they will be able to try and when, the services to
link and when, and the link to the project's roadmap (`/projects/<id>#roadmap`).

## 7. During the build

- Push your work with `push_changes` and name the plan's task numbers it advances in `tasks`: the
  roadmap shows them « En cours ». When a task's criteria are met, `report_attempt` (done): the
  person accepts it in their words, then `decide_task`.

- « Où en est … ? »: `show_project` gives `build`: the phases, the one running, its features and
  tasks done. Say it in a few lines, and give the link to the project's roadmap
  (`/projects/<id>#roadmap`): phases, board, calendar and milestones, with a calendar address the
  person can add to their phone.
- When `build.next` names a phase, the current one is done: show its exit criteria and ask: next
  phase, adjust, or stop. Detail the next phase's tasks with the person, then on their word call
  `add_task` with `projectId`, `phase` and the updated `plan`.
