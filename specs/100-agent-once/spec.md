# 100 — L'agent de code connecté une fois, pour tous les projets

**Branche** : `100-agent-once` · **Décision** : D-106 (remplace une phrase de D-073) ·
**Date** : 2026-12-09

## Pourquoi

Chaque projet a son sandbox. Jusqu'ici, Claude Code ou Codex se connectaient dans chaque
sandbox, sandbox éveillé : un geste par projet, et rien à voir quand le sandbox dort. L'auteur a
choisi que Pono garde une copie scellée de la connexion, pour la donner à tous les projets.

## Ce que livre 100

1. **Claude Code, avec l'abonnement** : la console lance le jeton longue durée officiel
   (`claude setup-token`) dans le sandbox, ouvre la page d'Anthropic, transmet le code. Pono lit
   le jeton une fois, le scelle et efface le journal de connexion. Ou : « J'ai déjà un jeton »,
   collé depuis son ordinateur, sans sandbox éveillé.
2. **Codex, avec ChatGPT** : la première connexion faite dans un sandbox devient celle de tous les
   projets ; Pono pose le fichier avant chaque tâche et garde la copie la plus récente.
3. **Chaque tâche** (créneau ou `hand_task` depuis un chat) reçoit la connexion partagée : le
   jeton de Claude Code dans l'environnement de l'agent, le fichier de Codex sur le disque.
4. **La carte « Ton agent de code »** dit « Connecté pour tous tes projets », même quand le
   sandbox dort, avec « Déconnecter partout ». Elle est aussi dans Connexions.
5. API : `GET /v1/agent-accounts`, `POST /v1/agent-accounts/claude-code`,
   `DELETE /v1/agent-accounts/:agent` (console seulement). Table `agent_accounts` avec RLS
   (migration 0051).

## Preuves

- Réel, sandbox du projet de preuve, 2026-12-09 : depuis la console, « Avec mon abonnement
  Claude » ouvre `claude.com/cai/oauth/authorize` (page officielle) ; un code faux est refusé
  dans les mots de Claude ; rien n'est connecté ni laissé sur le disque ; le sandbox se rendort.
  Captures `proof/real-sandbox-*.webp`.
- Console locale : jeton collé, « Connecté pour tous tes projets » sur Connexions et sur un projet
  au sandbox endormi, jeton absent de la page et de l'API, « Déconnecter partout ». Captures
  `proof/connections-*.webp`, `proof/paste-token.webp`, `proof/connected-everywhere.webp`,
  `proof/project-sandbox-asleep.webp`.
- `apps/api/tests/agent-shared.test.ts` (11 tests) et `agent.test.ts` ; suite complète de l'API verte
  (484 réussis).

- Réel, 2026-12-10, avec le compte Claude de l'auteur : le premier vrai code n'a rien connecté.
  Deux défauts trouvés et corrigés (101) : Entrée envoyée avec le code était prise pour du texte
  collé, la page attendait ; le jeton est dessiné en partie par des cases d'un affichage précédent
  (le terminal ne réécrit que ce qui change), il est maintenant lu après avoir rejoué la page sur
  une grille. Ensuite : jeton de 108 caractères gardé scellé, effacé du sandbox ; `handTask` a donné
  une vraie tâche à Claude Code (une phrase sous le titre), il a modifié `src/content.ts` et
  `src/routes/index.tsx`, vérifié `tsc` et le build, rien poussé ; modification annulée ensuite.

## Ce qui manque

Codex (ChatGPT) avec un vrai compte : même parcours, pas encore fait. Le sandbox de preuve n'a pas
pnpm (l'agent a pris npx) : vérifier le modèle de sandbox des nouveaux projets.
