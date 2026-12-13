# 129 — Cadrer une idée

## Pourquoi

« Crée-moi un système de gestion de pressing » partait directement en lancement : le chat résumait
la conversation dans `PRODUCT.md`, puis improvisait. Personne ne validait ce qui allait être
construit. Le plan validé le 2026-12-10 prévoit le cadrage : une idée, cinq questions au plus, une
fiche écrite, validée par la personne avant de lancer.

## Ce qui change

| Avant                                           | Après                                                                                        |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Le chat lançait le projet sur un résumé libre   | Le chat pose cinq questions au plus, puis propose une fiche : pour qui, usages, réussite…    |
| La fiche n'était lue par personne avant l'agent | La personne la relit dans la console, coche ou corrige les usages, puis valide               |
| `launch_project` prenait le résumé              | `launch_project` lance avec la fiche validée (`briefId`) ; une fiche non validée est refusée |
| Un projet existant ne pouvait pas être recadré  | Une fiche pour un projet existant devient une PR sur `PRODUCT.md` à la validation            |
| À décider ignorait les idées                    | Une fiche à valider attend dans À décider, au format commun (127)                            |

Les cinq questions, les mêmes pour tous les projets (Pono n'utilise pas d'IA pour les choisir) :

1. Pour qui est-ce ?
2. Que doit-on pouvoir y faire ? Les choses principales, une par ligne.
3. À quoi verra-t-on que c'est réussi ?
4. Quel ton, quel style ?
5. Que faut-il éviter ?

Le chat ne pose que celles auxquelles l'idée ne répond pas déjà. Il en déduit les services dont le
projet aura besoin (paiements, emails, visites, comptes, erreurs), que la personne voit et corrige.

Aucun outil MCP de plus (le plafond de 64 est gardé, D-124) : `launch_project` reçoit `frame`.

## Grille UX (avant le code)

Écrans : le chat, la page « Fiche à valider » (`/briefs/:id`), À décider.

| Personne              | Question                                 | Réponse de l'écran                                                                |
| --------------------- | ---------------------------------------- | --------------------------------------------------------------------------------- |
| Gérante d'un pressing | « Je veux un système pour mon pressing » | Le chat pose ses questions, puis donne un lien : « Ta fiche est prête à relire »  |
| Gérante pressée       | « Est-ce qu'il a bien compris ? »        | Une page : l'idée, pour qui, les usages cochables, la réussite, le ton, à éviter  |
| Personne précise      | « Il manque la livraison à domicile »    | « Corriger » : chaque champ s'édite, un usage s'ajoute ou se retire               |
| Personne prudente     | « Rien ne part avant que je dise oui ? » | Intro : « Rien n'est créé avant ta validation » ; le lancement refuse une ébauche |
| Après validation      | « Et maintenant ? »                      | « Fiche validée », et la phrase à dire à son IA pour lancer, à copier             |
| Projet déjà lancé     | « Je veux recadrer mon projet »          | La validation ouvre une PR sur `PRODUCT.md`, avec son lien                        |
| Dans À décider        | « Qu'est-ce qui m'attend ? »             | « Fiche à valider », avec « Relire la fiche » et « Laisser »                      |
| Téléphone             | « Je valide depuis mon téléphone »       | Sections l'une sous l'autre, cases pleine largeur, boutons en bas                 |

Mode Operate : retenue, une seule couleur d'action, rayon 0, typographie de la console.

## Preuves

- `apps/api/tests/briefs.test.ts` : ébauche gardée et visible dans À décider ; lancement refusé avant
  validation ; seule la personne valide ; une correction ne change que les champs donnés ; fiche
  validée écrite dans `PRODUCT.md` au lancement et liée au projet, refusée une seconde fois ; fiche
  d'un projet existant en PR sur `PRODUCT.md` ; fiche laissée hors d'À décider.
- `decision-format.test.ts` couvre la nouvelle sorte « Fiche à valider » (127).
- Suite complète verte, `pnpm check` vert.
- Captures `proof/` : `brief-desktop` (la fiche d'un pressing), `brief-correct-desktop`,
  `brief-validated-desktop` (un usage décoché, retiré), `brief-phone`.

Constat en chemin : le harnais de test avait une horloge figée au 2026-11-12 et des sessions de
30 jours lues avec l'horloge de la base ; toute la suite échouait à partir du 2026-12-12 à midi.
Corrigé à part (PR 174) : une session est lue avec l'horloge qui l'a ouverte.
