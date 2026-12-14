# Roadmap — Pono

- **Statut** : `v1` · **Version** : `1` · **Validée** : en attente de l'auteur
- **Axe** : dépendances et preuves, jamais des dates.
- **Règle** : une phase se ferme sur sa preuve écrite dans `docs/VERITE_ET_PREUVES.md`.

## But

Un constructeur voit tous ses projets et leur coût au même endroit, lance un projet depuis sa
conversation sur un serveur prêt, et la production obéit à la règle qu'il a choisie.

## Matrice des surfaces

| Surface                 | Décision de la personne           | Données                            | Action réelle                | Preuve                                    |
| ----------------------- | --------------------------------- | ---------------------------------- | ---------------------------- | ----------------------------------------- |
| Console · projets       | lequel reprendre                  | projet, environnement, déploiement | ouvrir un lien qui marche    | les projets réels de l'auteur, état juste |
| Console · consommation  | quoi couper, quoi surveiller      | abonnement, relevé                 | alerte avant épuisement      | total du mois comparé aux factures        |
| MCP                     | agir sans quitter la conversation | les mêmes                          | les mêmes outils             | Claude Code reconnaît « on continue X »   |
| Console · serveurs      | lancer, mettre en veille          | serveur de projet                  | serveur alloué, limite tenue | premier lien mesuré                       |
| Console · mise en ligne | valider, ou laisser faire         | proposition, verdict, mode         | production déployée          | un refus, une validation, un automatique  |

---

## Phase 0 — Le socle · `001-foundation`

> **Livrée le 2026-11-12.** Preuve : isolation de deux organisations (tests), console FR/EN.

**Objectif.** Un dépôt où l'on peut livrer vite et sans peur.

- Monorepo pnpm : `apps/api` (Hono), `apps/web` (TanStack Start), `packages/design`.
- TypeScript strict, ESLint, Prettier, Vitest, contrôle des textes en dur.
- Postgres : rôle propriétaire et rôle applicatif, migrations SQL versionnées, organisation et
  membre avec RLS forcée, transaction par organisation.
- API : `/health`, erreurs aux codes stables, configuration validée par Zod.
- Console : la coquille (rail, langue FR/EN) sur le système visuel.
- CI GitHub Actions.

**Preuve.** `pnpm check` et `pnpm test` verts ; deux organisations étanches prouvées par un test.

## Phase 1 — L'atelier · `002-workshop`

> **Livrée le 2026-11-12, en local.** Preuve : projets réels importés sans saisie. Restent la
> connexion GitHub en ligne (application à créer par l'auteur) et l'adaptateur Coolify.

**Objectif.** Voir l'état réel de ses projets au même endroit.

- Connexion par GitHub ; organisation personnelle créée à la première connexion.
- Connexions aux fournisseurs (GitHub, Neon, Netlify, Cloudflare) : autorisation ou clé scellée,
  coupure qui efface.
- Import d'un dépôt : lecture de son état (dernier commit, déploiements, adresse de production,
  base) sans saisie.
- Écrans : liste des projets, fiche projet.

**Preuve.** Les projets réels de l'auteur importés, état vérifié à la main chez chaque fournisseur.

## Phase 2 — La consommation · `003-usage`

> **Livrée le 2026-11-12, en local.** Preuve : 60 relevés réels (Netlify, Neon, Cloudflare),
> GitHub et OpenAI « indisponibles » faute de droit. Alertes par email ; rappel avant la fin d'une
> période payée (D-044).

**Objectif.** Un total juste de ses abonnements, et l'alerte avant que ça lâche.

- Relevés mesurés : Neon, Netlify, Cloudflare, GitHub, Agent37, OpenAI.
- Abonnements déclarés (Claude, domaines…), renouvellements.
- Total du mois, coût par projet, prévision, sources affichées.
- Alertes : seuils et email (Telegram retiré, D-044).

**Preuve.** Le total de l'auteur pour un mois, comparé ligne à ligne à ses factures.

## Phase 3 — Pono par MCP · `004-mcp`

> **Livrée le 2026-11-12, en local.** Preuve : un client MCP réel passe par la console, reconnaît
> « lectio » et le dépôt d'un dossier. Reste l'autorisation OAuth pour le connecteur Claude.ai.

**Objectif.** Parler à Pono depuis sa conversation.

- Serveur MCP distant, autorisation OAuth avec consentement dans la console.
- Outils : lister, trouver, reprendre un projet ; lire la consommation.
- Reconnaissance : nom, dépôt du dossier, projets récents ; question quand c'est ambigu.

**Preuve.** Depuis Claude Code, « on continue lectio » reprend le bon projet.

## Phase 4 — Les serveurs de projet · `005-project-servers`

> **Livrée le 2026-11-12, en local.** Preuve : cycle complet sur Agent37 ; limite du plan tenue.
> Restent les variables de dev scellées et le contrôle des secrets avant commit.

**Objectif.** Une phrase, et le projet a son serveur.

- Port `ProjectServerHost`, adaptateur Agent37.
- Limite de serveurs actifs par plan, veille et réveil, plafond de dépense.
- Lancer un projet : dépôt, base, serveur, premier aperçu.
- Variables de dev scellées, jamais de clé de production sur un serveur.

**Preuve.** Un projet lancé depuis une conversation ; le temps jusqu'au premier lien publié tel
quel.

## Phase 5 — La mise en ligne sous garde-fou · `006-guarded-release`

> **Codée et testée le 2026-11-12.** Reste la preuve sur un projet réel, avec l'auteur (elle
> écrit chez GitHub).

- Garde-fous : secrets, migrations, preview ; contrôle des secrets avant chaque commit du serveur.
- Les trois modes (D-006), retour arrière.

**Preuve.** Un refus, une validation et une mise en ligne automatique sur un projet réel.

## Phase 6 — Templates et skills · `007-templates`

> **Codée et testée le 2026-11-12.** Restent les dépôts de départ par template et la preuve en
> production.

**Preuve.** Un template a mené un vrai projet en production.

## Phase 7 — Plans, facturation, administration · `008-billing-admin`

> **Codée et testée le 2026-11-12.** Reste le compte Stripe de l'auteur.

**Preuve.** Un premier paiement reçu ; l'administration voit coût et revenu par organisation.

## Phase 8 — Le manifeste et l'adoption · `009-manifest`

> **Codée et testée le 2026-11-12.** Schéma JSON publié par Pono le 2026-11-26 (D-044).

**Preuve.** Un dépôt sans manifeste, dans n'importe quelle technologie, reçoit sa PR `pono/manifest`.

## Phase 9 — Le niveau de la personne · `010-profile`

> **Codée et testée le 2026-11-12.** Reste l'application GitHub en production (auteur).

**Preuve.** Le niveau choisi dans la console guide l'agent, et l'inverse.

## Phase 10 — Le catalogue sur trois niveaux · `011-catalog`

> **Codée et testée le 2026-11-12.** Restent les dépôts de départ officiels de la base Pono (auteur).

**Preuve.** Un template importé par l'exploitant lance un projet généré depuis son dépôt.

## Phase 11 — Les visites · `012-analytics`

> **Codée et testée le 2026-11-12**, sur réponses enregistrées. Reste le compte Umami (auteur).

**Preuve.** Un projet lancé compte ses visites dès le premier jour, lues chez Umami.

## Phase 12 — Les tâches de fond · `013-operations`

> **Codée et testée le 2026-11-12** ; la tâche pg-boss tourne sur l'API locale. Restent la clé
> Resend et une instance Coolify (auteur).

**Preuve.** Une production tombée après une fusion automatique revient en arrière seule, une fois.

## Phase 13 — L'accès des agents · `014-agent-access`

> **Codée et testée le 2026-11-12.** Reste la preuve du connecteur Claude.ai, avec le domaine.

**Preuve.** Le connecteur Claude.ai se relie par OAuth et reprend un projet.

## Phase 14 — Preuves à plusieurs · `015-live-proofs`

> **Prouvée le 2026-11-12** : trois personnes, trois serveurs Agent37 réels, limite et isolation
> tenues, tout rendu.

## Phase 15 — La boucle de dev · `017-dev-loop`

> **Prouvée le 2026-11-12** sur Agent37 et GitHub. Restent l'application GitHub (jetons d'une
> heure) et le domaine (webhook enregistré, preview sous le domaine de Pono).

**Preuve.** Une modification sur le serveur recharge la preview ; une poussée faite ailleurs la suit.

## Phases 16 à 23 — En ligne, depuis n'importe quel chat, jusqu'à la v1

> **Livrées et déployées sur `pono.kete.digital` le 2026-11-14.**

| Phase | Spec                | Ce qui est prouvé                                                                                                                                                                  |
| ----- | ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 16    | `019-deploy`        | une image, une adresse ; Coolify, Neon, Resend, Umami en ligne (D-024)                                                                                                             |
| 17    | `020-chat-coding`   | coder depuis Claude.ai ou ChatGPT, par MCP seul, sur le serveur (D-027)                                                                                                            |
| 18    | `021-workbench`     | atelier aligné sur les agents open source, skills Agent Skills (D-028)                                                                                                             |
| 19    | —                   | services reliés par connexion, l'agent dit ce qui manque (D-029)                                                                                                                   |
| 20    | —                   | profit de l'hébergeur : preview lisible, santé, recharge (D-030)                                                                                                                   |
| 21    | `022-server-safety` | preview privée, réseau limité, sauvegardes (D-031)                                                                                                                                 |
| 22    | `023-v1`            | jetons GitHub renouvelés (D-032), catalogue par catégories (D-033), gabarit `pono-web` (D-034), skills épinglées (D-035), dépôts de départ (D-036), mise en ligne par Pono (D-037) |

**Preuve de la phase 6 tenue** : un template a mené un vrai projet en production
(`scripts/template-live.ts`).

### Restent, gestes de l'auteur

- ~~Application GitHub : permissions « Administration » et « Webhooks »~~ — faite (Kete Pono, droits
  demandés le 2026-11-23, installations acceptées selon l'auteur le 2026-11-26).
- Relier Claude.ai à `https://pono.kete.digital/mcp` (preuve OAuth en ligne).
- Application OAuth Netlify (connexion en un clic au lieu d'une clé).

### Après la v1

L'agent qui tourne sur le serveur (Pono paie l'IA), la copie d'un serveur pour essayer sans risque,
une galerie ouverte aux créateurs.

---

## Phases 24 à 26 — Après le premier tour réel · `034` à `036`

> **Codées et testées le 2026-11-28 et 29**, après le tour réel par MCP sur la production.

| Phase | Spec                           | Ce qui est prouvé                                                                                                                                                          |
| ----- | ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 24    | `034-fiabilite-mises-en-ligne` | deux mises en ligne de suite, réalignement de dev, retour arrière qui dit ce qui revient, « en ligne » vérifié, démo jamais publiée, erreurs qui disent quoi faire (D-048) |
| 25    | `035-valeur-du-site`           | brief de la conversation, suite dite par Pono, `review_design`, garde-fou démonstration, outils tolérants, liens de partage à l’adresse de Pono (D-049)                    |
| 26    | `036-remise-et-chemin`         | chemin vivant (console et chat), compte rendu en mots simples, remise au client, clé d’agent copiable (D-050)                                                              |

**Restent** : le tour réel après déploiement (`scripts/release-live.ts`), Sentry à brancher en production (`PONO_SENTRY_DSN`), masquer aussi la barre d’adresse de l’aperçu (sous-domaine générique et relais).

---

## Backlog

Second fournisseur de serveurs · invités par projet · mode « Pono héberge » · galerie de templates
par des créateurs · application mobile.

---

## Plan validé le 2026-12-02 · fiabilité, sécurité, autonomie

> Ordre : d'abord voir, ensuite vérifier, ensuite rendre autonome. Une spec par étape, fusionnée
> dans `dev` ; la production seulement à l'accord de l'auteur. Explication complète :
> page « Pono avancé » (artefact privé de l'auteur).

| Phase                              | Contenu                                                                                                                                                                                                                                                                                                                                                                                          | Attend de l'auteur                             |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------- |
| 1 · Voir et assainir               | Pono branché sur le GlitchTip de Kete, inscription GlitchTip fermée ; plus d'interrogation toutes les 3 s à l'accueil ; courriels d'alerte en français ; l'IA signale le réseau du sandbox quand c'est utile ; « base non reliée » dans le schéma ; l'inbox lisible par l'assistant ; ménage des branches et des brouillons                                                                      | le compte GlitchTip                            |
| 2 · Essai des routines             | La routine de chaque assistant (Claude, ChatGPT, Codex) appelle Pono à heure fixe, sur téléphone et ordinateur ; le worker dans le cloud est écarté (tout se fait sur le sandbox Pono)                                                                                                                                                                                                           | coller les consignes                           |
| 3 · Vérifier et sécurité           | **`verify`** (construction, typage, lint, tests, failles, secrets, design : un verdict) ; OSV-Scanner ; règles Gitleaks ; garde-fou des failles critiques (bloquent en Auto, avertissent ailleurs) ; gabarit de sandbox v7 avec pare-feu de paquets ; alertes GitHub du dépôt                                                                                                                    | accord pour les alertes                        |
| 4 · Outils activables et consignes | Pour chaque service connecté : « Guider » (l'IA lit ces données) et « Signaler » (un changement crée un signal), par organisation et par projet ; les consignes de la personne, rassemblées en une skill remise à l'IA ; table des signaux et vue « Signaux » ; premiers signaux (visites, déploiement en échec, consommation) ; connecteur de suivi d'erreurs des projets (GlitchTip ou Sentry) | rien                                           |
| 5 · Pono avancé                    | Tâches GitHub étiquetées « pono » ; plan (ordre, date, budget, 3 essais, une tâche à la fois par projet, projets l'un après l'autre) ; outils de la routine ; signal devenu tâche selon les consignes ; surveillance après mise en ligne ; résumé du matin par courriel, écran « Cette nuit », heures de calme ; essai sur Struo en mode Demander                                                | permissions Issues et Projects de l'App GitHub |
| 6 · Extension                      | Supabase ; outils MCP allégés ; valeurs de production par Pono (D-007) ; adresse de l'aperçu masquée ; WhatsApp ; second fournisseur de sandboxes                                                                                                                                                                                                                                                | rien                                           |

Choix tranchés : routine à 2 h, résumé à 8 h ; tâches sur GitHub, exécution chez Pono ; résumé par
courriel puis WhatsApp ; 3 essais par tâche ; erreurs de Pono dans GlitchTip.

Avancement : phase 5 codée et en production (055 règles, 056 tâches et routine, 057 nuit et
matin, 059 surveillance après mise en ligne et signal devenu tâche, 060 fermer un signal ; reste
l’essai sur Struo en mode Demander) ; phase 6 commencée par 058, outils MCP allégés (D-068) ;
063 l’agent de code de la personne dans le sandbox, `hand_task` depuis n’importe quel chat (D-073).

## Roadmap 2027 · la console d'atelier (064 à 090)

> Validée le 2026-12-07 (D-074, D-075). Une spec Spec Kit par étape, une branche `NNN-slug` tirée
> de `staging`, une PR vers `staging` ; la production à l'accord de l'auteur. Le détail (but,
> données, API et MCP, écran, preuve) vit dans la roadmap privée de l'auteur.

| Phase                     | Specs     | État                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ------------------------- | --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A · La nouvelle console   | 064 à 067 | 064 fait : charte, UI SDK, page `/admin/design` ; 065 fait : coque, palette, ajout rapide, tiroir, raccourcis, Journal ; 066 fait : Bureau, À décider, `/v1/desk` ; 067 fait : projet en onglets, vues des tâches, grille des projets                                                                                                                                                                                                                                                                                       |
| B · Des tâches complètes  | 068 à 070 | 068 fait : neuf états, critères, rapport, décider en un geste, historique ; 069 fait : contrôles avant décision ; 070 fait : tiroir en onglets, diff, `show_task`, A/R/L. Phase B terminée                                                                                                                                                                                                                                                                                                                                  |
| C · Pono lance le travail | 071 à 074 | 071 fait : créneaux, pauses, « Pendant ton absence » ; 072 fait : Pono lance l'agent dans le créneau (D-078) ; 073 fait : suivi en direct et Arrêter (D-079) ; 074 fait : minutes, plafond et jetons (D-080). Phase C terminée                                                                                                                                                                                                                                                                                              |
| D · Le planning           | 075 à 076 | 075 fait : planifier une tâche (D-081) ; 076 fait : vue Planning semaine, mois, jalons, glisser et clavier (D-082). Phase D terminée                                                                                                                                                                                                                                                                                                                                                                                        |
| E · Les outils            | 077 à 080 | 077 fait : « Pour… j'utilise… » (D-083) ; 078 fait : serveurs MCP de la personne, droits, passerelle, jeton de travail (D-084 ; preuve Sentry réelle en attente) ; 079 fait : une clé par projet chez Resend, Neon, Cloudflare, révoquée d'un clic ou à la coupure (D-085) ; 080 fait : tâches dans Linear au choix du projet, déplacement des tâches ouvertes (D-086 ; preuve Linear réelle en attente). Phase E terminée                                                                                                  |
| F · Les boucles           | 081 à 084 | 081 fait : moteur de boucles, cinq boucles, quatre niveaux, Réglages → Règles → Boucles (D-087) ; 082 fait : workflow et déploiement en échec, erreurs, en tâches par les boucles (D-088 ; preuve réelle en attente) ; 083 fait : la mise en ligne surveillée une heure, retour arrière proposé ou fait seul (D-089 ; preuve réelle en attente) ; 084 fait : ventes de la semaine (Stripe, Chariow) et au plus trois propositions, notes de l'agent pour les consignes (D-090 ; preuve réelle en attente). Phase F terminée |
| G · Entrée et chats       | 085 à 087 | 085 fait : dépôts compris, import multiple, choix des dépôts sur GitHub, « Pour que ça avance sans toi » (D-091 ; preuve chronométrée en attente) ; 086 fait (cartes, D-092 ; tours réels en attente) ; 087 fait : mise en ligne depuis un chat, coupée par défaut (D-093). Phase G terminée                                                                                                                                                                                                                                |
| H · Finition et preuve    | 088 à 090 | 088 fait : journal avec l’origine et filtres, réglages en sections, consommation en trois lignes (D-094) ; 089 fait : menaces écrites avec leurs preuves, injection par ticket corrigée, architecture expliquée (D-095) ; 090 fait : mesures de la semaine, page publique à jour, /health sans base (D-096 ; tour réel après la mise en production)                                                                                                                                                                         |

## Après le vrai test (091 à 095)

> Décidé le 2026-12-08 après le vrai test de la console (D-097). Même cycle : une spec, une
> branche, une PR vers `staging`.

| Spec | But                                                                                                          | État         |
| ---- | ------------------------------------------------------------------------------------------------------------ | ------------ |
| 091  | Corriger ce que le vrai test a cassé                                                                         | fait (D-097) |
| 092  | Outils et usages libres, avec consigne ; vrais logos                                                         | fait (D-098) |
| 093  | Planche-contact : système visuel, captures, Bureau en images                                                 | fait (D-099) |
| 094  | À décider sur deux colonnes, remarque à l'agent, zone changée                                                | fait (D-100) |
| 095  | Chargement en ébauche ; minutes seules ; entrée Assistants                                                   | fait (D-101) |
| 096  | Coûts dans Administration ; relier en un clic ; outils par MCP                                               | fait (D-102) |
| 097  | Codex relié par le navigateur                                                                                | fait (D-103) |
| 098  | Projet en versions, revenir, Premier jour, Planning, quota                                                   | fait (D-104) |
| 099  | Choisir un outil avec son logo ; semaine de 0 h à 23 h                                                       | fait (D-105) |
| 100  | L'agent de code connecté une fois pour tous les projets                                                      | fait (D-106) |
| 102  | pnpm toujours là ; la limite d'un abonnement n'est pas un échec                                              | fait (D-107) |
| 103  | Page de confidentialité ; Moneroo hors du paiement de Pono                                                   | fait (D-108) |
| 104  | Tâche prête dite, vue avant/après, acceptée seule si choisi                                                  | fait (D-109) |
| 105  | Pono suit le flux du projet : staging d'abord, la CI attendue                                                | fait (D-110) |
| 106  | La méthode Kete en skills, posées à chaque travail d'agent                                                   | fait (D-111) |
| 108  | Tous les outils en bas de Connexions, reliés une fois                                                        | fait (D-112) |
| 109  | Bureau limité à tes projets, agent connecté de partout                                                       | fait (D-113) |
| 110  | Le plan du projet ; menu à deux niveaux                                                                      | fait (D-114) |
| 111  | Tes IA ; agent par défaut et exceptions par projet                                                           | fait (D-115) |
| 112  | Copilot, Gemini, Le Chat ; essai réel avant d’entrer                                                         | fait (D-116) |
| 113  | Outils en trois blocs ; grille ou liste                                                                      | fait (D-117) |
| 114  | Espace Skills : page par skill, ma version, historique, import                                               | fait (D-118) |
| 115  | Fichiers du projet : plan.yaml, fiche, AGENTS.md, règles qui durcissent                                      | fait (D-119) |
| 116  | Forme d’une app : skill app-shape, starters dans la forme, starter de base                                   | fait (D-120) |
| 117  | Kit de design : DESIGN.md, trois univers, choix par PR, contrastes en CI                                     | fait (D-121) |
| 117b | Direction par projet : DESIGN.md au format Google, lint officiel, skill                                      | fait (D-122) |
| 118  | Sources de skills : annuaire skills.sh, lecture avant import, suggestions                                    | fait (D-123) |
| 119  | Carte des boucles : phrase, circuit allumé, 30 jours, rythme de lecture                                      | fait (D-124) |
| 120  | Modèles de boucles : fichiers partageables, boucles de la semaine, « Toujours »                              | fait (D-125) |
| 121  | Boucles génériques : catalogue de mesures, chemins écrits, moteur sans IA                                    | fait (D-126) |
| 122  | Écrire sa boucle : phrase mot par mot, faisabilité depuis le chat, lien à valider                            | fait (D-127) |
| 123  | Les boucles sont des données : 11 fichiers, quatre sortes de condition, un moteur                            | fait (D-128) |
| 124  | Les outils sont des données : fichier par outil, lecture HTTP ou MCP, PageSpeed                              | fait (D-129) |
| 125  | Des actions ouvertes : une boucle appelle un outil MCP de la personne, sous son droit                        | fait (D-130) |
| 126  | Des objectifs chiffrés : une cible d'ici une date, sur toute mesure, lue chaque jour                         | fait (D-131) |
| 127  | Un seul format pour À décider : un bloc par décision, lu par la console et le chat                           | fait (D-132) |
| 128  | Le Plan déduit des outils réels : outils lus par les boucles, boucles nommées, objectifs                     | fait (D-133) |
| 129  | Cadrer une idée : cinq questions, une fiche validée par la personne, puis le lancement                       | fait (D-134) |
| 130  | Plan proposé par usage de la fiche, validé par la personne, puis construction suivie                         | fait (D-135) |
| 131  | Boucles proposées avec le projet, lues dans la fiche ; besoins non suivis dits                               | fait (D-136) |
| 132  | Le plan se construit dans la discussion : brouillon vivant, manques dits, une phase à la fois                | fait (D-137) |
| 133  | Les besoins d'un projet viennent du catalogue des outils ; boucles déduites, sans liste à part               | fait (D-138) |
| 134  | La feuille de route d'un projet : phases, tableau, calendrier, jalons, texte ; agenda privé                  | fait (D-139) |
| 135  | Test réel du chat (assistant relié à Pono, personne simulée) et ses corrections                              | fait (D-140) |
| 136  | Test complet sur critères : Pono remplit les valeurs, plan tenu, aperçu réveillé                             | fait (D-141) |
| 137  | Test relancé jusqu'à la production : valeurs, base, build, crochet CI, versions                              | fait (D-142) |
| 138  | Audit : la mise en ligne ferme ses tâches, pas de doublon, plan sans aperçu, CI de dev, chat                 | fait (D-143) |
| 139  | Simplification : Vue d'ensemble, tâches dans la feuille de route, outils une fois, journal plié              | fait (D-144) |
| 140  | Tests réels : tâches oubliées remises, agent installé, refus de compte, plan fusionné dans dev, e-mails      | fait (D-145) |
| 141  | Tests en production : la parole accepte, la mise en ligne nomme ses tâches, « déjà fait » n'est pas un échec | fait (D-146) |
| 142  | Tests en production : les critères vérifiés par l'agent comptent, la tâche faite seule arrive à la personne  | fait (D-147) |
| 143  | Tests en production : la tâche d'une boucle dont la cause a disparu se ferme seule                           | fait (D-148) |
| 144  | La qualité vérifiée comme la sécurité : règles dans les réponses, image et largeur mesurées, skills lues     | fait (D-149) |
| 145  | Qualité mesurée sur l'accueil seulement ; construction par IPv4 avec nouvelles tentatives                    | fait (D-150) |
