# 095 — Chargement en ébauche, minutes seules, entrée Assistants

**Branche** : `095-calm-loading-minutes` · **Décision** : D-101 · **Date** : 2026-12-08

## Pourquoi

Trois remarques de l'auteur après 094 :

1. Le chargement affichait « Chargement… » en petit texte sur un écran vide, menu compris.
2. Une personne voyait des montants (le total du mois, le coût des sandboxes, les compteurs de
   chaque fournisseur) : c'est l'affaire de l'administrateur, pas la sienne.
3. La connexion des assistants était cachée sous « Outils », au deuxième niveau.

## Grille par écran (analyse avant le code)

| Écran                 | Question de la personne      | Avant                                         | Après                                                                           |
| --------------------- | ---------------------------- | --------------------------------------------- | ------------------------------------------------------------------------------- |
| Toute page qui charge | « Ça vient ? »               | un mot gris, page vide, sans menu             | cadre de la console, forme de la page en gris clair, rien qui saute à l'arrivée |
| Bureau, « Ce mois »   | « Où j'en suis ? »           | un montant puis des minutes                   | des minutes ; le montant pour l'administrateur seul                             |
| Consommation          | « Combien il me reste ? »    | huit mille pixels de compteurs et de montants | ses minutes, par projet, ses plafonds                                           |
| Menu                  | « Où je relie Claude ? »     | Outils → Tes IA                               | Assistants, au premier niveau                                                   |
| Bureau sans assistant | « Pourquoi rien n'avance ? » | rien                                          | « Aucun assistant connecté » et le bouton                                       |

## Preuves

- `apps/api/tests/usage.test.ts` : une personne reçoit `total: null`, aucun compteur, et un
  Bureau sans montant ; l'administrateur reçoit les deux.
- Captures dans `proof/` : avant et après, personne (`jean-claude`) et administrateur (`demo`),
  Bureau, Consommation, Assistants, chargement ralenti à dessein, 1440 et 390.
- Détecteur Impeccable sur les fichiers changés : aucun signalement.
