# 099 — Choisir un outil avec son logo ; la semaine de 0 h à 23 h

**Branche** : `099-tool-picker-hours` · **Décision** : D-105 · **Date** : 2026-12-08

## Pourquoi

Retour de l'auteur sur 098 : la liste des outils (Outils, « Pour… j'utilise… ») était la liste
brute du navigateur, sans logo, sans ordre utile ; la grille du Planning n'allait que de 12 h à
6 h, en sautant les heures sans créneau.

## Ce que livre 099

1. `ToolPicker` : recherche en tapant, logos, « Tes outils » puis « Outils connus », nom libre,
   clavier complet ; remplace la liste du navigateur dans les trois formulaires d'Outils.
2. Grille du Planning de 0 h à 23 h, sur les jours du calendrier, chaque bloc nommé.
3. Phrase du Planning en langue naturelle (liste reliée par la langue, créneau sur mesure cité).

## Preuves

- `apps/web/src/features/planning/hours.test.ts` : 24 rangées, nuit sur lundi 23 h et mardi 0 h
  à 6 h, nuit du vendredi le samedi matin, week-end à 9 h.
- Parcours réel dans la console locale : « postm » puis Entrée donne « Postmark », l'exception est
  enregistrée puis retirée ; titre « Ton agent travaille seul chaque nuit et pendant « Pause
  déjeuner ». »
- Captures : `proof/tool-picker-*.webp`, `proof/planning-hours-0-23.webp`.
