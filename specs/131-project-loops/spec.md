# 131 — Boucles proposées avec le projet

## Pourquoi

« Crée-moi un pressing, et corrige quand il y a une erreur » : la personne ne devrait pas avoir à
chercher, dans la page Boucles, lesquelles comptent pour son projet. La fiche (129) dit déjà de quoi
le projet a besoin (paiements, visites, emails, comptes, erreurs). Pono en déduit les boucles à
suivre et les propose avec le projet.

## Ce qui change

| Avant                                            | Après                                                                                                                                |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| Les boucles se choisissaient sur la page Boucles | La fiche montre « Ce que Pono suivra » : les boucles qui comptent pour ce projet                                                     |
| Rien ne reliait une boucle aux besoins           | Toujours : erreurs, site en panne, déploiement en échec, CI cassée, après la mise en ligne ; paiements et visites ajoutent les leurs |
| Le lancement ne parlait pas des boucles          | `launch_project` avec `briefId` répond aussi `loops` : les boucles proposées, les besoins non suivis et le lien                      |
| Un besoin sans boucle passait inaperçu           | « Aucune boucle ne suit encore : Emails. » est écrit, jamais caché                                                                   |

Chaque ligne dit ce que la boucle surveille, l'outil qu'elle lit (avec son logo) ou « Outil pas
relié : le relier », pourquoi elle est là, et son niveau. « Passer à Proposer » est le geste de la
page Boucles : le niveau vaut pour tous les projets, et la page le dit.

Aucun outil MCP de plus (plafond de 64, D-124) ; aucune table de plus.

## Grille UX (avant le code)

Écran : la fiche (`/briefs/:id`, section `#loops`), et la réponse du lancement dans le chat.

| Personne              | Question                                     | Réponse de l'écran                                                                       |
| --------------------- | -------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Gérante d'un pressing | « Qu'est-ce qui sera surveillé ? »           | « Ce que Pono suivra » : sept boucles, chacune avec sa phrase « Quand … »                |
| Gérante prudente      | « Qu'est-ce que ça fait si je l'active ? »   | L'intro dit la différence : « Observer » note ; « Proposer » apporte une tâche à décider |
| Personne sans Sentry  | « Pourquoi rien ne bouge sur les erreurs ? » | « Outil pas relié : le relier », lien vers Outils                                        |
| Personne qui vend     | « Et mes ventes ? »                          | Les boucles de ventes, marquées « Paiements », parce que la fiche le demande             |
| Personne attentive    | « Et mes emails ? »                          | « Aucune boucle ne suit encore : Emails. »                                               |
| Gérante d'un pressing | « Et les commandes en retard ? »             | Dit franchement : Pono ne lit pas encore les chiffres de l'app elle-même                 |
| Téléphone             | « Je l'active depuis mon téléphone »         | Lignes l'une sous l'autre, bouton sous chaque boucle                                     |

Mode Operate : retenue, une seule couleur d'action, rayon 0, vrais logos des outils.

## Preuves

- `apps/api/tests/brief-loops.test.ts` : le choix des boucles par besoin (toujours, puis paiements,
  visites) ; emails et comptes déclarés non suivis ; la route rend les boucles avec leur niveau et
  leur raison ; « Proposer » se voit aussitôt ; le lancement répond les boucles et le lien `#loops`.
- Suite complète verte, `pnpm check` vert.
- Captures `proof/` : `brief-desktop`, `brief-phone` (la fiche entière), `loops-desktop`,
  `loops-phone` (la section seule).

Constat en chemin : la 130 utilisait une variable CSS inexistante (`--line`) ; corrigé en
`--hairline`, le trait sous chaque usage du plan apparaît.

Limite dite franchement : suivre les chiffres propres à l'app (commandes en retard d'un pressing)
demanderait que l'app expose ses mesures à Pono. Ce n'est pas construit.
