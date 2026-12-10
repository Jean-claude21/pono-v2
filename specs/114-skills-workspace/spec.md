# 114 — L'espace Skills (lot 6 de la refonte)

**Branche** : `114-skills-workspace` · **Décision** : D-118 · **Date** : 2026-12-10

## Pourquoi (analyse avant code)

Page « Skills » du 2026-12-10, captures `proof/before-*` : 2 854 px de haut au bureau (3 877 au
téléphone), 23 descriptions en anglais, 23 boutons « Lire les instructions et les fichiers »
identiques, le lecteur en texte brut sans rendu ni couleurs, aucun moyen de modifier un skill de
Pono pour son équipe, aucun import, aucun historique.

| Critère             | Avant                         | Après                                                      |
| ------------------- | ----------------------------- | ---------------------------------------------------------- |
| Langue              | descriptions en anglais       | description française pour chaque skill de base            |
| Trouver un skill    | défilement                    | recherche + filtre par famille                             |
| Ouvrir              | bouton répété, lecteur en bas | la ligne entière ouvre la page du skill                    |
| Lire                | texte brut                    | arbre des fichiers, Markdown rendu, code coloré            |
| Adapter             | impossible                    | « Créer ma version » (sauf skill verrouillé), éditeur      |
| Revenir en arrière  | impossible                    | historique : relire, revenir à une version, revenir à Pono |
| Apporter ses skills | formulaire d'un seul fichier  | import dossier, zip, lien GitHub (avec ses fichiers)       |
| Garde-fou opérateur | aucun                         | verrous dans Administration ; sûreté toujours verrouillée  |
| Téléphone           | 3 877 px                      | 3 462 px, une colonne, arbre au-dessus du fichier          |

Personas : la créatrice (« que sait faire mon IA ? » → liste en français), le développeur
(« je veux notre règle SEO » → Créer ma version), l'équipe qui a déjà ses skills (→ import zip ou
GitHub), l'opérateur (« personne ne touche à la sûreté » → verrous).

## Ce qui change

1. **Liste** : recherche, familles, une ligne par skill (nom, description française, Pono / Ta
   version / privé, nombre de fichiers, « Ouvrir »). « Importer des skills » dans la barre.
2. **Page d'un skill** (`/skills/<nom>`) : arbre des fichiers ; Markdown en « Aperçu » ou
   « Source » colorée ; code coloré selon son extension.
3. **Créer ma version** d'un skill de base non verrouillé : descriptions française et anglaise,
   éditeur de chaque fichier. La version remplace le skill de Pono pour l'organisation seulement.
4. **Historique** : chaque enregistrement est gardé ; relire une version, y revenir ; « Revenir au
   skill de Pono » retire la version.
5. **Import** : un dossier, un zip (lu dans le navigateur) ou un lien GitHub lu avec la connexion de
   la personne. Chaque `SKILL.md` devient un skill avec ses fichiers texte ; ce qui ne se lit pas est
   dit par chemin.
6. **Verrous** dans Administration : un skill verrouillé n'a plus « Créer ma version » et une version
   faite avant cesse de s'appliquer. Les skills de sûreté le sont toujours.
7. **Carte dans le chat** : `get_skill` montre le skill (description française, fichiers, « Ouvrir le
   skill dans Pono ») ; les autres assistants lisent les mêmes faits en texte.

Rien n'est retiré : l'onglet « Tes skills », le partage et le formulaire restent ; le lecteur en
ligne est remplacé par la page du skill, qui montre les mêmes fichiers.

## Preuves

- Tests API : `catalog.test.ts` (version d'un skill de base, verrou, historique et retour, import
  dossier/zip, import GitHub), `chat-cards.test.ts` (carte d'un skill). Suite complète verte.
- Captures `proof/` : `skills-list-*`, `skill-open-*`, `skill-source-*`, `skill-make-mine-desktop`,
  `skill-history-desktop`, `skill-read-version-desktop`, `skill-locked-desktop`,
  `skill-import-zip-desktop`, `skill-imported-desktop`, `admin-locks-desktop`, `skill-mine-phone`.
