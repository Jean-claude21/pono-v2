# 066 — Bureau et À décider

Décisions : D-067, D-074, D-075. Phase A de la feuille de route 2027. S'appuie sur 065.

## Récits

1. **Le Bureau répond en un coup d'œil** à « tout va bien ? qu'est-ce qui m'attend ? » : une
   salutation et un verdict en une ligne, quatre tuiles (En production, À décider, Sandboxes actifs,
   Ce mois), ce qui attend, ce qui s'est passé pendant mon absence (24 h), mes signaux, mes projets
   en tableau, l'activité des personnes.
2. **À décider** montre la liste à gauche et le détail à droite. Un point bleu marque ce que je n'ai
   pas encore ouvert. `J` et `K` passent d'un élément à l'autre. Chaque détail dit pourquoi et donne
   le geste.
3. **Une tâche rendue** par l'agent est une décision : je lève ce qui bloque et je la redonne.
4. **Le chat dit la même chose** : `whats_waiting` renvoie la même liste, dans le même ordre.

## Exigences

- E1. `GET /v1/desk` : un seul appel, lu dans la base seule (décisions, projets, absence, activité,
  mois).
- E2. `GET /v1/decisions` et `POST /v1/decisions/seen` ; table `decisions_seen` avec sa RLS.
- E3. Ordre : production d'abord (retour en arrière), mises en ligne, tâches rendues, clés, retards,
  connecteurs.
- E4. Planning lit les vraies tâches ouvertes de chaque projet (correction de 065, qui lisait les
  mises en ligne en attente) ; sans GitHub, une seule phrase.
- E5. Aucun texte en dur ; aucune interrogation en boucle.

## Hors champ

« À venir » (aujourd'hui, demain, semaine) : il faut des dates sur les tâches, en 075. Propositions
des boucles : 081.

## Preuves

Tests API (`desk.test.ts`), même ordre console et chat, parcours clavier, captures clair, sombre et
téléphone.
