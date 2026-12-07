# 071 — Créneaux et pauses

Décisions : D-074, D-077. Phase C de la feuille de route 2027.

## Récits

1. **Je dis quand mon agent travaille seul.** Modèles en un clic : Nuit (23 h à 7 h), Week-end (samedi
   et dimanche, 9 h à 19 h), Maintenant (2 heures) ; ou sur mesure (jours, heures). Dans mon fuseau.
2. **Chaque créneau a ses limites** : projets, nombre de tâches, minutes, dépense, et jusqu'où l'agent
   va seul (pull request ou préproduction).
3. **Je mets en pause** des jours entiers, pour tout le compte ou un projet ; « Pono, pause jeudi »
   dans le chat.
4. **À la fermeture d'un créneau**, je reçois « Pendant ton absence » s'il s'est passé quelque chose.
5. **Sans créneau, rien ne change** : la routine reste lancée par mon assistant, à toute heure.

## Exigences

- E1. Tables `windows` et `pauses` avec RLS dans la même migration (0033).
- E2. Ouverture et fermeture au seul cycle horaire, à l'heure pleine ; aucune interrogation entre deux.
- E3. `next_task` respecte créneau, pause, projets, nombre de tâches, minutes et dépense, et dit
  pourquoi rien n'est donné ; la consigne dit jusqu'où aller.
- E4. Outils MCP `set_window` et `pause` ; une entrée invalide est refusée en clair.
- E5. Page Réglages → Créneaux ; aucun texte en dur.

## Hors champ

Le lancement par Pono lui-même (072) ; la mesure des minutes de sandbox (074).

## Preuves

- `tests/windows.test.ts` : nuit à cheval sur minuit à Paris, week-end, « Maintenant », pauses ;
  `next_task` fermé, ouvert, limite atteinte, pause ; cycle horaire qui ouvre à 20:00:00 et ferme à
  22:00:00 pile, avec le mail « Pendant ton absence » ; un autre compte ne voit rien.
- Captures clair, sombre, téléphone dans `proof/`.
