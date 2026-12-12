# 137 — Ce que le test complet relancé a corrigé

## Pourquoi

Après 136, le test complet a été relancé sur les mêmes 21 critères, avec un nouveau projet : une
gérante de pressing simulée parle à un vrai assistant (Codex) relié à Pono par MCP, du cadrage à la
mise en ligne sur un vrai hébergeur, avec une vraie base Neon. L'appli est allée en production et le
parcours y marche sur deux appareils. Le test a trouvé sept défauts qui n'apparaissent qu'avec les
vrais fournisseurs ; tous sont corrigés ici.

## Ce qui change

| Constat du test                                                                                                           | Correction                                                                                                                                                 |
| ------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Une valeur remplie après la création du sandbox (la base, une clé) n'arrivait jamais à l'app : seulement à la création    | À chaque démarrage, Pono écrit les valeurs de développement dans un fichier privé du sandbox, hors du dépôt ; le serveur de dev et les commandes le lisent |
| La base n'était pas créée au lancement : Neon refuse une branche tant que le projet qu'il vient de créer est occupé (423) | Pono réessaie quelques fois les réponses « occupé »                                                                                                        |
| Les valeurs de production n'arrivaient pas au site : Netlify refuse les « scopes » choisis sur l'offre gratuite (403)     | Pono n'en choisit plus : le défaut les couvre tous. Un refus n'est plus perdu : `propose_release` renvoie les valeurs et le dit                            |
| La production répondait 503 : les migrations n'étaient appliquées qu'à la base de développement                           | Le skill safe-migrations et les réponses de Pono disent de les appliquer dans la commande de build, avec la base de chaque contexte                        |
| La boucle « CI cassée » ne lisait rien : le crochet du dépôt ne se posait que par un geste dans la console                | Un projet lancé par Pono reçoit ce crochet au lancement, quand Pono a une adresse publique https                                                           |
| Un envoi fait seulement de suppressions répondait « rien n'a changé »                                                     | Les fichiers supprimés comptent                                                                                                                            |
| « Versions » montrait la page de départ comme en ligne pendant une heure                                                  | Une mise en ligne vérifiée relit aussitôt les déploiements                                                                                                 |
| Feuille de route « Après #3 », Tâches « Prête pour la nuit » pour la même tâche                                           | La feuille de route dit les deux : « Prête pour la nuit · Après #3 »                                                                                       |

## Grille UX (avant le code)

| Personne              | Moment                                 | Attendu                                            |
| --------------------- | -------------------------------------- | -------------------------------------------------- |
| Gérante d'un pressing | Elle ouvre le lien public le lendemain | Son carnet, pas « momentanément inaccessible »     |
| Gérante d'un pressing | Elle et Awa, chacune sur son appareil  | Le même dépôt, prêt puis rendu, après rechargement |
| Développeur           | Projet / Versions                      | La version vraiment en ligne, dès qu'elle l'est    |
| Développeur           | Feuille de route et Tâches             | Le même état pour la même tâche                    |

## Restent ouverts (à trancher)

- Mettre en ligne depuis le chat est désactivé par défaut : la personne a dit « oui » dans le chat et
  a dû passer par la console.
- La PR du plan reste refusée (« aperçu manquant ») quand le site est créé après elle.

## Preuves

- `apps/api/tests/provided-variables.test.ts` : le fichier des valeurs, lu par le shell réel ; le renvoi
  des valeurs avant une mise en ligne quand l'hébergeur les a refusées.
- `apps/api/tests/neon-provision.test.ts` : la branche `dev` est créée après deux réponses 423.
- `apps/api/tests/incidents.test.ts` : un projet lancé reçoit son crochet en https, aucun en local.
- `apps/api/tests/push-deletions.test.ts` : une suppression seule est envoyée (vrai dépôt git).
- `apps/api/tests/release-flow.test.ts` : la version en ligne apparaît aussitôt dans Versions.
- `proof/` : le parcours en production (création, rechargement, prêt sur un autre appareil, rendu),
  la page en panne avant la correction, la fiche du projet, la feuille de route, les tâches.
