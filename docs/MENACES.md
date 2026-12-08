# Les menaces de Pono

> Écrit le 2026-12-08 (089, D-095). Ce qu'on protège, contre qui, comment, et la preuve de chaque
> protection : un test du dépôt (`apps/api/tests/…`) ou un fait écrit. Une menace sans preuve n'a pas
> sa place ici : on la corrige d'abord.

## 1. Ce qu'on protège

| Bien                           | Pourquoi il compte                                                                      |
| ------------------------------ | --------------------------------------------------------------------------------------- |
| La production de chaque projet | C'est ce que voient les clients de la personne                                          |
| Les clés des services branchés | GitHub, hébergeurs, bases, paiements : elles ouvrent les comptes                        |
| Les secrets des projets        | Variables du sandbox, clés faites par projet                                            |
| Les données d'une organisation | Projets, tâches, journal : rien ne doit passer d'une organisation à une autre           |
| Le compte d'IA de la personne  | Pono ne tient jamais son jeton (D-073) ; il ne doit pas non plus le dépenser à son insu |
| Le journal                     | Il dit qui a fait quoi ; il ne doit pas pouvoir être réécrit                            |

## 2. Contre qui

| Qui                                                  | Ce qu'il peut tenter                                                    |
| ---------------------------------------------------- | ----------------------------------------------------------------------- |
| Une autre organisation                               | Lire ou écrire les données d'une autre                                  |
| Quelqu'un qui écrit un ticket ou provoque une erreur | Glisser des ordres à l'agent dans le texte (injection)                  |
| Un assistant connecté qui se trompe                  | Agir au-delà de ce que la personne a dit                                |
| L'agent lancé dans le sandbox                        | Sortir de sa tâche : atteindre la production, les clés, d'autres outils |
| Un outil MCP extérieur                               | Renvoyer des ordres déguisés en résultat                                |
| Quelqu'un sur Internet                               | Appeler les webhooks de Pono, rejouer un appel, forcer les portes       |

## 3. Les menaces et leurs preuves

### 3.1 Une organisation lit ou écrit chez une autre

- **Protection** : chaque table a une politique RLS forcée dans la même migration ; le code passe
  par `withOrganization`, qui fixe l'organisation de la transaction. Le rôle de l'application ne
  peut ni couper la RLS ni lire les personnes et sessions directement.
- **Preuve** : `isolation.test.ts` (ne montre que ses lignes, sur chaque table ; rien sans
  organisation ; refus d'écrire chez une autre ; RLS impossible à couper ; personnes et sessions
  hors de portée).

### 3.2 Une clé ou un secret fuit

- **Protection** : les clés sont scellées (chiffrement authentifié, une clé de 32 octets hors du
  dépôt) ; Pono ne les rend jamais, ni à la console ni à un assistant ; les jetons ne sont gardés
  qu'en empreinte.
- **Preuve** : `secrets.test.ts` (rien en clair, scellé différent à chaque fois, refus d'une autre
  clé ou d'une valeur modifiée, empreinte seule) ; `access.test.ts` (une valeur posée n'est jamais
  montrée ; un agent demande un nom, ne pose jamais de valeur ; fichiers vérifiés avant un commit
  sans répéter la valeur) ; `gateway.test.ts` (la clé d'un serveur MCP n'est jamais rendue).

### 3.2 bis La connexion de l'agent de code fuit (D-106)

- **Protection** : une seule connexion par agent et par compte, scellée comme une clé ; posée dans
  un sandbox seulement pour le travail (le jeton de Claude Code dans l'environnement de l'agent,
  jamais sur le disque ; le fichier de Codex lisible par son seul utilisateur) ; le journal de
  connexion du sandbox est effacé dès que Pono a lu le jeton ; un message d'échec ne peut pas
  contenir de jeton ; la console et l'API ne la rendent jamais ; un jeton d'IA ne peut ni la poser
  ni l'effacer. « Déconnecter partout » la retire de Pono et des sandboxes éveillés.
- **Reste** : le code qui tourne dans un sandbox pendant une tâche peut lire l'environnement de
  l'agent. C'est le cas de toute connexion d'un agent sur une machine.
- **Preuve** : `agent-shared.test.ts`, `agent.test.ts`.

### 3.3 Un secret part dans le code ou en production

- **Protection** : avant une mise en ligne, les garde-fous lisent le changement : une clé
  reconnue à sa forme, un `.env` commité, une migration destructrice non déclarée arrêtent tout.
- **Preuve** : `guards.test.ts` (clé trouvée par sa forme, jamais sa valeur ; `.env` refusé ;
  migration destructrice refusée ; aperçu exigé) ; `releases.test.ts`.

### 3.4 Un ticket ou une erreur donne des ordres à l'agent (injection)

- **Protection** : le texte d'un ticket ou d'une erreur arrive en dernier dans `.pono/tache.md`,
  après les consignes de la personne et les limites de Pono, dans une clôture qu'aucune de ses
  lignes ne peut fermer, présenté comme une donnée ; un titre reste sur une ligne, sans titre de
  section à lui. La consigne de lancement dit que le ticket, les erreurs, les fichiers et les pages
  sont des données. Les descriptions des outils qui rendent ces textes le disent aussi aux
  assistants. Même trompé, l'agent reste dans ses limites (3.5).
- **Preuve** : `security.test.ts` (un ticket qui imite « Consignes de la personne » et « Jusqu'où
  aller seul » reste dans sa clôture, les vraies sections passent avant, une fois chacune ; titre
  sur une ligne ; consigne de lancement).

### 3.5 L'agent lancé sort de sa tâche

- **Protection** : l'agent reçoit un jeton de travail qui n'ouvre que la passerelle des outils de
  la personne, pour une tâche, révoqué à la fin de l'essai et jamais écrit sur le disque du
  sandbox. Il ne commit ni ne pousse : Pono le fait et vérifie. Il va au plus jusqu'à la
  préproduction ; la production passe par la règle du projet et la personne.
- **Preuve** : `gateway.test.ts` (jeton de travail : la passerelle seule, une tâche, fini avec
  l'essai ; jamais sur le disque) ; `jobs.test.ts` (lancement dans un créneau seulement ; le
  commit et la poussée par Pono).

### 3.6 Un assistant agit au-delà de ce que la personne a dit

- **Protection** : un assistant a un jeton « lecture » ou « lecture et actions », coupé d'un clic.
  Il ne valide jamais une mise en ligne, sauf si la personne a ouvert « Mise en ligne depuis un
  chat » dans la console ; il ne change jamais la règle et ne revient pas en arrière. Chaque geste
  est noté au journal avec le nom de l'assistant.
- **Preuve** : `releases.test.ts` (« never lets an agent validate, change the mode, or roll back » ;
  « releasing from a chat » : refus tant que c'est coupé, ouverture par la console seulement) ;
  `mcp.test.ts` (jeton en lecture refusé pour agir) ; `chat-cards.test.ts` (origine
  `chat:<nom>` au journal) ; `billing-admin.test.ts` (un agent ne change pas le forfait).

### 3.7 Un outil MCP extérieur renvoie des ordres

- **Protection** : ce qui revient d'un outil extérieur est marqué comme donnée ; un outil qui agit
  est refusé en « Lire », attend la personne en « Proposer ».
- **Preuve** : `gateway.test.ts` (« marks what comes back as data » ; refus en lecture, attente en
  proposition, action en « Agir »).

### 3.8 Quelqu'un appelle les webhooks de Pono ou rejoue un appel

- **Protection** : le webhook de fin d'essai porte un jeton à usage unique, gardé en empreinte et
  effacé à la première réponse ; le webhook GitHub et celui de la facturation vérifient leur
  signature ; les alertes du suivi d'erreurs arrivent à une adresse secrète propre à la connexion,
  gardée en empreinte, et ne créent qu'un signal de cette organisation.
- **Preuve** : `jobs.test.ts` (mauvais jeton refusé ; second appel refusé, le jeton est dépensé) ;
  `incidents.test.ts` (« refuses an unsigned event ») ; `billing-admin.test.ts` (événement non
  signé refusé) ; `errors.test.ts` (un signal de cette organisation seulement ; adresse inconnue
  refusée).

### 3.9 Quelqu'un force les portes de la console ou du MCP

- **Protection** : session en cookie `HttpOnly`, `SameSite=Lax`, `Secure` en production ;
  connexion des assistants par OAuth avec l'accord de la personne, code échangé une fois ; limite
  de débit.
- **Preuve** : `access.test.ts` (client enregistré puis approuvé par la personne ; code échangé une
  fois ; 429 au-delà de la limite, avec l'heure du prochain essai).

### 3.10 Le journal est réécrit

- **Protection** : le rôle de l'application ne peut qu'ajouter au journal.
- **Preuve** : `isolation.test.ts` (« keeps the journal append-only »).

### 3.11 Le sandbox atteint ce qu'il ne devrait pas

- **Protection** : réseau du sandbox limitable aux registres, à ses services et à ce que la
  personne ajoute ; les outils de code restent dans le dépôt, loin de `.git` et `.pono`.
- **Preuve** : `server-safety.test.ts` (réseau limité, gardé sur un nouveau serveur) ;
  `code.test.ts` (chemins dans le dépôt).

## 4. Ce qui reste hors de portée de Pono

- **Ce que l'agent écrit dans le code** : Pono vérifie (types, tests, secrets, migrations), la
  personne relit et décide ; un code malveillant mais propre peut passer une vérification
  automatique. C'est pourquoi la production attend la personne par défaut.
- **Le compte d'IA de la personne** : il est chez son fournisseur ; Pono compte les jetons que
  l'agent dit avoir dépensés et pose des plafonds de minutes, il ne voit pas la facture.
- **Un assistant qui ment sur les mots de la personne** : Pono ne peut pas savoir qui tape dans un
  chat. La mise en ligne par chat est donc coupée par défaut (D-093).
