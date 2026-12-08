# 082 — Incidents et déploiements

**Phase F · Les boucles.** Décision : D-088. Branche : `082-incidents`.

## But

Une erreur ou une CI cassée devient une tâche prête, avec sa trace.

## Parcours

1. Projet → Réglages → « Incidents GitHub » → Brancher : Pono pose son webhook signé sur le dépôt.
2. Un workflow échoue sur la branche principale, ou un déploiement de production échoue : un
   signal s'ouvre avec le lien.
3. Selon la boucle (« CI cassée », « construction en échec », « erreur ») : noté, proposé dans
   À décider, ou tâche créée au cycle horaire et faite au prochain créneau.
4. Le workflow repasse, le déploiement réussit : le signal se ferme.

## Exigences

- FR-1 Événements signés seulement ; un événement non signé est refusé.
- FR-2 Seule la branche principale compte pour un workflow ; seul un environnement de production
  compte pour un déploiement.
- FR-3 Une empreinte par workflow ; celle du déploiement est partagée avec la lecture de
  l'hébergeur.
- FR-4 La tâche porte le lien et ses critères ; son titre ne répète pas le projet.
- FR-5 Poser le webhook : console seulement ; journal `incidents.hook_set`.

## Preuve

- `apps/api/tests/incidents.test.ts` (5) : pose du webhook, workflow en échec jusqu'à la tâche
  prise par la routine, déploiement en échec puis réussi, erreur au seuil, événement non signé.
- Captures `proof/`.
- Preuve réelle (erreur plantée, faite au créneau, acceptée) : en attente d'un agent avec crédit.
