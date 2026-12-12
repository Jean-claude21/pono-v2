# 122 — Écrire sa boucle

## Pourquoi

Depuis 121, une boucle est une donnée : une mesure, une condition, une fenêtre, un rythme. Mais
personne ne peut encore en écrire une. La personne doit pouvoir dire ce qu'elle veut surveiller,
avec ses mots, dans son assistant ou dans Pono, savoir tout de suite si Pono sait le lire, et
valider le chemin avant qu'il tourne.

## Ce qui change

| Avant                                | Après                                                                                             |
| ------------------------------------ | ------------------------------------------------------------------------------------------------- |
| Aucune boucle ne s'écrit             | « Écrire une boucle » sur la carte : une phrase à trous (Quand, Alors, Jusqu'où, Sur)             |
| Rien ne dit si Pono sait lire        | Chaque mesure dit si elle est lisible ; sinon l'outil à relier, MCP d'abord, clé API ensuite      |
| Le chat ne fait que lister           | L'assistant traduit la phrase en chemin ; Pono dit oui, outil manquant ou non (et le plus proche) |
| Valider demande la console à la main | Le lien du chat ouvre la boucle déjà remplie : Valider, ou corriger un champ puis Valider         |

## Le flux (schéma validé, `flux-boucles-dynamiques.html`)

Phrase de la personne ↓ l'assistant choisit mesure, condition, fenêtre, rythme (une seule fois)
↓ Pono vérifie : lisible / outil manquant / inconnue ↓ chemin proposé, en phrase, avec un lien ↓
dans Pono : Valider ou Corriger ↓ enregistré ↓ lu à son rythme, sans IA.

Rien n'est enregistré depuis le chat : la personne règle les boucles dans la console (D-087).

## Grille UX (avant le code)

Écran : carte des boucles, panneau « Nouvelle boucle » (même place et même grille que la fiche
d'une boucle, pour qu'écrire et relire se ressemblent).

| Personne          | Question                                        | Réponse de l'écran                                                                      |
| ----------------- | ----------------------------------------------- | --------------------------------------------------------------------------------------- |
| Boutique en ligne | « Préviens-moi si je ne vends rien en 7 jours » | Quand « Ventes » vaut 0 sur 7 jours ; sans outil de paiement : « Relier un outil »      |
| Freelance         | « Dis-moi quand des tâches attendent »          | Mesure « Tâches à valider », lisible tout de suite (source Pono)                        |
| Agence            | « Seulement pour ce client »                    | Sur : tous les projets, ou cases à cocher par projet                                    |
| Personne prudente | « Qu'est-ce qui va se passer ? »                | La phrase relue en bas avant Valider ; Jusqu'où borné (pas « Agir seul » sur une tâche) |
| Personne pressée  | « Je l'ai dit à mon IA, je veux juste valider » | Le lien ouvre le panneau rempli, bandeau « Proposée par ton IA », un bouton Valider     |
| Téléphone         | « Je valide depuis mon téléphone »              | Le panneau passe en une colonne, champs pleine largeur, Valider en bas                  |
| Dans le chat      | « Surveille la vitesse de mon site »            | Pono dit non (pas de mesure) et propose les plus proches lisibles                       |

Critères : un seul bouton principal (Valider) ; un champ = un mot de la phrase ; erreurs dites en
mots avec la réparation ; rien d'enregistré sans clic ; clavier et Échap ferment le panneau.

## Limites dites franchement

- Pono ne comprend pas la phrase lui-même : c'est l'assistant de la personne qui la traduit, une
  fois. Dans la console, la phrase se remplit champ par champ.
- Les mesures restent les huit de 121 ; la vitesse, l'accessibilité et les objectifs chiffrés
  viennent en 123.

## Preuves

- `apps/api/tests/paths.test.ts` : faisabilité par le chat (oui, outil manquant avec sa source,
  inconnue avec les plus proches), lien rempli, rien d'enregistré.
- Captures : `proof/new-loop-*.webp` (panneau vide puis rempli), `proof/from-chat-*.webp`
  (ouvert depuis le lien du chat), bureau et téléphone.
