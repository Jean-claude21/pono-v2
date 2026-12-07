# 076 — La vue Planning

Décisions : D-081, D-082. Phase D de la feuille de route 2027.

## Récits

1. **Je vois ma semaine** : les tâches de tous mes projets, les créneaux en bandes, les pauses
   hachurées, les mises en ligne en repères.
2. **Je vois le mois** et **les jalons** de chaque projet, avec la part de tâches finies.
3. **Je replanifie** en glissant une tâche, ou au clavier (Alt et les flèches).
4. **Sur un jour vide**, j'ajoute un créneau ou une pause.
5. **Au téléphone**, je lis une liste par jour.

## Exigences

- E1. `GET /v1/planning` en un appel ; un projet en erreur ne cache pas les autres.
- E2. Port facultatif `listMilestones` (GitHub : `/milestones?state=all`).
- E3. Déplacer change la date qui pose la tâche (D-082), par le `PUT …/plan` de 075.
- E4. Vues Semaine, Mois, Jalons ; fr et en ; thèmes clair et sombre.

## Preuves

- `apps/api/tests/planning.test.ts` (2) sur vraie base : tâches planifiées, jalons, mise en ligne,
  créneau, pause ; page sans hébergeur.
- Captures (réponse simulée, faute d'hébergeur local ; les déplacements partent vraiment du
  navigateur et leurs requêtes sont relevées) : `light-desk-keyboard.png` (Alt + → deux fois,
  `notBefore` 11 puis 12), `light-desk-dragged.png` (glisser depuis « Sans date »),
  `light-desk-add-menu.png`, semaine, mois et jalons en clair et sombre, téléphone.
