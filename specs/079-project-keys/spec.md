# 079 — Les clés par projet

**Phase E · Les outils.** Décision : D-085. Branche : `079-project-keys`.

## But

Une fuite ne touche qu'un projet. Pour chaque service dont l'API le permet, Pono crée une clé par
projet aux droits minimaux, la range dans la variable du projet, et la révoque.

## Liste vérifiée (sondes en lecture, puis création réelle)

| Service    | Ce que la clé de la personne permet             | Clé de projet                       | Verdict                          |
| ---------- | ----------------------------------------------- | ----------------------------------- | -------------------------------- |
| Resend     | clé « Full access », domaine vérifié            | « envoi seul », un domaine          | retenu                           |
| Neon       | clé personnelle, membre admin de l'organisation | clé d'organisation, un projet Neon  | retenu                           |
| Cloudflare | jeton de compte                                 | jeton « Pages Write » sur le compte | retenu, sans descendre au projet |
| GitHub App | Pono n'a pas d'App GitHub                       | —                                   | écarté                           |

## Parcours

1. Dans l'onglet Réglages d'un projet, la carte « Clés par projet » liste chaque service : ce que
   la clé pourra faire, son état, une action.
2. Service non connecté : « Connecter » ouvre Connexions sur ce service.
3. « Créer la clé » : Pono la crée chez le service, la scelle dans la variable du projet,
   l'inscrit au journal. La valeur n'est jamais montrée.
4. « Refaire » : une nouvelle clé, l'ancienne révoquée chez le service.
5. « Révoquer » (avec confirmation) : révoquée chez le service, variable vidée.
6. Couper le service dans Connexions révoque d'abord toutes ses clés de projet.

## Exigences

- FR-1 Une seule clé active par projet et par service.
- FR-2 Aucune réponse, journal ou message ne porte la valeur d'une clé.
- FR-3 Créer et révoquer : console seulement.
- FR-4 Un refus du service (clé sans ce droit) est dit en clair, rien n'est rangé.
- FR-5 Si la révocation chez le service échoue, la clé est fermée chez Pono et la console le dit.
- FR-6 Isolation par organisation (RLS sur `project_keys`).

## Preuve

- `apps/api/tests/keys.test.ts` : créer, refaire, révoquer, refus, coupure du service, canal et
  isolation.
- `proof/real-services.txt` : les adaptateurs de Pono contre Resend, Neon et Cloudflare réels.
