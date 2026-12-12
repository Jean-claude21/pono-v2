# 124 — Les outils sont des données

## Pourquoi

Après 123, les boucles sont des fichiers, mais les mesures restaient codées : chaque nouvel outil
demandait du code Pono (un connecteur, un lecteur, son nom et son logo dans la console). La vitesse
et l'accessibilité, demandées depuis 122, n'avaient aucune mesure. Le plan validé (D-126) dit : un
outil relié apporte ses mesures.

## Ce qui change

| Avant                                                        | Après                                                                                       |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------- |
| Chaque outil = du code Pono                                  | Un outil = un fichier `apps/api/catalog/tools/<outil>.yaml` : champs, vérification, mesures |
| Lecture codée par mesure                                     | Chaque mesure déclare sa lecture : appel HTTP ou outil MCP de l'outil, chemin du nombre     |
| Ni vitesse ni accessibilité                                  | PageSpeed Insights, déclaré par fichier : `site.speed` et `site.accessibility` (sur 100)    |
| La console gardait la liste des mesures, des sortes d'outils | Noms, rôles, sortes et logos viennent de Pono ; la console ne connaît aucun outil déclaré   |
| Aucune boucle de qualité                                     | « Site lent » (sous 50) et « Accessibilité faible » (sous 90), réglables, en observation    |

Chaque personne relie PageSpeed avec sa propre clé Google ; Pono n'a pas de clé commune. Un audit
par projet et par passage donne les deux notes (le même appel n'est fait qu'une fois). Un projet
sans adresse de production n'est pas lu.

## Le flux

Fichier d'outil ↓ connectable comme les autres (la personne donne sa clé, Pono la vérifie chez
l'outil) ↓ ses mesures rejoignent le catalogue ↓ une boucle (de Pono ou de la personne) les lit à
son rythme, avec la clé de la personne et l'adresse du projet ↓ signal, À décider ou tâche.

## Grille UX (avant le code)

Écrans : Outils (section par sorte), carte des boucles, panneau « Nouvelle boucle ».

| Personne                           | Question                                    | Réponse de l'écran                                                                 |
| ---------------------------------- | ------------------------------------------- | ---------------------------------------------------------------------------------- |
| Boutique en ligne                  | « Mon site est-il rapide sur téléphone ? »  | Section « Qualité du site », PageSpeed avec son vrai logo, Connecter avec sa clé   |
| Agence                             | « Préviens-moi si un site client ralentit » | Boucle « Site lent » sur la carte ; seuil réglable sur 100                         |
| Personne soucieuse d'accessibilité | « Et l'accessibilité ? »                    | « Accessibilité faible » sous 90 sur 100 ; une boucle à soi sur la même mesure     |
| Personne qui écrit sa boucle       | « Vitesse du site sous 60 »                 | Mesure choisissable ; sans clé : « relie d'abord PageSpeed Insights »              |
| Développeur                        | « J'ajoute un outil à Pono ? »              | Un fichier : champs, vérification, mesures (HTTP ou MCP) ; aucune ligne de console |
| Téléphone                          | « Je relie depuis mon téléphone »           | La carte de l'outil en une colonne, Connecter pleine largeur                       |

## Preuves

- `apps/api/tests/declared-tools.test.ts` : connexion avec la clé de la personne (refus d'une mauvaise
  clé), mesures au catalogue, un seul audit pour les deux notes et la boucle « Site lent » qui
  propose dans les mots de la personne, aucun relevé sans adresse de production, lecture par un
  serveur MCP.
- Suite complète verte, `pnpm check` vert.
- Captures : `proof/connect-pagespeed-*.webp`, `proof/map-*.webp`, `proof/new-speed-*.webp`, bureau
  et téléphone.

## À faire par l'auteur

- Le relevé réel demande une clé Google personnelle : le quota sans clé de Google était épuisé au
  moment du test (réponse 429). Une fois la clé reliée dans Outils, la boucle « Site lent » lit le
  vrai score au passage de 5 h UTC.
