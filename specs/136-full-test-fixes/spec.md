# 136 — Ce que le test complet a corrigé

## Pourquoi

Le 2026-12-12, un test complet a suivi 21 critères écrits avant de lancer : une personne simulée (une
gérante de pressing, pas technique) parle à un vrai assistant (Codex) relié à Pono par MCP, du cadrage
de l'idée jusqu'à la reprise dans une autre conversation. 6 critères réussis, 10 échoués, 5 non faits.
Les échecs venaient de six causes, corrigées ici.

## Ce qui change

| Constat du test                                                                                                                   | Correction                                                                                                                                                                                                                   |
| --------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L'assistant demandait à la personne « l'adresse de la base » et « la clé qui protège les connexions »                             | Pono les fait : `request_variable` avec `from: database` crée la base du projet (production et développement), avec `from: generated` une clé au hasard. Le lancement crée la base quand la fiche en a besoin                |
| Les valeurs de production n'arrivaient jamais au site                                                                             | Pono les envoie à l'hébergeur quand le site est créé ; elles ne sont jamais montrées                                                                                                                                         |
| Le plan validé attendait sa PR : la vue Texte et la reprise lisaient l'ancien plan du dépôt                                       | La feuille de route (vue Texte) et `resume_project` montrent le plan tenu par Pono et disent quand la PR n'est pas encore fusionnée                                                                                          |
| Le travail fait dans le chat ne faisait pas avancer les tâches du plan                                                            | `push_changes` reçoit `tasks` : les tâches avancées passent « en cours » ; le skill product-plan le demande, puis `report_attempt`                                                                                           |
| La capture du design échouait dans la sandbox (bibliothèques de Chromium absentes, pas de droits root)                            | Les bibliothèques sont téléchargées dans le dossier de l'utilisateur et lues de là                                                                                                                                           |
| Un lien d'aperçu vers une sandbox endormie rendait une erreur brute                                                               | Une page « L'aperçu se réveille » réveille la sandbox, relance l'app et ouvre l'aperçu toute seule                                                                                                                           |
| Console : « Outils à relier » sans vérifier, deux états pour une tâche, « production » sans site, la page Tâches répétait le plan | Chaque outil d'une phase dit s'il est relié et par quoi ; l'état de la tâche vient de la tâche ; la pastille dit « dev » tant qu'il n'y a pas de site ; le détail par usage est replié avec un lien vers la feuille de route |
| La reprise ne donnait pas le lien de la feuille de route, et il a fallu 4 essais pour retrouver le projet                         | `show_project` et `resume_project` donnent le lien ; « le cahier du pressing » retrouve `cahier-de-pressing`                                                                                                                 |

## Grille UX (avant le code)

| Personne              | Moment                                      | Attendu                                                                     |
| --------------------- | ------------------------------------------- | --------------------------------------------------------------------------- |
| Gérante d'un pressing | L'app a besoin d'une base                   | Aucune question technique ; l'assistant dit au plus « c'est enregistré »    |
| Gérante d'un pressing | Elle ouvre le lien de l'aperçu le lendemain | Une page claire qui attend, puis son app                                    |
| Gérante d'un pressing | Elle regarde la feuille de route            | Le plan qu'elle a validé, et ce qui avance                                  |
| Gérante d'un pressing | Autre chat : « le cahier du pressing »      | Le projet est retrouvé du premier coup, avec le lien de la feuille de route |
| Développeur           | Réglages · Variables                        | Il voit quelles valeurs Pono a remplies ; il peut les remplacer             |

## Preuves

- `apps/api/tests/provided-variables.test.ts` : base créée au lancement ; clé générée et base remplies
  puis envoyées au site à sa création ; une valeur tapée par la personne reprend la main ; outil non
  relié refusé avec sa raison ; un envoi qui nomme des tâches les démarre ; outils reliés par usage ;
  projet retrouvé avec les mots de la personne.
- `proof/` : feuille de route (phases, outils reliés, vue Texte), page Tâches repliée, variables
  « générée par Pono », page de réveil de l'aperçu, ordinateur et téléphone.
- Le rapport du test complet relancé sur les mêmes 21 critères (hors dépôt public, avec la stratégie).
