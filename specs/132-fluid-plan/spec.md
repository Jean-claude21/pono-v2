# 132 — Le plan se construit dans la discussion

## Pourquoi

La personne parle à son assistant, pas à Pono. La 129 et la 130 l'obligeaient à repasser par la
console : cinq questions fixes, une fiche à valider à la main, un plan refusé s'il manquait un
usage, toutes les tâches créées d'un coup. La personne l'a dit : « évite toute restriction ». Le
plan doit naître dans la conversation, Pono doit le garder, dire ce qui manque sans jamais bloquer,
et sa parole (« enregistre et lance », « vas-y ») suffit.

La méthode est écrite, pas inventée : chaîne d'analyse puis de spécification (BMAD : analyste puis
chef de produit), format de fiche de Spec Kit (cas d'usage classés P1/P2/P3, « Quand … alors … »,
critères mesurables), phases en squelette qui marche puis en usage réel, et vague glissante : seule
la phase en cours a des tâches détaillées.

## Ce qui change

| Avant (129, 130)                                     | Après (132)                                                                                                                           |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Cinq questions fixes                                 | Le skill `product-plan` : la conversation est la source ; l'IA ne demande que ce qui manque                                           |
| La fiche n'était connue de Pono qu'une fois proposée | Brouillon vivant : `launch_project` avec `draft` et `conversation`, puis `briefId` à chaque changement                                |
| Pono refusait un plan incomplet                      | Pono répond `covered`, `missing` (questions fr/en), `assumptions` ; jamais un refus pour un manque                                    |
| Seule la console validait la fiche et le plan        | La parole de la personne, relayée par son IA, valide ; la console reste une vue où l'on peut aussi corriger et valider                |
| Lancer exigeait une fiche validée dans la console    | `launch_project` avec `briefId`, `template`, `name` : fiche validée, `PRODUCT.md`, `.pono/plan.yaml`, tâches de la phase 1, d'un coup |
| Toutes les tâches du plan créées à la validation     | Une phase à la fois : `current` dans `plan.yaml` ; la suivante démarre sur la parole, avec `add_task` (`projectId`, `phase`)          |
| Une phase n'était qu'un titre                        | Chaque phase dit ce qui change (`outcome`), ses fonctionnalités, ses critères de sortie (`exit`), ses outils                          |
| « Où en est » ne savait rien du plan                 | `show_project` répond `build` : les phases, celle en cours, l'état de chacune ; `next` nomme la phase à lancer                        |
| Reprendre une idée ailleurs : impossible             | `launch_project` avec `briefId` seul rend le brouillon entier, depuis un autre chat ou un autre assistant                             |

Aucun outil MCP de plus (plafond de 64, D-124) : `launch_project` et `add_task` sont étendus. Une
migration (`0063`) ajoute au brouillon le problème, le « jamais », les suppositions, la piste, le
plan, la conversation, et au plan la phase en cours.

## Grille UX (avant le code)

Écrans : la discussion avec l'assistant (le premier écran), la fiche (`/briefs/:id`), le plan
(`/plans/:id`), la carte « Construction » de l'onglet Tâches.

| Personne                     | Question                              | Réponse                                                                                                             |
| ---------------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Gérante d'un pressing        | « Je veux une app pour mon pressing » | L'IA analyse le métier, propose fiche et phases dans la discussion ; Pono garde le brouillon                        |
| Gérante pressée              | « Vas-y »                             | Lancé aussitôt, les suppositions dites ; rien n'attend un clic                                                      |
| Gérante qui a déjà tout dit  | « Pourquoi tu me redemandes ? »       | L'IA ne pose que `missing` ; le reste vient de la conversation envoyée                                              |
| Personne qui revient demain  | « Reprends le plan du pressing »      | `briefId` seul rend le brouillon et ce qui manque                                                                   |
| Personne dans la console     | « Où en est ma fiche ? »              | La fiche montre le problème, les phases, le « jamais », les suppositions et « Ce qui manque encore » (sans bloquer) |
| Personne pendant le chantier | « Où en est le projet ? »             | Phase n sur m, état de chacune, critères de sortie ; « Phase terminée : dis à ton IA de lancer … »                  |
| Téléphone                    | Lire la fiche et le plan              | Une colonne, phases l'une sous l'autre, trait à gauche (accent : en cours ; vert : terminée)                        |

Mode Operate : retenue, une couleur d'action, rayon 0. Rien n'est retiré de la console : les boutons
Valider, Corriger, Laisser restent ; seul le texte d'intro dit que la discussion suffit.

## Preuves

- `apps/api/tests/live-draft.test.ts` : la lecture de couverture (piste complète, piste rapide) ; le
  brouillon créé puis mis à jour par `briefId`, repris seul ; lancé sans console : fiche validée,
  `PRODUCT.md` avec problème, « jamais » et suppositions, `plan.yaml` avec `current`, `outcome` et
  critères de sortie, seules les tâches de la phase 1 ouvertes, `show_project` donne la phase.
- `apps/api/tests/plan-build.test.ts` : un plan incomplet est gardé avec ses manques
  (`uncovered`, `unknown`, `withoutCriteria`) ; la validation relayée par le chat est acceptée ; une
  phase à la fois ; une fois la phase finie, `next` la nomme et `add_task` avec `phase` la lance.
- `apps/api/tests/briefs.test.ts` : la console corrige et valide toujours.
- Suite complète verte, `pnpm check` vert.
- Captures `proof/` : `brief-desktop`, `brief-phone` (la fiche avec phases et manques),
  `plan-desktop`, `plan-phone` (le plan par phase en cours).

Limite dite franchement : Pono ne lit pas la discussion lui-même ; l'IA la lui envoie
(`conversation`). Le contrôle de couverture lit les champs remplis, pas le sens des phrases.
