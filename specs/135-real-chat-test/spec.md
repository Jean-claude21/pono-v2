# 135 — Ce que le test réel du chat a corrigé

## Pourquoi

Le 2026-12-12, un vrai assistant (Codex, relié à Pono par MCP) a parlé avec une personne simulée
(une gérante de pressing, pas technique) sur le code de staging, avec de vrais dépôts et une vraie
sandbox. Trois scénarios : parcours complet, reprise dans une nouvelle conversation, parcours rapide.
Les tests automatiques passaient ; la conversation réelle a montré ce qu'ils ne voyaient pas.

## Ce qui change

| Constat du test                                                                                        | Correction                                                                                                                |
| ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| Le lancement relisait la liste du dépôt juste après avoir ouvert une tâche, qui n'y était pas encore   | Une tâche que Pono vient d'ouvrir est planifiée sans relire la liste                                                      |
| « Rappelle avec `phase` » répondait « pas de plan en cours » : la personne était renvoyée à la console | `add_task` avec `phase` démarre le dernier plan proposé (ou celui donné) : sa parole dans le chat suffit                  |
| Une ancienne proposition restait en attente après la validation d'un autre plan                        | Un seul plan par projet : les autres propositions sont écartées                                                           |
| « Mon Pressing » refusé comme nom de projet                                                            | Pono fait lui-même le nom du dépôt (`mon-pressing`)                                                                       |
| La conversation gardée avec le brouillon n'était jamais rendue                                         | `launch_project` la rend : un autre chat reprend avec les mots de la personne                                             |
| Besoins jamais remplis, outils écrits en phrases                                                       | Pono le dit à l'assistant (`keep`) ; la consigne des outils demande un nom court                                          |
| Réponses longues, jargon, renvoi vers la console                                                       | Skill product-plan : mots de la personne, trois questions au plus, jamais « clique Valider », lien de la feuille de route |

## Grille UX (avant le code)

| Personne              | Moment                         | Attendu                                                          |
| --------------------- | ------------------------------ | ---------------------------------------------------------------- |
| Gérante d'un pressing | « Enregistre et lance »        | Le projet et ses premières étapes démarrent, sans clic           |
| Gérante d'un pressing | « Vous pouvez pas le faire ? » | L'assistant démarre sur sa parole                                |
| Gérante d'un pressing | Le lendemain, autre chat       | L'assistant retrouve tout, sans « une autre proposition attend » |
| Gérante d'un pressing | « Mon Pressing »               | Le nom est pris tel quel                                         |

## Restent ouverts

- La capture du design échoue dans la sandbox (Chromium sans ses bibliothèques).
- Quand l'assistant code lui-même, les tâches du plan restent « à faire ».
- Le contrôle de `DESIGN.md` bloque le lancement sur un contraste : bloquer ou prévenir, à trancher.

## Preuves

- `apps/api/tests/plan-build.test.ts` : une phase démarre même quand le dépôt ne liste pas encore les
  nouvelles tâches (échoue sans la correction) ; un plan proposé démarre sur la parole de la personne
  dans le chat et l'autre proposition est écartée.
- `apps/api/tests/live-draft.test.ts` : la conversation revient à la reprise ; Pono dit à l'assistant
  ce qu'il a oublié de garder.
- `apps/api/tests/repository-name.test.ts` : « Mon Pressing » devient `mon-pressing`.
- `proof/` : l'appli construite par l'assistant pendant le test, ordinateur et téléphone.
