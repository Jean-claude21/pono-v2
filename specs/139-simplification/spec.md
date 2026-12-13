# 139 — Une page par question, chaque chose une fois

## Pourquoi

L'audit du 13 décembre (58 captures, plusieurs personnes) a trouvé des doublons et des mots à deux
sens :

- « Plan » nomme à la fois le canevas du projet et `plan.yaml` ;
- les tâches ont deux onglets ;
- les boucles ont deux pages ;
- un outil apparaît deux ou trois fois sur Outils ;
- le journal répète cinq fois la même ligne ;
- la routine de nuit est loin des créneaux.

L'auteur a validé toutes les simplifications (D-144). Rien n'est retiré : chaque chose est déplacée
ou repliée, et l'ancien chemin y mène.

## Ce qui change

| Constat (audit)                                        | Correction                                                                                                                     |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| N1 « Relu il y a 2 jours » alors que l'IA a poussé     | La date du dernier commit d'abord, la relecture ensuite                                                                        |
| N2 « Plan » a deux sens                                | La navigation dit « Vue d'ensemble » ; « Plan » ne désigne plus que `plan.yaml`                                                |
| N3 Tâches et Feuille de route séparées                 | Une vue « Tâches » (et « Par usage ») dans la Feuille de route ; `#tasks` y mène                                               |
| N4 Boucles sur Règles et sur Boucles                   | Une seule page, `/loops` ; Règles y renvoie                                                                                    |
| N5 Skills et modèles mélangés dans le catalogue        | L'onglet suit l'adresse (`#skills`) ; la sous-navigation « Créer » ne s'affiche qu'avec les modèles                            |
| N6 Un outil deux ou trois fois sur Outils              | Les services par type, puis « Autres outils » sans eux, puis les serveurs MCP de la personne ; l'ajout d'un serveur est replié |
| N7 Le même geste répété dans le journal                | Les gestes identiques à la suite tiennent en une ligne « × n » (Journal et Bureau). Un refus de mise en ligne dit pourquoi     |
| N9 26 skills dépliés dans les réglages du projet       | Repliés : « Skills : 17 actifs sur 26 »                                                                                        |
| N11 « Travailler sans toi » à deux endroits            | La routine de nuit est sur Créneaux ; Tes IA y renvoie. Les textes donnent le bon chemin (Réglages → Règles)                   |
| N12 Des décisions ouvertes depuis des semaines en tête | Ce que la personne a ouvert il y a plus de 7 jours et qui attend encore passe sous « Plus ancien (n) »                         |

## Trouvé par le test réel T6

Un sandbox endormi répondait « son état a changé » (409) pendant son réveil : la page de réveil
affichait une erreur et s'arrêtait. Ce refus veut dire « en route » : l'API le compte comme un
réveil en cours, et la page attend les refus passagers au lieu de s'arrêter.

## Grille UX (avant le code)

| Personne                    | Moment                                  | Attendu                                                      |
| --------------------------- | --------------------------------------- | ------------------------------------------------------------ |
| Gérante d'un pressing       | Elle cherche « où en est mon carnet ? » | Feuille de route : phase, tâches, jalon, au même endroit     |
| Gérante d'un pressing       | Elle ouvre À décider sur son téléphone  | Le récent d'abord ; l'ancien replié, jamais perdu            |
| L'auteur, plusieurs projets | Il relit le journal du matin            | Une ligne par geste, le nombre de fois, la raison d'un refus |
| Développeur                 | Il relie un outil                       | Chaque outil une fois, par ce qu'il sert                     |
| Développeur                 | Il veut que l'agent travaille la nuit   | Créneaux et routine sur la même page                         |

## Preuves

- `apps/web/src/features/journal/group.test.ts` : le geste répété est plié avec son nombre ; un
  autre projet, une autre origine ou un geste entre les deux restent à part ; deux raisons de refus
  différentes ne sont jamais pliées ensemble.
- Captures `proof/` (bureau et téléphone) : Feuille de route vue Tâches, Vue d'ensemble, Outils,
  Journal plié avec raisons, À décider avec « Plus ancien (1) », Créneaux avec la routine, Tes IA,
  réglages du projet avec les skills repliés, Bureau, Règles.
- `apps/api/tests/devloop.test.ts` : un sandbox qui répond deux fois « état changé » continue de se
  réveiller, sans page d'erreur.
- `pnpm check` et la suite complète au vert.
