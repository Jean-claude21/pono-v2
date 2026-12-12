# 125 — Des actions ouvertes

## Pourquoi

Depuis 123, une boucle est une donnée, mais elle ne savait faire que deux choses : une tâche, ou
revenir à la version précédente. Le plan validé (D-126) prévoit un catalogue d'actions ouvert :
quand une boucle se déclenche, elle peut aussi appeler un outil que la personne a déjà relié à Pono.

## Ce qui change

| Avant                                            | Après                                                                                           |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| Deux actions : une tâche, un retour arrière      | Trois : une tâche, un retour arrière, **appeler un outil** d'un serveur MCP de la personne      |
| Le panneau « Nouvelle boucle » faisait une tâche | Une ligne « Action » : Faire une tâche / Appeler un outil (serveur, outil, arguments)           |
| Un geste par action dans l'API                   | Un geste commun `act` : l'action de la boucle, quelle qu'elle soit (les anciens gestes restent) |
| Le chat proposait des boucles à tâche            | Le chat peut proposer une boucle qui appelle un outil ; Pono vérifie l'outil, le lien le porte  |

Les règles ne font que se resserrer :

- L'outil est vérifié avant d'enregistrer : le serveur est relié, l'outil existe, et son droit le
  permet. Avec « lire », un outil qui change quelque chose est refusé tout de suite.
- À l'appel, le droit du serveur décide encore : « proposer » attend à nouveau l'accord de la
  personne dans À décider ; « agir » appelle.
- Un appel n'est jamais réversible pour Pono : une boucle qui appelle va au plus jusqu'à « agir
  dans un créneau ».
- Un même signal n'est appelé qu'une fois ; chaque appel est écrit au journal (`loop.called`).

Les arguments peuvent écrire `{project}`, `{site}` (l'adresse de production) et `{title}` (ce que la
boucle a levé).

## Grille UX (avant le code)

Écrans : panneau « Nouvelle boucle », carte des boucles, À décider.

| Personne                  | Question                                  | Réponse de l'écran                                                                    |
| ------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------- |
| Développeur               | « Vide le cache quand une faille arrive » | Action « Appeler un outil » : serveur, outil, arguments avec `{site}`                 |
| Personne prudente         | « Pono va-t-il agir seul ? »              | « Alors » dit : propose d'appeler, ou appelle et le droit du serveur décide           |
| Personne sans serveur MCP | « Pourquoi rien à choisir ? »             | « Aucun serveur MCP relié : ajoute-en un dans Outils », avec le lien                  |
| Personne qui décide       | « Que fait ce bouton ? »                  | À décider : « Appeler », et pourquoi (le droit du serveur s'applique toujours)        |
| Dans le chat              | « Appelle purge_cache quand… »            | Pono dit si l'outil manque ou si le serveur ne laisse que lire ; sinon le lien rempli |
| Téléphone                 | « Je choisis l'outil sur mon téléphone »  | Serveur, outil et arguments l'un sous l'autre, pleine largeur                         |

## Preuves

- `apps/api/tests/loop-calls.test.ts` : outil vérifié avant d'enregistrer (serveur absent, outil
  absent, droit « lire »), proposition puis « Appeler » avec l'adresse du projet, appel au passage
  horaire avec le droit « proposer » qui attend la personne, un seul appel par signal, refus et
  lien dans le chat.
- Suite complète verte, `pnpm check` vert.
- Captures : `proof/new-call-*.webp` (le compte local n'a pas de serveur MCP : l'écran dit lequel
  relier), bureau et téléphone.
