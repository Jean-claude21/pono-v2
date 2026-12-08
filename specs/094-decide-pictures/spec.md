# 094 — À décider en images : zone changée, refus avec une remarque

**Branche** : `094-decide-pictures` · **Décision** : D-100 · **Date** : 2026-12-08

## Pourquoi

093 a mis la mise en ligne en deux images sur le Bureau. Restaient deux manques vus au vrai test :
la personne doit chercher elle-même ce qui a changé entre les deux images, et un refus ne dit rien
à l'agent, qui ne sait pas quoi corriger.

## Ce que livre 094

1. **Ce qui change se voit** : les deux captures sont comparées dans le navigateur ; les zones qui
   bougent sont encadrées en orange sur le brouillon et dites en mots sous l'image (« Ce qui
   change : en haut »). Le badge de l'hébergeur est ignoré.
2. **Refuser avec une remarque** : « Refuser » ouvre un champ prérempli avec l'endroit qui change
   (« À revoir en haut : »), Échap ferme. La remarque est gardée avec la mise en ligne, écrite au
   journal, posée sur l'état du commit, et rendue à l'agent par `list_releases`. Un chat peut
   refuser avec la même remarque (`decide_release`, champ `note`).
3. **À décider en images** : la mise en ligne y apparaît comme sur le Bureau, sans en-tête en
   double ; chaque ligne de la liste commence par la capture du brouillon, la marque de l'outil
   en cause, ou l'état.
4. **Une seule source** : les deux versions comparées arrivent avec la décision elle-même
   (`detail.before`, `detail.after`) ; le Bureau ne les calcule plus à part.

## Preuves

- `apps/web/src/features/home/changedZone.test.ts` : sur les vraies captures d'une mise en ligne,
  le nouveau nom en haut et les nouveaux chiffres en bas sont deux zones séparées ; deux versions
  identiques (badge mis à part) ne donnent aucune zone.
- `apps/api/tests/releases.test.ts` : une remarque de refus arrive sur l'état du commit, dans la
  mise en ligne (`declineNote`) et au journal.
- `apps/api/tests/todo.test.ts` : une mise en ligne qui attend porte ses deux versions.
- Captures dans `proof/` : À décider avant, après (clair, sombre, téléphone) et le refus ouvert,
  sur la vraie mise en ligne n° 2 du projet de preuve (titre de l'accueil changé sur dev).
