# 134 — La feuille de route d'un projet

## Pourquoi

Le plan accordé dans le chat (132) vit dans `.pono/plan.yaml` et dans les tâches. La personne n'avait
pas d'endroit pour voir d'un coup où en est son projet : quelle phase, quelles tâches, quelles dates.
La maquette validée le 2026-12-12 (`pono-strategie/maquette-feuille-de-route`) en fait une page.

## Ce qui change

| Élément                     | Ce que la personne voit                                                                                                   |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Entrée « Feuille de route » | Dans « Ce projet », sous Plan, et en onglet du projet (`#roadmap`)                                                        |
| Ligne d'état                | « Phase n sur m · titre · x tâches sur y terminées · jalon le … »                                                         |
| Bandeau                     | La tâche qui attend sa décision, avec « Décider » ; sinon la phase suivante à lancer en le disant à son IA                |
| Phases                      | Une bande (une case par tâche), puis chaque phase : résultat, jalon, outils, tâches, ce qu'elle livre, critères de sortie |
| Tableau                     | À faire, En cours, À décider, Fait : les tâches démarrées, de toutes les phases                                           |
| Calendrier                  | Mois par mois : jalons, échéances, « peut commencer » ; une adresse d'agenda privée à copier                              |
| Jalons                      | Une frise avec aujourd'hui et les phases, puis la liste des jalons                                                        |
| Texte                       | `.pono/plan.yaml` tel que Pono et l'IA le lisent                                                                          |
| Carte du chat               | La bande « Phase n sur m » en tête de la carte du projet                                                                  |

Le plan gagne trois champs facultatifs : `milestone` (date de fin d'une phase), `not_before` et `due`
(dates d'une tâche, transmises à la tâche quand la phase démarre).

## Écart avec la maquette

La maquette cochait les critères de sortie. Pono ne vérifie pas ces critères seul : la page les liste
et dit « c'est toi qui dis à ton IA de passer à la suite ». La date d'acceptation d'une tâche n'est
pas lue non plus (les tâches fermées ne sont plus listées par le dépôt) : une tâche fermée est « Fait ».

## Grille UX (avant le code)

| Personne              | Question                         | Réponse                                                               |
| --------------------- | -------------------------------- | --------------------------------------------------------------------- |
| Gérante d'un pressing | « On en est où ? »               | La ligne d'état : phase 2 sur 3, tâches faites, prochain jalon        |
| Gérante d'un pressing | « Qu'est-ce qui m'attend ? »     | Le bandeau « #105 attend ta décision » et le bouton Décider           |
| Gérante d'un pressing | « C'est pour quand ? »           | Calendrier et Jalons ; l'adresse d'agenda dans son téléphone          |
| Personne qui code     | « Qu'est-ce qui est en cours ? » | Le tableau en quatre colonnes                                         |
| Personne prudente     | « Qui change le plan ? »         | « Lu dans .pono/plan.yaml · changé par ton IA, en PR » ; la vue Texte |
| Personne au téléphone | « Je regarde vite »              | Les mêmes vues en une colonne ; les vues défilent                     |

## Sécurité

L'adresse d'agenda est un secret : seul son condensé est gardé (`projects.calendar_hash`). Une
nouvelle adresse coupe l'ancienne. `/cal/<jeton>.ics` passe par la console vers l'API, est lu par
une fonction `SECURITY DEFINER` (`project_by_calendar`), et ne touche la base qu'à la lecture par
l'agenda : aucune tâche planifiée.

## Preuves

- `apps/api/tests/roadmap.test.ts` : colonnes et « phase n sur m » ; phase suivante nommée quand la
  phase est finie ; jalons et échéances en événements d'un jour ; plan validé lu par la route ;
  `milestone` et `due` écrits dans `plan.yaml` ; adresse d'agenda servie, l'ancienne coupée après
  renouvellement ; une autre personne ne peut pas renouveler l'adresse.
- Captures `proof/` : les cinq vues sur ordinateur et téléphone, et la carte du chat.
