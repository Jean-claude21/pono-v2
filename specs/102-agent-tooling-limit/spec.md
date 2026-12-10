# 102 — L'agent a pnpm, et la limite de l'abonnement n'est pas un échec

**Branche** : `102-agent-tooling-limit` · **Décision** : D-107

## Pourquoi

Le vrai test du 2026-12-10 a montré deux choses : un sandbox fait avant l'image de Pono n'a pas
`pnpm` (l'agent a pris `npx`), et l'abonnement Claude de l'auteur a atteint sa limite de 5 heures.
Claude Code s'arrête alors avec un code de sortie 0 et la phrase « You've hit your 5-hour limit ·
resets 2am (UTC) » : Pono l'aurait compté comme un essai raté, puis relancé aussitôt.

## Ce que livre 102

- Avant chaque travail d'agent (lancement par Pono et `hand_task`), `pnpm` est mis sur le chemin par
  corepack s'il manque, dans le dossier de la personne, sans question.
- Une limite d'abonnement (Claude « hit your … limit », Codex « usage limit ») ramène la tâche dans
  la file, sans compter d'essai, sans second essai immédiat, sans toucher au disjoncteur, avec un
  mot pour la personne : « La limite de ton abonnement est atteinte (reprise : …). La tâche repart
  au prochain créneau ; cet essai ne compte pas. »

## Écarté pour l'instant

`CLAUDE_CODE_SUBPROCESS_ENV_SCRUB=1` (retirer le jeton des commandes lancées par Claude) : prouvé
sur un vrai sandbox qu'il exige `bubblewrap` (absent de l'image) et qu'il remet Claude Code en mode
« demander la permission », ce qui demande une liste d'outils autorisés. Il sera repris avec l'image
suivante et un essai réel complet.

## Preuves

- Réel, 2026-12-10 : `corepack enable --install-directory ~/.local/bin pnpm` installe pnpm sur le
  sandbox de preuve ; `bubblewrap` s'installe et tourne ; le message de limite est celui cité.
- `tests/jobs.test.ts` : limite → tâche prête, 0 essai, un seul job, note avec l'heure de reprise.
