# 073 — Suivi en direct

Décisions : D-078, D-079. Phase C de la feuille de route 2027.

## Récits

1. **Je vois ce que fait l'agent, si je veux** : dans le tiroir de la tâche, l'onglet « En direct »
   s'ouvre de lui-même pendant un lancement ; les phrases de l'agent, ses gestes, la sortie des tests.
2. **Depuis « Agent au travail »** dans la barre de gauche, j'arrive droit sur la tâche en cours.
3. **J'arrête l'agent** en deux gestes (Arrêter, puis confirmer) ; la tâche me revient, rien n'est
   envoyé.
4. **Depuis mon assistant**, « où en est l'agent ? » et « arrête-le » marchent aussi.

## Exigences

- E1. Le fil est lu dans le sandbox à la demande ; aucune écriture en base ; aucune lecture quand
  personne ne regarde (règle de sommeil de la base).
- E2. Le fil masque les valeurs de développement du projet.
- E3. Arrêter tue le groupe de processus, dépense le jeton, rend la tâche ; un second Arrêter est
  refusé (409).
- E4. Pas de nouvel outil MCP (58 au plus) : `show_task` et `decide_task` portent le direct et l'arrêt.
- E5. Aucun texte en dur ; fr et en.

## Preuves

- `apps/api/tests/jobs.test.ts` : lecture des événements de Claude Code, d'une sortie brute, d'une
  ligne coupée par `tail` ; fil servi pendant un lancement et absent du journal ; Arrêter rend la
  tâche, envoie `kill -TERM` au groupe, un appel tardif reçoit 410, un second Arrêter 409.
- Captures clair, sombre, téléphone, et la confirmation d'arrêt, dans `proof/`. Le tiroir y est
  servi par des réponses simulées : en local, il n'y a ni hébergeur de code ni sandbox.
- **Pas encore de preuve sur un vrai sandbox, ni de mesure Neon pendant une tâche réelle** : même
  attente que 072 (un compte d'agent de code avec du crédit).
