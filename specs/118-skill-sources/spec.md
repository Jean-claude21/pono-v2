# 118 — Sources de skills

## Pourquoi

Un skill utile existe souvent déjà ailleurs. Avant 118, il fallait connaître son lien GitHub, et
l'import se faisait à l'aveugle. L'assistant ne proposait rien au moment où un skill aurait aidé.

## Ce qui change

| Avant                                              | Après                                                                                  |
| -------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Trois sources : dossier, zip, lien GitHub          | Quatre : « Chercher » dans l'annuaire public skills.sh, puis les trois autres          |
| Un lien GitHub est importé directement             | Il est lu d'abord : fichiers, scripts, licence, instructions ; puis importé            |
| L'assistant liste tous les skills                  | Avec `task`, il propose ceux qui aident, dans une carte : Ajouter, Non, Lire dans Pono |
| Un skill de l'annuaire n'a pas d'adresse dans Pono | `/catalog?skill=propriétaire/dépôt/skill` ouvre sa lecture                             |

## Grille UX (avant le code)

| Personne                         | Question                                 | Réponse de l'écran                                                        |
| -------------------------------- | ---------------------------------------- | ------------------------------------------------------------------------- |
| Fondatrice qui débute            | « Y a-t-il déjà un skill pour le SEO ? » | Chercher « seo », résultats classés par installations                     |
| Développeur prudent              | « Que vais-je installer ? »              | La lecture : fichiers, scripts signalés, licence, instructions            |
| Personne pressée, dans le chat   | « Mon assistant sait-il faire ? »        | La carte propose ; un clic ajoute par PR, un clic refuse                  |
| Tout le monde, annuaire en panne | « Est-ce cassé ? »                       | Une phrase dit que l'annuaire ne répond pas ; les autres sources marchent |

## Limites dites franchement

- skills.sh n'a pas d'API publique documentée pour la recherche : Pono utilise celle de son site, la
  met en cache et sait vivre sans elle.
- L'annuaire ne donne pas le dossier du skill : Pono essaie les emplacements usuels ; s'il ne trouve
  rien, il le dit.
- Pono ne note pas la sûreté d'un skill : la personne le lit avant de l'importer.

## Preuves

- `apps/api/tests/skill-sources.test.ts` : annuaire (tri, cache, panne), dossiers essayés, lecture
  avant import (scripts, licence du dépôt, rien d'importé en lisant), suggestions et carte du chat
  (Ajouter, Non qui retire, pas de doublon avec Pono).
- Captures (vrai annuaire, vrai dépôt) : `proof/directory-search-{desktop,phone}.webp`,
  `proof/skill-preview-{desktop,phone}.webp`.
