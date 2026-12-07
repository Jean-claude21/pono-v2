# 065 — La coque

Décisions : D-074, D-075. Phase A de la feuille de route 2027. S'appuie sur 064.

## Récits

1. **Quatre entrées, pas plus.** La barre latérale donne Bureau, À décider (avec son compteur),
   Planning et Journal ; puis mes projets, chacun avec sa pastille et son point d'état ; en bas,
   Outils et Réglages. Une ligne dit si un agent travaille.
2. **Tout au clavier.** `Ctrl K` ouvre la palette ; `C` ajoute une tâche ; `G` puis `B`, `D`, `P`,
   `J` mènent aux quatre entrées ; `?` montre l'aide ; `Échap` ferme.
3. **Une tâche s'ouvre dans un tiroir** à droite, avec une adresse propre (`?tache=<projet>-<numéro>`)
   que je peux partager ; plein écran au besoin.
4. **Ajout rapide.** Je choisis le projet, j'écris le titre : la tâche part sur GitHub, une
   notification le confirme.
5. **Thème clair, sombre ou système**, retenu.
6. **Au téléphone**, une barre du bas à quatre onglets remplace la barre latérale.

## Exigences

- E1. Aucune adresse existante ne casse ; `/connections` et `/settings` restent, sous les noms Outils
  et Réglages.
- E2. À décider liste ce qui attend la personne (`/v1/todo`) ; Planning liste les tâches prêtes de
  chaque projet et l'heure du compte rendu ; Journal lit le journal de l'organisation. 066, 075 et
  088 les enrichissent.
- E3. Nouveau `GET /v1/journal` (lecture seule, RLS de l'organisation, 100 lignes au plus).
- E4. Aucun texte en dur ; tout en fr et en.
- E5. Aucune interrogation en boucle : les compteurs se lisent au chargement de la page.

## Hors champ

Contenu riche du Bureau et d'À décider (066), onglets du projet (067), modèle de tâche (068),
préférence de densité (088 ; le thème suffit ici).

## Preuves

Navigation complète au clavier (script), captures ordinateur et téléphone en clair et sombre,
tests API du journal, `pnpm check` et `pnpm test` verts.
