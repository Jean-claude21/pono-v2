# Architecture de Pono

> Validée par l'auteur le 2 décembre 2026. Plan de construction : `ROADMAP.md`, section « Plan validé
> le 2026-12-02 ». Décisions : `DECISIONS.md`.

## 1. Le principe

Pono ne fait pas l'IA. Il est **la mémoire, le plan et le cadre** dans lesquels l'IA de la personne
travaille. Tout le travail se fait sur le **sandbox Pono** du projet ; l'assistant de la personne
(Claude, ChatGPT, Codex, Claude Code) n'est qu'un client MCP de Pono. Le worker dans le cloud d'un
tiers est écarté.

| Acteur        | Rôle                                                                                                 |
| ------------- | ---------------------------------------------------------------------------------------------------- |
| La personne   | La direction : elle pose les tâches, choisit la règle de chaque projet, valide                       |
| Son assistant | L'intelligence : le chat le jour, sa routine programmée la nuit                                      |
| Pono          | Les signaux, le plan, le sandbox, `verify`, les garde-fous, la vérification de production, le résumé |

Une IA travaille seule quand elle a quatre choses ; Pono en fournit trois aujourd'hui.

| Pilier                          | Dans Pono                                                           | État                                               |
| ------------------------------- | ------------------------------------------------------------------- | -------------------------------------------------- |
| Des capacités                   | Connecteurs et outils MCP                                           | en place, à compléter (outils activables, phase 4) |
| Un cadre                        | Règle de mise en ligne, garde-fous, budgets ; l'IA ne valide jamais | en place                                           |
| Une doctrine                    | Les skills, et bientôt les consignes de la personne (phase 4)       | en place                                           |
| Une direction et une continuité | Tâches, plan, routine de nuit, résumé                               | à construire (phase 5)                             |

## 2. Les deux façons de travailler

**Le jour, depuis le chat.** La personne écrit à son assistant, qui appelle Pono : lancer, coder sur le
sandbox, `verify`, proposer. Les garde-fous passent, la règle décide, la production est vérifiée.

**La nuit, depuis une tâche (Pono avancé).**

1. Un signal arrive par webhook (erreur, faille, tâche GitHub étiquetée « pono ») ; Pono le regroupe.
2. À l'heure pile, Pono range le plan : priorité, date, budget, 3 essais, une tâche à la fois par projet.
3. À 2 h, la routine de l'assistant se lance et demande à Pono la prochaine tâche ; Pono lui remet la
   tâche, le contexte du projet, ses skills, les consignes de la personne et la règle.
4. L'assistant code sur le sandbox et appelle `verify` jusqu'au vert, dans son budget.
5. Il propose la mise en ligne ; les garde-fous passent ; la règle décide (Demander, Auto, Sans
   validation).
6. La production est vérifiée ; si l'erreur revient, la tâche se rouvre ; au bout de 3 essais, elle
   revient à la personne.
7. À 8 h, un résumé : ce qui est réglé seul, ce qui attend sa décision.

## 3. Les rythmes

| Rythme            | Ce qui se passe                           |
| ----------------- | ----------------------------------------- |
| En continu        | Signaux reçus par webhook, regroupés      |
| Chaque heure pile | Signaux transformés en tâches, plan rangé |
| 2 h               | Routine de l'assistant                    |
| 8 h               | Résumé                                    |
| Immédiat          | Production tombée, faille critique        |

La base dort entre deux : ni interrogation continue, ni tâche plus fréquente qu'horaire
(`LEARNINGS-BASES-SERVERLESS.md`).

## 4. Ce que voit la personne

| Vue                                | Contenu                          | Vient la chercher ?                                |
| ---------------------------------- | -------------------------------- | -------------------------------------------------- |
| À décider (« À faire maintenant ») | Ce qui demande sa décision       | oui : console, assistant (`whats_waiting`), résumé |
| Cette nuit                         | Chaque essai de la routine       | non, visible quand elle veut                       |
| Signaux                            | Tout ce qui est arrivé, regroupé | non, sauf urgence                                  |

Les tâches vivent sur GitHub (dans le dépôt de la personne) ; Pono garde l'exécution : ordre,
budget, essais, verdicts.

## 5. Les briques

| Brique                                                                | État           |
| --------------------------------------------------------------------- | -------------- |
| API Hono, une seule porte (console, MCP, webhooks)                    | en place       |
| Console (trois lieux, une page par projet)                            | en place       |
| Sandboxes (gabarit pono-web-6, budget, réseau limitable, sauvegardes) | en place       |
| Garde-fous, trois modes, vérification de production                   | en place       |
| `verify` (construction, types, lint, tests, audit, secrets, design)   | en place (049) |
| `whats_waiting` (l'inbox pour l'assistant)                            | en place (050) |
| Erreurs de Pono dans le GlitchTip de Kete                             | en place (050) |
| Outils activables, consignes, signaux                                 | phase 4        |
| Tâches GitHub, plan, outils de routine, résumé                        | phase 5        |

## 6. La sécurité

| Protection                                                                             | État                               |
| -------------------------------------------------------------------------------------- | ---------------------------------- |
| Aucun secret montré ; aucun secret de production chez Pono ; variables de dev scellées | en place                           |
| Données verrouillées par organisation (RLS forcée)                                     | en place                           |
| Garde-fou des secrets, failles connues dans `verify`                                   | en place                           |
| Règles Gitleaks, garde-fou des failles critiques, pare-feu de paquets (gabarit v7)     | phase 3                            |
| Alertes GitHub du dépôt de Pono                                                        | phase 3, avec l'accord de l'auteur |
