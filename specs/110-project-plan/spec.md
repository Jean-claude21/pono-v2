# 110 — Le plan du projet et la navigation à deux niveaux (lot 2 de la refonte)

**Branche** : `110-project-plan` · **Décision** : D-114 · **Date** : 2026-12-10

## Pourquoi

L'audit du 2026-12-10 : on ne savait pas toujours où l'on était (fil d'Ariane « Bureau › Projets »),
le projet ouvert se voyait peu, et le chemin du projet tenait dans un schéma à deux couloirs sans
l'agent de code, les outils ni les boucles. La maquette validée (`pono-strategie/maquette-plan`)
s'inspire du canevas de Specific : des blocs compacts, des liens nommés, une étape suivante, un
panneau pour chaque détail.

## Ce qui change

1. **Le menu en deux niveaux** : en haut, le sélecteur de projet (son état, la liste de tous les
   projets, « Tous les projets », « Nouveau projet ») et le menu « où il tourne » (production avec
   son adresse, dev = le sandbox). Puis « Ce projet » (Plan, Tâches, Mises en ligne, Visites,
   Sandbox, Réglages, Journal) et « Tout le compte » (Bureau, À décider, Planning, Journal,
   Assistants, Outils, Skills, Boucles). Le projet du menu est celui ouvert, sinon le dernier ouvert.
2. **Le Plan, accueil du projet** : les blocs (agent de code, sandbox, code, règle, hébergeur, base,
   ton IA, les outils du projet reliés ou non, les boucles) et les liens nommés entre eux (« code
   dans », « pousse », « propose v2 », « met en ligne », « lu chaque heure », « nourrit », « pas
   relié »). Une ligne d'état donne la prochaine étape et son bouton. Un clic ouvre un panneau à
   droite ; pour la règle qui attend, l'avant / après et la décision, comme dans À décider. Vue
   Liste à côté. Les versions et les signaux restent sous le plan.
3. **Sur téléphone** : la liste empilée avec le nom de chaque lien, le panneau en plein écran, la
   barre du bas Bureau, À décider, Projet, Menu ; les onglets du projet restent en haut de page.
4. **Une seule fois chaque chose** : sur le Plan, le bouton « Valider » de l'en-tête disparaît, la
   ligne d'état le porte.
5. **Dans le chat** : `show_project` rend le même plan (MCP Apps et ChatGPT), angles droits, liens
   nommés, prochaine étape ; le texte porte les mêmes faits pour les autres assistants.
6. **L'API du chemin** donne en plus les agents de code connectés, les outils du projet (relié ou
   non) et les boucles (nombre, niveaux, signaux ouverts du projet).

## Preuves

- `apps/api/tests/handover.test.ts` : le plan porte l'agent, les outils, les boucles ; la vue du chat
  dit la prochaine étape, sans cercle ni coin arrondi.
- `proof/` : plan, panneau de la règle, vue Liste, sélecteur de projet, page de compte, téléphone
  (plan, panneau, menu).
