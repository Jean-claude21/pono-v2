# 141 — Ce que les tests en production du 13 décembre ont corrigé

## Pourquoi

Après la mise en production de 129 à 140, les tests réels ont été rejoués sur `pono.kete.digital`
avec Claude Code relié au connecteur : un nouveau site créé depuis le chat, mis en ligne sur la
parole de la personne, puis une tâche laissée à l'agent dans un créneau. Trois défauts ont empêché
l'agent d'aller à la bonne tâche (D-146).

## Ce qui change

| Trouvé par | Constat                                                                                                                       | Correction                                                                                                                                           |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1         | Le site entier est fait dans le chat et mis en ligne ; la mise en ligne ne nomme pas les tâches #1 à #3, qui restent ouvertes | La réponse de `propose_release` liste les tâches encore ouvertes et demande à l'assistant de les nommer avant le « oui »                             |
| P2         | L'agent reprend la tâche #1, voit qu'elle est déjà en ligne, ne change rien : Pono compte deux échecs                         | Un rapport « fait » sans fichier changé passe en vérification puis à la décision, avec « Rien à changer : c'était déjà fait » et les mots de l'agent |
| P2         | « Je les accepte » est refusé pour des tâches revenues « prêtes »                                                             | La parole de la personne accepte depuis tout état ouvert, sauf pendant que l'agent travaille                                                         |

## Grille UX (avant le code)

| Personne                      | Moment                                              | Attendu                                                            |
| ----------------------------- | --------------------------------------------------- | ------------------------------------------------------------------ |
| Retoucheuse, son premier site | Elle dit « oui, mets en ligne »                     | Les tâches que la version termine sont fermées ; rien n'est refait |
| Retoucheuse                   | Elle dit « ces tâches sont faites, je les accepte » | Elles sont fermées, sans case à cocher                             |
| Retoucheuse                   | L'agent trouve le travail déjà fait                 | Elle le lit en une phrase et décide ; aucun essai n'est gâché      |

## Preuves

- `apps/api/tests/prod-141.test.ts` : la liste des tâches ouvertes, rien quand tout est accepté.
- `apps/api/tests/jobs.test.ts` : « rien à changer » va en vérification ; sans rapport, l'essai
  reste échoué.
- `apps/api/tests/task-states.test.ts` : accepter depuis tout état ouvert sauf « en cours ».
- Le passage réel en production est raconté critère par critère dans le rapport des tests (hors
  dépôt).
