# 090 — Le tour complet et la page publique

**Phase H · Finition et preuve.** Décision : D-096. Branche : `090-full-tour-public-page`.

## But

Prouver la v2 sur une vraie semaine, sur un projet de l'auteur, et montrer sur la page publique la
console telle qu'elle est.

## Ce qui est fait

1. **Les mesures de la semaine** : `scripts/week-report.ts <organisation> [jours]` lit, sans rien
   estimer, les tâches ajoutées par origine (console, chaque chat par son nom, chaque boucle), les
   décisions (verdict, canal, temps médian entre « à décider » et la décision), les lancements de
   l'agent, les mises en ligne (dont depuis un chat), les retours arrière (par la personne, par la
   boucle), les erreurs devenues tâches, les minutes et les jetons. La consommation de la base se
   lit à part (`node bases.mjs status`).
2. **La page publique** : la capture de l'ancien accueil remplacée par le Bureau de la nouvelle
   console ; le chemin du projet repris dans la nouvelle charte ; textes alignés sur ce qu'elles
   montrent. Aucune promesse ajoutée avant le tour réel.
3. **`/health` ne touche plus la base** ; `/health/db` la vérifie (règle « ne jamais empêcher la base
   de dormir »). La sonde et le contrôle du conteneur passaient déjà par la page web, sans base.

## Le tour réel (à faire avec l'auteur)

Préalables : la mise en production de 064 à 090 (sur l'accord de l'auteur), un agent connecté avec
du crédit sur le sandbox du projet, deux assistants reliés.

| Jour | Geste                                                                         |
| ---- | ----------------------------------------------------------------------------- |
| 1    | Trois tâches écrites, deux depuis deux chats différents, une dans la console  |
| 1    | Planification : une « pas avant », une « pour le », un créneau Nuit           |
| 2-3  | Les tâches faites dans les créneaux ; décisions au téléphone                  |
| 3    | Une erreur de production devenue tâche par la boucle « Erreur »               |
| 4    | Une mise en ligne validée                                                     |
| 5    | Un retour arrière (geste de la personne ou boucle « Après la mise en ligne ») |
| 7    | `week-report.ts`, `bases.mjs status`, captures de la semaine                  |

## Preuve

- `apps/api/tests/week-report.test.ts` : tâches par origine, hors semaine exclu, décisions et
  temps médian, mises en ligne depuis un chat, retour arrière par la boucle, minutes et jetons.
- `apps/api/tests/platform.test.ts` : `/health` répond sans toucher la base.
- Captures de la page publique dans `proof/`.
- **Preuve réelle en attente** : le journal de la semaine, ses mesures et sa consommation Neon.
