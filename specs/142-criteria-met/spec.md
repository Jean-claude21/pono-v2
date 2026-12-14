# 142 — Les critères que l'agent a vérifiés comptent

## Pourquoi

Test réel en production, 13 décembre à 20 h : l'agent de code a fait seul la tâche « Tarifs :
ajouter Retouche de veste : 25 € ». Pono a poussé son travail sur dev, la construction et le typage
sont passés, la page a été regardée sans remarque. Puis la vérification a dit « 4 critères sur 4
non remplis » : les critères sont des cases à cocher sur le ticket, et ni l'agent lancé par Pono,
ni l'assistant dans un chat ne peuvent les cocher. La tâche est revenue « prête », l'agent l'a
reprise deux fois sans rien trouver à changer, et elle a été rendue à la personne. Aucune tâche
faite seule ne pouvait arriver « à valider » (D-147).

## Ce qui change

| Avant                                                                     | Après                                                        |
| ------------------------------------------------------------------------- | ------------------------------------------------------------ |
| Un critère compte seulement s'il est coché sur le ticket                  | Il compte aussi quand l'agent le nomme comme vérifié (`met`) |
| Le rapport de l'agent (`.pono/report.json`) ne dit pas ce qu'il a vérifié | Il liste les critères vérifiés, mot pour mot                 |
| `report_attempt` demande de cocher le ticket                              | Il prend `met`, les critères vérifiés                        |

## Grille UX (avant le code)

| Personne    | Moment                                    | Attendu                                                               |
| ----------- | ----------------------------------------- | --------------------------------------------------------------------- |
| Retoucheuse | L'agent a ajouté la veste pendant la nuit | Le matin, la tâche est « à valider », avec ce qu'il a fait et vérifié |
| Retoucheuse | Elle accepte                              | La tâche est fermée ; à la mise en ligne, la veste est sur le site    |

## Preuves

- `apps/api/tests/prod-142.test.ts` : un critère nommé par l'agent compte, sans tenir compte de la
  casse, des accents ni de la ponctuation ; un critère inconnu ne compte pas ; le rapport lit `met`.
- Migration `0067_criteria_met.sql` (colonne sur une table déjà sous RLS).
- Le passage réel en production est raconté dans le rapport des tests (hors dépôt).
