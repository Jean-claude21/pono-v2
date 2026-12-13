# 138 — Ce que l'audit du 13 décembre a corrigé dans le système

## Pourquoi

L'audit du 13 décembre a relu toutes les pages et les données réelles : 58 captures, la base, les
tickets et les PR des projets d'essai. Il a trouvé que la console ment sur l'état d'un projet en
production. Il a aussi trouvé que Pono ouvre deux fois la même tâche, et que plusieurs refus restent
sans suite. L'auteur a tranché tous les points (D-143).

## Ce qui change

| Constat de l'audit                                                                                 | Correction                                                                                                                                                                                               |
| -------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Trois versions en production, mais les 5 tâches restent ouvertes : « 0 tâche sur 5 terminée »      | `propose_release` reçoit `tasks`. Quand la version arrive en production, ces tâches sont acceptées et leur ticket est fermé avec un mot. La routine (« Accepter seul quand c'est vert ») passe la sienne |
| `mon-pressing` : 15 tickets pour 7 tâches ; « Créer la fiche de dépôt » trois fois                 | Une tâche ouverte au même titre (casse, accents et ponctuation à part) est rendue telle quelle. `add_task` le dit à l'assistant                                                                          |
| La PR du plan reste refusée pour « aperçu manquant » quand le site est créé après elle             | Une proposition qui ne touche que `.pono/` n'attend pas d'aperçu. Elle passe dès que ses contrôles sont verts : c'est le plan déjà validé dans le chat                                                   |
| Une CI cassée sur `dev` n'est qu'un refus de mise en ligne                                         | La boucle « CI cassée » lit `dev`. Elle agit par défaut dans un créneau, et un refus pour CI rouge lève son signal même sans crochet                                                                     |
| La mise en ligne depuis le chat est coupée par défaut ; la console dit « Ton IA ne valide jamais » | Ouverte par défaut, y compris pour les comptes existants. La règle affichée dit « Ton IA ne met en ligne que sur ta parole »                                                                             |
| Jargon dit à la personne ; PR nommées « Release dev »                                              | Les consignes de l'assistant interdisent fournisseur, branche et numéro. La PR porte la première phrase du résumé                                                                                        |
| Les 10 mêmes lignes de failles sous chaque version                                                 | Un contrôle passé avec des remarques tient en une ligne repliable                                                                                                                                        |

## Grille UX (avant le code)

| Personne                    | Moment                                        | Attendu                                                             |
| --------------------------- | --------------------------------------------- | ------------------------------------------------------------------- |
| Gérante d'un pressing       | Elle demande « on en est où ? » le lendemain  | Les tâches livrées sont faites, pas « En cours »                    |
| Gérante d'un pressing       | Elle dit « oui, mets en ligne » dans son chat | C'est en ligne, sans passer par la console                          |
| L'auteur, plusieurs projets | Il ouvre Planning                             | Chaque tâche une seule fois                                         |
| Développeur                 | Mises en ligne                                | Ce que chaque version termine ; les remarques sans blocage repliées |
| Développeur                 | Sa CI casse sur `dev` la nuit                 | Une tâche de réparation au prochain créneau                         |

## Preuves

- `apps/api/tests/reliability-138.test.ts` :
  - une version validée ferme ses deux tâches et laisse la troisième ;
  - pas de doublon ;
  - le plan passe sans aperçu ;
  - une CI rouge ouvre, puis une CI verte ferme le signal ;
  - le titre vient du résumé ;
  - le chat est ouvert par défaut.
- `apps/api/tests/incidents.test.ts` : un échec sur `dev` devient une tâche sans aucun réglage ; une
  autre branche ne dit rien.
- Réel, sur `carnet-des-depots` (GitHub, Netlify) :
  - la PR du plan n° 6, bloquée depuis le test du 12 décembre, a été fusionnée par Pono à la
    réévaluation ;
  - la version n° 10 a été refusée depuis le chat (appel MCP), sans réglage.
- Trouvé pendant la preuve : la table `org_settings` force sa politique même sur le propriétaire.
  Une mise à jour de migration n'y change donc aucune ligne en silence. La migration 0066 lève la
  contrainte le temps de la mise à jour, puis la remet.
- `proof/` : la page Mises en ligne (plan passé, remarques repliées), la fiche du projet, la règle.
