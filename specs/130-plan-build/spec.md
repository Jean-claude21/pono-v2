# 130 — Plan proposé, puis construction

## Pourquoi

Après la fiche (129), l'IA de la personne construisait sans plan relu : elle ajoutait des tâches une
à une, sans lien avec les usages promis. Le plan validé le 2026-12-10 prévoit l'étape suivante : un
plan découpé en tâches, chacune rattachée à un usage de la fiche, relu et validé par la personne,
puis suivi usage par usage pendant la construction.

## Ce qui change

| Avant                                             | Après                                                                                                                                   |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| L'IA ajoutait des tâches libres (`add_task`)      | `add_task` reçoit aussi `plan` : des phases, des tâches, chacune avec son usage et ses critères                                         |
| Rien ne reliait une tâche à la fiche              | Chaque tâche nomme un usage de la fiche (par ses mots ou son numéro) ; un usage oublié est refusé                                       |
| Le plan n'était relu par personne                 | La personne lit le plan par usage (`/plans/:id`), décoche ce qui attendra, valide ou laisse                                             |
| Les tâches naissaient au fil de l'eau             | À la validation : une issue par tâche, dans l'ordre, avec ses dépendances (`after`), puis une PR sur `.pono/plan.yaml` avec les numéros |
| L'onglet Tâches ne disait pas où en est le projet | Une carte « Construction, par usage » : tâches faites sur le total, usage par usage                                                     |
| À décider ignorait les plans                      | Un plan à valider attend dans À décider, au format commun (127)                                                                         |

Une tâche fermée sur GitHub compte comme faite. Le chat ne valide jamais un plan.

Aucun outil MCP de plus (plafond de 64, D-124) : `add_task` reçoit `plan`.

## Grille UX (avant le code)

Écrans : le chat, la page « Plan proposé » (`/plans/:id`), À décider, l'onglet Tâches du projet.

| Personne                | Question                                     | Réponse de l'écran                                                                              |
| ----------------------- | -------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Gérante d'un pressing   | « Qu'est-ce qu'il va construire ? »          | Le plan lu par usage de sa fiche : sous chaque usage, ses tâches et leurs critères              |
| Gérante pressée         | « Tout ce que j'ai demandé y est ? »         | Chaque usage de la fiche a sa section ; un usage sans tâche est refusé avant d'arriver          |
| Personne prudente       | « Je veux d'abord le comptoir, pas les SMS » | Chaque tâche se décoche ; le bouton dit combien seront créées : « Valider le plan (5 tâches) »  |
| Après validation        | « Et maintenant ? »                          | « Plan validé » : les tâches sont données à la routine ; lien vers la PR et vers les tâches     |
| Pendant la construction | « Où en est mon pressing ? »                 | Onglet Tâches : « Construction, par usage », « 2 sur 2 faites » par usage, état de chaque tâche |
| Dans À décider          | « Qu'est-ce qui m'attend ? »                 | « Plan à valider », avec « Relire le plan » et « Laisser »                                      |
| Téléphone               | « Je relis depuis mon téléphone »            | Usages l'un sous l'autre, cases pleine largeur, boutons en bas                                  |

Mode Operate : retenue, une seule couleur d'action, rayon 0, typographie de la console. La page
reprend la mise en page de la fiche (129) pour que les deux étapes se lisent pareil.

## Preuves

- `apps/api/tests/plan-build.test.ts` : un usage oublié ou inconnu est refusé ; l'ébauche est gardée
  et visible dans À décider ; le chat ne valide pas ; une sélection crée les issues dans l'ordre avec
  leurs dépendances ; la PR sur `.pono/plan.yaml` porte `use_case` et `issue` ; une issue fermée
  compte comme faite dans la construction.
- `decision-format.test.ts` couvre la nouvelle sorte « Plan à valider » (127).
- Suite complète verte, `pnpm check` vert.
- Captures `proof/` : `plan-desktop` (le plan d'un pressing, une tâche décochée), `plan-phone`,
  `plan-validated-desktop`, `plan-validated-phone`, `build-desktop` (la carte dans l'onglet Tâches),
  `build-phone`. En local, les issues 101 à 106 n'existent pas ouvertes dans le dépôt de test : la
  carte les montre donc faites, ce qui est la règle (une tâche fermée est faite).

Limite dite franchement : la construction se lit par tâche fermée. Une tâche fermée sans être
acceptée compte comme faite ; l'acceptation sur critères reste celle des tâches (À décider).
