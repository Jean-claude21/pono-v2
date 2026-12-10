# 113 — Outils en trois blocs (lot 5 de la refonte)

**Branche** : `113-tools-blocks` · **Décision** : D-117 · **Date** : 2026-12-10

## Pourquoi (analyse avant code)

Page « Outils » du 2026-12-10, captures bureau et téléphone : 4 800 px de haut (8 100 au téléphone),
un outil relié affiché jusqu'à trois fois (le chemin, « Tes outils », sa section par sorte), ses
réglages (signaler, guider, consignes) loin de sa carte, et l'ajout d'un outil seulement en bas.
Le titre disait « Services connectés », le menu « Outils ».

| Critère              | Avant          | Après                                           |
| -------------------- | -------------- | ----------------------------------------------- |
| Où suis-je           | titre ≠ menu   | titre « Outils »                                |
| Une chose, une place | 3 fois Netlify | une carte, ses réglages dedans                  |
| Prochaine action     | ajout en bas   | bloc « Ajouter un outil », la recherche d'abord |
| Densité              | grille seule   | grille ou liste, gardée pour la visite suivante |
| Téléphone            | 8 100 px       | 7 250 px en liste, blocs titrés                 |

Personas : la créatrice (« qu'est-ce qui est branché ? » → bloc 2), le développeur pressé (« je cherche
Sentry » → recherche en tête du bloc 3), l'équipe (« qui peut quoi » → droits et réglages dans la carte).

## Ce qui change

1. **Ton chemin** : les cinq étapes, du code à la mise en ligne.
2. **Tes outils** : les usages (« Pour… j'utilise… »), puis une carte par outil. La carte d'un outil
   relié ouvre « Réglages » : le compte et depuis quand, ce que Pono peut faire (guider, signaler),
   les consignes, « Reconnecter » pour GitHub. Le renvoi vers l'agent de code (« Tes IA ») suit.
3. **Ajouter un outil** : la recherche dans tous les outils, puis les comptes pas encore reliés par
   usage (Code, Hébergement, Base…), puis « Tes serveurs MCP ». Un usage déjà relié le dit en une
   ligne et garde son ancre (`#kind-database` depuis le plan).
4. **Grille ou liste**, en haut de page, mémorisé.

Rien n'est retiré : chaque fournisseur, formulaire et réglage reste joignable.

## Preuves

Captures `proof/` : `outils-grid-*`, `outils-list-*` (pages entières), `outils-settings-*`,
`outils-mine-phone`, `outils-add-phone`.
