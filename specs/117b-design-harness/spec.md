# 117b — Le harnais de design : une direction par projet, au format de Google

**Branche** : `117b-design-harness` · **Décision** : D-122 · **Date** : 2026-12-11

## Pourquoi (analyse avant code)

117 proposait trois univers à choisir et un DESIGN.md générique, en prose. Retour de l'auteur : un
bon design ne vient pas d'un choix dans une liste, et DESIGN.md n'était pas au format que tout le
monde lit (Google, getdesign.md).

Ce que font les outils qui sortent un site propre à partir d'une phrase (sources lues avant de
coder : le skill officiel `spark-app-template` de GitHub, licence MIT ; le guide frontend public
d'OpenAI pour Codex ; la spécification DESIGN.md de Google) :

| Étape          | GitHub Spark                                           | ChatGPT / Codex                                   |
| -------------- | ------------------------------------------------------ | ------------------------------------------------- |
| Avant de coder | un PRD écrit : direction, palette, polices, composants | une thèse visuelle, un plan de contenu            |
| Système        | palettes OKLCH choisies, deux ou trois polices         | deux polices, une couleur d'accent                |
| Interdits      | Inter, Roboto, Arial, Space Grotesk par défaut         | cartes par défaut, texte de remplissage           |
| Vérification   | contrastes WCAG AA, Core Web Vitals                    | captures réelles, tests marque, image, hiérarchie |

Correction de la spec 117 : Spark écrit bien sa direction dans le dépôt (son PRD). Ce qui manquait à
Pono n'était pas un choix de thèmes mais cette méthode, et un format que tous les outils lisent.

| Critère                | Avant (117)                 | Après (117b)                                                                      |
| ---------------------- | --------------------------- | --------------------------------------------------------------------------------- |
| Le format de DESIGN.md | prose seule, propre à Pono  | format de Google : jetons YAML en tête, sections dans l'ordre de la spec          |
| La source des valeurs  | chaque univers (CSS)        | DESIGN.md seul ; `tokens.css` en est généré, jamais écrit à la main               |
| Le design d'un projet  | un univers parmi trois      | une direction écrite à partir de la fiche (skill `design-direction`)              |
| Les univers            | la fin du choix             | des points de départ dans les starters (`--world`, ou `world` au lancement)       |
| La vérification        | contrastes des univers      | le lint officiel de Google + les règles de Pono (jetons, clair/sombre, 2 polices) |
| Au lancement           | `world`                     | `design` : un DESIGN.md complet, vérifié avant toute création                     |
| Dans la console        | planche des univers + texte | bloc « Direction » : nom, palette, polices, état du contrôle ; puis la prose      |
| Les images             | rien                        | photos de la personne, sinon banque libre notée dans `CREDITS.md`                 |

### Grille UX de l'onglet « Le design » (avant code)

| Persona                        | Sa question                       | Réponse à l'écran                                                                                    |
| ------------------------------ | --------------------------------- | ---------------------------------------------------------------------------------------------------- |
| La commerçante (non technique) | « À quoi ressemblera mon site ? » | la palette en pastilles, les polices nommées, puis la direction en mots                              |
| La commerçante                 | « Comment changer ? »             | « Demande à ton assistant… » quand c'est encore le point de départ ; « Modifier » propose une PR     |
| Le développeur                 | « Le fichier est-il valide ? »    | l'état du contrôle (Vérifiée, N problèmes, Point de départ, Ancien format) et la liste des problèmes |
| L'agent (tous assistants)      | « Que dois-je respecter ? »       | `resume_project` rend DESIGN.md et ses problèmes ; `next` demande la direction quand elle manque     |

**Retiré, sur décision de l'auteur** : la planche des univers de la console et sa route
(`POST /v1/projects/:id/design`). Une fois le projet doté de sa direction, elle mentait : « Nuancier,
univers actuel » avec des captures aux couleurs du starter, et un bouton qui aurait écrasé la
direction. Restent la lecture Visuel/Texte et « Modifier » ; le texte de DESIGN.md s'affiche sans
ses jetons, montrés au-dessus ; la thèse n'est pas répétée dans le bloc (elle ouvre la prose).

## Ce qui change

1. **Starters** (PR shop #3, site #3, dashboard #3, base #2) : DESIGN.md au format de Google ;
   `scripts/design-tokens.mjs` génère `src/design/tokens.css` (plugin Vite au démarrage, au build, à
   chaque enregistrement ; ignoré par git) ; les univers ne gardent que leur mise en page, leurs
   jetons dans `src/design/worlds/<univers>.yaml` (`node scripts/design-tokens.mjs --world <nom>`) ;
   `check-design.mjs` lance le lint de Google (`@google/design.md` 0.5.0, épinglé) et les règles de
   Pono ; une clé `fonts` (extension, ignorée sans bruit par le lint) dit comment charger chaque
   police.
2. **Skill `design-direction`** (multiplateforme, actif sur tous les templates à starter) : lire le
   sujet, écrire la direction, les jetons, les règles, les images, vérifier, regarder ; avec deux
   références : douze palettes par sujet (contrastes vérifiés par un test) et douze paires de polices
   libres de droits — ce que Spark donne à son agent et qui manquait.
3. **API** : `readDesign` (lint + règles), `withWorld` ; `POST /v1/launch` et `launch_project`
   acceptent `design` (refus `design.invalid` avec la liste des problèmes, avant toute création) ;
   un univers choisi au lancement sans direction copie ses jetons dans DESIGN.md.
4. **Console** : bloc « Direction » dans l'onglet « Le design ».
5. **Chat** : `resume_project` rend les problèmes de DESIGN.md et demande la direction quand c'est
   encore « Classique » ou de la prose.

## Preuves

- Tests : `apps/api/tests/design-kit.test.ts` (14) : lecture, contraste pâle, jeton manquant,
  palette sombre, encres des nuanciers, trois polices, fusion d'un univers, les douze palettes du
  skill, ancien format signalé, route d'univers retirée (404), univers au lancement avec ses jetons,
  direction refusée puis acceptée au lancement, `next` qui demande la direction. Suite complète :
  545 tests verts ; `pnpm check` vert.
- Starters : `pnpm check` vert en local et en CI sur les quatre PR. Captures des trois univers avant
  et après : nuancier et vitrine identiques au pixel ; classique ne diffère que par l'interligne des
  titres de carte et la police des boutons, désormais lue des jetons.
- Le cas de l'auteur, « un site de vente de chaussures » : `proof/DESIGN-chaussures.md` écrit avec la
  méthode, appliqué au starter boutique (`proof/starter-chaussures-*.webp` : Fraunces, cuir, craie) et
  lu par la console sur le dépôt de test (`proof/console-direction-*.webp`). Le contenu de
  démonstration du starter reste à remplacer par l'agent : la capture prouve la direction, pas le
  contenu ni les photos.
- Un DESIGN.md de 117 (prose) est signalé « Ancien format » (test), sans rien bloquer.

## Limites dites franchement

- Le harnais guide et vérifie ; il ne garantit pas un beau site. La qualité dépend encore de
  l'assistant qui écrit la direction et les pages.
- Pono ne génère pas d'images : la personne fournit ses photos, sinon l'agent prend une banque libre.
- `@google/design.md` est en alpha (0.5.0) : version épinglée, à relire à chaque montée.
