# 093 — La planche-contact : système visuel et Bureau

**Branche** : `093-contact-sheet` · **Décision** : D-099 · **Date** : 2026-12-08

## Pourquoi

Le vrai test du 8 décembre a montré une console qui marche mais qui se lit au lieu de se voir :
des tuiles de chiffres, un bloc de réglage en tête, aucun site montré. La personne a demandé un
vrai système visuel, plus d'images, moins de texte, des composants plus forts, sans rien de rond.

Maquette validée : planche-contact v3 (Bureau, À décider, Projet, Planning, Premier jour,
Téléphone, Système), validée sur cinq personas jusqu'à 100 % de leur grille.

## Ce que livre 093 (première tranche)

1. **Le système** : angles droits partout ; une couleur de marquage orange (`#F2500B` pour les
   traits, `#C2410C` pour les boutons à texte blanc, `#FF6A26` en sombre avec texte noir) ; états
   en carrés de 8 px toujours suivis d'un mot ; « actif » respire au lieu de tourner.
2. **Les captures** : Pono garde l'adresse de la capture que l'hébergeur prend du site et de
   chaque version, et la relaie (`GET /v1/projects/:id/picture[?d=version]`). Le navigateur ne
   demande jamais rien au CDN de l'hébergeur ; seuls les hôtes déclarés par l'adaptateur sont lus,
   en https, et seules des images de 2 Mo au plus passent.
3. **Le Bureau** : la phrase d'état en titre ; « En cours » (travail lancé, avec Arrêter) ; « Ce
   mois » avec la source de chaque chiffre ; « À décider » où une mise en ligne se montre en deux
   images (en ligne, brouillon) et se valide sur place ; « Tes sites » en planche, ce qui demande
   un regard d'abord, ou en liste (choix retenu) ; l'activité.
4. **Retiré du Bureau** : les quatre tuiles de chiffres ; le bloc « Pour que ça avance sans toi »
   part dans Planning, là où se règlent créneaux et sandbox.

## Tranches suivantes (094, 095)

- 094 : À décider sur deux colonnes, remarque envoyée à l'agent avec un renvoi, zone changée
  repérée en comparant les deux captures.
- 095 : Projet (bande des versions qui changent l'écran, revenir à une version), Premier jour,
  Planning en semaine, alerte de quota à 80 %.

## Preuves

- `apps/api/tests/pictures.test.ts` : hôtes acceptés et refusés, relais à la seule personne
  propriétaire, refus de ce qui n'est pas une image, Bureau avec captures, travail en cours et
  comparaisons.
- `proof/desk-before-light-1440.webp` (avant) et `proof/desk-after-*.webp` (après, vraies
  captures Netlify des projets de l'auteur, en clair, en sombre, au téléphone).
