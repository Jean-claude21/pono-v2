# Journal des décisions

> Une décision par entrée : ce qui est tranché, pourquoi, ce que ça coûte, et ce qui la
> renverserait. On n'efface jamais une entrée ; on en ajoute une qui la remplace.

---

## D-001 — Pono repart sur de nouvelles bases, séparé de Kete

**Tranché le 2026-11-12** par l'auteur (« dissocions Pono de Kete d'abord »).

Le nouveau Pono est un dépôt neuf. Il ne dépend d'aucun paquet `@kete/*`. L'ancien Pono (FastAPI)
sert de référence : son mandat, ses garde-fous, son système visuel et ses tests décrivent le
comportement attendu, mais aucun code Python n'est repris.

**Pourquoi.** Aller vite sur un seul produit, sans attendre ni suivre les versions d'un socle
partagé.

**Ce que ça coûte.** Certains mécanismes existent déjà dans kete-core (connexions scellées,
consommation, sandbox) et seront réécrits ici, plus petits.

**Ce qui la renverserait.** Pono stable en production ; une convergence vers `@kete/*` se décide
alors, paquet par paquet.

---

## D-002 — Tout en TypeScript

**Tranché le 2026-11-12.**

- API : **Hono** sur Node 22, seule porte (console, MCP, agents).
- Console : **TanStack Start**, Tailwind 4 non requis : le système visuel `@pono/design` suffit.
- Données : **Postgres** (Neon en ligne, Postgres 17 local pour les tests), requêtes SQL écrites à
  la main avec `pg`, migrations SQL versionnées.
- Validation : **Zod** à chaque frontière.
- Tâches de fond : **pg-boss** quand la première tâche périodique arrive.
- MCP : **SDK MCP officiel** TypeScript.
- Tests : **Vitest**, Playwright pour la console.

**Pourquoi SQL écrit à la main.** Le RLS, les rôles et les politiques s'écrivent en SQL de toute
façon ; un ORM ajouterait une couche à contourner pour l'essentiel.

---

## D-003 — Les serveurs de projet chez Agent37, derrière un port

**Tranché le 2026-11-12.**

Un projet lancé reçoit un serveur. Le premier adaptateur est Agent37 (sandboxes persistantes,
veille, réveil à la première requête, serveurs aux États-Unis). Le port `ProjectServerHost` ne
nomme aucun fournisseur.

**Ce que ça coûte.** Une dépendance à une jeune entreprise ; l'adaptateur la rend remplaçable.

---

## D-004 — La limite porte sur les serveurs actifs en parallèle

**Tranché le 2026-11-12.**

Chaque plan fixe un nombre de serveurs actifs en même temps. Un serveur en veille ne compte pas.
Quand la limite est atteinte, la personne choisit un projet à mettre en veille ou change de plan :
rien ne s'arrête sans elle.

---

## D-005 — Chaque chiffre de consommation dit sa source

**Tranché le 2026-11-12.**

Quatre sources : **mesuré** (lu chez le fournisseur), **estimé** (calculé par Pono), **déclaré**
(saisi par la personne), **indisponible** (un trou, jamais un zéro). Un total additionne et dit sa
composition.

---

## D-006 — Les modes de mise en production suivent la réversibilité

**Tranché le 2026-11-12**, sur la demande de l'auteur d'un mode comparable au contournement des
permissions de Claude.

Trois modes, par projet, avec un mode par défaut pour l'organisation :

1. **Demander** (défaut) : rien ne part sans validation.
2. **Automatique si tout est vert** : si tous les garde-fous passent, Pono fusionne et met en
   ligne ; il revient en arrière seul si la production ne répond plus.
3. **Sans validation** : l'agent met en ligne seul. Activé par une personne, pour une durée
   limitée, inscrit au journal. Les garde-fous de migrations et de preview deviennent des
   avertissements.

Toujours vrai, quel que soit le mode : un secret dans le code bloque ; un agent ne peut jamais
changer le mode lui-même.

**Ce que ça coûte.** Le mode 3 est une exception au principe 5, écrite ici pour être assumée.

---

## D-007 — Pono ne garde pas les secrets de production

**Tranché le 2026-11-12.**

- Les valeurs de production vivent chez l'hébergeur ; Pono les transmet et ne garde que le nom,
  l'environnement, une empreinte et l'auteur.
- Ce que Pono doit garder (accès aux fournisseurs, clés de test des serveurs de dev) est scellé en
  AES-256-GCM sous une clé d'instance, jamais renvoyé, jamais journalisé.
- Un agent ne voit jamais une valeur : il voit des noms. Une valeur ne passe jamais par une
  conversation.
- Un serveur de dev ne reçoit jamais une clé de production.

---

## D-008 — MCP d'abord, console complète

**Tranché le 2026-11-12.**

On parlera souvent à Pono depuis une conversation. Le serveur MCP reconnaît l'intention (lancer un
projet, en reprendre un, le trouver) et chaque outil a son équivalent dans la console.

---

## D-009 — Langues et système visuel

- Code, identifiants, commits : anglais. Documentation de `docs/` : français.
- Écrans en français, et en anglais par catalogue ; aucun texte visible en dur.
- Le système visuel reprend `packages/design/style.css` de l'ancien Pono (discipline Firmo).
  Correctifs de contraste proposés (gris inactif et libellés sous 4,5:1) : en attente de l'auteur.

---

## D-010 — Méthode : Spec Kit, une phase à la fois

- Spec Kit `v0.16.0` : specify → clarify → plan → tasks → analyze → implement → converge.
- Branches : `main` (geste humain), `dev` (intégration, CI verte), `NNN-slug` par phase.
- Tests sur un Postgres 17 local lancé par les tests, ou une branche Neon `test`.

---

## D-011 — Les agents se relient par un jeton personnel, en attendant OAuth

**Tranché le 2026-11-12.**

Une personne donne à un agent un jeton (lecture seule, ou lecture et actions) dans la console ; il
est montré une fois, Pono n'en garde que l'empreinte, et il se coupe d'un clic. Claude Code et tout
client MCP l'acceptent en en-tête. L'autorisation OAuth 2.1 avec enregistrement dynamique, que le
connecteur de Claude.ai exige, vient ensuite.

**Pourquoi.** Le chemin le plus court vers « on continue lectio » depuis Claude Code, sans rien
retirer à la sécurité : mêmes droits que la personne, journal, coupure immédiate.

---

## D-012 — La forme d'un serveur de projet

**Tranché le 2026-11-12.**

2 vCPU, 4 Go, 4 Go de disque (4,76 $ par mois éveillé chez Agent37), veille après 30 minutes,
plafond de 5 $ par mois et par serveur, région États-Unis. Le modèle suit l'agent : Claude Code,
Codex, OpenCode, ou aucun.

---

## D-013 — Le plan ne change que par la facturation

**Tranché le 2026-11-12.**

Le rôle de l'API ne peut pas écrire le plan d'une organisation ; seule la fonction appelée par un
événement signé du fournisseur de paiement le fait. Sans clé Stripe, un fournisseur de développement
signe localement ; en production sans clé, changer de plan est refusé.

---

## D-014 — `pono.yaml` à la racine, et tout projet peut être adopté

**Tranché le 2026-11-12**, sur la demande de l'auteur (« peu importe le projet, on doit pouvoir le
faire »).

- Le manifeste est `pono.yaml`, à la racine : YAML plutôt que HCL ou JSON, pour les commentaires,
  la lecture humaine et l'écriture sûre par les agents ; un schéma strict versionné le valide.
- Il ne contient que des identifiants : ni secret, ni mode de mise en production (D-006).
- Un projet entre par un template ou par adoption. L'adoption pré-remplit le fichier depuis
  `project.yaml`, `.fluxio/project.json`, `stack.hcl` et la détection, et le propose en pull
  request. Pono n'écrit jamais la branche de production.
- Les skills ont trois familles. La sûreté est proposée partout ; l'architecture et le design de
  Pono ne s'imposent qu'aux projets lancés depuis un template.

**Ce qui la renverserait.** Un besoin de configuration que YAML exprime mal (logique, héritage).

---

## D-015 — Trois niveaux, et GitHub comme porte d'entrée

**Tranché le 2026-11-12.**

- Trois niveaux : **guidé** (Pono choisit tout sur sa base), **au choix** (deux ou trois templates
  et quelques options), **expert** (sa technologie, son architecture). Le niveau appartient à la
  personne ; la console et les agents lisent la même réponse.
- On entre par GitHub : la connexion relie le compte et les dépôts en un geste, puisque chaque
  projet vit dans un dépôt de la personne. Celui qui n'a pas de compte est guidé vers la création
  d'un compte gratuit.

**Ce que ça coûte.** Une personne sans GitHub fait un pas de plus. **Ce qui la renverserait.** Un
public qui ne veut pas de code chez lui : un dépôt hébergé par Pono deviendrait alors nécessaire.

---

## D-016 — Le catalogue a trois niveaux, et le partage passe par l'exploitant

**Tranché le 2026-11-12.**

- **Officiel** : les fichiers de Pono, et les templates que l'exploitant importe depuis un dépôt
  (`pono-template.yaml`, `.pono/skills/`). Le dépôt devient le dépôt de départ.
- **Privé** : ce qu'une organisation crée, dans la console ou par MCP. Les skills de sûreté restent
  ceux de Pono ; un nom officiel ne peut pas être repris.
- **Partagé** : ce que l'exploitant a relu et approuvé. Un skill est une consigne exécutée par les
  agents des autres : sans relecture, ce serait une porte d'injection.
- Les skills tiers (Impeccable, Apache-2.0) sont épinglés à une version relue, changée par commit.

**Ce qui la renverserait.** Un volume de propositions qu'une personne ne peut plus relire : il
faudrait alors des relecteurs de confiance, ou une analyse automatique en premier filtre.

---

## D-017 — Les visites se lisent chez Umami, puis PostHog, derrière un port

**Tranché le 2026-11-12**, sur la demande de l'auteur (« on va utiliser Umami maintenant »).

- Le port `SiteAnalytics` ne nomme aucun fournisseur ; Umami (Cloud ou auto-hébergé) est le premier
  adaptateur, PostHog le second.
- Chaque personne connecte son propre compte ; Pono lit, il ne garde aucune donnée de visite.
- Un projet lancé reçoit son site dès le premier jour ; le site est nommé dans `pono.yaml`.
- La console de Pono se compte avec Umami, sans cookie, jamais sur les pages de l'exploitant.

---

## D-018 — Les tâches de fond sur pg-boss, Coolify pour le reste

**Tranché le 2026-11-12**, en appliquant D-002 (pg-boss « quand la première tâche périodique
arrive ») et D-006.

- Un cycle toutes les 15 minutes, file singleton : serveurs, projets, consommation, retour arrière
  automatique, alertes. Il agit au canal `system`, pour aucune personne, et ne peut ni valider, ni
  changer un mode.
- Les alertes partent par email (Resend), avec la clé de Pono ; une alerte n'est envoyée qu'une fois.
- Coolify héberge ce que Netlify et Cloudflare ne font pas tourner. N'ayant pas de retour arrière,
  il est épinglé au commit précédent ; il le reste jusqu'à ce qu'une personne le remette à HEAD.

---

## D-019 — OAuth 2.1 pour les clients MCP, variables scellées pour les serveurs

**Tranché le 2026-11-12**, en suite de D-007 et D-011.

- Pono est son propre serveur d'autorisation : clients publics enregistrés dynamiquement, PKCE S256
  seulement, approbation par une personne dans la console. L'accès accordé devient un jeton d'agent
  ordinaire : mêmes droits que la personne, journal, coupure d'un clic. Pas de jeton de
  rafraîchissement : l'accès dure jusqu'à ce qu'on le coupe.
- Les variables de développement sont tapées par une personne, scellées, envoyées au seul serveur
  du projet au démarrage. Un agent ne voit que des noms et peut en demander un.
- Les noms `PONO_` sont réservés à Pono.

---

## D-020 — La boucle de dev tourne sur le serveur du projet, Pono tient git

**Tranché le 2026-11-12.**

- Le dépôt est cloné sur le serveur du projet, sur `dev`. Pono lance le serveur de dev de la stack et
  publie son port : le rechargement à chaud est celui de la stack, à travers l'adresse publique.
- Pono fait les opérations git (récupérer, pousser) : l'accès passe par un en-tête donné pour une
  seule commande, jamais écrit dans une configuration git ni sur le disque. En attendant
  l'application GitHub, c'est la clé de la personne ; ensuite, un jeton d'une heure limité au dépôt.
- Toute poussée passe par le contrôle des secrets, et ne va que vers `dev`.
- Une poussée vers `dev` faite ailleurs revient sur le serveur, par l'outil ou par un webhook signé.

**Ce que ça coûte.** Le temps d'une commande, la clé est dans la ligne de commande du serveur du
projet — un serveur de la personne elle-même.

---

## D-021 — Dans l'agent de code, Pono se dit sans qu'on le demande

**Tranché le 2026-11-12.**

Un plugin Claude Code donne le serveur MCP de Pono, le contexte du projet à chaque début de session,
une ligne de statut et des commandes. Pour Codex : le serveur MCP et `AGENTS.md`. Le script ne bloque
jamais une session : sans Pono joignable, il se tait.

## D-022 — La console : clair ou sombre, des cartes, la couleur ne dit que l'état

**Tranché le 2026-11-13**, précise le système visuel de D-009.

La console prend la structure de la maquette validée (`design/proposition/`) : barre latérale
groupée, chemin en haut, recherche `Ctrl K`, cartes à trois chiffres, barres fines, onglets. Elle
s'ouvre selon le réglage de l'ordinateur, clair ou sombre, et se change d'un clic. On garde les
invariants : aucune couleur de marque, la couleur ne dit que l'état d'un projet (vert, bleu pour ce
qui est en cours, ambre, rouge, gris), Inter Tight et JetBrains Mono, chiffres tabulaires, le bandeau
verdict en tête de page. L'accueil s'adapte au niveau : la personne guidée voit l'essentiel.

---

## D-023 — Les plans se paient par Moneroo, une période à la fois

**Tranché le 2026-11-13**, remplace Stripe comme moyen par défaut (D-013 reste vrai pour le reste).

Moneroo encaisse Mobile Money et carte, mais pas d'abonnement. Un paiement achète trente jours du
plan ; un second paiement prolonge la période. Le webhook signé (`X-Moneroo-Signature`) ne fait que
prévenir : Pono relit le paiement chez Moneroo (statut, montant, devise, organisation) avant de
changer un plan, et compte chaque paiement une seule fois. La tâche périodique remet au plan gratuit
toute période finie. Stripe reste branché si Moneroo n'est pas configuré.

**Ce que ça coûte.** Pas de prélèvement automatique : la personne repaie chaque mois. Un rappel avant
la fin de la période reste à faire.

## D-024 — Pono tient dans une image, derrière une seule adresse

**Tranché le 2026-11-13.**

Une image Docker porte la console et l'API. Seule la console est exposée ; elle relaie `/auth`,
`/v1`, `/oauth`, `/mcp` et les webhooks signés (`/hooks/*`, `/billing/webhook`) vers l'API, sur la
même machine. Au démarrage, les migrations passent avec le rôle propriétaire, puis l'API et la
console partent ; si l'une s'arrête, le conteneur s'arrête et l'hébergeur le relance. Pono tourne sur
le Coolify de l'auteur, base sur Neon.

## D-025 — Une page publique qui montre l'atelier avant d'en parler

**Tranché le 2026-11-13.**

À l'adresse de Pono, une personne non connectée voit la page publique : la promesse, une vue de
l'atelier dessinée avec les pièces de la console (le verdict en tête), ce que Pono fait, trois
étapes, les agents, les tarifs, les questions. Aucune image générée : l'atelier lui-même est la
meilleure illustration, et le système reste sans couleur de marque.

## D-026 — Aucune question avant la console

**Tranché le 2026-11-13**, précise D-022 et la phase 9.

Après la connexion GitHub, la personne arrive directement dans sa console. Son niveau reste vide
tant qu'elle ne l'a pas choisi dans les réglages ; l'agent, lui, le demande une fois dans la
conversation et l'enregistre (`set_level`). La vue d'ensemble guide en trois étapes jusqu'à l'agent
relié (D-027), sans jamais bloquer.

## D-027 — Coder depuis n'importe quel chat : l'agent écrit sur le serveur du projet

**Tranché le 2026-11-13**, accomplit la phase 4 de la première version (« écrire depuis son agent,
sans poste local ») et complète D-020.

Le serveur MCP offre la main qui écrit, sur le serveur du projet seulement : `list_files`,
`search_code`, `read_file` (lignes numérotées, par plages), `edit_file` (remplacements exacts, tout
ou rien, diff, essai à blanc), `write_file`, `move_file`, `delete_file`, `show_changes`,
`run_command` (borné dans le temps, en fond avec `command_output`). Modelés sur les outils que les
agents connaissent déjà (Claude Code, le serveur de fichiers MCP, Desktop Commander). Les chemins
restent dans le dépôt, hors `.git`, `node_modules` et `.pono` ; toute écriture et toute commande
sont au journal ; aucune sortie ne porte une valeur de développement ; écrire exige « Lecture et
actions ». La production reste derrière la proposition et la règle du projet.

On relie un agent en collant l'adresse MCP de Pono dans Claude ou ChatGPT : OAuth fait le reste,
sans clé. Claude Code passe aussi par OAuth ; seul Codex prend une clé d'accès. Le positionnement
devient : _code depuis n'importe quel chat, ton agent a un serveur pour chaque projet_.

**Ce que ça coûte.** Un agent de chat convient aux changements courants ; un gros chantier reste
plus à l'aise dans Claude Code sur une machine. Les deux chemins mènent au même serveur et à `dev`.

## D-028 — L'atelier suit les agents de code open source, et les skills la norme Agent Skills

**Tranché le 2026-11-14**, précise D-027.

Vérifié à la source (OpenHands, SWE-agent, Codex, OpenCode, Goose, Cline, Aider) : la boîte à outils
du serveur (`toolbox.cjs`) écrit d'un coup (fichier temporaire puis renommage), garde dix retours en
arrière par fichier (`undo_edit`), refuse une modification qui casse la syntaxe d'un fichier qui se
lisait (JSON, JavaScript ; leçon mesurée par SWE-agent), retrouve un texte dont les espaces de bord
diffèrent en le disant, accepte le format `apply_patch` de Codex pour les modèles GPT, donne une
carte du dépôt (`project_map`, à la manière d'Aider), plafonne les recherches à 100 résultats et
renvoie les erreurs du serveur de dev après chaque changement.

Les skills suivent la norme ouverte Agent Skills : un dossier par skill, son `SKILL.md` (nom,
description, puis les instructions) et ses `references/`, `scripts/`, `assets/`. Pono les sert peu à
peu (`list_skills`, `get_skill`, `get_skill_file`), les installe sur le serveur du projet dans
`.claude/skills` et `.agents/skills` hors de git, sans écraser celles du dépôt, et lit les dépôts
de templates qui les rangent ainsi. L'ancien fichier unique se lit encore.

## D-029 — On relie un service en se connectant chez lui ; l'agent dit ce qui manque

**Tranché le 2026-11-14.**

« Services connectés » montre d'abord le chemin d'un projet jusqu'en ligne : code, développement
(inclus), mise en ligne, données, visites et IA. Là où le fournisseur ouvre une connexion à une
application tierce (GitHub, Netlify), on clique et on autorise ; ailleurs, le bouton ouvre la page
du fournisseur où se crée la clé, avec les droits à donner, et Pono trouve seul ce qu'il peut
(le compte Cloudflare). Avant de publier, d'ajouter une base, de compter les visites ou d'utiliser
l'IA, l'agent appelle `what_is_missing` ; un refus pour un service absent porte le lien pour le
relier. L'agent l'explique avec des mots simples et reprend une fois le service relié.

**Ce que ça coûte.** Une connexion par clic demande une application de Pono chez chaque fournisseur,
créée par l'exploitant ; sans elle, la clé guidée reste.

## D-030 — Pono profite de ce que son hébergeur de serveurs offre déjà

**Tranché le 2026-11-14.**

Lu dans la documentation d'Agent37 : la preview porte le nom du projet (`<projet>-<id>`) ; l'état
du dev dit si le serveur a manqué de mémoire ou redémarré ; l'exploitant recharge le portefeuille
depuis l'admin (une page de paiement du fournisseur). Repérés pour la suite : sauvegarde et
restauration d'un serveur, copie d'un serveur, previews privées signées, gabarits de serveur avec
les outils déjà installés, et les agents qui tournent sur le serveur lui-même.

## D-031 — Le serveur d'un projet a ses filets : preview privée, réseau limité, sauvegardes

**Tranché le 2026-11-14.**

- **Preview privée.** Aucun port du serveur n'est plus ouvert à internet. L'adresse de la preview
  passe par Pono (`/v1/projects/:id/preview`), qui vérifie qui l'ouvre puis donne un lien signé du
  fournisseur valable 12 h. Pour montrer le travail à quelqu'un sans compte, « Partager 24 h » (ou
  `share_preview`, de 1 à 168 h) donne un lien qui se ferme seul. Un lien partagé ne se révoque pas
  avant son terme : on choisit une durée courte.
- **Réseau.** Ouvert par défaut. Limité, le serveur ne joint que les registres de paquets,
  l'hébergeur de code, les services de l'hébergeur de serveurs, les domaines de chaque service
  connecté, et ceux que la personne ajoute (60 au plus). Le choix s'applique en quelques secondes,
  sans redémarrage, et suit le serveur s'il est donné plus tard. Seule la personne le change, dans
  la console ; une commande refusée par le réseau le dit à l'agent, qui nomme le domaine à ajouter.
- **Sauvegardes.** Chaque nuit, sept gardées, plus une à la demande toutes les 15 minutes. L'agent
  peut sauvegarder avant un geste risqué (`backup_server`) ; seule la personne restaure, depuis la
  console, après confirmation. La restauration remplace tous les fichiers et arrête le serveur de
  dev ; elle se poursuit après la réponse et le journal dit sa fin.

**Prouvé** sur un vrai serveur Agent37 (`apps/api/scripts/safety-live.ts`, 22 s) : sans lien la
preview répond 401, le lien signé la sert ; un domaine non listé est refusé
(`ERR_SSL_TLSV1_ALERT_ACCESS_DENIED`, reconnu par Pono) ; un fichier changé après la sauvegarde
revient tel qu'il était.

**Restent pour la suite** : un gabarit de serveur Pono (outils déjà installés), la copie d'un
serveur pour essayer sans risque, et l'agent qui tourne sur le serveur lui-même, qui attend la
décision sur qui paie l'IA.

## D-032 — Les jetons qui expirent se renouvellent seuls

**Tranché le 2026-11-14.**

Les jetons d'une application GitHub durent 8 heures. Pono scelle avec eux le jeton de
renouvellement (6 mois) et les renouvelle avant leur fin, sous un verrou de ligne : le jeton de
renouvellement change à chaque usage, deux renouvellements simultanés le perdraient. Un
renouvellement refusé après la fin marque la connexion « expirée » : la personne se reconnecte.
Une clé ordinaire, sans fin, reste comme avant.

## D-033 — Le catalogue se range par catégories, les variantes héritent, la valeur se mesure

**Tranché le 2026-11-14.**

Six catégories : être visible, vendre, prendre rendez-vous, piloter, logiciel, libre. Une variante
nomme son template : elle en hérite la stack, les skills, ce qu'il faut relier et le dépôt de
départ, puis ajoute les siens. Chaque template dit ce qu'il demandera de relier. Sa valeur, c'est ce
qu'il amène en production : projets lancés, projets en ligne, temps médian jusqu'à la première
preview, comptés sur toutes les organisations sans rien livrer d'aucune.

## D-034 — Un gabarit de serveur Pono

**Tranché le 2026-11-14.**

L'image `pono-web` (Agent37, `deploy/server-image`) part de l'image Claude Code d'Agent37 et ajoute
pnpm, Spec Kit, un client Postgres, Chromium et Playwright (Node et Python). Les projets lancés sans
autre agent démarrent dessus quand `PONO_SERVER_TEMPLATE=pono-web` ; sinon, l'image du fournisseur.

## D-035 — Les skills des éditeurs, épinglées et relues

**Tranché le 2026-11-14.**

`frontend-design` et `webapp-testing` (Anthropic, Apache-2.0), `supabase-postgres-best-practices`
(Supabase, MIT, valable pour tout Postgres) sont copiées telles quelles à un commit relu, avec leur
licence (`scripts/vendor-skills.ts`). Écartées : celles de Vercel (sans licence déclarée, ou pensées
pour Next.js). La skill `moneroo-payments` est de Pono, tirée de son intégration prouvée.

## D-036 — Des dépôts de départ réels

**Tranché le 2026-11-14.**

Trois dépôts-modèles publics dans `kete-africa` : `pono-starter-site`, `pono-starter-shop` (Neon,
Moneroo : prix recalculé par le serveur, webhook signé puis relu, paiement compté une fois) et
`pono-starter-dashboard` (tableur publié en CSV). Chacun : TanStack Start, construction Netlify,
textes dans un seul fichier, constitution et première spec Spec Kit, `pono.yaml` qui dit comment il
tourne. Au lancement, Pono attend que GitHub ait fini de générer le dépôt avant d'écrire son
manifeste, et y garde la section `dev` du modèle.

## D-037 — Pono crée le site de production

**Tranché le 2026-11-14.**

« Mettre en ligne » (`put_online`) crée le site chez l'hébergeur relié (Netlify) : une clé de
déploiement en lecture seule posée sur le dépôt, le site lié au dépôt, un webhook de poussée, une
première construction. Ensuite, la production suit les fusions sur la branche principale, sous la
règle du projet. **Ce que ça coûte** : l'application GitHub de Pono doit avoir les permissions
« Administration » (clés de déploiement) et « Webhooks » ; sans elles, Pono le dit clairement.

**Prouvé** (`apps/api/scripts/template-live.ts`, 2 minutes) : template « site » lancé, serveur
`pono-web` prêt en 12 s, dev et preview privée, site Netlify créé, production qui répond, valeur du
template comptée.

## D-038 — L'agent voit ce qu'il construit

**Tranché le 2026-11-23.**

Vu sur un vrai projet codé depuis ChatGPT : l'agent ne pouvait ni voir la preview (il vérifiait
avec `curl`), ni compter sur le rechargement (son petit serveur Node lisait les fichiers une fois).

- `preview_screenshot` : le navigateur du serveur (gabarit `pono-web`) capture une page de la
  preview, sur ordinateur ou téléphone, et la renvoie en image au chat, avec la réponse de la page
  et les erreurs de sa console. Un serveur d'avant le gabarit le dit, sans rien casser.
- Un serveur de dev en `node …` tourne sous `node --watch` ; `dev_status` dit `reloads`, et l'agent
  ne promet le rechargement que s'il est vrai.
- Le rafraîchissement périodique n'écrit au journal que ce qui change (844 lignes identiques en neuf
  jours sur un seul projet).
- La création d'un serveur attend jusqu'à deux minutes : le gabarit, plus lourd, peut démarrer
  lentement sur une machine froide. Playwright pour Python va dans le Python du système : le
  `~/.venv` du serveur le masquait.

**Prouvé** (`apps/api/scripts/eyes-live.ts`) sur un serveur `pono-web` neuf : une modification
servie sans redémarrage, une capture JPEG reçue, l'erreur de console rapportée.

## D-039 — Du chat à la production, sans machine à soi

**Tranché le 2026-11-24.**

Un parcours joué uniquement par MCP, comme ChatGPT ou Claude.ai le font, a montré qu'un agent de
chat ne pouvait jamais mener son travail en production : il pousse sur `dev`, mais rien n'ouvrait la
proposition `dev` → branche principale, et un site créé par « Mettre en ligne » ne construisait
jamais d'aperçu de `dev`, si bien que le garde-fou « preview » refusait toute proposition.

- `propose_release` (et le bouton « Proposer dev et évaluer » de la console) ouvre la proposition
  depuis `dev`, ou retrouve celle qui est ouverte, puis l'évalue. Pono propose ; ce qui part en
  production reste la règle du projet.
- Le site créé construit aussi `dev` en aperçu, et dès sa création, pour le travail poussé avant.
- Une proposition refusée seulement parce que son aperçu n'était pas encore construit est réévaluée
  à l'appel suivant, au lieu de rester refusée pour toujours.
- Les commandes `pnpm dev`, `npm run dev`… des gabarits comptent comme rechargeant seules.
- Un site tout juste créé a une adresse dont l'état est « inconnu », pas « aucune adresse ».

**Prouvé** (`apps/api/scripts/mcp-live.ts`, environ 5 minutes) : par MCP seul, template « site »
lancé, dev, capture, modification suivie sans redémarrage, poussée, mise en ligne, proposition
ouverte depuis `dev`, réévaluée une fois l'aperçu construit, approuvée par la personne, production
qui montre la modification, sauvegarde du serveur. Les gabarits « shop » et « dashboard » vont aussi
en production par Pono (`template-live.ts`, `TEMPLATE=shop|dashboard`).

## D-040 — Le budget d'un serveur, tenu par Pono

**Tranché le 2026-11-24.**

Un serveur plafonné à 0,001 $ tournait encore après dix minutes. La documentation d'Agent37 le
confirme : le plafond d'une instance ne couvre que les appels payants passés par Agent37 (IA,
recherche, outils) ; le temps éveillé n'est jamais plafonné, et l'instance continue de tourner. La
landing disait pourtant « ne dépasse jamais son budget ».

- À chaque cycle (15 minutes), Pono lit ce que chaque serveur a dépensé depuis le début du mois UTC
  (`GET /v1/usage`, par instance, temps éveillé et appels payants ensemble). Un serveur éveillé qui
  atteint son budget est mis en veille, et le journal le dit (`server.budget_reached`).
- Le réveiller est refusé (`servers.budget_reached`, 402) jusqu'au mois suivant.
- La landing dit ce qui est vrai : Pono le met en veille quand il a dépensé son budget du mois.
  Agent37 facture le temps éveillé à la minute mais ne le règle qu'à l'heure : le dépassement
  possible est d'environ une heure de temps éveillé, plus un cycle.

**Prouvé** (`apps/api/scripts/budget-live.ts`) : dépense du mois lue par serveur chez Agent37,
serveur jetable dont le budget est atteint mis en veille, puis libéré.

## D-041 — Les offres réglées par l'exploitant, et les forfaits vendus par licence

**Tranché le 2026-11-24.**

Les prix et les serveurs de chaque forfait étaient écrits dans le code et sur la landing.

- Chaque forfait a son offre en base (`plan_offers`) : prix, serveurs éveillés à la fois, et sa
  vente : « en vente », « à venir » ou « sur demande ». La landing (`GET /v1/offers`, lu sans
  connexion), la console, les limites de serveurs, Moneroo et la vue d'exploitation la lisent.
  « À venir » et « sur demande » n'affichent pas de prix et ne se paient pas en ligne ; « sur
  demande » mène au contact réglé. Le forfait gratuit reste gratuit et en vente.
- Moneroo facture le prix de l'offre au moment du paiement ; ce prix voyage avec le paiement, et le
  webhook vérifie le montant payé contre lui.
- Chariow vend un forfait comme produit de licence. La personne saisit sa clé dans Réglages ; Pono la
  lit à la boutique, l'active une fois pour son atelier, et le forfait court jusqu'à la fin de la
  licence (ou les jours réglés pour une licence sans fin). Une licence compte une fois : saisie dans
  un autre atelier, elle est refusée.
- Les réglages de l'exploitant (clé Chariow, adresse de la boutique, contact) se posent dans
  l'administration : une clé est vérifiée auprès de la boutique, scellée, jamais réaffichée ; à
  défaut, la valeur de l'environnement sert.
- Le badge « Le plus choisi » devient « Conseillé » : sans clients payants, il n'était pas vrai.

**Prouvé** : clé Chariow réelle acceptée, fausse clé refusée, clé de licence inconnue reconnue
comme telle ; parcours complet (activation, double saisie, autre atelier, licence révoquée, autre
produit) sur une boutique simulée. L'activation réelle attend un produit de type licence sur la
boutique.

## D-042 — Vercel comme hébergeur

**Tranché le 2026-11-24.**

Vercel se relie comme Netlify (un jeton), et « Mettre en ligne » y crée le projet. Vercel atteint
le dépôt par sa propre app GitHub : pas de clé de déploiement ni de webhook ; chaque branche
poussée se construit, `dev` en aperçu avec le commit construit, que le garde-fou « preview » lit.
Le jeton agit dans l'équipe par défaut du compte, gardée avec lui. Le retour arrière remet en
production le déploiement précédent. Avec Netlify et Vercel reliés, `put_online` choisit par
`provider`. Si l'app GitHub de Vercel n'a pas accès au dépôt, Pono le dit
(`hosting.repository_access`).

**Prouvé** : adaptateur contre un Vercel simulé. La preuve réelle attend un jeton Vercel.

## D-043 — Choisir un forfait, payer à la boutique, et le reste se fait

**Tranché le 2026-11-24.**

D-041 faisait recopier au client sa clé de licence. L'exploitant veut le parcours d'une boutique :
un clic, la page de paiement, et le forfait actif.

- Un forfait relié à un produit de licence Chariow : « Choisir » ouvre la page de paiement de la
  boutique pour ce produit (`POST /v1/checkout`), avec l'atelier et le forfait dans les métadonnées
  de la vente. Chariow exige un téléphone pour payer (Mobile Money) : la console le demande, une fois,
  avant la redirection. Sans produit relié, Moneroo reste le paiement.
- La boutique prévient Pono par un Pulse signé (`successful.sale` sur `/billing/chariow`, secret
  `whsec_…` réglé dans l'administration). Pono vérifie la signature, ne traite qu'une fois chaque
  livraison, relit la vente auprès de l'API (seule sa réponse compte), retrouve la licence émise à
  l'acheteur pour ce produit, l'active pour l'atelier et compte les jours du forfait.
- Une licence appartient à un seul atelier (`licence_claims`) : payée ici puis recopiée à la main,
  elle n'ajoute rien ; recopiée ailleurs, elle est refusée.
- Payée sans licence encore listée, la vente démarre quand même le forfait pour les jours de l'offre.
- La saisie d'une clé reste possible, pour une clé reçue autrement.
- « Le paiement passe par Stripe » disait faux : le texte nomme Moneroo et la boutique Chariow.

**Prouvé** : la vraie clé de la boutique ouvre un paiement (Chariow répond « produit introuvable »
pour un produit absent, pas « droit manquant ») ; parcours complet sur une boutique simulée :
paiement, Pulse signé, faux Pulse refusé, vente impayée ignorée, licence activée pour l'atelier,
doublons sans effet. Le premier achat réel attend un produit de licence publié et le Pulse réglé.

## D-044 — Pono prévient avant la fin d'une période payée, et publie le schéma de `pono.yaml`

**Tranché le 2026-11-26.**

D-023 laissait « un rappel avant la fin de la période » à faire : sans lui, un client payant
redescendait au plan gratuit sans le savoir. Et `pono.yaml` déclarait un schéma à une adresse
(`pono.dev`) que personne ne servait.

- À chaque cycle, après `expire_paid_plans()`, `remind_paid_plans()` ouvre une alerte `plan` quand
  une période payée finit dans les trois jours : « attention » d'abord, « critique » le dernier jour.
  Elle est indexée par la date de fin : une seule alerte par période, envoyée une fois par email avec
  le lien des Réglages, et lue dans la console avec les autres. Une période repayée, ou finie, la
  ferme.
- Le schéma JSON du manifeste est servi par Pono, sans connexion, à
  `https://pono.kete.digital/v1/schema/project-1.json`. Il est produit depuis le schéma Zod :
  une seule source. Tout `pono.yaml` écrit par Pono le déclare sur sa première ligne.
- Les alertes par Telegram sortent de la roadmap : l'email suffit pour la v1.

**Prouvé** : `tests/moneroo.test.ts` (rien à 20 jours, une seule alerte à 2 jours sur deux cycles,
critique à 12 heures, fermée après un paiement et après la fin) ; `tests/manifest.test.ts` (schéma
servi sans connexion, `$id` égal à l'adresse déclarée, `version` à 1, aucun champ inconnu admis).

## D-045 — La page publique vend l'atelier de l'IA de la personne

**Tranché le 2026-11-26**, remplace l'accroche de D-027 sur la page publique.

La page publique parle à celui qui paie déjà ChatGPT ou Claude et ne peut pas en faire une vraie
application : « Ton IA sait coder. Pono lui donne un atelier. » Elle suit douze temps (accroche,
problème, enjeu, transformation, étapes, piliers, différence, confiance, tarifs, questions, appel)
et la signature « Pose. Ça tient. ».

- Les outils montrés avec leur marque sont ceux qui sont reliés aujourd'hui : Claude, ChatGPT,
  Claude Code, Codex, GitHub, Netlify, Vercel, Cloudflare, Neon. Cursor et Umami n'y sont plus,
  faute de preuve ; le Mobile Money est écrit en texte, sans logo d'opérateur.
- Deux piliers montrent de vraies captures de la console, datées ; le troisième (mise en ligne) est
  un exemple dessiné avec les pièces de la console, et le dit.
- Aucune vidéo ni aucun chiffre de temps tant qu'ils ne sont pas mesurés.

**Ce qui la renverserait.** Les entretiens avec les premiers utilisateurs : leurs mots remplacent
les nôtres.

## D-046 — Les erreurs inattendues vont à Sentry, sans rien de personnel

**Tranché le 2026-11-27.**

Une erreur en production (une route qui plante, un cycle qui échoue, une page qui casse) n'était
visible que dans les journaux de l'hébergeur.

- Un projet `pono` dans l'organisation Sentry de l'auteur reçoit les erreurs de l'API (`onError`,
  cycle par organisation, démarrage et exécuteur des tâches de fond) et du navigateur.
- Rien de personnel ni de secret n'est envoyé : ni cookie, ni en-tête, ni corps, ni chaîne de
  requête, ni nom, ni email ; seulement la méthode, le chemin, la route, l'organisation (un id) et
  l'endroit (`where`). Aucune trace de performance.
- Sans `PONO_SENTRY_DSN` (API) ni `VITE_SENTRY_DSN` (console, au build), tout reste dans les
  journaux : développement et tests n'envoient rien. Le SDK du navigateur ne se charge qu'après
  l'affichage de la page.
- Le DSN n'est pas un secret (il est public dans le navigateur), mais il vit dans l'environnement,
  pas dans le code : Sentry reste un adaptateur, hors du domaine (principe 3).

**Prouvé** : `tests/monitor.test.ts` (filtrage de l'événement, environnement, éteint sans DSN).
`scripts/sentry-probe.ts` avec le vrai DSN : l'erreur de test atteint Sentry, qui la refuse
(`rate_limited`, `error_usage_exceeded`) : le quota d'erreurs de l'organisation, partagé entre tous
ses projets, est épuisé sur 30 jours (7 726 erreurs venues de `dym-functions`). La réception dans le
projet reste à prouver une fois le quota libéré.

## D-047 — La base de Pono dort entre deux cycles

**Tranché le 2026-11-27**, remplace pg-boss de D-018 et la cadence de 15 minutes.

La base Neon de Pono était éveillée 330 h sur les 640 h de novembre : pg-boss interroge sa file
toutes les 2 secondes et le cycle tournait toutes les 15 minutes, alors que Neon ne met la base en
veille qu'après 5 minutes sans requête. Au rythme du mois, le quota gratuit (400 h à 0,25 CU) aurait
lâché avant la fin.

- Le cycle tourne dans le processus de l'API, **une fois par heure, à l'heure pile**, sous un verrou
  consultatif (`pg_try_advisory_lock`) : une seconde instance ne le rejoue pas. Rien ne lit la base
  entre deux cycles. pg-boss est retiré.
- Le budget d'un serveur (D-040) est donc relu toutes les heures : le dépassement possible devient
  environ une heure de temps éveillé, plus un cycle.
- Les règles communes à tous les projets sont dans `LEARNINGS-BASES-SERVERLESS.md`, à la racine de
  l'espace de travail de l'auteur.

**Prouvé** : `tests/operations.test.ts` (le prochain cycle tombe à l'heure pile). À relire après le
déploiement : `active_time` du projet Neon `pono` le lendemain.

## D-048 — Une mise en ligne finit quand la production la sert, et la suivante passe aussi

**Tranché le 2026-11-28**, après le premier tour réel par MCP sur la production (034).

Le tour a trouvé : la deuxième mise en ligne d'un projet échouait toujours (fusion en squash, `dev`
jamais remis à jour, conflit) ; une proposition vide était fusionnée ; le retour arrière affichait
« internal » (Netlify répond 204 sans contenu) et pouvait ne rien faire ; la démonstration du modèle
était publiée à la création du site ; les refus des fournisseurs arrivaient en « Answered 403 ».

- Pono fusionne avec un commit de fusion, jamais en squash, puis avance `dev` jusqu'à ce commit
  (sans forcer). Le travail du serveur est rejoué par-dessus (`pull --rebase`) avant chaque poussée.
- Quand la production contient des commits que `dev` n'a pas et que tous sont des mises en ligne de
  Pono (fusion, ancien squash), `dev` est réaligné par un commit de fusion qui garde ses fichiers
  (`dev.realigned` au journal). Un commit fait ailleurs : refus nommé (`release.diverged`), une
  personne décide.
- Rien à mettre en ligne (aucun commit ou mêmes fichiers) : aucune proposition n'est ouverte.
- Un échec de fusion dit sa raison : `release.conflict` ou le refus du fournisseur.
- Le retour arrière restaure le déploiement de production précédent d'un autre commit et dit lequel ;
  `release.no_previous` sinon. La console ne montre le bouton qu'avec une version précédente.
- Une mise en ligne fusionnée est vérifiée contre ce que sert la production (`live` : checking, live,
  not_live), à la lecture des mises en ligne et au cycle horaire ; une construction échouée ouvre une
  alerte. Une proposition qui n'attend que son aperçu l'attend jusqu'à 45 s, puis reste « en attente »
  sur le code (statut `pending`) et est relue au cycle.
- Un projet lancé depuis un modèle n'a sa production construite qu'à sa première mise en ligne
  validée : la démonstration n'est jamais publiée. La production est protégée dès la création du site.
- Un refus de fournisseur répond `provider.<raison>` (permission, not_found, conflict, rate_limited,
  unavailable, unreachable) avec le service et le geste ; une réponse vide est un succès.
- `what_is_missing` vérifie aussi les emails et les paiements (une clé du projet, demandée par
  `request_variable`) ; sans objectif, tout ce que demande le modèle du projet.
- L'application GitHub de Pono doit avoir **Commit statuses : lecture et écriture** en plus
  d'Administration et de Webhooks (D-037) : sans elle, le statut `pono/release` est refusé.
- Un parcours vivant (`scripts/release-live.ts`) rejoue après chaque déploiement deux mises en ligne
  de suite par MCP, avec une clé d'agent.

**Ce que ça coûte.** Un commit de fusion par mise en ligne dans l'historique de la production. Le
réalignement écrit sur `dev` sans demander : il ne change aucun fichier.

**Prouvé** : `tests/release-flow.test.ts` (deux mises en ligne de suite, réalignement, changement
étranger refusé, proposition vide, conflit, « en ligne », retour arrière avec et sans version
précédente, réponse vide, refus de fournisseur). À reprouver en réel : `scripts/release-live.ts`.

## D-049 — Un site lancé devient celui de la personne avant d'être montré

**Tranché le 2026-11-28**, après le premier tour réel (035).

Un « site vitrine pour un cabinet d'avocats » lancé depuis ChatGPT est resté la démonstration du
modèle (« Atelier Lumière », chiffres inventés). Pono lançait le modèle et ne disait pas à l'IA quoi
faire ensuite ; les skills de design étaient sur le serveur, où une IA de chat ne les lit pas ;
personne ne gardait ce que la personne voulait. ChatGPT a aussi installé un navigateur et inventé une
adresse au lieu d'utiliser la capture de Pono.

- **Le brief.** `launch_project` reçoit `brief` : le résumé de toute la conversation (pour qui, quoi,
  ton, contenus donnés, ce qu'il faut éviter), écrit en `PRODUCT.md` dans le dépôt. L'IA le relit à
  chaque reprise ; sans brief, elle le demande et l'écrit.
- **La suite, dite par Pono.** Le lancement, la poussée et la proposition répondent `next` : lire le
  brief et les skills Impeccable et frontend-design, remplacer toute la démonstration, regarder avec
  `review_design`, dire ce qui manque.
- **`review_design`.** Deux captures (ordinateur, mobile) et ce qu'une personne remarque d'abord :
  polices du navigateur, page plus large que l'écran, images sans texte, titre ou description
  absents, démonstration restante. L'IA corrige, puis regarde à nouveau.
- **Le garde-fou « démonstration ».** Le modèle déclare dans le catalogue où vit sa démonstration et
  ce qui la trahit ; le lancement l'écrit dans `pono.yaml` (`release.demo`). Une mise en ligne qui
  la garde est refusée, comme un secret, sauf en mode sans validation (avertissement).
- **Les consignes des IA** interdisent d'installer un navigateur et de fabriquer une adresse : les
  seules adresses données sont celles que Pono répond. Un refus se dit avec ce que dit sa réponse.
- **Des outils tolérants.** `what_is_missing` sans objectif vérifie tout ce que demande le modèle du
  projet (dont les emails et les paiements) ; `search_code` accepte `query` ; `edit_file` accepte une
  modification simple ; `check_secrets` vérifie un projet entier.
- **Les liens de partage à l'adresse de Pono** (`/s/<scellé>`, AES-GCM, impossible à prolonger) :
  la personne et son client voient le domaine de Pono, jamais celui du fournisseur de serveurs.
  Une fois ouvert, le navigateur arrive sur le lien du fournisseur : masquer aussi la barre
  d'adresse demande un sous-domaine générique et un relais, un geste d'exploitation à venir.

**Ce que ça coûte.** Un appel de plus après chaque changement visible (`review_design`, environ 20 s).
Les marqueurs de démonstration sont tenus à la main dans le catalogue, avec les dépôts de départ.

**Prouvé** : `tests/value.test.ts` (brief et suite au lancement, garde-fou démonstration, relevé de
design, emails manquants, outil tolérant, lien forgé refusé), `tests/devloop.test.ts` (lien de
partage à l'adresse de Pono qui ouvre l'aperçu).

## D-050 — Le chemin du projet se voit, et un projet se remet au client

**Tranché le 2026-11-29**, à partir des schémas validés par l'auteur (`design/chemin-remise.html`).

- **Le chemin vivant.** La fiche projet s'ouvre sur le schéma validé : deux couloirs (« À toi · tes
  comptes » en haut, « Tenu par Pono » en bas), six étapes (ton IA, le sandbox, ton code, la règle,
  l'hébergeur, la base), chacune avec son état réel, et une phrase qui dit d'abord ce qui attend la
  personne. Un clic sur une étape dit ce qu'elle veut dire et où agir. `GET /v1/projects/:id/path`.
- **Dans le chat aussi.** `show_project` rend le même schéma comme application MCP (ressource
  `ui://pono/project-path.html`, norme MCP Apps et ChatGPT), et en texte ailleurs.
- **Le fournisseur des sandboxes n'est jamais nommé** dans ce que lit la personne : ni dans le
  chemin, ni dans la liste des serveurs, ni dans la fiche du serveur. On dit « sandbox ».
- **Un compte rendu en mots simples.** `propose_release` (et la console) reçoit `summary` : ce que la
  mise en ligne change, dit pour la personne. La console le montre à la place du titre de branche ;
  la fiche de remise le reprend. Les constats des garde-fous sont dits en phrases.
- **La remise au client.** Une page « Remettre au client » : transférer le dépôt au compte GitHub
  du client (GitHub lui demande d'accepter), exporter un zip (la fiche, `pono.yaml`, `PRODUCT.md`,
  le code de la production), retirer le projet de Pono (son sandbox est libéré ; le code et le site
  restent). La fiche, écrite pour le client (vouvoiement), donne où vit chaque chose, les noms des
  réglages sans leurs valeurs (D-007) et les dernières mises en ligne ; elle s'imprime. Transférer
  et retirer sont des gestes de personne, dans la console : aucun outil d'agent ne les fait.
- **La clé d'agent s'affiche sous le bouton qui la crée**, avec « Copier ».

**Ce que ça coûte.** Le zip embarque le code de la production : quelques mégaoctets par export. Le
transfert est irréversible pour Pono : il le fait confirmer.

**Prouvé** : `tests/handover.test.ts` (compte rendu gardé, chemin à six étapes et verdict, vue
MCP déclarée et servie, fiche sans valeurs, zip avec la fiche, le manifeste et le brief, transfert
réservé à une personne, format zip).

## D-051 — Un navigateur dans chaque sandbox, et le site visible dans le chat

**Tranché le 2026-11-29**, après le lancement de `cabinet-test` depuis ChatGPT (038).

ChatGPT a lancé le projet avec `agent: codex` : son sandbox a pris l'image du fournisseur, sans le
navigateur de Pono, et `review_design` n'a pas pu regarder. ChatGPT a alors vérifié la page par
commandes. Il disait aussi « pas de vue MCP App » : il n'avait pas relu la liste des outils du
connecteur, et aucune vue ne montrait le site lui-même.

- Lancé par MCP, un projet prend par défaut `agent: none`, donc le gabarit de Pono avec son
  navigateur ; un agent installé dans le sandbox reste possible, et dit ce qu'il implique.
- Sur un sandbox sans navigateur, la capture installe Playwright et Chromium une fois pour le Python
  du système, puis regarde à nouveau ; sinon elle le dit sans proposer d'en installer un.
- `run_command` interdit d'interroger l'aperçu ou d'installer un navigateur pour regarder.
- Chaque `review_design` est journalisé (`design.reviewed`, avec ses constats).
- `show_site` montre le site dans le chat : captures ordinateur et mobile, et constats. Les vues
  sont servies dans le type MCP Apps et dans celui de ChatGPT (`text/html+skybridge`).

**Prouvé** : `tests/handover.test.ts` (vues déclarées et servies dans les deux types). À reprouver
en réel : `review_design` sur `cabinet-test`, puis `show_site` depuis ChatGPT après avoir rafraîchi
le connecteur.

**Complété le 2026-11-29 (039).** Sur le sandbox `codex` de `cabinet-test`, Playwright et Chromium
s'installaient mais Chromium ne démarrait pas (`libnspr4.so` absente). L'installation ajoute les
bibliothèques système avec le `sudo` du sandbox quand il l'accorde sans mot de passe
(`playwright install-deps chromium`), et une bibliothèque manquante relance l'installation comme un
navigateur absent. **Prouvé en réel** : après ces bibliothèques, `show_site` sur `cabinet-test` rend
les captures, sans constat.

## D-052 — Pono tient seul : sauvegarde, suivi des erreurs, déploiement, connecteurs, sonde

**Tranché le 2026-11-30** (040).

- **Sauvegarde de la base de Pono, hors de son hébergeur.** Neon gratuit garde 6 h d'historique.
  Chaque nuit à 3 h UTC, au cycle horaire, toutes les tables sont lues (la sécurité par
  organisation est levée dans une transaction annulée, pour qu'aucune ligne ne manque), compressées,
  scellées sous la clé de l'instance et déposées dans un dépôt privé (`pono-backups`) ; 14 nuits
  gardées. `scripts/backup.ts` en prend une à la main, les liste ou en restaure une dans une base
  vide (parents d'abord, compteurs remis, sécurité rétablie).
- **Sentry branché** : `PONO_SENTRY_DSN` et `VITE_SENTRY_DSN` posés dans Coolify.
- **Le déploiement part tout seul** : le webhook GitHub vers Coolify manquait sur le dépôt (les
  déploiements étaient manuels). Il est déclaré, avec le secret de Coolify.
- **Connecteur ancien.** Pono note quand chaque agent lit la liste des outils ; la page Agents dit
  « connecteur ancien, recrée-le » à celui qui l'a lue avant le dernier changement d'outils
  (`TOOLS_CHANGED_AT`, à avancer à chaque changement d'outil).
- **Pas de contournement pour regarder la page** : `run_command` refuse d'installer un navigateur,
  de prendre une capture ou de recopier une image, et nomme `show_site` et `review_design`. Les tests
  du projet (`playwright test`) restent permis.
- **Une sonde extérieure** (GitHub Actions, toutes les heures) vérifie que `/health` répond ; elle ne
  touche jamais la base. Un échec prévient l'auteur par email.

**Ce que ça coûte.** Le jeton d'écriture du dépôt de sauvegarde est créé par l'auteur, limité à ce
dépôt (Contents : lecture et écriture), et posé dans Coolify (`PONO_BACKUP_GITHUB_TOKEN`,
`PONO_BACKUP_REPO`). Le cycle de 3 h réveille la base une fois de plus par nuit, déjà éveillée par le
cycle.

**Prouvé** : `tests/backup.test.ts` (sceau, aller-retour dans une base neuve, une copie par nuit,
14 gardées), `tests/solidity.test.ts` (contournements refusés, liste d'outils notée, connecteur
ancien signalé). **En réel** : une première sauvegarde de la production (`pono-2026-11-30.sealed`),
ouverte et recomptée (mêmes lignes que la base).

## D-053 — Des skills qu'une IA de chat peut vraiment suivre

**Tranché le 2026-11-30** (041).

La skill `impeccable` ne disait qu'« installe le paquet, tape `/impeccable critique` » : des commandes
du terminal Claude Code, vides pour une IA qui code depuis un chat par Pono. Les skills de Pono
faisaient 11 à 15 lignes.

- **`impeccable`** reprend le savoir d'Impeccable 4.10.0 (Paul Bakaus, Apache-2.0, licence jointe) :
  les références de typographie, couleur, mise en page, textes, adaptation au téléphone, audit,
  robustesse, finitions, la grille de critique et le plancher de qualité, copiées telles quelles. Sa
  `SKILL.md` est écrite pour le chat : lire le brief, choisir un monde visuel dans celui du public,
  charger de vraies polices, construire avec du contenu réel, regarder avec `review_design`, montrer
  avec `show_site`. La référence qui dépend des commandes d'Impeccable (`new-work-world`) n'est pas
  reprise. Version installée sur les sandboxes : 4.10.0.
- **Nouvelles** : `honest-copy` (que du réel dans les textes d'un client), `contact-form` (un
  formulaire qui envoie, ses trois variables, la production chez l'hébergeur), `client-legal-pages`
  (mentions légales, confidentialité, cookies à partir des faits du client, sans conseil juridique).
  **Réécrites** : `seo`, `emails`.
- Chaque modèle porte `honest-copy` ; les sites, boutiques et services portent aussi
  `client-legal-pages`, et ceux qui ont un formulaire `contact-form`. Les étapes du lancement nomment
  la skill à lire au bon moment.
- **Un test de qualité** relit chaque skill : quand l'utiliser, des fichiers cités qui existent, aucun
  espace réservé, la licence de ce qui est repris. Il a trouvé un fichier manquant dans la skill
  Supabase (`references/_sections.md`, écarté à tort par le script de reprise) : rétabli, et le script
  corrigé.

**Ce qui reste.** Mesurer chaque skill par des demandes types lancées sur un sandbox et notées
(`review_design` sans constat, formulaire qui envoie, aucune donnée inventée), avec deux modèles.
Les valeurs de production passent encore par l'hébergeur, pas par Pono.

**Prouvé** : `tests/skills-quality.test.ts` (57 vérifications).

## D-054 — Un sandbox de base plus complet : `pono-web-5`

**Tranché le 2026-11-30** (041).

Le gabarit `pono-web` (v4 : pnpm, Spec Kit, client Postgres, Chromium) gagne les interfaces de Codex
et d'OpenCode, Impeccable, et le cache des paquets des trois dépôts de départ (site, boutique,
tableau de bord) : un projet lancé ne télécharge plus ses dépendances avant son premier aperçu.
Construit chez l'hébergeur sous le nom `pono-web-5` sans toucher au v4 ; Pono bascule par
`PONO_SERVER_TEMPLATE`, et revient au v4 de la même façon.

**Ce qui reste.** Les projets `codex` et `opencode` partent encore de l'image de leur agent : les
faire passer sur le gabarit Pono demande de vérifier que l'hébergeur y lance bien ces agents.

**Prouvé** : construction réussie (`pono-web-5`, révision 1). À mesurer : le temps jusqu'au premier
aperçu, avant et après.

## D-055 — Ce qui attend la personne, au même endroit ; un seul mot : sandbox ; gabarit v6

**Tranché le 2026-11-30** (042).

- **« À faire maintenant »** ouvre la vue d'ensemble : une mise en ligne qui attend une validation,
  une construction de production échouée, un retour arrière demandé par l'IA ou fait par Pono, un
  connecteur qui lit une ancienne liste d'outils, une clé qu'un modèle attend (emails, paiements),
  un forfait qui finit. Chaque ligne mène au geste. Rien n'attend : la carte ne s'affiche pas.
  `GET /v1/todo`, lu dans la base seule.
- **Un seul mot.** La console dit « sandbox » partout où elle disait « serveur » ; « serveur de
  dev » reste le programme qui sert l'aperçu, autre chose. L'administration de l'exploitant garde
  ses mots.
- **Les frictions se notent** dans `docs/UX_FRICTIONS.md`, datées, triées avant d'être corrigées.
- **Gabarit `pono-web-6`.** Le v5 mettait Codex et OpenCode dans le dossier personnel (masqué au
  démarrage) et nommait le cache des paquets par une variable que npm signale à chaque commande. Le
  v6 installe les outils sous `/usr/local`, et Pono relie le cache standard de pnpm à
  `/opt/pnpm-store` au démarrage de l'aperçu. Mesuré sur le v5 : le cache préchargé est bien utilisé
  (323 Mo dans `/opt/pnpm-store/v10`) ; premier lancement d'un gabarit neuf en 79 s (image téléchargée
  une première fois chez l'hébergeur), aperçu prêt 35 s plus tard.

**Prouvé** : `tests/todo.test.ts` (rien quand rien n'attend ; validation et connecteur ancien, avec le
chemin du geste).

## D-056 — Une console élaguée : trois lieux, une page par projet

**Tranché le 2026-12-01** (045), à la demande de l'auteur : « élague sérieusement, refonte complète ».

Principes : ranger par tâche plutôt que par objet, moins de choix par écran, une action principale
qui change selon la situation, l'état visible sans le chercher, le détail à la demande, le geste à
côté de la question, un mot par chose.

- **Trois lieux** au lieu de neuf entrées : **Accueil**, **Connexions**, **Compte** (l'Administration
  pour l'exploitant seul), et **Nouveau projet** toujours en tête du menu. Les pages d'un lieu ont
  une barre d'onglets commune : Connexions (Tes IA, Tes comptes), Compte (Forfait et préférences,
  Consommation, Sandboxes), Nouveau projet (Depuis ton chat, Depuis un modèle, Depuis un dépôt).
- **Accueil** : l'accueil d'un compte neuf tant qu'il n'est pas fini, « À faire maintenant » (avec les
  alertes de consommation ; « Tout va bien » quand rien n'attend), les projets en tuiles, le mois en
  une ligne. La page Projets disparaît (redirigée vers l'accueil).
- **Projet** : une seule page. En tête, l'état et l'action qui compte maintenant (Valider, Ouvrir le
  site, Mettre en ligne) ; les gestes rares dans « ⋯ » (Actualiser, Remettre au client). Le schéma
  vivant au centre, les mises en ligne dessous, puis quatre sections repliées : Sandbox, Réglages du
  projet, Visites, Journal. Les six onglets disparaissent ; une ancienne adresse (`#variables`,
  `#releases`…) ouvre la bonne section.
- **La règle en une ligne** : un choix de mode, son explication, le retour arrière à côté ; le mode
  sans validation replié, avec sa durée ; « Protéger la production » et « Relire les propositions »
  discrets, en bas.
- **Tes IA** : « IA » au lieu d'« agent » ; la liste technique des outils et la clé manuelle repliées.
- **Compte** : le forfait d'abord, la clé de licence repliée, la langue retirée (elle est dans le
  menu), plus aucune mention technique.

**Ce que ça coûte.** Les liens vers les anciennes pages restent valides (redirections ou mêmes
adresses sous un lieu). Les descriptions des captures de la page publique ne changent pas.

**Prouvé** : parcours local avec des données réalistes, captures ordinateur, téléphone et thème
sombre ; détecteur Impeccable sans constat ; 305 tests et `pnpm check` verts.

## D-057 — Finition du design après la refonte (046)

**Contexte.** Parcours complet de la console après 045, en local, avec des données réalistes :
toutes les pages sur ordinateur, sur téléphone et en thème sombre, les sections ouvertes, la page
publique. Trois outils pour juger : Impeccable (référence du projet), Hallmark (`sloplint`) et Taste
Skill. Les deux derniers visent des sites vitrines ; leurs contrôles d'accessibilité et d'états
servent, leurs goûts non.

**Tranché.**

- **L'identité D-011 reste** : étiquettes mono, bandeau de verdict avec son trait, filets
  horizontaux. Hallmark les refuse par goût ; le cadre décidé l'emporte. On retire seulement les
  surtitres au-dessus d'un titre (accueil, mise en ligne, modèles), interdits sans exception.
- **Un seul bouton noir par écran**, pour la prochaine étape réelle : GitHub tant qu'il manque ; les
  autres « Connecter », « Lancer ce projet » et « Choisir » passent en bouton discret. Les skills
  d'un projet sont des interrupteurs, plus une colonne de boutons.
- **Le chemin du projet sur téléphone** est une liste des mêmes étapes, dans le même ordre ; le
  schéma à deux voies reste sur ordinateur.
- **Aucun « (s) »** : les textes sont tournés pour ne pas dépendre du pluriel (« Sandboxes actifs en
  même temps : 3 »). « IA » partout où la personne lisait « agent », catalogue compris.
- **Les captures de la page publique** montrent la console actuelle ; la légende dit « avec des
  projets de démonstration ».
- Corrigés : l'avatar du menu (un sélecteur trop large l'écrasait), les cartes décalées dans une
  grille, les champs sans style, l'icône d'onglet absente (404 sur chaque page), les couleurs
  d'ombre hors des jetons, l'état enfoncé et l'état désactivé des boutons.

**Prouvé** : captures avant et après sur 14 pages × 3 variantes ; détecteur Impeccable `[]` ;
`sloplint` de 28 à 12 échecs, les 12 restants étant l'identité gardée et la signature propre à
Hallmark ; plus aucune erreur 404 ; 303 tests et `pnpm check` verts.

## D-058 — Élagage : trois éléments retirés, deux gardés après réflexion (047)

**Retirés.**

- **Le connecteur OpenAI** (clé d'API, coût sur 30 jours) : la personne passe par son abonnement de
  chat, pas par l'API. Une connexion déjà enregistrée n'est plus lue ; rien ne casse.
- **« Ta façon de travailler » dans la console** (les trois niveaux) : la carte et la route qui la
  réglait disparaissent. L'IA garde `get_profile` et `set_level` : elle pose la question une fois
  dans la conversation, ce qui suffit (D-015, D-026).
- **Les abonnements déclarés à la main** : le mois compte ce que les fournisseurs mesurent et ce que
  Pono estime, plus rien de saisi. Les alertes de renouvellement encore ouvertes se ferment au
  prochain relevé. La table reste en base : aucune donnée supprimée.

**Gardés.**

- **Le mode « sans validation, temporaire »** : l'auteur s'en sert au quotidien.
- **Le réseau limité du sandbox** : proposé à tort au retrait. Il fonctionne en production (D-031,
  `safety-live.ts`) ; le message « pas appliqué » ne venait que d'un environnement local sans
  hébergeur de sandboxes. Décision de l'auteur attendue.

**Prouvé** : 302 tests et `pnpm check` verts ; pages Compte, Consommation et Connexions revues en
local, sans erreur dans la console du navigateur.

## D-059 — Les vrais logos, dans leurs couleurs (048)

**Tranché le 2026-12-02, à la demande de l'auteur.** Les marques des outils (Claude, ChatGPT,
Claude Code, Codex, GitHub, Netlify, Vercel, Cloudflare, Coolify, Neon, Umami, PostHog) s'affichent
avec leur tracé officiel et leur couleur, sur la page publique, dans Connexions et dans « Relier une
IA ». C'est une exception assumée à D-022 (« la couleur ne dit que l'état ») : un logo se reconnaît
par sa couleur. Les marques noires suivent la couleur du texte, pour rester lisibles en thème
sombre. Sources : Simple Icons (CC0), Lobe Icons (MIT), le dépôt de Coolify. Un seul module :
`apps/web/src/features/shell/logos.tsx`.

## D-060 — `verify` : un verdict avant de dire « c'est fait » (049)

**Tranché le 2026-12-02, à la demande de l'auteur (l'outil qui fait mieux travailler le chat).** Un
chat a peu d'appels d'outils par message et dit volontiers « c'est fait » sans rien relancer. `verify`
lui donne un juge en un seul appel :

- sur le sandbox, en tâche de fond, un petit programme (`devloop/verify.cjs`) installe si besoin, puis
  lance la construction, le contrôle des types, le lint et les tests trouvés dans `package.json`,
  puis l'audit des dépendances de production ; il écrit son rapport après chaque étape ;
- la **construction passe avant les types** : elle écrit les fichiers générés (l'arbre de routes de
  TanStack) que le contrôle des types lit ;
- pnpm et yarn passent par `npx`, à la version épinglée du projet, comme la boucle de dev ;
- Pono ajoute le garde-fou des secrets sur ce qui a changé et un regard sur la page si l'aperçu
  tourne ;
- un build long répond « en cours » : l'IA rappelle `verify`, qui suit la même exécution sans la
  relancer ;
- rouge si une étape échoue, si une faille est critique ou si un secret est trouvé ; une faille
  haute ou une remarque de design reste un avertissement ;
- la phrase pour la personne ne dit que ce qui a été vérifié : un projet sans tests n'est jamais dit
  « testé ».

**Prouvé** sur un vrai sandbox (`apps/api/scripts/verify-live.ts`) : le site de départ de Pono, propre,
donne **vert** en 27 s (installation, construction, types, audit) ; une erreur de type plantée donne
**rouge** en 13 s avec la ligne exacte. 308 tests et `pnpm check` verts.

## D-061 — Voir et assainir : GlitchTip, plus d'interrogation, l'inbox pour l'assistant (050)

**Tranché le 2026-12-02 (phase 1 du plan validé).**

- **Les erreurs de Pono vont au GlitchTip de Kete** (`glitchtip.kete.digital`), plus au compte
  sentry.io partagé dont un projet bruyant d'une autre organisation épuisait le quota. Organisation
  « kete », projet « pono », compte dédié ; accès dans `.secrets/kete/glitchtip.env`. L'inscription
  ouverte de l'instance est fermée.
- **Plus d'interrogation toutes les 3 s** sur l'accueil pendant qu'on relie son IA : la console relit
  quand la personne revient sur l'onglet. La base peut dormir.
- **Les courriels d'alerte** sont en français, puis en anglais (la langue de la personne n'est pas
  enregistrée), sans tiret.
- **L'IA signale le réseau du sandbox** quand elle ajoute une dépendance inconnue ou touche aux
  paiements et aux données personnelles.
- **L'étape « Base » du schéma** distingue « aucune base » de « aucune base reliée », avec le lien
  vers la section des bases dans Connexions.
- **`whats_waiting`** : l'assistant lit l'inbox (« À faire maintenant » et les alertes de
  consommation) quand la personne demande où elle en est.
- Ménage : anciennes branches fusionnées supprimées, `ARCHITECTURE.md` réécrit selon l'architecture
  validée, maquette `design/chemin-remise.html` rangée dans le dépôt.

**Prouvé** : événement de test reçu et relu dans GlitchTip ; console servie en production avec la
clé GlitchTip ; `verify` vert sur le vrai projet `cabinet-test` en production ; 309 tests verts.

## D-062 — La sécurité des dépendances et des secrets (051)

**Tranché le 2026-12-02 (phase 3 du plan validé).**

- **Garde-fou des dépendances** à chaque mise en ligne : Pono lit le fichier de verrouillage à la
  tête de la proposition (pnpm, npm, yarn) et interroge la base publique OSV (osv.dev) ; seuls les
  noms et versions des paquets sortent de Pono. Une faille **critique** refuse en Auto et avertit en
  Demander et en Sans validation ; une faille **élevée** est montrée sans bloquer ; si la base ne
  répond pas, le garde-fou passe et dit « non vérifié ».
- **Paquets malveillants connus** (les fiches « MAL- » d'OSV) : refusés dans **tous** les modes,
  comme un secret ; et `verify` les cherche dans le fichier de verrouillage **avant** toute
  installation sur le sandbox.
- **Garde-fou des secrets** : 15 formes de clés ajoutées, tirées des règles de Gitleaks (Google,
  GitLab, SendGrid, Resend, Mailgun, Twilio, npm, Hugging Face, Shopify, Square, Flutterwave,
  webhooks Slack et Discord, clés PGP), sans fausse alerte sur un nom de variable ordinaire.
- **`whats_waiting`** rend chaque élément avec sa phrase et son geste : une clé manquante n'est plus
  écartée comme « pas une décision » (essai réel de la routine du 2 décembre).
- **Changement de plan** : le pare-feu de paquets Supply-Chain Firewall protège npm et pip mais pas
  pnpm, le gestionnaire de tous les projets de départ ; le gabarit de sandbox v7 qui devait l'embarquer
  est abandonné. La protection passe par OSV, qui couvre tous les gestionnaires.

**Prouvé** : la vraie base OSV reconnaît `minimist@1.2.5` (critique) et `flatmap-stream@0.1.1`
(malveillant, refusé même en Sans validation) en moins d'une seconde ; 327 tests verts.

## D-063 — Des outils que la personne règle, ses consignes, les signaux (052, phase 4a)

**Tranché le 2026-12-02, à la demande de l'auteur (« que la personne dise si elle veut que le
système les utilise ou pas, pour un système plus autonome »).**

- **Chaque service connecté par le client** (sur ses propres comptes) devient une capacité qu'il
  règle dans Connexions : **Guider l'IA** (son IA peut lire ces données pour orienter son travail,
  oui par défaut) et **Signaler** (un changement ouvre un signal, non par défaut). Un projet peut
  dire autrement, service par service ; sans choix, il suit le compte.
- **Ses consignes** (« une baisse de visites sur une page de vente : propose une nouvelle accroche »)
  sont rassemblées en une skill que l'IA reçoit par `get_capabilities` au début de chaque travail.
  Pono l'impose : un service dont « Guider » est coupé est refusé à l'IA (`capability.off`). Seule la
  personne change ces réglages, dans la console ; une clé d'IA n'ouvre aucune de ces routes.
- **Les signaux** : ce qui revient d'un service, regroupé par empreinte (300 fois la même erreur
  font un signal), visible sur l'Accueil et la page du projet, et par `list_signals`. Le premier
  signal réel : une **baisse de visites** d'au moins 40 % sur un site d'au moins 20 visiteurs par
  jour, lue une fois par jour à 6 h UTC, seulement où « Signaler » est ouvert ; il se ferme seul au
  retour des visites.
- Le connecteur de suivi d'erreurs des projets (GlitchTip, Sentry du client) suit en 4b.

**Prouvé** : 333 tests verts (réglages, exception par projet, refus à l'IA, skill, regroupement,
seuil des visites) ; écrans revus en local.

## D-064 — Le suivi d'erreurs du client (054, phase 4b)

**Tranché le 2026-12-02.** Distinct du GlitchTip de Kete (qui surveille Pono lui-même, D-061) : ici,
c'est **le traqueur du client, sur son propre compte**.

- **Connecteurs GlitchTip et Sentry** (même interface) : l'organisation, la clé, et pour GlitchTip
  l'adresse de son instance s'il l'héberge lui-même. Catégorie « Suivi d'erreurs » dans Connexions,
  avec « Guider » et « Signaler » comme les autres services.
- **Chaque projet Pono est relié à un projet du traqueur**, dans ses réglages. Pono pose lui-même
  l'alerte dans GlitchTip ; Sentry demande une intégration, alors la console donne l'adresse à coller.
- **Le webhook** `/hooks/errors/<jeton>` : un jeton par connexion, gardé scellé et retrouvé par son
  empreinte grâce à une fonction de la base qui ne lit que cela ; une alerte n'arrive donc que dans
  l'organisation de ce client. Elle devient un signal (erreur, ou site tombé) seulement où
  « Signaler » est ouvert. Réponse 202 dans tous les cas, pour qu'un traqueur ne réessaie pas en
  boucle ; un jeton inconnu reçoit 404.
- **`read_errors`** : l'IA lit les erreurs ouvertes du projet pour les corriger, seulement avec
  « Guider » ouvert.

**Prouvé** contre un vrai GlitchTip (celui de Kete, tenant le rôle d'un client) : connexion avec
adresse propre, liste des projets, lien, alerte au format GlitchTip devenue signal, jeton inconnu
refusé, et l'IA lit la vraie erreur ouverte ; GlitchTip accepte l'alerte que Pono pose, et refuse une
adresse privée (localhost), ce qui protège contre un webhook détourné. 337 tests verts, dont
l'isolement entre deux organisations.

## D-065 — Les règles du jeu : la base, la politique de l'exploitant, les consignes (055, 5.0a et 5.0b)

**Tranché le 2026-12-02.** Trois étages, et rien ne disparaît : ce qui est verrouillé reste visible,
grisé, avec sa raison.

- **La base de Pono**, dans le code, ne se décoche jamais : un secret bloque, un paquet malveillant
  bloque, l'IA ne valide jamais une mise en ligne, chaque compte ne voit que ses données.
- **La politique de l'exploitant**, dans l'Administration : pour chaque réglage, une valeur, puis
  Libre (chaque compte peut la changer) ou Imposé (verrouillé). Rangée dans les réglages de la
  plateforme (`policy.<clé>`), lue par tous à travers une fonction qui ne lit que cela.
- **Le choix de la personne**, sur ce qui reste libre, dans Compte → Règles. Choisir la valeur qui
  s'appliquerait de toute façon n'est pas un choix : il est oublié.
- **Deux réglages agissent déjà** : une faille critique connue bloque en Automatique seulement ou
  partout ; « Sans validation » est permis ou fermé. Fermé, l'API refuse ce mode, la console le
  grise avec la raison, et un projet déjà dans ce mode repasse en Demander. Les réglages de la
  routine de nuit (essais par tâche, minutes de sandbox, sources externes) existent dans le code mais
  ne s'affichent qu'avec la routine (056) : on ne montre pas un réglage qui n'agit sur rien.
- **Les consignes sur trois niveaux** : générales (Compte → Règles), du projet (ses réglages), de
  chaque service (Connexions). `get_capabilities` les remet à l'IA dans cet ordre, en une seule
  skill, avec les règles en vigueur. L'IA les lit ; seule la console les écrit.

**Prouvé** : 7 tests sur une vraie base (valeurs refusées hors bornes, choix séparés entre deux
comptes, verrou de l'exploitant, « Sans validation » fermé de bout en bout, ordre des consignes
remises à l'IA), écrans vérifiés sur ordinateur, téléphone et en sombre.

## D-066 — Les tâches et la routine de nuit (056, 5.0c et 5.1 à 5.3)

**Tranché le 2026-12-02.**

- **Les tâches sont les issues « pono » du dépôt.** La personne les écrit, les classe (échéance du
  jalon) et les ferme sur GitHub ou dans la console. Pono ne garde que l'exécution (`task_runs` :
  essais, dernière issue, note, rendue ou non). Les issues sont lues quand la routine ou la console
  les demande : ni webhook ni interrogation, la base dort.
- **La routine est celle de l'assistant** (tâche planifiée), jamais un serveur de Pono. Pono donne le
  texte à coller (Connexions → Tes IA), écrit avec ses vrais outils.
- **`next_task`** : une tâche par projet et par nuit (12 h), les projets l'un après l'autre (le moins
  récemment travaillé d'abord), dans chaque projet la plus proche échéance puis la plus ancienne.
- **`report_attempt`** : done, failed ou blocked, avec une note écrite sur l'issue. Bloquée, ou à
  court d'essais (réglage « Essais par tâche », 3 par défaut), la tâche est rendue à la personne avec
  un signal ; seule la personne la redonne à la routine.
- **`add_task` et `add_signal`** nomment leur source. « chat » (la personne l'a demandé) passe
  toujours ; une autre source (Linear, Notion, un mail…) seulement si le réglage « Tâches et signaux
  venus d'ailleurs » est ouvert.
- **Les alertes de sécurité du dépôt** (Dependabot), hautes et critiques, deviennent des signaux une
  fois par jour à 6 h UTC ; une alerte fermée ferme son signal.
- **Retiré** : le réglage « minutes de sandbox par nuit ». Pono ne peut pas le mesurer honnêtement
  côté assistant ; un réglage qui n'agit sur rien n'est pas affiché ni gardé.

**Prouvé** : 8 tests sur une vraie base (ordre, une par projet, essais puis rendue avec signal et
commentaire, redonnée par la personne, sources refusées quand fermées, alertes levées puis fermées),
et en production sur un vrai dépôt GitHub.

## D-067 — La nuit et le matin (057, 5.4)

**Tranché le 2026-12-02.**

- **Résumé du matin**, par e-mail, à l'heure choisie (8 h par défaut) dans le fuseau de la personne.
  Le fuseau vient de son navigateur, une fois, puis se change dans Compte → Règles. Contenu, dans cet
  ordre : ce qui attend sa validation, ce qui est fait, ce qui lui est rendu, ce qui a été essayé,
  ce qui est revenu de ses services. En français puis en anglais, comme les alertes (D-061).
  Envoyé une fois par jour au plus, et **seulement s'il y a quelque chose à dire**.
- **Heures calmes** : de 22 h jusqu'au résumé, seules les alertes urgentes partent tout de suite ;
  les autres attendent et entrent dans le résumé. Sans résumé, pas d'heures calmes.
- **« Cette nuit »** sur l'accueil : les dernières 24 heures de la routine (rendu, fait, essayé) et
  le lien vers ce qui attend la validation. Rien de fait : la carte ne s'affiche pas.
- Le commentaire laissé sur l'issue est en français puis en anglais. Une tâche tout juste ajoutée
  s'affiche aussitôt dans la console, car GitHub la liste quelques secondes plus tard.
- Tout passe par le cycle horaire existant : rien de neuf ne réveille la base.

**Prouvé** : 3 tests sur une vraie base (fuseau et heures calmes, ordre du résumé, envoi une seule
fois et seulement avec du contenu), écrans vérifiés sur ordinateur et téléphone.

## D-068 — Moins d'outils MCP, et meilleurs (058, phase 6)

**Tranché le 2026-12-02.**

De 66 à 53 outils, sans capacité perdue. Une IA lit la liste entière à chaque connexion : moins de
noms, c'est moins de place prise et moins d'hésitations entre deux outils voisins.

| Avant                              | Maintenant                                          |
| ---------------------------------- | --------------------------------------------------- |
| `list_projects`                    | `find_project` sans nom ni dépôt                    |
| `preview_screenshot`               | `review_design` avec `device` `desktop` ou `mobile` |
| `get_network`, `list_backups`      | `list_servers` avec un `projectId`                  |
| `project_map`                      | `list_files` avec `map: true`                       |
| `list_skills`, `get_skill_file`    | `get_skill` sans nom, ou avec un nom et un `path`   |
| `install_skills`                   | fait par `start_dev` et `pull_changes`              |
| `move_file`, `delete_file`         | `apply_patch` (`Move to`, `Delete File`)            |
| `undo_edit`                        | `edit_file` avec `undo: true`                       |
| `wake_server`, `sleep_server`      | `set_server` avec `awake`                           |
| `refresh_project`, `refresh_usage` | `refresh`, avec ou sans `projectId`                 |

- On ne fusionne jamais un outil qui lit avec un outil qui agit : l'annotation « lecture seule »
  reste vraie, et l'IA d'une personne en lecture seule garde tous ses outils de lecture.
- Les noms très cités par les consignes, les skills et les intégrations restent (`start_dev`,
  `dev_status`, `pull_changes`, `edit_file`…).
- Pas d'alias des anciens noms : `TOOLS_CHANGED_AT` avance, et la console dit aux IA déjà reliées de
  relire la liste (040).

**Prouvé** : les tests vérifient que les anciens noms ont disparu, que `find_project` liste
l'atelier, que `get_skill` sert la liste, la skill et ses fichiers, et que `edit_file` annule et
`list_files` cartographie ; suite complète verte (354 tests).

## Protection de `dev` et `main` (2026-12-02)

Une règle GitHub « CI verte avant fusion » couvre `dev` et `main` : fusion par PR seulement, job
`check` vert obligatoire, ni force push ni suppression. Elle fait suite à une fusion faite pendant
une panne des déclenchements de GitHub Actions : la règle rend cette erreur impossible.

## D-069 — Surveiller après la mise en ligne, et un signal qui devient une tâche (059, phase 5)

**Tranché le 2026-12-02.**

- **Surveillance** : la lecture horaire des projets voyait déjà la production qui ne répond plus et
  la construction de production en échec, sans rien lever. Elle ouvre maintenant un signal :
  « la production ne répond plus » (urgent) et « la dernière construction a échoué » (à surveiller,
  l'ancienne version sert encore). Chacun se ferme seul quand sa cause disparaît. Seulement là où la
  personne a mis « Signaler » sur son hébergement (D-063 : éteint par défaut).
- **Pas de signal de consommation** : la consommation est déjà une alerte (accueil, courriel) ; la
  recopier en signal ferait deux fois la même chose.
- **Des réglages qui agissent** : « Guider » ne s'affiche que là où l'IA lit le service (visites,
  erreurs) et « Signaler » là où Pono le surveille (visites, erreurs, hébergement). Ailleurs, seules
  les consignes restent.
- **Signal → tâche** : `add_task` reçoit `signalId`. Une seule tâche par signal (`task.exists`
  ensuite), notée sur le signal ; la source est `signal`, toujours permise car le retour vient des
  services de la personne. La routine commence par `list_signals` et transforme en tâches ceux que
  ses consignes disent de traiter.
- Corrigé : une tâche tout juste ajoutée disait toujours « person » comme origine.

**Prouvé** : un test du cycle horaire (éteint : rien ; allumé : panne urgente, puis fermée au
retour ; construction échouée ; tout se ferme quand la personne éteint) et un test signal → tâche
(une seule, permise même sources externes fermées) ; suite complète verte (356 tests).

## D-070 — Fermer un signal (060)

**Tranché le 2026-12-02.**

Un signal apporté par l'IA (un courriel, un avis) n'avait aucune cause que Pono puisse voir
disparaître : il restait ouvert pour toujours. La personne ferme un signal traité, dans la console
(« Fermer », journalisé). Si sa cause est toujours là, la lecture suivante le rouvre. Une IA ne
ferme pas de signal : c'est à la personne de dire qu'elle l'a traité.

**Prouvé** : un test (fermé par la personne, refusé à une clé d'IA, 404 une fois fermé).

## D-071 — Une faille d'un outil de développement ne bloque pas la production (061)

**Tranché le 2026-12-02**, après le tour réel sur la production.

- Le tour réel a été refusé en Auto par une faille critique de `cross-spawn` et des failles élevées
  de `tar`, venues du greffon Netlify des projets de départ : des outils de construction, absents du
  site publié, que la personne ne peut pas corriger. Tout projet en Auto aurait été bloqué.
- Le garde-fou lit maintenant le graphe du fichier de verrouillage (pnpm : depuis les dépendances
  des racines ; npm : la marque `dev`) : une faille **critique** de ce qu'installe la production
  refuse comme avant (D-062) ; dans un outil de développement seulement, elle est **montrée sans
  bloquer** (« outil de développement, ne part pas en ligne »).
- Un **paquet malveillant** refuse toujours, développement compris : il s'exécute pendant la
  construction, à côté des clés.
- Un fichier qu'on ne sait pas lire (yarn, ou sans racines) : rien n'est pris pour du
  développement, la règle d'avant s'applique.

**Prouvé** : deux tests (graphe pnpm et marque npm ; critique de développement montré, critique de
production et paquet malveillant refusés), le vrai fichier de `site-cabinet` lu juste
(`cross-spawn` et `tar` en développement, React en production), suite complète verte (359 tests).

## D-072 — Les tours réels remis à jour, la sandbox jamais nommée (062)

**Tranché le 2026-12-03**, après les trois tours de bout en bout.

- **Tours** (`release-live`, `code-live`, `mcp-live`) relancés après 058 à 061 : tous verts avec
  les 53 outils. Ils étaient en retard sur le produit : la preview est privée (lue avec la session),
  `apply_patch` refuse d'écraser un fichier qu'il dit créer (nom propre à chaque tour, puis supprimé
  par `apply_patch`), et le garde-fou de démonstration exige que toute la démonstration du template
  parte, pied de page compris. Le produit avait raison chaque fois.
- **La sandbox jamais nommée** : la carte Réseau et l'outil `list_servers` montraient le domaine du
  fournisseur de sandboxes. Il reste dans la règle appliquée au serveur, il ne s'affiche plus ; et
  le fournisseur s'affiche « Sandbox » partout où un nom de service apparaît.

**Prouvé** : les trois tours verts (deux mises en ligne d'affilée en Auto sur `site-cabinet` ; une
IA code, annule, supprime et pousse sur une vraie sandbox ; un site créé, mis en ligne, validé,
sauvegardé puis supprimé) ; un test réseau ; 359 tests verts ; écrans vérifiés sur ordinateur et
téléphone.

## D-073 — L'agent de code de la personne, dans le sandbox (063)

**Tranché le 2026-12-03.**

- **Le besoin** : une tâche entière (une issue, une heure de travail) doit avancer seule, depuis
  n'importe quel chat, sans dépendre de l'assistant de la personne. Le sandbox contient déjà Claude
  Code et Codex : la personne y connecte le sien, avec son propre compte.
- **La personne se connecte elle-même, Pono ne tient jamais la clé.** Les conditions d'Anthropic
  (février 2026) interdisent à un produit tiers de faire passer des requêtes par l'abonnement de ses
  utilisateurs ; l'outil officiel utilisé par la personne avec son abonnement est permis. Pono lance
  donc la connexion officielle de l'agent dans le sandbox, affiche la page de connexion (et le code
  d'appareil de Codex), et transmet une seule fois le code que Claude affiche à la personne, par un
  tube nommé. La connexion reste sur le disque du sandbox : Pono ne la lit pas, ne la garde pas, ne
  la journalise pas.
- **Console seulement** : connecter, valider le code et déconnecter se font dans la console. Aucun
  outil MCP ne connecte un agent ; un jeton d'IA n'a pas accès à ces routes.
- **`hand_task`** (outil MCP, 54ᵉ) : la tâche part à l'agent connecté en arrière-plan, dans le dépôt
  du projet, sur `dev`, au plus 90 minutes ; il lance les tests et ne commite pas. On lit sa
  progression avec `command_output`, puis `show_changes`, `verify`, `push_changes` comme pour le
  travail de l'IA du chat. Sans agent connecté : `agent.not_connected` avec la page de la console.
- **Le sandbox reste éveillé pendant la tâche** : un processus de fond ne compte pas comme activité
  chez le fournisseur ; Pono allonge le délai de veille au début (durée de la tâche + 15 min) et le
  rend à la fin, quand `command_output` voit la tâche finie.
- **Jamais le proxy du fournisseur** : le sandbox expose un proxy de modèles facturé sur le compte
  de Pono ; l'agent tourne avec les variables de modèle retirées, sur le compte de la personne seul.
- **Réseau limité** : les domaines d'Anthropic, Claude, OpenAI et ChatGPT rejoignent la base, sinon
  ni la connexion ni l'agent ne marchent.
- **Écarté** : Copilot CLI dans le sandbox (il n'y est pas, et l'agent du chat reste le cas
  courant) ; la clé API d'OpenAI saisie dans Pono (Codex se connecte avec ChatGPT ; Claude Code
  accepte aussi un compte API par sa propre page) ; la routine de nuit lancée par Pono lui-même
  (prochaine étape : elle utilisera `hand_task`).

**Prouvé** sur un vrai sandbox (`scripts/agent-live.ts`) : Claude Code, Codex et opencode présents ;
`hand_task` sans agent renvoie vers la console ; la page de connexion de Claude ; un code transmis
atteint l'agent, qui le refuse dans ses mots ; la page et le code d'appareil de Codex ; la console voit
Codex connecté ; `hand_task` répond un job, le délai de veille passe à 1 500 s ; Codex démarre et
appelle OpenAI. La dernière marche (l'agent écrit le fichier) attend un compte avec du crédit : la
clé de test a répondu « Quota exceeded ». 9 tests dédiés.

## D-074 — Pono lance le travail, branche les outils, et respecte un planning (architecture)

**Tranché le 2026-12-07.** Modifie D-066 (qui lance la routine) et D-067 (le mot « nuit »).

- **Les connecteurs vivent dans Pono.** Pono devient aussi client MCP : la personne y branche ses
  serveurs MCP distants (OAuth quand l'outil le propose, sinon une clé scellée), en plus des
  adaptateurs natifs. Un agent du sandbox travaille à 3 h du matin, quand aucun chat n'est ouvert :
  un outil branché seulement dans le chat arrêterait la boucle. Le MCP du chat reste possible.
- **Une passerelle, jamais un vrai jeton dans le sandbox.** L'agent reçoit un jeton de travail
  limité à une tâche et à quelques heures ; Pono ajoute le jeton réel scellé, vérifie le droit
  (lire, proposer, agir), journalise avec la tâche d'origine. Ce qui revient d'un outil est une
  donnée, jamais un ordre. Le chat passe par la même passerelle.
- **Usage → outil.** Les boucles et l'agent parlent d'usages (tâches, erreurs, déploiements, mails,
  paiements, visites, marketing, base) ; chaque usage pointe vers un outil, par défaut au niveau du
  compte, avec une exception par projet, et un outil MCP libre. Une seule source de tâches par
  projet à la fois, avec « déplacer les tâches ouvertes » ; pas de synchronisation dans les deux sens.
- **Clés filles.** Quand l'API du service le permet, Pono crée une clé par projet aux droits
  minimaux et la révoque à la suppression ; sinon une clé collée une fois. Vérifié service par
  service avant chaque spec.
- **Pono lance le travail.** Le cycle horaire (D-047) ouvre un créneau, réveille le sandbox, fait une
  sauvegarde et donne la tâche à l'agent (`hand_task`) ; la fin arrive par un webhook signé à usage
  unique. La routine de l'assistant reste possible avec le même contrat.
- **Créneaux au lieu de « la nuit ».** Un créneau est une plage où l'agent travaille seul, avec ses
  limites (projets, nombre de tâches, budget, jusqu'où). La nuit devient un modèle de créneau ; une
  pause empêche tout départ. Le compte rendu s'appelle « Pendant ton absence » et part à la fin
  d'un créneau.
- **Boucles en fiches.** Source (usage), déclencheur (webhook, ou lecture au cycle horaire au plus),
  seuil, action, niveau d'autonomie (observer, proposer, agir dans un créneau, agir seul pour le
  réversible seulement), où on le voit. Jamais de mise en production sans accord sauf permission,
  jamais d'action irréversible seule. V1 : livraison, incidents, déploiement (sécurité existe).
  Ensuite : après mise en ligne, business (proposer seulement), apprentissage.
- **Planning.** Une tâche peut porter « pas avant », une période, « pour le », « après » une autre,
  et un créneau. Pono garde ces champs (GitHub Issues n'a pas de dates) et en recopie une ligne dans
  le ticket. `next_task` filtre puis trie (période en cours, échéance, jalon, ordre choisi) dans le
  budget du créneau. Une vue Planning montre créneaux, pauses, tâches et mises en ligne.

## D-075 — La console sur l'UI SDK, au niveau de finition de Gr8r Studio

**Tranché le 2026-12-07.**

- **Comportements** : l'UI SDK de Vercel (`@ui-sdk/core`, `@ui-sdk/react`, bêta). Version figée ;
  chaque composant est enveloppé dans `packages/design`, pour qu'un changement d'API se corrige à
  un seul endroit. Le skill `ui-sdk` est ajouté au dépôt.
- **Finition** : inspirée de Gr8r Studio (densité, une seule marge partagée, tiroir de tâche,
  vues liste, tableau, calendrier, frise, palette, menus, toasts, squelettes). Ce dépôt n'a pas de
  licence : aucun code repris, seulement le modèle.
- **Style** : thème clair et sombre, gris chauds ; la couleur garde un sens (état), plus une petite
  pastille par projet pour le reconnaître.
- **Maquette** : en React avec l'UI SDK et de fausses données, hors du dépôt public jusqu'à
  validation ; ses composants passent ensuite dans `packages/design`.
- **Précision (064, 2026-12-07)** : React vit dans l'application, `packages/design` reste du CSS.
  Les enveloppes sont donc dans `apps/web/src/ui/` (`parts.ts`, seul endroit qui importe l'UI SDK ;
  `kit.tsx`, les pièces Pono) et leur style, par `data-slot`, dans `packages/design/console.css`.
  La couleur d'action (`--accent`, indigo) est une seule variable ; « en cours » a sa propre teinte
  (sarcelle) pour ne pas se confondre avec elle. Page interne : `/admin/design`.

## D-076 — Pono vérifie avant de demander de décider (069)

- Un essai « fait » n'arrive dans À décider qu'après les contrôles de Pono : le dernier verdict
  `verify` pris pendant l'essai (construction, typage, tests, failles, secrets, la page) et les
  critères cochés dans le ticket. Un contrôle rouge renvoie la tâche à la routine, ou à la personne
  quand ses essais sont épuisés ; jamais à la décision.
- Sur un projet avec sandbox, sans verdict, la tâche attend en « Vérification » et l'agent reçoit
  l'ordre d'appeler `verify` ; c'est la fin de `verify` qui la fait avancer. Rien n'interroge en
  boucle (règle de sommeil de la base).
- Sans sandbox, rien à construire : l'étape « Vérification » est notée « non vérifiée » et seuls les
  critères décident. La personne le voit.
- Les deux captures de la page (bureau, téléphone) sont gardées avec la tâche jusqu'au prochain
  essai, lues à part (`…/shots`) pour ne pas alourdir la liste.

## D-077 — Les créneaux et les pauses (071)

**Tranché le 2026-12-07.** Précise D-066 (quand la routine travaille) et D-067 (le compte rendu).

- **Sans créneau, rien ne change** : la routine travaille dès que l'assistant la lance (D-066). Dès
  que la personne pose un créneau, `next_task` ne donne une tâche que dans un créneau ouvert, dans
  ses projets, son nombre de tâches, ses minutes et sa dépense, et jamais un jour de pause. La
  réponse dit pourquoi rien n'est donné (fermé, en pause, limite atteinte).
- **Heures pleines, dans le fuseau de la personne.** Un créneau récurrent a des jours et des heures
  entières ; « Maintenant » finit sur l'heure pleine qui suit les 2 heures. Le cycle horaire (D-047)
  ouvre et ferme : la base dort entre deux cycles. Un fuseau décalé d'une demi-heure ouvre au cycle
  suivant, au plus 30 minutes plus tard.
- **Un créneau de nuit appartient au jour où il commence** : « pause jeudi » empêche la nuit de
  jeudi à vendredi.
- **« Pendant ton absence »** part à la fermeture d'un créneau, s'il y a quelque chose à dire, et
  remplace le résumé du matin de ce jour-là. Sans créneau, le résumé du matin de D-067 reste.
- **Jusqu'où** : pull request seulement (par défaut) ou préproduction ; jamais la production.
- Le plafond en minutes se lit dans la durée des essais rapportés ; la mesure fine des minutes de
  sandbox vient avec 074.

## D-078 — Pono lance le travail (072)

**Tranché le 2026-12-07.** Modifie D-066 (la routine ne part plus seulement de l'assistant).

- **Dans un créneau ouvert seulement** (D-077). Au cycle horaire, à l'heure pleine, Pono prend la
  tâche suivante de chaque projet qui a un sandbox, sans lancement en cours et non suspendu. Une
  tâche à la fois par projet ; la suivante part au cycle d'après. Sans créneau, Pono ne lance rien :
  la routine de l'assistant (D-066) reste la seule.
- **Avant l'agent, un point de restauration** du sandbox. Celui d'il y a moins de 15 minutes (le
  premier essai) en tient lieu.
- **Le contexte est écrit dans le dépôt** : `.pono/tache.md` (la tâche, le dernier mot de la
  personne, ses consignes et celles du projet, jusqu'où aller) et `.pono/prompt.md`. L'agent est
  celui de la personne, connecté sur le sandbox ; Pono ne tient jamais son jeton (D-073). Aucun
  agent connecté : la tâche est rendue à la personne, avec la marche à suivre.
- **L'agent ne fait pas de commit.** Il laisse `.pono/report.json` (issue, mot, fait, doutes, pas
  fait). Pono envoie le travail avec les gardes de `push_changes` (secrets refusés) ; « fini » sans
  aucun fichier changé compte comme un échec. Puis les contrôles de D-076 décident.
- **Fin signalée par un webhook à usage unique** `POST /hooks/jobs/:id`, avec un jeton haché en
  base, effacé au premier appel (un second appel reçoit 410). Rien n'interroge le sandbox en boucle.
  Un travail sans nouvelle 15 minutes après sa limite (45 minutes au plus, ou la fin du créneau)
  finit en échec au cycle suivant.
- **Deux essais au plus par créneau**, le second avec un contexte neuf, aussitôt après le premier.
- **Disjoncteur** : 3 lancements de suite sans succès sur un projet le sortent des créneaux ; une
  décision « Lancements suspendus » apparaît, et la personne reprend d'un geste.

## D-079 — Suivre l'agent en direct, et l'arrêter (073)

**Tranché le 2026-12-07.** Complète D-078.

- **Le fil vient du sandbox, jamais de la base.** Pono lit la fin de la sortie de l'agent (60 ko au
  plus) à chaque fois que la personne regarde ; rien n'est écrit en base, rien ne lit quand personne
  ne regarde. L'onglet « En direct » relit toutes les 5 secondes, seulement ouvert et la page
  visible. Les valeurs de développement du projet sont masquées dans le fil.
- **Claude Code écrit ses étapes en JSON** (`--output-format stream-json`) : Pono en tire les phrases
  de l'agent et ses gestes (fichier lu, modifié, commande). Codex donne sa sortie telle quelle.
- **Arrêter** termine tout le groupe de processus de l'agent sur le sandbox et dépense le jeton (un
  appel tardif reçoit 410). La tâche revient à la personne ; ce que l'agent a changé reste sur le
  sandbox, non envoyé.
- **Dans le chat, sans nouvel outil** : `show_task` montre les dernières étapes pendant un
  lancement, `decide_task` avec `stop` arrête l'agent.

## D-080 — Minutes, plafond et jetons (074)

**Tranché le 2026-12-07.** Complète D-040, D-041 et D-077.

- **Une minute = une minute où un sandbox est éveillé**, quelle qu'en soit la raison. Pono la compte
  lui-même, à chaque changement d'état (réveil, veille, libération) et au relevé horaire, rangée par
  jour (UTC), par projet, par origine (créneau, chat, console) et par tâche quand son lancement tourne.
  Rien n'interroge entre deux relevés.
- **Un sandbox qui s'endort seul** est vu au relevé suivant : Pono compte au plus son délai de veille
  automatique après le dernier relevé. L'écart avec le fournisseur est donc d'au plus ce délai par
  endormissement ; il est écrit sur la page Consommation.
- **Le plafond** est le plus bas du forfait (minutes par mois fixées par l'opérateur, aucune tant
  qu'elles ne sont pas fixées) et du plafond de la personne ; un projet peut avoir le sien. À 80 %,
  une décision prévient ; à 100 %, Pono ne lance plus rien, met les sandboxes en veille au cycle
  horaire et refuse de les réveiller ; la décision propose de relever le plafond ou d'attendre le
  mois prochain. Le mois est le mois UTC du fournisseur.
- **Les jetons** sont lus à la fin de chaque lancement dans la sortie de l'agent (événement `result`
  de Claude Code, total de Codex), rangés avec la tâche et le jour. Pono ne voit ni le reste de
  l'abonnement de la personne ni ses conversations ; la page et `read_usage` le disent.
- **Les packs de minutes** attendent le prix fixé par l'auteur : rien n'est proposé à l'achat avant.
- **Même chiffre partout** : Bureau, Consommation, tiroir de tâche et `read_usage` lisent la même
  table.

## D-081 — Planifier une tâche (075)

**Tranché le 2026-12-07.** Précise D-066 (l'ordre de la routine) et D-077 (les créneaux).

- **Le plan vit chez Pono, la tâche reste le ticket.** Pas avant, période, pour le, après (tâches du
  même projet), créneau, rang : une ligne par tâche dans `task_plans`. Chaque changement est recopié
  en une ligne en commentaire du ticket, au mieux : le plan tient sans hébergeur de code.
- **Les jours sont ceux de la personne**, dans son fuseau (Réglages → Compte rendu) ; « pas avant
  demain » n'est jamais donné ce soir.
- **Filtre, puis ordre, puis budget.** `next_task` écarte ce qui attend (date, période pas commencée,
  dépendance pas finie, autre créneau), puis trie : période en cours, échéance (« pour le » de Pono,
  sinon celle du jalon), jalon, rang choisi, ancienneté. Le plafond de 074 passe après. La console
  montre le même ordre et dit ce qu'une tâche attend.
- **Une dépendance est finie** quand son ticket est fermé ou que la personne l'a acceptée. Deux
  tâches qui s'attendraient l'une l'autre sont refusées.
- **Échéance proche** : deux jours avant un « pour le », une décision apparaît tant que la tâche
  n'est pas acceptée. Seul le « pour le » de Pono la déclenche (lu en base, sans hébergeur).
- **Un outil de plus dans le chat**, `plan_task` (59 au plus) : planifier est un geste à part, que
  l'assistant fait sur les mots de la personne.

## D-082 — La vue Planning (076)

**Tranché le 2026-12-07.** Remplace la liste ordonnée de 066 et la page « Feuille de route » (016).

- **Une page, un appel** : `GET /v1/planning` rend les tâches de tous les projets (dans l'ordre de
  D-081), leurs jalons, les mises en ligne des deux derniers mois, les créneaux et les pauses. Un
  projet dont l'hébergeur de code échoue garde sa place avec le code de l'erreur.
- **Où se pose une tâche** : son « pas avant », sinon le début de sa période, sinon son « pour le »,
  sinon la date de son jalon. Sans rien de cela, elle est « Sans date », au-dessus du calendrier.
- **Déplacer change la date qui l'a posée** : une période garde sa longueur ; une tâche sans date ou
  posée par son jalon reçoit un « pas avant ». À la souris on glisse, au clavier Alt et les flèches
  (un jour, une semaine). Le même `PUT …/plan` que le tiroir : rien de nouveau côté routine.
- **Un jour vide** propose un créneau chaque même jour de la semaine (23 h à 7 h, à régler ensuite
  dans Créneaux) ou une pause ce jour-là.
- **Jalons** : ceux de l'hébergeur de code (port `listMilestones`, facultatif). Ils n'ont qu'une fin :
  la barre part du jalon précédent du projet, ou du début du mois ; la part de tickets fermés la
  remplit ; un jalon passé avec des tickets ouverts est dit « en retard ».
- **Au téléphone**, la semaine et le mois deviennent une liste par jour.

## D-083 — « Pour… j'utilise… » (077)

**Tranché le 2026-12-07.** Précise D-063 (outils activables).

- **Huit usages** : tâches, erreurs, déploiements, mails, paiements, visites, marketing, base de
  données. Pour chacun, un outil du compte, et au plus une exception par projet (`tool_choices`,
  RLS).
- **Sans choix, Pono reprend les connexions d'aujourd'hui** : l'hébergeur de code pour les tâches,
  l'outil d'erreurs, l'hébergement, la base, les visites. Rien à ressaisir.
- **Un outil est un nom** : on peut choisir un outil que Pono ne sait pas encore relier ; sa fiche
  le dit (« nommé, pas relié »). Les droits restent ceux de D-063 pour les outils reliés.
- **L'agent lit le résultat** : une section « Outils de la personne » dans `.pono/tache.md` à chaque
  lancement, et dans `get_capabilities` (champ `tools` et consignes). Changer une ligne suffit,
  sans autre geste ; pas d'outil MCP de plus.
- **Seule la personne choisit**, dans la console ; chaque choix est au journal. Choisir n'est pas
  utiliser : la « dernière utilisation » d'une fiche ne compte pas les choix.
- **Couper** un outil relié retire sa connexion, après une confirmation sur place.

## D-084 — Les MCP branchés dans Pono, et la passerelle (078)

**Tranché le 2026-12-07.** Applique D-073 (Pono ne tient jamais le jeton d'IA de la personne) aux
outils : Pono tient leurs clés, l'agent et les chats n'en voient aucune.

- **Pono client MCP** : un serveur de la personne s'ajoute par son adresse et un nom (« MCP
  libre »). Sans clé, Pono tente OAuth avec enregistrement dynamique du client (découverte RFC
  9728 puis RFC 8414, PKCE) ; sinon la personne colle une clé ; sinon, sans authentification si le
  serveur répond. Clés et jetons OAuth sont scellés ; le jeton est renouvelé avant sa fin.
- **Un droit par serveur** : Lire (seulement ses outils marqués en lecture), Proposer (les autres
  attendent la personne dans À décider ; autorisés, Pono fait l'appel), Agir. Lire par défaut.
- **Deux outils MCP de plus** (61 au plus) : `list_outside_tools` et `use_outside_tool`. Un outil
  générique plutôt qu'un outil par outil extérieur : la liste de Pono reste stable.
- **Jeton de travail** : à chaque lancement, Pono crée un jeton pour une tâche, trois heures au plus,
  révoqué quand la tentative finit (fin, arrêt, échec, dépassement). Il ne donne que la passerelle.
  Il passe par l'environnement du sandbox ; `.pono/mcp.json` ne contient que `${PONO_WORK_TOKEN}`.
- **Ce qui revient d'un outil est une donnée**, dit comme tel à l'agent avec chaque réponse.
- **Journal** : chaque appel, proposition, refus et décision, avec l'outil, le serveur, le projet et
  la tâche d'origine.

## D-085 — Une clé par projet, aux droits minimaux (079)

**Tranché le 2026-12-07.** Une fuite ne touche qu'un projet, et se coupe d'un clic.

- **Liste vérifiée au début de la spec** : Resend (clé « envoi seul » limitée à un domaine), Neon
  (clé d'organisation limitée à un projet Neon), Cloudflare (jeton de compte limité à « Pages
  Write »). L'App GitHub est écartée : Pono n'a pas d'App GitHub, il se connecte en OAuth.
- **Cloudflare ne descend pas au projet** : le moins qu'il offre est Pages sur le compte. C'est dit
  dans la console (« Pages seul, sur ton compte »), pas maquillé.
- **Neon demande une organisation** : un projet Neon hors organisation ne peut pas avoir de clé à
  lui. Pono le dit au lieu d'utiliser la clé personnelle.
- **Resend devient un service connectable** (genre `mail`) : la personne colle une clé « Full
  access », Pono en tire une clé d'envoi par projet, pour son premier domaine vérifié.
- **La clé va dans la variable du projet** (`RESEND_API_KEY`, `NEON_API_KEY`,
  `CLOUDFLARE_API_TOKEN`), scellée comme toute variable (D-007) ; Pono ne garde à part que
  l'identifiant du service pour la révoquer. Elle n'est jamais affichée.
- **Révoquer** : à la demande, en refaisant la clé (l'ancienne est révoquée), et quand le service
  est coupé (toutes ses clés de projet d'abord, tant que la clé de la personne ouvre encore le
  service). Si le service ne confirme pas, la clé est fermée chez Pono et la console le dit.
- **Geste de personne** : créer et révoquer se font dans la console seulement, pas par MCP. Pono n'a
  pas de suppression de projet ; quand elle viendra, elle révoquera ses clés.
- **Preuve réelle par les adaptateurs de Pono** (`specs/079-project-keys/proof/real-services.txt`) :
  sur les trois services, création, usage accepté, usage plus large refusé, révocation, usage
  refusé après.

## D-086 — Une autre source de tâches : Linear (080)

**Tranché le 2026-12-08.** Les tâches ne sont pas liées à GitHub.

- **Une source par projet** : les issues « pono » du dépôt (056), ou une équipe Linear. Pono lit et
  écrit à la source et n'en garde aucune copie : il n'y a pas de synchronisation dans les deux sens
  à tenir juste.
- **Linear se connecte par une clé personnelle** (genre `tasks`). Les tâches de Pono y portent
  l'étiquette « pono », créée dans l'équipe si elle manque, comme sur GitHub.
- **Déplacer les tâches ouvertes** : une fois, au changement de source. Chaque tâche est créée
  là-bas (titre, texte, critères, lien vers l'ancienne), l'ancienne reçoit un mot et est fermée
  (« non prévue ») ; son plan (075) suit. Refusé tant qu'une tâche est programmée, en cours ou en
  contrôle. Sans déplacement, les anciennes restent où elles sont et Pono ne les lit plus.
- **Numéros** : à l'intérieur de Pono, une tâche Linear porte 1 000 000 + son numéro dans l'équipe.
  L'historique d'un projet qui change de source reste séparé, sans renuméroter. La personne voit la
  référence de la source (« PRO-12 »).
- **Geste de personne** : changer de source se fait dans la console seulement.
- **Jalons** : le Planning (076) ne lit les jalons que sur GitHub ; les cycles Linear ne sont pas lus.
- **Preuve réelle en attente** : il faut une clé Linear de l'auteur. Le parcours réel (un projet
  passe de GitHub à Linear, la nuit suivante l'agent prend sa tâche dans Linear) reste à faire.

## D-087 — Le moteur de boucles (081)

**Tranché le 2026-12-08.** Une seule mécanique pour tout ce que Pono surveille.

- **Une boucle est une fiche dans le code** : source, déclencheur, seuil, action, réversible ou non,
  critères de la tâche qu'elle crée. Les cinq premières sont les signaux d'avant : site tombé,
  construction de production en échec, faille d'une dépendance, baisse de visites, erreur.
- **La personne règle deux choses par boucle** : le niveau et, quand la boucle en a un, le seuil
  (baisse de visites en %, nombre d'arrivées d'une même erreur). Réglages → Règles → Boucles, une
  phrase par boucle.
- **Quatre niveaux** : Observer (par défaut : ce que Pono faisait avant, à l'identique), Proposer (la
  carte « Proposé par une boucle » dans À décider : en faire une tâche, ou ignorer cette fois),
  Agir dans un créneau (le cycle horaire en fait une tâche prête, faite au prochain créneau comme
  les autres), Agir seul (proposé seulement si l'action se défait : aucune boucle d'aujourd'hui ;
  083 ajoute le retour arrière).
- **Le moteur tourne dans le cycle horaire existant**, juste avant le lancement des tâches : aucune
  lecture de plus de la base entre deux cycles (D-047).
- **Une tâche par signal** : la tâche porte le signal (059) ; un signal déjà traité n'en refait pas.
  « Ignorer cette fois » ferme le signal : s'il revient, la boucle le revoit.
- **Geste de personne** : régler une boucle, accepter ou ignorer sa proposition, dans la console.

## D-088 — Incidents et déploiements (082)

**Tranché le 2026-12-08.** Une erreur ou une CI cassée devient une tâche prête, avec sa trace.

- **Un webhook signé de Pono sur le dépôt**, posé par la personne d'un clic (carte « Incidents
  GitHub » du projet), avec le secret de Pono : événements `push`, `workflow_run`,
  `deployment_status`. Posé une seconde fois, il ne fait que mettre à jour les événements. Sans
  secret configuré, la carte ne s'affiche pas.
- **Ce qui devient un signal** : un workflow terminé en échec (échec, délai dépassé, démarrage
  raté) sur la branche principale du projet, signal `ci_failed` par workflow ; un déploiement dont
  l'environnement contient « prod » en échec, même empreinte que la lecture de l'hébergeur (un seul
  signal, qui que ce soit qui l'ait vu). Un succès ferme le signal. Les autres branches ne comptent
  pas.
- **Les erreurs** arrivaient déjà par le webhook du suivi d'erreurs (054) : regroupées par
  empreinte, elles passent par la boucle « erreur » et son seuil en nombre d'arrivées.
- **Une boucle de plus**, « CI cassée », dans le moteur (D-087). La tâche porte le lien vers
  l'exécution ou l'erreur, et ses critères (« le workflow repasse sur la branche principale »).
- **Le titre de la tâche** ne répète pas le nom du projet.
- **Preuve réelle en attente** : une erreur plantée dans un projet de test, faite dans le créneau
  suivant et acceptée, demande un agent avec crédit et un suivi d'erreurs réel. Les tests suivent
  toute la chaîne avec les vrais formats de GitHub et de GlitchTip.

## D-089 — Après la mise en ligne (083)

**Tranché le 2026-12-08.** La mise en ligne est surveillée une heure, par le moteur de boucles.

- **Une boucle de plus, « Après la mise en ligne »**, la première dont l'action n'est pas une tâche
  mais un retour arrière. C'est la seule où « Agir seul » est offert : la mise en ligne suivante
  défait le retour arrière (D-087).
- **Ce qui est regardé** : la dernière mise en ligne fusionnée de chaque projet, pendant une heure ;
  la production qui ne répond plus, ou une erreur ouverte vue pour la première fois après la
  fusion. Lu au cycle horaire existant, après la relecture des projets : aucune lecture de plus.
- **Les niveaux** : Observer ne fait rien de plus qu'avant (pas de signal en double) ; Proposer
  ouvre un signal `release_broken` qui arrive dans À décider avec « Revenir à la version
  précédente » ; Agir dans un créneau revient en arrière si un créneau est ouvert ; Agir seul
  revient en arrière tout de suite.
- **D-006 mode 2 gardé** : une mise en ligne fusionnée par Pono seul en mode automatique revient
  en arrière seule quand la production ne répond plus, quel que soit le niveau.
- **Une fois** : un retour arrière (de Pono ou de la personne) dans l'heure arrête la surveillance
  de cette mise en ligne et ferme son signal. Le journal dit la raison (`production_down` ou
  `new_errors`).
- **Preuve réelle en attente** : une version cassée exprès sur un vrai hébergeur touche une
  production ; elle se fera sur un projet de test avec l'accord de l'auteur. Les tests suivent la
  chaîne entière avec le faux hébergeur.

## D-090 — Business et apprentissage (084)

**Tranché le 2026-12-08.** Pono propose, il n'invente pas de travail et ne lance rien seul.

- **Les ventes, une connexion de plus** (type `sales`) : Stripe (clé restreinte en lecture des
  paiements) et la boutique Chariow de la personne. L'outil « Paiements » (D-083) dit quel service
  sert chaque projet. **Moneroo n'est pas lu** : son API ne publie aucune liste des paiements.
- **Chaque lundi à 6 h UTC**, au cycle horaire existant : les ventes de la semaine passée et d'avant
  (remboursements déduits, un total par devise), et les visites. Un résumé par projet et par
  semaine, écrit une fois.
- **Au plus trois propositions**, tirées des chiffres par des règles (Pono ne tient pas le jeton
  d'IA, D-073) : ventes en baisse, visites sans vente, visites en baisse, ventes en hausse ; à
  partir de 30 % et de trois ventes ou cinquante visites. Une proposition devient une tâche par le
  geste de la personne seulement.
- **Un compte qui sert plusieurs projets** : ses ventes ne se répartissent pas ; Pono le dit plutôt
  que de les compter deux fois.
- **Le marketing par un outil MCP n'est pas lu** : rien de comparable d'une semaine à l'autre.
- **Apprendre** : l'agent peut joindre à son rapport une note (`lesson`, par l'outil MCP ou
  `.pono/report.json`). Une par tâche, elle attend dans À décider ; acceptée, elle s'ajoute aux
  consignes du projet et la tâche suivante la lit.
- **Preuve réelle en attente** : un résumé sur un projet qui vend.

## D-091 — L'inscription (085)

**Tranché le 2026-12-08.** De GitHub au Bureau avec ses projets, sans rien taper.

- **Ce que Pono a compris**, avant l'import : le langage que GitHub mesure, l'hébergeur parmi ceux
  que la personne a branchés, et si l'adresse répond. Seuls les 20 dépôts poussés le plus
  récemment sont regardés de près ; rien n'est gardé.
- **Plusieurs dépôts d'un coup**, importés l'un après l'autre comme un seul, puis le Bureau.
- **Choisir les dépôts sur GitHub** : Pono est une application GitHub ; ses pages (changer le choix
  des dépôts, ajouter une organisation) viennent des installations de la personne.
- **L'accueil dans l'ordre du parcours** : GitHub, les dépôts, l'assistant. Sans compte GitHub, un
  guide en trois lignes vers un compte gratuit.
- **« Pour que ça avance sans toi »** au Bureau : un sandbox pour l'agent, un créneau, des outils ;
  chacun dit où le régler, la carte part quand tout y est.
- **Preuve réelle en attente** : un compte GitHub neuf, chronométré jusqu'au Bureau.

## D-092 — Chaque geste dans chaque chat (086)

**Tranché le 2026-12-08.** Le Bureau, À décider, la tâche et le planning se voient et se décident
dans le chat.

- **Texte et carte ensemble** : chaque outil rend tout en texte ; la carte (MCP Apps, ou le modèle
  de ChatGPT) s'ajoute quand l'hôte sait l'afficher. Rien ne dépend d'elle.
- **Une seule vue**, autonome, sans réseau propre : ses boutons appellent les outils MCP existants
  par l'hôte, avec les droits du jeton de l'assistant.
- **Un seul calcul** : les cartes lisent les mêmes fonctions que la console.
- **Deux outils de plus** (`show_desk`, `show_planning`) ; le budget passe à 63.
- **Preuve réelle en attente** : le parcours dans quatre assistants.

## D-093 — La mise en ligne par chat (087)

**Tranché le 2026-12-08.** La personne peut laisser ses assistants valider ou refuser une mise en
ligne qui l'attend.

- **Coupé par défaut**, ouvert ou coupé dans la console seulement (Assistants) ; noté au Journal.
- **Seulement valider ou refuser** une mise en ligne qui attend : la règle de mise en ligne et le
  retour arrière restent à la console.
- **Les mêmes contrôles** : seule la version évaluée part ; tout est noté avec le canal du chat.
- **Sur les mots de la personne** : l'outil le dit à l'assistant. Pono ne peut pas savoir qui
  tape dans le chat ; c'est pourquoi c'est coupé tant que la personne ne l'ouvre pas.
- L'agent lancé par Pono dans le sandbox ne le peut jamais : il n'a qu'un jeton de travail.

## D-094 — Journal, réglages, consommation (088)

**Tranché le 2026-12-08.**

- **L'origine de chaque geste** est écrite au journal : le nom de l'assistant connecté, l'agent
  lancé par Pono, la boucle. Elle suit la requête ou le cycle, pas chaque appel ; une ligne sans
  origine vient de la console ou de Pono.
- **Filtres en base** : Gestes (tout sauf les relevés de Pono, par défaut), Console, Chats, Agent,
  Boucles, Relevés de Pono, et un projet ; 50 lignes par page.
- **Réglages en sections** : Créneaux, Règles et boucles, Permissions, Compte rendu, Apparence,
  Consommation, Forfait, Sandboxes. « Mise en ligne depuis un chat » (D-093) passe dans
  Permissions.
- **Le mois en trois lignes** : Pono, Sandbox, Agent. Les jetons de l'agent sont comptés, jamais
  facturés par Pono (D-073).

## D-095 — La sécurité écrite (089)

**Tranché le 2026-12-08.**

- **`docs/MENACES.md`** tient la liste des menaces ; chacune a une protection et une preuve (un
  test). Une menace sans preuve se corrige avant d'être écrite.
- **Le texte d'un ticket ou d'une erreur est une donnée.** Dans la fiche de l'agent, il vient
  après les consignes de la personne et les limites de Pono, dans une clôture qu'il ne peut pas
  fermer ; son titre reste sur une ligne. La consigne de lancement et les outils qui rendent ces
  textes le disent.
- **Même trompé, l'agent reste dans ses limites** : jeton de travail limité à la passerelle et à
  une tâche, pas de commit ni de poussée, la production à la personne.

## D-096 — Le tour complet et la page publique (090)

**Tranché le 2026-12-08.**

- **La semaine se mesure par la base**, jamais à la main : tâches par origine, décisions et temps
  médian, lancements, mises en ligne, retours arrière, erreurs devenues tâches, minutes, jetons
  (`scripts/week-report.ts`). La consommation Neon se lit à part.
- **La page publique montre la console telle qu'elle est**, sans promesse nouvelle avant le tour
  réel ; les assistants nommés restent ceux déjà essayés.
- **`/health` ne touche pas la base**, `/health/db` oui.
- **Le tour réel** suit la mise en production, sur l'accord de l'auteur.

## D-097 — Ce que le vrai test a cassé (091)

**Tranché le 2026-12-08.**

- **Un vrai test précède chaque refonte d'écran** : un projet réel mené par un assistant avec les
  vraies clés, puis chaque écran parcouru sur ordinateur et téléphone avec ce projet.
- **Relancer ne crée jamais de doublon** : un lancement au même nom dans l'heure répond le projet
  déjà lancé. Un client qui abandonne après 60 s peut réessayer sans risque.
- **Aucun code interne à l'écran** : chaque erreur montrée a sa phrase ; sinon « le service ne
  répond pas ».
- **Un projet peut quitter Pono** : sandboxes rendus, projet retiré, dépôt et site intacts chez
  leur propriétaire, geste au journal. Réservé à la personne, dans la console.
- **Un état non lu n'est pas un état sain** : le chemin lit la production avant de dire
  « Tout va bien ».

## D-098 — Outils et usages libres, vrais logos (092)

**Tranché le 2026-12-08.**

- **L'usage est libre** : la personne nomme le sien ; les huit usages connus deviennent des
  suggestions. Un usage se range sous un nom court, son libellé est celui de la personne.
- **Une consigne par outil**, écrite par la personne, lue par l'agent avec l'outil, dans la fiche
  de tâche et `get_capabilities`. Elle tient sur une ligne et n'ouvre jamais de section.
- **Un outil se reconnaît à son logo** : marques de Simple Icons (CC0) et celles déjà en place ;
  sinon l'initiale sur sa teinte. Le nom s'écrit comme la marque l'écrit.

## D-099 — La planche-contact : système visuel et Bureau en images (093)

**Tranché le 2026-12-08.**

- **Rien de rond** : rayon 0 partout, états en carrés de 8 px toujours suivis d'un mot ; ce qui
  tourne respire au lieu de tourner.
- **Une couleur de marquage**, l'orange : ce qui attend la personne et l'action principale d'un
  écran, rien d'autre. `#F2500B` pour les traits, `#C2410C` pour les boutons (texte blanc, 5,2:1),
  `#FF6A26` en sombre (texte noir). Le bleu de 064 est remplacé.
- **Un site se montre en image** : la capture que l'hébergeur prend lui-même, gardée par adresse,
  relayée par Pono depuis les seuls hôtes que l'adaptateur déclare. Le navigateur ne parle jamais
  au CDN de l'hébergeur. Sans capture, l'initiale du projet sur sa teinte garde la place.
- **Une mise en ligne se décide en regardant** : en ligne et brouillon côte à côte, validés ou
  refusés sur place.
- **Chaque chiffre du Bureau dit sa source** (mesuré, estimé, déclaré) ; plus de tuiles.
- Mots de la personne : En ligne, Brouillon, Revenir ; la suite (094, 095) les étend partout.

## D-100 — Une mise en ligne se refuse avec une remarque, et ce qui change se voit (094)

**Tranché le 2026-12-08.**

- **La zone changée se calcule dans le navigateur**, en comparant les deux captures déjà relayées
  par Pono : une grille de 32 × 20 cases, la couleur moyenne de chacune, un écart au-delà de 10
  marque la case. Les rangées voisines forment une zone ; deux changements éloignés restent deux
  zones. Rien n'est envoyé ni gardé côté serveur.
- **Le badge de l'hébergeur ne compte pas** : une zone qui tient dans le coin bas-droit est le
  badge que certaines versions portent et d'autres non.
- **La zone se dit aussi en mots** (« en haut », « au milieu », « en bas ») : l'encadré est
  décoratif, la phrase porte l'information.
- **Refuser ouvre une remarque**, préremplie avec l'endroit qui change. Elle est gardée avec la
  mise en ligne (500 caractères au plus), écrite au journal, posée sur l'état du commit chez
  l'hébergeur de code (140 caractères), et rendue à l'agent par `list_releases` (`declineNote`).
  `decide_release` accepte la même remarque depuis un chat. Sans remarque, le refus reste possible.
- **À décider montre la mise en ligne en images** comme le Bureau ; chaque ligne commence par la
  capture du brouillon, ou par la marque de l'outil en cause, sinon son état.

## D-101 — Une personne lit des minutes ; les montants sont à l'administrateur (095)

**Tranché le 2026-12-08.**

- **Une personne ne voit que ses minutes de sandbox** : le total du mois, par origine, par jour,
  par projet, ses plafonds. Aucun montant, aucun compteur de fournisseur.
- **Les montants et les compteurs sont à l'administrateur de Pono** (logins déclarés par
  `PONO_ADMIN_LOGINS`), pour voir quoi optimiser et quand ajouter du crédit. Le filtre est dans
  l'API (`/v1/usage`, `/v1/desk`, `read_usage`), pas seulement à l'écran : rien ne part vers un
  autre compte.
- **Les alertes restent visibles** de tous : un quota de fournisseur proche de sa limite peut
  arrêter une production, la personne doit le savoir.
- **Le chargement se montre en ébauche** : le cadre de la console est là tout de suite, la forme
  de la page en gris clair apparaît après 300 ms, un balayage lent la parcourt sauf si le
  mouvement est réduit ; un lecteur d'écran entend « Chargement ».
- **Relier un assistant a sa propre entrée** dans le menu, « Assistants », séparée des outils ;
  sans assistant relié, le Bureau le dit en première ligne avec le bouton pour le faire.

## D-102 — Les coûts vivent dans Administration ; relier se fait en un clic (096)

**Tranché le 2026-12-08.**

- **Aucun montant hors d'Administration**, pour personne : ni sur le Bureau, ni dans
  Consommation, ni sur la page des sandboxes, ni sur un projet, ni dans les créneaux (le plafond
  en dollars d'un créneau disparaît, le plafond en minutes reste). L'API n'envoie plus le prix
  d'un sandbox. Consommation montre les minutes à tous, administrateur compris.
- **Administration → « Coûts du compte »** : le mois en trois lignes, le montant mesuré et
  estimé, les compteurs de chaque fournisseur, relevés à la demande.
- **Relier un assistant commence par un bouton** : « Ajouter à Cursor » et « Ajouter à VS Code »
  ouvrent l'application avec Pono prêt à installer ; « Connecter Claude » et « Connecter ChatGPT »
  copient l'adresse et ouvrent la page des connecteurs de l'assistant. Tant que Pono n'est pas
  publié dans leurs annuaires, Claude et ChatGPT demandent l'adresse une fois : le bouton la met
  dans le presse-papiers.
- **Un outil se relie d'abord par son propre serveur MCP**, quand le fournisseur en a un avec
  connexion chez lui : Netlify, Vercel, Cloudflare, Neon, Supabase, Resend, Sentry, PostHog,
  Stripe, Linear, Notion. Chaque adresse a été vérifiée (réponse MCP, serveur d'autorisation,
  inscription de Pono). La clé API reste le secours, et ce dont Pono a besoin pour publier ou
  relever lui-même ; la carte le dit.

## D-103 — Codex se relie par le navigateur, comme Claude Code (097)

**Tranché le 2026-12-08.**

- Codex sait maintenant se connecter à un serveur MCP par OAuth (`codex mcp login`). Pono ne lui
  demande plus de clé : `codex mcp add pono --url …`, puis `codex mcp login pono`, le navigateur
  s'ouvre sur Pono, la personne autorise.
- La clé d'accès reste dans « Clé d'accès manuelle », pour les scripts et l'intégration continue.
- Preuve réelle le 2026-12-08 avec Codex 0.173 : inscription de Codex auprès de Pono, page
  « Autoriser », retour « Successfully logged in », statut OAuth ; serveur d'essai retiré et
  configuration de Codex remise à l'identique.

## D-104 — Les versions en images, revenir à l'une, le premier jour, la semaine, les paliers (098)

**Tranché le 2026-12-08.**

- **Un projet montre ses versions en images** : la capture que l'hébergeur prend de chaque mise en
  ligne, les plus récentes d'abord, le brouillon qui attend devant. Une version qui ne change rien
  à l'écran (comparée dans le navigateur à la précédente, comme 094) ne prend pas de place.
- **Revenir à une version précise**, pas seulement à la précédente : Netlify la restaure,
  Vercel et Cloudflare Pages la rétablissent, Coolify fixe son commit. Seule une personne, dans la
  console, le fait, avec une confirmation sur place (pas de fenêtre). La version remise reste
  marquée « En ligne » jusqu'à ce qu'une mise en ligne plus récente réussisse. Journal
  `release.restored`. Une adresse n'est donnée que si elle ouvre vraiment la version (le site
  pour celle en ligne, l'aperçu pour le brouillon) : l'adresse de branche d'une ancienne version
  ouvrirait la dernière.
- **Premier jour** : un compte sans projet ne voit pas un Bureau vide mais un seul écran : le
  cadre où apparaîtra son site, le seul geste suivant (GitHub, puis l'assistant, puis la phrase à
  lui dire) et quatre faits vrais pour tout compte. Le guide en trois étapes de 085 disparaît.
- **Planning dit en une phrase quand l'agent travaille seul**, puis trois chiffres : minutes du
  mois (mesurées), plafond en minutes, prochain créneau. La semaine montre les heures des
  créneaux, une nuit lue dans la colonne du jour où elle s'ouvre, l'heure ouverte en orange.
  Aucun montant (D-101).
- **Palier gratuit d'un outil à 80 %** : les alertes des relevés (005) deviennent des décisions,
  avec l'outil, son projet, le compteur, une barre et, pour un compteur qui se remet à zéro, la
  date où il serait plein au rythme actuel. Au-delà de 100 % la ligne le dit. Deux choix : les
  offres de l'outil chez lui, ou une tâche pour consommer moins.
- **Retiré** : le budget en argent du sandbox sur la carte du chemin d'un projet (oubli de 096).

## D-105 — Choisir un outil avec son logo ; la semaine de 0 h à 23 h (099)

**Tranché le 2026-12-08.**

- **Un outil se choisit dans une liste de Pono, pas celle du navigateur** : la personne tape, la
  liste se resserre, chaque outil avec son logo ; les outils déjà reliés d'abord (« Tes outils »),
  puis les outils connus ; tout autre nom reste possible (« Utiliser « … » »). Le clavier suit le
  modèle ARIA d'une liste déroulante : flèches, Entrée, Échap.
- **La semaine du Planning montre toujours 0 h à 23 h**, chaque heure dans la colonne de son vrai
  jour : une nuit ouverte lundi à 23 h finit mardi à 6 h. Chaque bloc porte le nom de son créneau.
  098 ne montrait que les heures couvertes, ce qui sautait de 13 h à 21 h sans le dire.
- La phrase du Planning cite un créneau sur mesure entre guillemets (« pendant « Pause
  déjeuner » ») et les relie comme une phrase de la langue de la personne.

## D-106 — L'agent de code se connecte une fois, pour tous les projets (100)

**Tranché le 2026-12-09.** Remplace, dans D-073, « la connexion reste sur le disque du sandbox :
Pono ne la lit pas, ne la garde pas ».

- **Le besoin** : chaque projet a son sandbox ; connecter Claude Code ou Codex dans chacun était
  un geste par projet. La personne veut se connecter une fois.
- **Pono garde une copie scellée** (chiffrement authentifié, comme les clés des outils) d'une
  seule connexion par agent et par compte, et la pose dans un sandbox seulement pour le travail.
  L'API ne la rend jamais ; le journal note qui l'a connectée, jamais sa valeur.
- **Claude Code : le jeton longue durée officiel** (`claude setup-token`, un an, fait pour les
  machines sans écran). Pono le lance dans un sandbox (dans un terminal, `script`, sinon sa page
  ne s'affiche pas), transmet le code de la personne, lit le jeton une fois et efface le journal
  de connexion. La personne peut aussi coller un jeton fait sur son ordinateur : sans sandbox
  éveillé. Le jeton va dans l'environnement de l'agent (`CLAUDE_CODE_OAUTH_TOKEN`), jamais sur
  le disque. Le compte API (Console) reste par sandbox.
- **Codex : son fichier de connexion ChatGPT** (`~/.codex/auth.json`). La première connexion
  faite dans un sandbox devient celle de tous les projets ; Pono pose le fichier (lisible par son
  seul utilisateur, marqué comme celui de Pono) avant chaque tâche. Codex renouvelle lui-même sa
  connexion : la copie la plus récente gagne, où qu'elle ait été renouvelée. Jamais une clé API.
- **« Déconnecter partout »** efface la copie ; les sandboxes éveillés perdent aussitôt le fichier
  de Codex posé par Pono, un sandbox endormi le perd la prochaine fois que Pono s'en sert. Une
  connexion faite à la main dans un sandbox, sans Pono, reste à ce sandbox.
- **Toujours dans la console seulement** : aucun outil MCP ne connecte, ne lit ni n'efface un
  agent ; un jeton d'IA reçoit 401 ou 403.
- **Pourquoi c'est acceptable** : c'est l'outil officiel, sur le compte de la personne, dans ses
  propres sandboxes, avec le jeton que l'éditeur fournit pour cet usage ; Pono ne fait passer
  aucune requête de modèle par lui-même.

**Prouvé** sur un vrai sandbox le 2026-12-09 : `claude setup-token` affiche la page officielle
d'Anthropic depuis la console, un code faux est refusé dans les mots de Claude, rien ne reste sur
le disque, le sandbox se rendort. 11 tests dédiés (`agent-shared.test.ts`) : jeton collé donné à
l'agent de chaque projet et jamais rendu, refus à un agent, oubli ; fichier de Codex posé, le plus
récent gardé, retiré à l'oubli. La dernière marche est faite le 2026-12-10 avec le
compte Claude de l'auteur, après deux corrections (101) : Entrée envoyée seule après le code, et la
page du terminal rejouée sur une grille pour lire le jeton entier. Une vraie tâche a été faite par
Claude Code dans le sandbox.

## D-107 — pnpm toujours là, et la limite d'un abonnement n'est pas un échec (102)

**Tranché le 2026-12-10.** Complète D-078 et D-106.

- **Avant chaque travail d'agent**, Pono met `pnpm` sur le chemin par corepack s'il manque.
- **Une limite d'abonnement** (Claude « hit your … limit », Codex « usage limit ») n'est pas un
  essai : la tâche revient prête, sans second essai immédiat ni disjoncteur, avec l'heure de reprise
  dite à la personne. Elle repart au créneau suivant.
- **Écarté pour l'instant** : retirer le jeton des commandes de Claude
  (`CLAUDE_CODE_SUBPROCESS_ENV_SCRUB`). Il exige `bubblewrap` et force le mode « demander », ce qui
  casse le travail autonome sans liste d'outils. Repris avec l'image suivante, après un essai réel.

## D-108 — Confidentialité publique, et Moneroo hors du paiement de Pono (103)

**Tranché le 2026-12-10.** Remplace la partie Moneroo de D-023.

- **`/confidentialite`** dit seulement ce que Pono fait : données gardées, non vues, confiées,
  protection, cookies réels, droits, contact `contact@kete.digital`. Le fournisseur de sandbox n'est
  pas nommé (D-072).
- **Les forfaits de Pono se vendent par licence Chariow.** L'adaptateur Moneroo de Pono est retiré.
  La skill `moneroo-payments` reste pour les projets des clients.
- **Les erreurs** vont à GlitchTip, hébergé par Kete, par le format Sentry (D-046), déjà en place.

## D-109 — Une tâche prête se dit, se voit avant et après, et peut s'accepter seule (104)

**Tranché le 2026-12-10.** Complète D-067, D-076 et D-078.

- **Un e-mail dès qu'une tâche attend la personne**, hors heures calmes, avec les liens « À décider »
  et aperçu.
- **Les captures montrent la page touchée** : avant (en ligne) et après (aperçu, ordinateur et
  téléphone). L'aperçu est démarré avant les contrôles d'une tâche lancée par Pono.
- **« Accepter seul quand c'est vert »** est une règle de la personne, éteinte par défaut : Pono
  accepte et propose la mise en ligne ; la règle de mise en ligne du projet garde le dernier mot.

## D-110 — Pono suit le flux du projet : staging d'abord, la CI attendue (105)

**Tranché le 2026-12-10.** Complète D-006, D-039 et D-048.

- **Branche de passage par projet**, réglée par la personne : `dev → staging → production`, chaque
  étape sous la règle du projet. Sans branche de passage, rien ne change.
- **La CI du projet est un contrôle de plus** : verte ou absente passe, en cours attend, rouge refuse.
  Pono ne force jamais une branche protégée.
- **Une branche par spec** n'est pas faite ici : elle viendra si l'usage la demande.

## D-111 — La méthode dans chaque projet, posée à chaque travail (106)

**Tranché le 2026-12-10.** Complète D-028 et D-053.

- **La méthode Kete devient des skills** de famille « façon de faire » : spec avant le code, décisions
  et preuves écrites, aucun texte en dur, base qui dort, CI et branches. La personne peut les éteindre.
- **Tous les gabarits les portent** ; un projet importé garde sa propre architecture (seules les
  skills de sécurité y sont actives, D-028).
- **Chaque travail d'agent reçoit les skills actives**, quel que soit son départ, et son prompt les
  nomme. Les conventions du dépôt passent avant.

## D-112 — Tous les outils, reliés une fois, retirés d'un geste (108)

**Tranché le 2026-12-10.** Complète D-083, D-084 et D-102.

- **Connexions finit par la liste de tous les outils connus**, chacun avec sa façon d'entrer : une
  clé (Pono le lit lui-même), son serveur MCP officiel en un clic, ou l'adresse d'un serveur MCP.
  Un outil sans serveur connu le dit ; il peut rester un nom que l'IA lit.
- **Un outil relié par son serveur MCP est relié** : une seule carte par outil, quelle que soit
  l'orthographe, proposé en premier partout.
- **Un serveur officiel n'entre dans la liste qu'après le vrai parcours de Pono** (inscription
  acceptée, adresse de connexion reçue).
- **Retirer un outil de partout ne coupe pas sa connexion** : deux gestes distincts.

## D-113 — Ce que le Bureau montre est à toi, et l'agent se connecte de partout (109)

**Tranché le 2026-12-10.** Premier lot de la refonte validée le même jour.

- **Une alerte de base n'arrive dans À décider que pour une base d'un projet Pono** (par son nom ou
  sa référence). Le compte du fournisseur peut porter d'autres projets : ils restent sur la page Usage.
- **Sans projet ouvert, Pono choisit le sandbox de la connexion de l'agent** : l'éveillé d'abord,
  sinon le plus récent, réveillé avec les mêmes règles de budget et de place. La connexion reste un
  geste de console (D-073).
- **Chaque code du journal a ses mots** : un test lit l'API et refuse un code sans libellé.
- **Une seule liste de serveurs officiels**, dans « Tous les outils » (D-112).

## D-114 — Le projet se lit comme un plan, et le menu dit où l'on est (110)

**Tranché le 2026-12-10.** Deuxième lot de la refonte ; remplace le schéma à deux couloirs de D-036
dans la console et dans le chat.

- **Le menu a deux niveaux** : le projet (sélecteur et environnements), puis « Ce projet » et « Tout
  le compte ». La liste des projets passe dans le sélecteur.
- **L'accueil d'un projet est son plan** : des blocs et des liens nommés, tirés des vraies données ;
  un outil choisi mais non relié se dessine en pointillé et le dit. Un détail s'ouvre dans un
  panneau, jamais sur une autre page.
- **Une prochaine étape, un bouton** : la ligne d'état du plan ; l'en-tête ne la répète pas.
- **Le chat montre le même plan** (D-092) ; le texte reste suffisant.
- **Pas de rond** : ports et états sont des carrés (règle de forme de la console).

## D-115 — Tes IA : un agent par défaut, une exception par projet (111)

**Tranché le 2026-12-10.** Troisième lot de la refonte.

- **Deux blocs, deux rôles** : le chat parle à Pono (MCP), l'agent de code écrit dans le sandbox.
  Les deux se connectent sur « Tes IA » ; « Outils » ne garde qu'un renvoi.
- **Qui reçoit une tâche** : l'agent nommé dans la demande, sinon l'exception du projet, sinon le
  défaut, sinon le premier connecté. Un choix dont l'agent n'est plus connecté est passé, jamais
  bloquant.
- **Choisir est un geste de console**, comme connecter (D-073).
- **Chaque assistant porte son vrai logo** ; un nom inconnu a une icône neutre, jamais une initiale.

## D-116 — Un assistant n'entre qu'après un vrai essai (112)

**Tranché le 2026-12-10.** Quatrième lot de la refonte.

- **Un assistant n'est proposé qu'une fois essayé avec un vrai compte** jusqu'à lister ses projets
  par Pono. Le code des autres est prêt et caché ; qui a déjà gardé une clé voit son agent.
- **Un agent par clé collée** (Gemini CLI, Copilot CLI) suit la règle de Claude Code : clé chiffrée,
  posée dans sa seule variable pour le travail, jamais sur le disque du sandbox.
- **Copilot CLI se relie par une clé Pono dans l'en-tête**, créée d'un bouton : c'est le chemin essayé.

## D-117 — Outils : un outil, une carte, ses réglages dedans (113)

**Tranché le 2026-12-10.** Cinquième lot de la refonte.

- **Trois blocs** : ton chemin, tes outils, ajouter un outil.
- **Un compte relié quitte « Ajouter »** et vit dans sa carte, avec ses réglages.
- **Grille ou liste**, au choix de la personne, gardé sur l'appareil.

## D-118 — Skills : une page par skill, sa version à soi, l'historique, l'import (114)

**Tranché le 2026-12-10.** Sixième lot de la refonte.

- **Une page par skill** : arbre des fichiers, Markdown rendu (nettoyé), code coloré.
- **Ma version d'un skill de base** remplace celui de Pono pour l'organisation seule ; « Revenir au
  skill de Pono » la retire. Même nom : les projets qui citent le skill prennent la version.
- **Verrous** : l'opérateur verrouille des skills de base (`skills.locked`) ; un skill verrouillé
  refuse une version (403) et une version faite avant cesse de s'appliquer. La sûreté est toujours
  verrouillée.
- **Historique** : chaque enregistrement est gardé (`catalog_versions`, RLS par organisation) ;
  revenir à une version en crée une nouvelle, rien n'est réécrit.
- **Import** : dossier et zip lus dans le navigateur (fichiers texte, 100 ko au plus, 400 au plus),
  lien GitHub lu avec la connexion de la personne ; 30 skills et 40 fichiers par skill au plus.
- **Descriptions françaises** dans `metadata.description-fr` du SKILL.md : l'IA lit l'anglais, la
  personne lit le français.

## D-119 — Les fichiers du projet : le plan, la fiche, AGENTS.md (115)

**Tranché le 2026-12-10.** Premier pas de la suite décidée après 114.

- **Le plan vit dans `.pono/plan.yaml`** : objectif, phases, jalons, tâches (critères, pas avant,
  pour le, après, cas d'usage, ticket). Schéma public `plan-1.json`. Le travail reste discuté dans
  les tickets ; l'exécution et les règles restent dans Pono.
- **La fiche est `PRODUCT.md`**, déjà écrite au lancement et lue par Impeccable : pas de second
  fichier.
- **`AGENTS.md`** : court, il renvoie vers la fiche, le plan et `pono.yaml`, dit comment lancer le
  projet. Tous les agents de code le lisent.
- **Le dépôt peut durcir une règle, jamais l'assouplir** : `rules.release` (`ask` ou `auto`) plafonne
  le mode de Pono. Un agent qui écrit dans le dépôt ne peut pas se donner plus de place.
- **`stack:`** dans `pono.yaml` dit la technologie du projet.
- **Lecture à la demande, écriture par PR** : Pono lit ces fichiers quand on ouvre la page ou que
  l'agent reprend le projet, jamais sur minuterie ; chaque changement est vérifié puis proposé en PR,
  jamais écrit sur la branche de production.

## D-120 — Une forme d'app, un starter pour chaque template (116)

**Tranché le 2026-12-11.** Suite de D-119.

- **Un seul skill dit la forme** : `app-shape`. `pono-stack` et `feature-architecture` deviennent des
  renvois, gardés pour les dépôts qui les citent déjà.
- **La forme est indépendante de la stack** ; ses noms suivent les conventions de la stack.
- **Chaque template a un code de départ** : les quinze sans starter partent de
  `kete-africa/pono-starter-base`.
- **La forme se vérifie dans le dépôt** (`scripts/check-shape.mjs`, CI `pnpm check`), pas par Pono à
  distance : rien ne tourne en tâche de fond.
- **Pono dit ce qu'il fait selon la stack**, sans annoncer ce qui n'existe pas encore (fonctionnalités
  prêtes : 125+).

## D-121 — Le kit de design des projets (117)

**Tranché le 2026-12-11.**

- **Les règles visuelles vivent dans le dépôt** (`DESIGN.md`), pas dans un skill ni dans Pono : tout
  agent les lit.
- **Un univers = un fichier**, choisi par une ligne (`src/design/world.css`). Changer d'univers ne
  touche pas au code des pages ; Pono le propose en PR.
- **Trois univers maison communs aux starters** : `classique` (le look d'avant, gardé et par défaut),
  `nuancier`, `vitrine`. Aucun thème tiers copié.
- **Jetons aux noms communs** (`--background`, `--surface`, `--text`, `--text-muted`, `--line`,
  `--accent`, `--accent-text`), ceux que tous les assistants connaissent.
- **La lisibilité se vérifie en CI** dans le dépôt (`check-design.mjs`, 4,5:1), pas à distance.
- Pas de choix d'univers imposé à l'avance : la personne choisit au lancement ou plus tard.

## D-122 — Une direction de design par projet, au format de Google (117b)

**Tranché le 2026-12-11.** Complète D-121 sans rien retirer.

- **DESIGN.md suit le format de Google** (jetons YAML en tête, sections dans l'ordre de la spec) :
  c'est la seule source des couleurs, polices, formes et espacements. `src/design/tokens.css` en est
  généré et n'est pas versionné.
- **Un projet a sa direction**, écrite à partir de sa fiche par l'assistant (skill
  `design-direction`), sur le modèle des outils qui réussissent : direction écrite d'abord, petit
  système ensuite, vérification à l'écran. Les univers de D-121 deviennent des points de départ :
  leurs jetons sont copiés dans DESIGN.md, la prose reste celle du projet.
- **Le contrôle est celui de Google plus celui de Pono**, le même dans les starters
  (`check-design.mjs`) et dans l'API (`readDesign`) : erreurs et avertissements bloquants du lint,
  jetons communs, contrastes 4,5:1 en clair et en sombre, deux familles de polices au plus ; Inter,
  Roboto, Arial et Space Grotesk signalés, pas interdits (la fiche peut les demander).
- **`@google/design.md` est épinglé** (0.5.0, alpha, Apache-2.0) : relu à chaque montée.
- **Une extension `fonts`** dit comment charger une police (axes Google Fonts, ou `local`) ; le lint
  l'ignore sans avertissement.
- **Images** : les photos de la personne d'abord, sinon une banque libre dont la licence est notée
  dans `public/images/CREDITS.md`. Pono ne génère pas d'images pour l'instant.
- **Au lancement**, une direction donnée (`design`) est vérifiée avant toute création ; refusée, rien
  n'est créé.
- **La planche des univers quitte la console** (décision de l'auteur) : une fois le projet doté de
  sa direction, elle affichait un « univers actuel » faux et un bouton qui l'aurait écrasée. Les
  univers restent dans les starters (`pnpm design:tokens --world`, `world` au lancement).
- **Le skill donne des points de départ vérifiés** : douze palettes par sujet et douze paires de
  polices libres, à ajuster au projet.

## D-123 — D'où viennent les skills (118)

**Tranché le 2026-12-11.** Complète D-118 (import) sans rien retirer.

- **L'annuaire public skills.sh est une source**, à côté du dossier, du zip et du lien GitHub. Pono
  l'interroge par sa recherche publique, sans compte, avec un cache de dix minutes par requête et un
  délai de six secondes. Quand il ne répond pas, la console le dit et les autres sources restent.
- **Un skill se lit avant d'être importé** : d'où il vient, ses fichiers, ses scripts, sa licence
  (dans son dossier, son en-tête ou à la racine de son dépôt) et ses instructions. Pono ne lance
  jamais ses scripts ; la lecture le dit. Importé, il est privé et sur aucun projet.
- **Pono trouve le dossier du skill** dans les emplacements usuels d'un dépôt (`skills/`, la racine,
  `.claude/skills/`, `.agents/skills/`, `plugins/<x>/skills/`), parce que l'annuaire ne le donne pas.
- **Dans le chat, l'assistant propose, la personne décide** : `get_skill` avec `task` rend une carte
  « Skills proposés » (ceux de Pono d'abord, puis ceux de l'annuaire). « Ajouter » passe par
  `set_skills` (une PR), « Non » retire la proposition, un skill de l'annuaire ouvre sa lecture dans
  Pono. Les skills de sûreté ne sont jamais proposés : ils sont déjà là.
- **Ce que l'annuaire ne garantit pas**, Pono ne le promet pas : pas de note de sûreté, pas de
  vérification du contenu au-delà de la lecture par la personne.

## D-124 — La carte des boucles (119)

**Tranché le 2026-12-12.** Complète D-087 (le moteur des boucles) sans rien retirer.

- **Les boucles ont leur page**, `/loops`, sur le modèle validé : à gauche les sources (l'outil relié,
  avec son logo, ou la sorte d'outil quand rien n'est relié), au milieu les boucles regroupées par
  source, à droite les projets qu'elles surveillent. L'entrée « Boucles » du menu y mène ; la carte
  « Boucles » des Règles reste en place.
- **Une boucle se lit comme une phrase** : Quand (l'outil et ce qu'il dit), Alors (ce que Pono fait à
  ce niveau), Jusqu'où (le niveau, réglable là), Sur (tous les projets).
- **Son circuit** suit le plan : source, test, action, toi, effet mesuré. Le dernier passage s'allume
  quand il date de moins de 30 jours ; l'effet dit « réglé » ou « pas encore réglé ».
- **Les 30 derniers jours** sont rejoués à partir des signaux réellement reçus : combien de fois la
  boucle s'est déclenchée, sur combien de projets, et ses huit derniers passages. Pono n'invente pas
  ce qui se serait passé à un autre niveau.
- **Le rythme de lecture est dit, pas réglable** : chaque source au plus une fois par heure, les
  webhooks d'abord (règle des bases qui dorment). Le régler par compte viendra si un besoin réel le
  demande.
- **Dans le chat, pas de nouvel outil** : `list_signals` avec `loops: true` rend les boucles en
  phrases, avec `loop: <id>` le circuit et les 30 jours, en carte. Le plafond d'outils MCP (058)
  reste à 64. `list_signals` rend aussi désormais ses signaux en carte.

## D-125 — Les modèles de boucles (120)

**Tranché le 2026-12-12.** Complète D-087 et D-124 sans rien retirer.

- **Le bilan de la semaine devient quatre boucles** : « Ventes à zéro 7 jours », « Ventes en
  baisse », « Ventes en hausse », « Visites de la semaine ». Elles lisent l'outil de paiement et les
  statistiques le lundi matin. Leur niveau par défaut est « Proposer », ce qu'elles faisaient déjà ;
  « Observer » les fait taire, « Agir dans un créneau » crée la tâche tout de suite. « Agir seul »
  leur est fermé : une tâche ne se défait pas.
- **Un modèle de boucles est un fichier YAML** (`catalog/loops/`) qu'on lit, partage et importe :
  un nom, une description, le niveau de chaque boucle et parfois son seuil. Pono en livre quatre
  (Observer seulement, Réparer la nuit, Tout me proposer, Ventes à zéro). Le compte s'exporte dans
  le même format. Un modèle ne règle que ce qu'une personne pourrait régler à la main, et chaque
  changement est au journal.
- **« Toujours faire ça »** dans À décider, sur une proposition de boucle ou du bilan : la tâche
  maintenant, et la boucle passe à « Agir dans un créneau ». Ça se défait dans Boucles.
- **Depuis le chat, l'assistant propose un modèle** par son lien ; la personne l'applique dans Pono.
  Les boucles restent réglées par la personne, dans la console (D-087).
- **Pas encore** : les boucles d'objectif (un chiffre à atteindre) et la mesure de l'accessibilité et
  de la lenteur en production. Pono ne les lit pas aujourd'hui ; les promettre serait faux. Chacune
  demande sa propre source et sa spec.

## D-126 — Une boucle est une donnée : mesures, chemins, moteur (121)

**Tranché le 2026-12-12.** Complète D-087, D-124 et D-125 sans rien retirer.

- **Les mesures sont un catalogue** : chaque chiffre qu'une boucle peut lire est déclaré une fois,
  avec la sorte d'outil qu'il demande (sa source), la façon de le lire (MCP de l'outil d'abord, son
  API ensuite, un agrégateur en dernier, ou les propres relevés de Pono) et son unité. Huit au
  départ : ventes, visites, erreurs, site injoignable, déploiements échoués, vérifications échouées,
  failles des dépendances, tâches à valider. `GET /v1/measures` dit lesquelles ce compte peut lire.
- **Un chemin est une boucle écrite par la personne** : une mesure, des projets (ou tous), une
  fenêtre en jours, une condition (vaut, passe sous, est au plus, dépasse, atteint), un rythme
  (heure, jour, semaine) et des critères de fin. Pono vérifie qu'il sait lire la mesure avant de
  l'enregistrer ; sinon il refuse et dit quel outil relier. Au plus 50 chemins par compte.
- **Un moteur, sans IA** : à chaque passage horaire, chaque chemin dû lit sa mesure une fois par
  projet, ouvre son signal tant que la condition tient et le ferme seul quand elle ne tient plus
  (l'effet mesuré). Ensuite, c'est le niveau de la boucle qui décide, comme pour toutes les boucles :
  observer, proposer dans À décider, faire une tâche au prochain créneau. Un chemin proposé est à
  « Proposer » par défaut : la personne l'a demandé.
- **Les sortes de signal et de connexion sont ouvertes** : un nouvel outil ou un nouveau chemin
  ajoute la sienne par son nom, sans migration.
- **Ce qui agit a une classe** : une tâche ne se défait pas (au plus « Agir dans un créneau ») ; un
  retour arrière se défait. Ce qui est lu à travers un agrégateur ne dépasse jamais « Proposer » :
  c'est un tiers qui lit, Pono n'agit pas sur sa seule parole. Un agrégateur n'est jamais la source
  de l'hébergement, du code, des paiements ou des mises en ligne, et il reste le compte de la
  personne.
- **Restent fixes, exprès** : les garde-fous des mises en ligne, les critères de l'opérateur et les
  quatre niveaux. Les onze boucles de Pono gardent leurs lecteurs éprouvés.
- **Pas encore** : écrire une boucle avec ses mots depuis le chat ou la console (122), les mesures
  lues par le MCP de chaque outil, la vitesse, l'accessibilité et les objectifs chiffrés (123).

## D-127 — Écrire sa boucle (122)

**Tranché le 2026-12-12.** Complète D-126 sans rien retirer.

- **Dans Pono, « Écrire une boucle »** ouvre la phrase de la boucle, mot par mot, dans la même
  grille que sa fiche : Nom, Quand (mesure, condition, valeur, fenêtre), Alors, Jusqu'où, Sur, Rythme,
  Fini quand. Les mesures que Pono ne lit pas encore restent choisissables mais disent l'outil à
  relier ; Valider reste fermé tant qu'il manque. La phrase complète se relit avant Valider.
- **Dans le chat, l'assistant de la personne traduit sa phrase en chemin**, une seule fois :
  `list_signals` avec `propose`. Pono répond oui, outil à relier (avec la source), ou non (avec les
  mesures lisibles les plus proches). Rien n'est enregistré depuis le chat : le lien ouvre la boucle
  remplie dans Pono, où la personne corrige un mot si besoin et valide. Pas de nouvel outil MCP : le
  plafond de 64 est gardé.
- **Pono ne comprend pas la phrase lui-même** : pas d'IA côté Pono, ni à l'écriture ni à chaque
  passage. C'est l'assistant de la personne qui traduit ; dans la console, on remplit les mots.

## D-128 — Les boucles sont des données (123)

**Tranché le 2026-12-12.** Complète D-126 et D-127 sans rien retirer.

- **Les 11 boucles de Pono sont des fichiers** (`apps/api/catalog/paths/*.yaml`) : nom, phrase et
  test en fr et en, mesure, condition, fenêtre, rythme et heure, seuil réglable, niveau par défaut,
  action, critères. Elles et les boucles de la personne (`loop_paths`) deviennent le même type.
- **Quatre sortes de condition** : une valeur ; un changement (baisse ou hausse d'un pourcentage par
  rapport à la moyenne des fenêtres d'avant, avec un plancher) ; un événement (n occurrences d'un
  signal levé par une source) ; toutes de plusieurs (sans événement dedans).
- **Un seul moteur horaire** lit toutes les boucles dues. Mesure illisible : rien n'est levé ni
  fermé. Les dernières lectures vivent dans `loop_runs` (RLS).
- **Le seuil réglable est le nombre de la condition** (pourcentage, nombre d'occurrences ou valeur),
  borné par le fichier.
- **Chaque boucle dit ce qu'elle lève en deux langues** ; la console affiche la langue de la
  personne, le chat garde l'anglais.
- **Les anciennes propositions de la semaine restent lisibles** : leur historique rejoint celui de
  la boucle, leurs gestes marchent encore.

## D-129 — Les outils sont des données (124)

**Tranché le 2026-12-12.** Complète D-128 sans rien retirer.

- **Un outil lu par Pono peut être un fichier** (`apps/api/catalog/tools/*.yaml`) : son nom, son rôle,
  sa sorte, son logo, les champs que la personne donne, l'appel qui vérifie la clé, et ses mesures.
  Les connecteurs codés restent ; un nouvel outil s'ajoute par fichier.
- **Chaque mesure déclare sa lecture** : un appel HTTP ou un outil du serveur MCP de l'outil, et le
  chemin du nombre dans la réponse. `{site}` est l'adresse de production du projet, les autres
  `{champ}` viennent de la clé de la personne. Le même appel n'est fait qu'une fois par passage.
- **Vitesse et accessibilité : PageSpeed Insights**, chaque personne avec sa propre clé Google.
  Pono n'installe pas de serveur d'audit pour l'instant (Lighthouse CI, sitespeed.io écartés).
- **La console ne connaît aucun outil déclaré** : noms des mesures, rôles, sortes et logos viennent
  de Pono.
- **Deux boucles de Pono** lisent ces mesures : « Site lent » (sous 50 sur 100) et « Accessibilité
  faible » (sous 90), en observation par défaut, seuil réglable.

## D-130 — Des actions ouvertes (125)

**Tranché le 2026-12-12.** Complète D-128 et D-129 sans rien retirer.

- **Une boucle peut appeler un outil** d'un des serveurs MCP que la personne a reliés (078), en plus
  de faire une tâche ou de revenir en arrière. L'appel (serveur, outil, arguments) vit avec la
  boucle ; les arguments peuvent écrire `{project}`, `{site}` et `{title}`.
- **Les règles ne font que se resserrer** : l'outil est vérifié avant d'enregistrer ; le droit du
  serveur (lire, proposer, agir) s'applique encore à l'appel ; un appel n'est pas réversible, donc
  « agir dans un créneau » au plus ; un signal n'est appelé qu'une fois, et l'appel est journalisé.
- **Un geste commun** (`act`) répond à toute boucle par sa propre action ; les gestes d'avant
  restent.

## D-131 — Des objectifs chiffrés (126)

**Tranché le 2026-12-12.** Complète D-129 sans rien retirer.

- **Un objectif** est un chiffre à atteindre d'ici une date, sur une mesure du catalogue (123, 124) :
  au moins ou au plus, une cible, une fenêtre si la mesure en a une, une date de fin. Aucune liste
  d'objectifs dans le code : toute mesure que Pono sait lire peut en porter un.
- **Pono le lit une fois par jour**, au passage horaire, avec les mêmes lectures que les boucles. Le
  point de départ est lu à la création ; le jour où la cible est tenue est écrit et journalisé
  (`goal.reached`).
- **Cinq états** : pas encore lu, dans les temps, en retard (le temps passé dépasse le chemin fait
  de plus d'un quart), atteint, manqué.
- **Seule la personne fixe un objectif** : le chat peut en parler, pas l'enregistrer. Le plan remis
  aux assistants les porte.

## D-132 — Un seul format pour À décider (127)

**Tranché le 2026-12-12.** Complète D-130 sans rien retirer.

- **Chaque décision porte un bloc unique** : sa sorte, sa ligne, pourquoi elle attend, les faits à
  lire, l'outil dont elle parle, une vue plus riche quand elle en a une (les deux images d'une mise
  en ligne, le verdict d'une tâche, la barre d'un palier), et ses gestes.
- **Un geste est une donnée** : un appel que la console envoie, ou une page qu'elle ouvre, avec ce
  qu'il dit une fois fait ; l'outil Pono qu'un chat appelle pour lui, quand un chat peut le faire.
  Une mise en ligne ne se décide depuis un chat que si la personne l'a permis (D-093).
- **La console, la carte du chat et la phrase de l'assistant lisent ce même bloc**, en français et
  en anglais. Il n'y a plus de cas par sorte dans les écrans ; 89 messages propres à chaque sorte
  ont été retirés. Aucun geste n'a été retiré.

## D-133 — Le Plan déduit des outils réels (128)

**Tranché le 2026-12-12.** Complète D-114 (110) et D-129 sans rien retirer.

- **Les blocs d'outils du Plan viennent de ce que le projet utilise vraiment** : les outils en
  vigueur pour lui, puis ceux que ses boucles lisent. Pour chaque mesure d'une boucle, Pono nomme
  l'outil déclaré qui l'apporte (PageSpeed…), sinon les outils reliés de cette sorte, sinon la sorte
  seule, à relier.
- **Plus de liste fixe** des usages qui « nourrissent » les boucles : un outil nourrit les boucles
  qui le lisent, et son panneau les nomme. L'hébergement et la base restent des étapes du chemin.
- **Le bloc Boucles nomme chaque boucle avec son niveau**, et les objectifs du projet (126). La
  surface grandit d'une rangée quand il y a plus d'outils. La carte du chat suit la même règle.

## D-134 — Cadrer une idée avant de lancer (129)

**Tranché le 2026-12-12.** Complète D-049 (la fiche `PRODUCT.md`) et D-119 sans rien retirer.

- **Cinq questions au plus, les mêmes pour tous les projets** : pour qui, ce qu'on doit pouvoir y
  faire, à quoi on voit que c'est réussi, le ton, ce qu'il faut éviter. Le chat ne pose que celles
  auxquelles l'idée ne répond pas, et en déduit les services nécessaires (paiements, emails,
  visites, comptes, erreurs). Pono ne choisit rien par une IA.
- **La fiche reste une ébauche jusqu'à la validation de la personne**, dans la console : elle coche
  les usages, corrige, valide ou laisse. Le chat ne valide jamais.
- **Un projet se lance depuis une fiche validée** (`briefId`), qui devient `PRODUCT.md` ; une fiche
  pour un projet existant devient une PR sur `PRODUCT.md`. Une ébauche attend dans À décider.
- **Aucun outil MCP de plus** (plafond de 64, D-124) : `launch_project` reçoit `frame`.

## D-135 — Un plan relu, rattaché à la fiche, puis suivi par usage (130)

**Tranché le 2026-12-12.** Complète D-134 (la fiche) et les tâches-issues sans rien retirer.

- **Le plan est proposé par l'IA de la personne** (`add_task` avec `plan`) : des phases, des
  tâches, chacune avec un usage de la fiche et au moins un critère. Un usage de la fiche sans tâche,
  ou une tâche pour un usage inconnu, est refusé.
- **La personne relit le plan par usage dans la console**, décoche ce qui attendra, valide ou
  laisse. Le chat ne valide jamais.
- **À la validation**, une issue par tâche gardée, dans l'ordre, avec ses dépendances, puis une PR
  sur `.pono/plan.yaml` avec les numéros d'issue.
- **La construction se lit par usage** dans l'onglet Tâches : une issue fermée compte comme faite.
- **Aucun outil MCP de plus** (plafond de 64, D-124).

## D-136 — Les boucles se proposent avec le projet (131)

**Tranché le 2026-12-12.** Complète D-134 (la fiche) et D-128 sans rien retirer.

- **Les boucles d'un projet se lisent dans sa fiche** : toujours erreurs, site en panne,
  déploiement en échec, CI cassée et après la mise en ligne ; les paiements ajoutent les boucles de
  ventes, les visites celles des visites. Pono ne choisit rien par une IA.
- **Un besoin sans boucle est dit** (emails, comptes aujourd'hui), jamais caché.
- **Activer reste le geste de la page Boucles** : le niveau vaut pour tous les projets, et la fiche
  le dit. Aucune table, aucun outil MCP de plus ; `launch_project` répond les boucles proposées.
- **Les chiffres propres à l'app ne sont pas lus** : c'est écrit sur la fiche.

## D-137 — Le plan se construit dans la discussion, sans restriction (132)

**Tranché le 2026-12-12.** Remplace les règles de D-134 et D-135 qui faisaient de la console un
passage obligé ; garde tout le reste (la fiche `PRODUCT.md`, le plan `.pono/plan.yaml`, la lecture
par usage, les boucles de D-136).

- **La conversation est la source.** L'IA de la personne bâtit fiche et plan avec elle, avec le
  skill `product-plan` (analyse du métier sourcée, fiche au format Spec Kit, phases à règles
  écrites). Plus de liste fixe de questions.
- **Pono garde un brouillon vivant** : `launch_project` avec `draft` et `conversation`, puis
  `briefId` à chaque changement ; `briefId` seul le rend, depuis n'importe quel chat ou assistant.
- **Pono guide, ne refuse pas** : il répond `covered`, `missing` et `assumptions`, sans IA. Un usage
  sans tâche, une tâche hors fiche, un critère manquant sont dits, jamais bloquants.
- **La parole de la personne valide.** « Enregistre et lance », relayé par son IA, valide la fiche et
  le plan, crée le projet, `PRODUCT.md`, `.pono/plan.yaml` et les tâches de la phase 1. La console
  reste une vue où l'on peut aussi corriger et valider ; rien n'y est obligatoire.
- **Une phase à la fois** (vague glissante) : chaque phase dit ce qui change, ses fonctionnalités,
  ses critères de sortie et ses outils ; seule la phase en cours a ses tâches ouvertes (`current`).
  La suivante démarre sur la parole de la personne, une fois ses critères atteints.
- **Seule la règle de mise en production choisie par la personne reste une barrière.**
- **Aucun outil MCP de plus** (plafond de 64, D-124) : `launch_project` et `add_task` sont étendus.

## D-138 — Les besoins d'un projet viennent du catalogue des outils (133)

**Tranché le 2026-12-12.** Corrige D-134 et D-136, qui avaient réintroduit deux listes écrites à la
main contre la décision de généricité ; garde tout ce qu'elles montrent.

- **Un besoin est un usage du catalogue des outils** : un usage que Pono connaît, la sorte qu'apporte
  un outil déclaré (124), ou un usage propre à la personne (092). Aucune liste de besoins à part.
- **Les boucles d'un besoin se déduisent** : besoin → sorte d'outil → boucles dont la mesure vient
  de cette sorte. Une boucle ou un outil ajouté en fichier est proposé sans code.
- **« Toujours »** : les boucles des usages que tout projet Pono a dès son lancement (code,
  hébergement, erreurs). **« Non suivi »** est calculé, jamais écrit.
- **Les anciennes fiches restent lisibles** : « emails » se lit « mail ».

## D-139 — La feuille de route d'un projet (134)

**Tranché le 2026-12-12**, sur la maquette validée (`pono-strategie/maquette-feuille-de-route`).

- **Une source, quatre lectures** : le plan accordé dans le chat (132), sinon `.pono/plan.yaml` du
  dépôt, lu en Phases, Tableau, Calendrier et Jalons, plus le fichier en Texte. L'état d'une tâche
  vient de la tâche ; une tâche fermée est faite.
- **Rien ne démarre depuis la page** : la phase suivante démarre sur la parole de la personne dans
  le chat (D-137). La page dit quoi dire à son IA et mène à « Décider ».
- **Les critères de sortie sont listés, pas cochés** : Pono ne les vérifie pas seul.
- **Dates facultatives dans le plan** : `milestone` par phase, `not_before` et `due` par tâche.
- **Agenda par abonnement** : une adresse secrète par projet, dont seul le condensé est gardé ; une
  nouvelle coupe l'ancienne. Lue à la demande par l'agenda, jamais par une tâche planifiée.

## D-140 — Ce que le test réel du chat a corrigé (135)

**Tranché le 2026-12-12**, après un test avec un vrai assistant relié à Pono et une personne simulée.

- **Un test réel avant chaque mise en production importante** : un assistant installé sur la machine,
  relié par MCP, et une personne jouée par un agent qui ne connaît pas le code. Les tests
  automatiques ne suffisent pas : le faux dépôt répond tout de suite, le vrai non.
- **La parole de la personne démarre le plan, partout** : `add_task` avec `phase` démarre le dernier
  plan proposé. Jamais de renvoi vers la console pour valider (D-137).
- **Un seul plan par projet** : valider un plan écarte les autres propositions.
- **Pono s'adapte à l'assistant** : le nom du projet est pris comme la personne le dit ; la
  conversation gardée revient à la reprise ; ce que l'assistant oublie lui est dit, sans refus.

## D-141 — Ce que le test complet a corrigé (136)

**Tranché le 2026-12-12**, après un test complet suivi critère par critère.

- **Un test commence par ses critères** : écrits et gardés avant de lancer, chacun réussi ou échoué,
  du cadrage à la reprise ; le rapport les suit un par un.
- **Pono remplit les valeurs techniques** : la base du projet et les clés au hasard ne sont jamais
  demandées à la personne. Ce que Pono a rempli se voit dans Réglages, et une valeur tapée reprend la
  main. Les valeurs de production vont à l'hébergeur à la création du site, sans être montrées.
- **Le plan tenu par Pono fait foi** tant que sa PR n'est pas fusionnée : la feuille de route et la
  reprise le montrent, et le disent.
- **Le travail du chat fait avancer le plan** : un envoi nomme les tâches qu'il avance.
- **Un aperçu endormi se réveille** au lieu de rendre une erreur.

## D-142 — Ce que le test complet relancé a corrigé (137)

**Tranché le 2026-12-13**, après le test relancé sur les mêmes critères, jusqu'à la production.

- **Les valeurs de développement suivent le sandbox** : écrites à chaque démarrage dans un fichier privé
  hors du dépôt, jamais seulement à la création.
- **Les migrations passent par le build de l'hébergeur**, avec la base de chaque contexte : jamais à la
  main, jamais depuis le sandbox vers la production.
- **Un projet lancé par Pono envoie ses événements dès le premier jour** (CI, déploiements), quand Pono
  a une adresse publique.
- **Les fournisseurs réels ont leurs limites** : une réponse « occupé » se réessaie ; un refus de
  l'hébergeur est dit à l'assistant, jamais perdu dans un journal.

## D-143 — Ce que l'audit du 13 décembre a corrigé dans le système (138)

**Tranché le 2026-12-13**, par l'auteur, après l'audit de toutes les pages et des données réelles.

- **Une mise en ligne termine les tâches qu'elle nomme** : `propose_release` reçoit les numéros des
  tâches du plan ; quand la version arrive en production, elles sont acceptées et leur ticket fermé.
  La validation de la mise en ligne vaut acceptation de ce travail.
- **Une tâche n'est jamais ouverte deux fois** : une tâche ouverte au même titre (casse, accents et
  ponctuation à part) est celle qu'on demande ; Pono la rend telle quelle.
- **Le plan validé entre sans aperçu** : une proposition qui ne touche que `.pono/` ne change rien au
  site ; elle n'attend pas d'aperçu et passe dès que ses contrôles sont verts, quel que soit le mode.
- **Une CI cassée sur `dev` est une tâche** : la boucle « CI cassée » lit `dev` comme la branche
  principale, agit par défaut dans un créneau, et un refus pour CI rouge lève son signal même sans
  crochet.
- **La parole de la personne dans son chat met en ligne**, par défaut. Elle peut le couper dans
  Permissions. Remplace le « coupé par défaut » de D-093.
- **L'assistant parle avec les mots de la personne** : ni fournisseur, ni branche, ni numéro de PR ; la
  proposition sur le dépôt porte le résumé de la personne comme titre.

## D-144 — Une page par question, chaque chose une fois (139)

**Tranché le 2026-12-13**, par l'auteur, après l'audit des pages (N1 à N12).

- **« Plan » n'a plus qu'un sens** : le plan est `.pono/plan.yaml`, lu dans la Feuille de route. Le
  canevas d'accueil d'un projet s'appelle « Vue d'ensemble ».
- **Les tâches vivent dans la Feuille de route** : une vue « Tâches » à côté de Phases, Par usage,
  Tableau, Calendrier, Jalons et Texte. L'ancien onglet `#tasks` y mène.
- **Les boucles ont une seule page** : `/loops`. La page Règles y renvoie par une carte.
- **Outils : chaque outil une fois**. D'abord les services par type, puis « Autres outils » sans eux,
  puis les serveurs MCP de la personne ; l'ajout d'un serveur est replié.
- **Le journal plie les gestes répétés** (« × 5 ») et dit pourquoi une mise en ligne est refusée. Le
  Bureau fait de même.
- **Les skills d'un projet sont repliés**, avec leur nombre.
- **Travailler sans toi tient en un endroit** : la routine de nuit est sur la page Créneaux. Tes IA
  y renvoie.
- **À décider range sous « Plus ancien »** ce que la personne a ouvert il y a plus de 7 jours et qui
  attend encore.
- **Un réveil n'échoue pas sur « état changé »** : pendant qu'un sandbox change d'état, ce refus veut
  dire « en route » ; la page de réveil attend (trouvé par le test réel T6).

## D-145 — Ce que les tests réels du 13 décembre ont corrigé (140)

**Tranché le 2026-12-13**, par l'auteur (« corrige ce que tu dois corriger »), après les tests réels
T1 à T6 sur les vrais services.

- **« Fait sans toi » lit l'état vérifié**, pas la déclaration de l'agent : une tâche que les
  contrôles ont renvoyée compte comme « essayée ».
- **Une tâche prise par un chat et oubliée revient dans la file** après 6 heures sans travail de
  Pono dessus. Ce n'est pas un essai ; le journal le dit. Sans cela, une tâche oubliée bloquait
  toutes celles qui en dépendent.
- **Claude Code et Codex s'installent au premier usage** dans un sandbox qui ne les a pas, comme
  Gemini et Copilot.
- **Un compte d'agent qui refuse le travail** (401, 403) rend la tâche à la personne dès la
  première fois, avec le message du compte et le geste à faire. Réessayer ne servirait à rien.
- **Le cycle horaire ferme un travail qui finit dans les 10 minutes suivantes**, au lieu de lui
  laisser son sandbox une heure de plus.
- **Le plan que Pono met en production est fusionné dans dev** (une vraie fusion, fichiers
  compris). Avant, toute mise en ligne suivante depuis dev était refusée.
- **Les signaux « CI cassée » et « déploiement en échec » parlent la langue de la personne** et
  nomment leur projet ; la tâche qu'une boucle ouvre prend le titre en français d'abord (D-061).
- **Les e-mails disent quoi regarder** : chaque alerte nomme le service et son remplissage, ou le
  projet et ce qu'il demande ; le compte rendu reprend les mots du signal.
- **La feuille de route tient sur un téléphone**, et `#tasks` ouvre la vue Tâches.

## D-146 — Ce que les tests en production du 13 décembre ont corrigé (141)

**Tranché le 2026-12-13**, par l'auteur (« ok, finalise »), après les premiers tests réels sur
`pono.kete.digital`.

- **La parole de la personne accepte une tâche depuis tout état ouvert**, sauf pendant que l'agent
  y travaille. Avant, « je les accepte » était refusé pour une tâche déjà en ligne mais revenue
  « prête » après un essai compté comme échoué (règle validée : dans le chat, la parole suffit).
- **Une mise en ligne qui ne nomme aucune tâche du plan** répond à l'assistant la liste des tâches
  encore ouvertes et lui demande de les nommer avant le « oui ». Sinon elles restaient ouvertes et
  l'agent de Pono refaisait un travail déjà en ligne.
- **« Rien à changer, c'était déjà fait »** n'est plus un échec : quand l'agent l'écrit dans son
  rapport, la tâche passe en vérification puis à la décision de la personne, avec ses mots. Un agent
  qui n'écrit rien reste un essai échoué.

## D-147 — Les critères que l'agent a vérifiés comptent (142)

**Tranché le 2026-12-14**, sur ce que le test réel en production a montré : l'agent a fait seul la
tâche « Retouche de veste », Pono l'a poussée et l'a construite, puis l'a refusée pour « 4 critères
sur 4 non remplis ». Les critères sont des cases sur le ticket ; aucun agent ne peut les cocher.

- **L'agent nomme dans son rapport les critères qu'il a vérifiés lui-même**, mot pour mot (`met`,
  dans `.pono/report.json` pour l'agent lancé par Pono, dans `report_attempt` pour un chat).
- **La vérification compte un critère rempli** quand il est coché sur le ticket **ou** nommé par
  l'agent (sans tenir compte de la casse, des accents ni de la ponctuation).
- La personne décide toujours à la fin, avec ce que l'agent a fait et ce qu'il a vérifié.
- **Une CI cassée sur une branche de travail est un seul signal** : le crochet du dépôt et
  l'évaluation de la mise en ligne lèvent le même (vu en production : deux signaux pour une panne).

## D-148 — Une tâche de boucle dont la cause a disparu se ferme seule (143)

**Tranché le 2026-12-14**, sur le test réel en production : une vraie CI cassée sur dev a ouvert
deux tâches (#8, #9) ; la CI réparée a fermé les signaux, mais les tâches sont restées ouvertes.

- **Au cycle suivant, Pono ferme la tâche d'une boucle** dont le signal s'est fermé **avant que
  quiconque y travaille** (tâche prête, plus tard ou rendue, sans aucun essai). La raison est écrite
  sur le ticket ; le journal dit « Tâche réglée toute seule ».
- Une tâche qu'un agent ou la personne a déjà prise reste la sienne.

## D-149 — La qualité vérifiée comme la sécurité (144)

**Tranché le 2026-12-14**, par l'auteur, après le site d'essai « Atelier Fil d'Or » : propre mais
moyen (une colonne étroite, aucune image). L'historique a montré que l'assistant avait reçu
l'instruction de lire les skills de design et l'avait sautée : il suit ce qu'un contrôle vérifie.

- **Les règles essentielles sont dans les réponses de Pono**, au lancement et à chaque revue de
  page : une vraie image du sujet au premier écran (photos de la personne, sinon une banque libre de
  droits créditée), toute la largeur utilisée, un univers tiré du métier, ce qui rassure visible.
- **La revue de page mesure** ce qu'un visiteur voit d'abord, sur ordinateur : la part du premier
  écran couverte par une image, la part de la largeur utilisée. En dessous de 12 % et de 60 %, elle
  le signale (`quality.no_image`, `quality.narrow`).
- **Pono note les skills de design lues** (un jour) et rappelle à chaque revue celles qui manquent.
- **Avant le « oui »**, la proposition de mise en ligne dit ce que la dernière revue trouve encore,
  ou qu'aucune revue n'a eu lieu. Ce sont des avertissements : l'assistant corrige ou le dit à la
  personne ; rien n'est bloqué (un site éditorial très soigné peut être signalé à tort).

## D-150 — La qualité se mesure sur l'accueil ; la construction passe par IPv4 (145)

**Tranché le 2026-12-14**, sur le site refait avec 144 et sur deux déploiements.

- **Les points de qualité (`quality.*`) ne se mesurent que sur la page d'accueil** : c'est ce qu'un
  visiteur voit d'abord. Une page de mentions légales était signalée « sans image » à tort.
- **La construction de l'image de Pono passe par IPv4 d'abord**, avec plus de nouvelles tentatives
  vers le registre npm : deux déploiements de production ont échoué sur un délai IPv6 du serveur.
