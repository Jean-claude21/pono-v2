# 106 — La méthode Kete dans chaque projet, et les skills posées à chaque travail

**Branche** : `106-method-skills` · **Décision** : D-111

## Pourquoi

La valeur de Pono est de donner une méthode à qui n'en a pas. Or `feature-architecture` tenait en
cinq lignes, le cœur de la méthode (spec, décisions, preuves, textes, base qui dort, CI) n'existait
nulle part, et un agent lancé par Pono dans un créneau ne recevait pas les skills du projet : elles
n'étaient posées que depuis un chat.

## Ce que livre 106

- **Cinq skills nouvelles** : `spec-driven` (spec, plan, tâches ; une branche et une PR par spec ;
  la preuve), `decisions-and-proofs` (`docs/DECISIONS.md`, fini = preuve écrite, leçons),
  `no-hardcoded-text` (catalogue de messages, langues côte à côte), `sleeping-database` (`/health`
  sans base, webhooks, tâches horaires), `ci-and-branches` (PR, CI verte, jamais de contournement).
- **`feature-architecture` réécrite** : la forme réelle (fonctionnalité, application, domaine, ports,
  adaptateurs), les règles et un exemple de bout en bout.
- **Dans tous les gabarits** : les quatre premières ; `sleeping-database` dans ceux qui ont une base.
- **Posées à chaque travail d'agent** : lancement par Pono et `hand_task` écrivent les skills actives
  dans le sandbox juste avant, et le prompt de l'agent les nomme (« lis celles qui concernent ton
  changement ; le CLAUDE.md ou AGENTS.md du dépôt passe avant »).

## Hors de 106

- Les dépôts de départ (`pono-starters`) qui naissent avec `CLAUDE.md`, `docs/DECISIONS.md`,
  `specs/` et une CI : les skills demandent à l'agent de les créer ; les dépôts eux-mêmes suivront.
- Pono qui propose des skills selon ce que fait le projet.

## Preuves

- `tests/jobs.test.ts` : un lancement écrit les skills avant l'agent et les nomme dans son prompt.
- `tests/skills-quality.test.ts`, `catalog.test.ts`, `skills.test.ts` : les nouvelles skills passent
  les règles de qualité du catalogue.
