# 140 — Ce que les tests réels du 13 décembre ont corrigé

## Pourquoi

Après 138 et 139, six tests réels (T1 à T6) ont été joués sur les vrais services : un agent seul
dans un créneau, le compte rendu du matin et les décisions au téléphone, une vraie CI cassée,
Claude Code relié par le connecteur, plusieurs projets en même temps, la veille et le réveil d'un
sandbox. Les critères ont été écrits avant le lancement. Chaque défaut trouvé est corrigé ici
(D-145).

## Ce qui change

| Trouvé par | Constat                                                                                                             | Correction                                                                                                                                   |
| ---------- | ------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| T4.1       | Claude lit sur le Bureau que #1 et #4 sont faites, alors que la feuille de route les montre en cours                | « Fait sans toi » ne compte que ce que l'état confirme ; une tâche renvoyée par les contrôles est « essayée »                                |
| T1.2       | 4 tâches prises par un chat hier, jamais rendues, bloquent tout le plan                                             | Après 6 h sans travail de Pono, une tâche « en cours » ou « prévue » revient dans la file (sans compter un essai), avec une ligne au journal |
| T1.3       | Tout lancement s'arrête en une seconde : Claude n'est pas dans le sandbox                                           | Claude Code et Codex s'installent au premier usage                                                                                           |
| T1.4       | Le compte Claude refuse (403) ; Pono note « code 1 » et réessaie trois fois                                         | Un refus de compte (401, 403) rend la tâche à la personne dès la première fois, avec le message et le geste à faire                          |
| T5         | Un travail qui finit juste après l'heure garde son sandbox une heure de plus                                        | Le cycle ferme ce qui finit dans les 10 minutes suivantes                                                                                    |
| T4.3       | Après la mise en production du plan par Pono, toute mise en ligne depuis dev est refusée (« production en avance ») | Pono fusionne vraiment la production dans dev, à la mise en production et à la proposition suivante                                          |
| T3.1       | Le signal « CI cassée » s'affiche « undefined: the CI fails on dev »                                                | Les signaux CI et déploiement portent leurs mots en français et en anglais, et leur projet ; la liste complète le projet manquant            |
| T3.1       | La tâche ouverte par une boucle a un titre anglais                                                                  | Le titre est en français d'abord (D-061)                                                                                                     |
| T2.2       | L'e-mail d'alertes répète « Un service approche de sa limite » trois fois sans dire lequel                          | Chaque ligne nomme le service et son remplissage, ou le projet et ce qu'il demande                                                           |
| T2.2       | Le compte rendu montre le titre brut anglais d'un signal                                                            | Il reprend les mots du signal dans chaque langue, avec le projet                                                                             |
| T2.3       | Sur téléphone, la feuille de route fait 504 px pour un écran de 390 px                                              | Les sept vues défilent dans leur barre ; l'état d'une tâche passe sous son titre                                                             |
| T2.3       | `#tasks` n'ouvre pas la vue Tâches sur téléphone                                                                    | La vue suit l'adresse, même quand elle arrive après l'affichage                                                                              |

## Grille UX (avant le code)

| Personne              | Moment                                             | Attendu                                                      |
| --------------------- | -------------------------------------------------- | ------------------------------------------------------------ |
| Gérante d'un pressing | Elle lit « Fait sans toi » le matin                | Seulement ce qui est vraiment fait ; le reste est « essayé » |
| Gérante d'un pressing | Son agent ne peut pas travailler (compte refusé)   | Une phrase qui dit pourquoi et quoi faire, une seule fois    |
| Gérante d'un pressing | Elle reçoit un e-mail d'alerte                     | Quel service, quel projet, sans répétition                   |
| L'auteur              | Il dit « oui, mets en ligne » après un plan validé | La mise en ligne passe, les tâches se ferment                |
| Développeur           | Il ouvre la feuille de route sur son téléphone     | Rien ne dépasse de l'écran ; la vue demandée s'ouvre         |

## Preuves

- `apps/api/tests/real-140.test.ts` : tâches oubliées remises (et pas celle où Pono travaille),
  installation de Claude et Codex, fermeture au bon cycle, e-mails qui nomment, compte rendu
  bilingue, refus de compte lu dans la vraie ligne de Claude.
- `apps/api/tests/release-flow.test.ts` : le plan mis en production par Pono est fusionné dans dev,
  sans réalignement « sans fichier ».
- `apps/api/tests/night.test.ts`, `incidents.test.ts`, `business.test.ts` : attentes mises à jour.
- Captures réelles dans `proof/` : feuille de route au téléphone, Bureau avec le signal nommé, page
  de réveil puis application réveillée en 9 s, À décider au téléphone, site en ligne après la mise
  en ligne dite dans le chat.
- Rapport des tests réels, critère par critère : hors dépôt (stratégie interne).
