# 115 — Les fichiers du projet

**Branche** : `115-project-files` · **Décision** : D-119 · **Date** : 2026-12-10

## Pourquoi (analyse avant code)

`pono.yaml` n'était visible nulle part : la console disait seulement « lu », « illisible » ou
« absent ». Les tâches n'avaient ni phases ni fichier : leur plan vivait dans la base de Pono. Un
agent arrivant sur un projet ne trouvait pas de point d'entrée commun à tous les assistants.

| Critère                     | Avant                      | Après                                                          |
| --------------------------- | -------------------------- | -------------------------------------------------------------- |
| Ce que Pono lit             | invisible                  | 4 fichiers, chacun lu « Visuel » (en phrases) ou « Texte »     |
| La structure du travail     | tâches sans phases         | `.pono/plan.yaml` : objectif, phases, jalons, tâches, critères |
| Une erreur dans un fichier  | découverte après la fusion | refusée avant la PR, chaque problème dit en français           |
| Le contexte pour tout agent | CLAUDE.md seulement        | `AGENTS.md` proposé, lu par tous les agents de code            |
| Règles depuis le dépôt      | interdites                 | permises pour **durcir** (`rules.release`), jamais assouplir   |
| La technologie              | inconnue de Pono           | `stack:` dans `pono.yaml`                                      |

Personas : la créatrice (« qu'est-ce que Pono sait de mon projet ? » → la fiche et le plan en
phrases), le développeur (« je veux éditer le YAML » → Texte, éditeur, PR), l'agent (« par où
commencer ? » → `resume_project` donne fiche, plan et AGENTS.md), l'équipe prudente (« jamais de mise
en ligne sans nous » → `rules.release: ask`).

## Ce qui change

1. **Carte « Fichiers du projet »** (Réglages du projet) : la fiche (`PRODUCT.md`), le plan
   (`.pono/plan.yaml`), le projet (`pono.yaml`), pour les agents (`AGENTS.md`). Lus à l'ouverture de
   la page, jamais sur minuterie. Un fichier absent montre la première version que Pono propose ; un
   dépôt injoignable est dit comme tel, sans rien proposer.
2. **Le plan** : schéma public `/v1/schema/plan-1.json`. Pono vérifie aussi ce qu'un schéma ne dit
   pas : un identifiant deux fois, un « après » vers une tâche inconnue, une tâche qui s'attend
   elle-même, une échéance avant le début.
3. **Chaque changement en pull request**, vérifié avant d'être proposé.
4. **`rules.release`** dans `pono.yaml` : `ask` ou `auto` plafonnent le mode de Pono ; `bypass` est
   refusé par le schéma.
5. **`stack:`** dans `pono.yaml` ; `pono` pour un projet lancé depuis un template.
6. **Lancement** : le plan de départ, et `AGENTS.md` quand le starter n'en a pas.
7. **Dans le chat** : `resume_project` donne la fiche, le plan et AGENTS.md à l'agent, avec la
   consigne d'en proposer les changements en PR (aucun outil de plus).

**La fiche reste `PRODUCT.md`** : Pono l'écrit déjà au lancement et le skill Impeccable la lit. Un
second fichier `.pono/brief.md` aurait doublé la même information.

## Preuves

- Tests : `project-files.test.ts` (lecture et écriture du plan, ses quatre contrôles, la fiche,
  AGENTS.md, le plafond des règles, la carte de la console et ses PR) ; suite complète verte.
- Réel : depuis la console, PR #1 (plan), #2 (fiche), #3 (AGENTS.md) ouvertes sur le dépôt d'essai
  `pono-devloop-probe`, fusionnées, puis relues.
- Captures `proof/` : `files-La-fiche-*`, `files-Le-plan-*`, `files-Le-projet-*`,
  `files-Pour-les-agents-*`, `files-manifest-text-*`, `files-plan-refused-desktop`,
  `files-plan-proposed-desktop`.
