# 104 — Une tâche prête se dit tout de suite, se voit avant et après, et peut s'accepter seule

**Branche** : `104-fluid-tasks` · **Décision** : D-109

## Pourquoi

Relu avec l'auteur le 2026-12-10 : une tâche finie ne se disait qu'en ouvrant la console, à la fin du
créneau ou au résumé du matin ; une seule capture, de la page d'accueil, sautée quand l'aperçu ne
tournait pas ; et une personne qui veut laisser Pono aller jusqu'à la mise en ligne devait encore
cliquer « Accepter ».

## Ce que livre 104

- **« Ta tâche t'attend »** : un e-mail dès qu'une tâche passe en « À décider » (titre, projet, mot de
  l'agent, lien vers « À décider », lien de l'aperçu), en français puis en anglais. Pendant les heures
  calmes, rien : le résumé du matin le dit (D-067).
- **Captures avant et après de la page touchée** : la page est lue dans les fichiers de route du
  dernier changement (TanStack, React Router, Next, Astro, HTML) ; après = l'aperçu sur ordinateur et
  téléphone ; avant = la même page en ligne, vue par le navigateur du sandbox. L'accueil quand aucune
  route n'est touchée.
- **L'aperçu démarre avant les contrôles** d'une tâche lancée par Pono : les captures ne sont plus
  sautées.
- **Règle « Accepter seul quand c'est vert »** (Règles, éteinte par défaut) : contrôles verts → Pono
  accepte la tâche, propose `dev` à la mise en ligne, et la règle de mise en ligne du projet décide
  (Auto : part seule ; Demander : attend). Un e-mail le dit. L'IA ne valide toujours rien : c'est la
  règle choisie par la personne.

## Preuves

- `tests/jobs.test.ts` : e-mail envoyé avec les liens, rien à 23 h ; règle active → tâche acceptée,
  e-mail « acceptée », journal `task.accepted`.
- `tests/touched-pages.test.ts` : pages lues sur des formes réelles ; capture « avant » à l'adresse
  en ligne.
