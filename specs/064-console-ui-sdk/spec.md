# 064 — Le système de design sur l'UI SDK

Décision : D-075. Origine : la maquette validée par l'auteur le 2026-12-07
(`pono-strategie/maquette`, privée). Phase A de la feuille de route 2027.

## Récits

1. **Une console claire et sombre.** Je choisis clair, sombre ou « comme mon système ». Les gris sont
   chauds, le texte reste lisible partout (contraste 4,5:1 au moins).
2. **Une seule couleur d'action.** Le bouton principal, la sélection et les compteurs ont la même
   couleur ; elle se change en une ligne. Les couleurs d'état (sain, en cours, à surveiller, en
   échec, au repos) gardent leur sens et ne se confondent pas avec l'action.
3. **Je reconnais mes projets** à leur pastille de couleur, partout.
4. **Les mêmes gestes partout** : menus, fenêtres, tiroir, onglets, palette et notifications se
   comportent pareil au clavier et à la souris, avec le focus visible.
5. **Une page « Design system »** (réservée à l'exploitant) montre chaque composant dans chacun de
   ses états, en clair et en sombre.

## Exigences

- E1. Jetons : fonds, textes, bordures, accent, états, rayons, ombres, tailles, marge partagée ;
  thème clair, sombre et système ; police Geist et Geist Mono servies par Pono.
- E2. Composants enveloppés, nommés en anglais, sur l'UI SDK en version figée : Button, IconButton
  (avec info-bulle), Menu, Dialog, Drawer, Tabs, SegmentedControl, Switch, CommandPalette, Toast,
  StateDot, StateText, ProjectMark, Verdict.
- E3. Aucun texte visible en dur : tout passe par les messages (fr, en).
- E4. Aucun changement de comportement du produit : les pages actuelles gardent leurs fonctions et
  prennent la nouvelle charte.
- E5. Le choix du thème est retenu par la personne.

## Hors champ

La nouvelle coque, le Bureau et les nouveaux écrans (065 à 067).

## Preuves

- Typage et tests existants verts.
- Un test du comportement clavier (menu, onglets, palette) sur les enveloppes.
- Captures clair et sombre de la page Design system et de deux pages existantes.
- Contraste vérifié dans un vrai navigateur.
