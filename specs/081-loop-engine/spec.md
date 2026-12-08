# 081 — Le moteur de boucles

**Phase F · Les boucles.** Décision : D-087. Branche : `081-loop-engine`.

## But

Une seule mécanique pour tout ce que Pono surveille : chaque boucle a une fiche (source,
déclencheur, seuil, action, niveau, où on la voit), et les signaux d'aujourd'hui en sont les
premières.

## Parcours

1. Réglages → Règles → Boucles : une phrase par boucle (« Quand la production ne répond plus (lu
   chaque heure), Pono te propose d'en faire une tâche »), le niveau, le seuil s'il y en a un, le
   nombre de signaux ouverts.
2. Proposer : la carte « Proposé par une boucle » dans À décider ; « En faire une tâche » ou
   « Ignorer cette fois ».
3. Agir dans un créneau : au cycle horaire, avant le lancement, la tâche est créée avec ses critères
   et faite au prochain créneau.

## Exigences

- FR-1 Niveau par défaut Observer : les signaux d'aujourd'hui se comportent à l'identique.
- FR-2 Agir seul refusé pour une boucle dont l'action ne se défait pas.
- FR-3 Seuils bornés ; le seuil des visites remplace la constante de 40 %.
- FR-4 Une tâche par signal ; journal `loop.set`, `loop.acted`, `loop.dismissed`.
- FR-5 Régler et répondre : console seulement. RLS sur `loop_settings`.

## Preuve

- `apps/api/tests/loops.test.ts` (4) : Observer sans changement, Proposer au seuil, Agir dans un
  créneau une seule fois, refus et bornes.
- Suite complète verte : les tests des signaux d'avant passent sans changement.
- Captures `proof/`.
