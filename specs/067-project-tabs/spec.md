# 067 — Le projet en onglets

Décisions : D-074, D-075. Phase A de la feuille de route 2027. S'appuie sur 065 et 066.

## Récits

1. **Un projet lisible sans replis.** Le nom, l'état et le geste principal (« Valider », « Ouvrir la
   production », « Mettre en ligne ») restent en tête ; dessous, des onglets : Aperçu, Tâches, Mises
   en ligne, Sandbox, Réglages, Visites, Journal.
2. **Les tâches en trois vues** : Liste (avec l'ajout), Tableau (Prêtes, Rendues, Faites) et Table.
   Chaque tâche s'ouvre dans le tiroir.
3. **Mes projets en grille** sur `/projects` : pastille, état, production, dernier changement.
4. **Les anciennes adresses marchent** : `#variables`, `#dev`, `#releases`… ouvrent le bon onglet,
   y compris depuis un lien dans la page.

## Exigences

- E1. Onglets sur l'UI SDK, au clavier (flèches), avec l'ancre dans l'adresse.
- E2. Un onglet ne charge ses données que lorsqu'il est ouvert.
- E3. Aucun texte en dur.

## Hors champ

Glisser une tâche entre Prêtes et Plus tard : il faut l'état « plus tard » côté API (068). Onglet
Planning du projet : 076. Vue Carte : 088.

## Preuves

Parcours clavier et ancres (script), captures clair, sombre et téléphone, `pnpm check` et `pnpm test`.
