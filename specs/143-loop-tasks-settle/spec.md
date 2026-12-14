# 143 — Une tâche de boucle dont la cause a disparu se ferme seule

## Pourquoi

Test réel en production, 14 décembre à 9 h : un vrai commit a cassé la CI sur dev du site d'essai.
Le crochet du dépôt a levé le signal en 24 secondes, la boucle en a fait une tâche au cycle de 9 h.
La CI réparée a fermé les signaux, mais les tâches sont restées ouvertes : la personne ou l'agent
aurait travaillé sur une panne déjà réglée (D-148).

## Ce qui change

| Avant                                                        | Après                                                                                       |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------- |
| La tâche d'une boucle reste ouverte après la fin de sa cause | Au cycle suivant, elle est fermée si personne n'y a travaillé, avec la raison sur le ticket |
| Rien au journal                                              | « Tâche réglée toute seule »                                                                |

Une tâche déjà prise (un essai, ou la personne qui l'a ouverte pour y travailler) n'est pas touchée.

## Grille UX (avant le code)

| Personne    | Moment                                | Attendu                                                 |
| ----------- | ------------------------------------- | ------------------------------------------------------- |
| Retoucheuse | La CI casse puis repasse dans la nuit | Le matin, rien à faire ; le journal dit que c'est réglé |
| Développeur | Il a commencé la réparation           | Sa tâche reste ouverte, à lui de la finir               |

## Preuves

- `apps/api/tests/incidents.test.ts` : CI rouge sur dev → tâche ; CI verte → signal fermé ; cycle
  suivant → la tâche est fermée avec « réglé tout seul » sur le ticket.
- Le passage réel en production est raconté dans le rapport des tests (hors dépôt).
