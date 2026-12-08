# 084 — Business et apprentissage

**Phase F · Les boucles.** Décision : D-090. Branche : `084-business-learning`.

## But

Pono propose, il n'invente pas de travail.

## Parcours

1. Outils → Connexions → « Ventes » : la personne branche Stripe (clé restreinte, lecture des
   paiements) ou sa boutique Chariow (clé `store.read` et `sales.read`). L'outil « Paiements »
   (077) dit lequel sert chaque projet.
2. Chaque lundi à 6 h UTC, au cycle horaire existant, Pono lit pour chaque projet les ventes de la
   semaine passée et celles d'avant, et ses visites. Il écrit un résumé et au plus trois
   propositions, tirées des chiffres seuls.
3. Projet → Visites → « La semaine » : les chiffres et les propositions. À décider : chaque
   proposition, « En faire une tâche » ou « Laisser ». Pono ne lance jamais rien seul.
4. Après une tâche, l'agent peut proposer une note (« lesson ») : une chose que le prochain agent
   doit savoir. Elle arrive dans À décider ; « Ajouter aux consignes » l'écrit dans les consignes
   du projet, que la tâche suivante lit dans `.pono/tache.md`.

## Exigences

- FR-1 Un résumé par projet et par semaine, écrit une fois ; aucun sans ventes ni visites mesurées.
- FR-2 Au plus trois propositions : ventes en baisse, visites sans vente, visites en baisse, ventes
  en hausse ; seuils de 30 %, à partir de trois ventes ou cinquante visites.
- FR-3 Un compte de paiement qui sert plusieurs projets n'est pas compté deux fois : la carte dit
  que ses ventes ne se répartissent pas.
- FR-4 Une proposition devient une tâche par le geste de la personne seulement (console).
- FR-5 Une note par tâche ; acceptée, elle s'ajoute aux consignes du projet (6 000 signes au plus).

## Hors champ, dit franchement

- **Moneroo** ne publie aucune liste des paiements : il n'est pas lu.
- **Le marketing par l'outil MCP de la personne** n'est pas lu : un outil MCP quelconque ne donne
  pas de chiffres comparables d'une semaine à l'autre. Les visites tiennent lieu de mesure.
- **Pono ne tient pas le jeton d'IA de la personne** (D-073) : les propositions viennent de règles
  sur les chiffres, pas d'un modèle.

## Preuve

- `apps/api/tests/business.test.ts` (7) : semaine du lundi au lundi ; trois propositions au plus ;
  ventes lues une fois par semaine et proposition changée en tâche par la personne seulement ;
  compte partagé non compté deux fois ; note du rapport → À décider → consignes ; lecteurs Stripe
  (remboursements, devises sans centimes, pages) et Chariow (statuts, dernier jour inclus).
- Suite complète : 446 verts.
- Captures dans `proof/`.
- **Preuve réelle en attente** : un résumé sur un projet qui vend, avec la clé de lecture de son
  compte de paiement.
