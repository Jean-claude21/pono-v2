# 098 — Versions en images, revenir, Premier jour, Planning en semaine, paliers à 80 %

**Branche** : `098-versions-first-day` · **Décision** : D-104 · **Date** : 2026-12-08

## Pourquoi

Dernière tranche de la planche-contact validée (093) : le projet se lit encore en carte et en
liste, un compte neuf tombe sur un Bureau vide, Planning ne dit pas quand l'agent travaille, et
les alertes de palier gratuit (Neon à plus de 80 %) existaient en base sans jamais s'afficher.

## Analyse par écran

| Écran               | Question de la personne                          | Avant                                                         | Après                                                                          |
| ------------------- | ------------------------------------------------ | ------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Projet, Aperçu      | Qu'est-ce qui est en ligne, et puis-je revenir ? | Carte du chemin seule ; retour à la précédente caché          | Bande des versions en images, la choisie en grand, « Revenir à cette version » |
| Bureau, compte neuf | Par où je commence ?                             | « Tout tourne, rien ne t'attend » et un guide en trois étapes | Premier jour : cadre du site à venir, un seul geste, quatre faits              |
| Planning            | Quand mon agent travaille-t-il seul ?            | Titre « Planning », bloc de réglage en tête                   | Phrase, trois chiffres, heures des créneaux                                    |
| À décider, Bureau   | Un outil va-t-il me coûter ou couper ?           | Rien                                                          | Ligne par palier à 80 %, barre, date de plein, deux choix                      |

## Ce que livre 098

1. `GET /v1/projects/:id/versions` et `POST /v1/projects/:id/versions/:deployment/restore` ;
   `restore` chez Netlify, Vercel, Cloudflare Pages et Coolify ; migration `0050_live_version`.
2. Projet : bande des versions (comparaison des captures dans le navigateur), version choisie en
   grand, confirmation sur place, « Demander un changement » (ouvre l'ajout rapide, touche C).
3. Premier jour à la place du Bureau tant qu'il n'y a aucun projet.
4. Planning : phrase des créneaux, minutes, plafond, prochain créneau, grille des heures.
5. Décision `quota_warning` (API, console, cartes de chat), date de plein estimée.
6. Plus de montant sur la carte du chemin.

## Preuves

- `apps/api/tests/versions.test.ts` : liste, version en ligne et brouillon ; retour journalisé
  puis remplacé par une mise en ligne plus récente ; refus d'une version échouée, inconnue ou
  d'un autre compte ; date de plein ; alerte devenue décision.
- `apps/web/src/features/planning/hours.test.ts` : nuit sur sa colonne, rangées, prochain créneau.
- Preuve réelle le 2026-12-08 sur le site de preuve (Netlify) : retour à la version de 10:55
  (« Atelier Lumière » servi en ligne), puis retour à celle de 10:56 (« Maison Lumière »).
- Captures dans `proof/` : projet (clair, sombre, téléphone), confirmation du retour, Premier
  jour (ordinateur, téléphone), Planning (clair, sombre), paliers Neon réels du compte de test.
