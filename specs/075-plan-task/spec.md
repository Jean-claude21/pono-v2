# 075 — Planifier une tâche

Décisions : D-066, D-077, D-081. Phase D de la feuille de route 2027.

## Récits

1. **Je dis quand une tâche peut partir** : pas avant une date, dans une période, pour une date,
   après une autre tâche, dans un créneau, à un rang de mon ordre.
2. **L'agent respecte ces dates** : une tâche « pas avant demain » n'est jamais donnée ce soir.
3. **Je lis le plan là où vit la tâche** : une ligne en commentaire du ticket.
4. **Pono me prévient** deux jours avant une échéance si la tâche n'est pas finie.
5. **Depuis mon assistant** : « décale l'export PDF à la semaine prochaine ».

## Exigences

- E1. Table `task_plans` avec RLS (migration 0036).
- E2. `next_task` : filtre (date, période, dépendances, créneau), puis tri (période en cours,
  échéance, jalon, rang, ancienneté), puis plafond (074). La console montre le même ordre.
- E3. Dépendances en boucle refusées (400 `plan.cycle`) ; période à l'envers refusée.
- E4. Outil MCP `plan_task` ; plafond d'outils porté à 59 avec sa raison dans le test.
- E5. Décision `task_due_soon` lue en base seulement ; textes fr et en.

## Preuves

- `apps/api/tests/plan.test.ts` (6) sur vraie base : attente par date, période, dépendance,
  créneau ; ordre complet ; boucle ; ligne du ticket ; « pas avant le 11 » refusé le 10 à 22 h à Paris
  puis donné le 11 ; dépendance qui passe avant le rang ; échéance proche, effacement, tâche inconnue.
- Captures du tiroir (réponse simulée, faute d'hébergeur local) et de la décision, dans `proof/`.
