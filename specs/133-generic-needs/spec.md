# 133 — Les besoins d'un projet viennent du catalogue des outils

## Pourquoi

La 129 et la 131 avaient réintroduit deux listes écrites à la main, contre la décision du
2026-12-12 (« tout ce qui devrait suivre les outils connectés devient générique ») :

- la fiche ne connaissait que cinq besoins (paiements, emails, visites, comptes, erreurs) ;
- une table disait à la main quelles boucles chaque besoin apportait.

Un pressing qui a besoin de SMS ou d'une imprimante de tickets ne pouvait pas le dire, et une boucle
ajoutée demain par un outil déclaré n'aurait jamais été proposée.

## Ce qui change

| Avant (129, 131)                           | Après (133)                                                                                                                              |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Cinq besoins figés                         | Les besoins sont les usages du catalogue des outils : ceux que Pono connaît, les sortes qu'apporte un outil déclaré, ceux de la personne |
| Table besoin → boucles écrite à la main    | Chaîne déduite : besoin → sorte d'outil → boucles qui lisent cette sorte (la source de leur mesure)                                      |
| « Toujours » : cinq boucles nommées        | « Toujours » : les boucles des usages que tout projet Pono a dès son lancement (code, hébergement, erreurs)                              |
| « Non suivi » écrit pour emails et comptes | « Non suivi » calculé : aucune boucle ne lit la sorte de ce besoin                                                                       |
| L'IA choisissait parmi cinq mots           | `launch_project` répond `knownNeeds` ; un nouveau mot est un usage propre à la personne, gardé tel quel                                  |
| Cases de la console écrites en dur         | La console lit `GET /v1/needs` ; un besoin de la fiche hors catalogue reste coché et affiché                                             |

Les fiches écrites avant se lisent toujours : « emails » devient l'usage « mail ». Rien n'est retiré
de l'écran. Aucun outil MCP de plus, aucune table de plus.

## Grille UX (avant le code)

| Personne              | Question                      | Réponse                                                                                  |
| --------------------- | ----------------------------- | ---------------------------------------------------------------------------------------- |
| Gérante d'un pressing | « Il me faut des SMS »        | L'IA écrit le besoin `sms` ; la fiche l'affiche ; « Aucune boucle ne suit encore : sms » |
| Personne qui vend     | « Et mes ventes ? »           | Paiements apporte les boucles qui lisent les ventes, sans liste à tenir                  |
| Personne qui corrige  | « Je coche ce qu'il faut »    | Les cases sont les usages du catalogue, avec les noms de Pono ou les siens               |
| Auteur de Pono        | « J'ajoute un outil déclaré » | Sa sorte devient un besoin possible et ses boucles sont proposées, sans code             |

## Preuves

- `apps/api/tests/brief-loops.test.ts` : les boucles se déduisent du catalogue ; une sorte apportée
  par un outil déclaré (`sms`) amène sa boucle sans toucher au code ; « emails » se lit « mail » ;
  un besoin sans boucle (mail, imprimante de la personne) est dit ; la route et le lancement
  répondent les boucles et les besoins non suivis.
- `apps/api/tests/briefs.test.ts` : `PRODUCT.md` nomme les besoins par le catalogue.
- Suite complète verte, `pnpm check` vert. Captures `proof/` : la fiche, ses besoins et ses boucles.
