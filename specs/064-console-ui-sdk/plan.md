# 064 — Plan

## Choix techniques

- **Jetons** dans `packages/design/style.css` : on garde les noms existants (`--canvas`, `--paper`,
  `--ink`, `--hairline`, états…) pour que `console.css` et `home.css` suivent sans réécriture, et on
  change leurs valeurs (gris chauds de la maquette). Nouveaux jetons : `--accent`, `--accent-hover`,
  `--on-accent`, `--accent-soft`, `--surface-3`, `--gutter`, `--r`, `--r-lg`, `--shadow-pop`.
- **« En cours »** prend une teinte sarcelle, distincte de l'accent indigo.
- **Polices** : Geist et Geist Mono en woff2 dans `packages/design/fonts`, servies par Pono.
- **UI SDK** : `@ui-sdk/core` et `@ui-sdk/react` `0.1.0-beta.24` figés dans `apps/web`.
- **Enveloppes** dans `apps/web/src/ui/` (un fichier par composant, noms anglais) ; leur CSS par
  `data-slot` dans `packages/design/console.css`. Un changement d'API de l'UI SDK se corrige dans
  `src/ui` seulement. (Précision de D-075 : React vit dans l'application ; le paquet de design reste
  du CSS, comme D-009.)
- **Page Design system** : `/admin/design`, réservée à l'exploitant comme `/admin`.
- **Thème** : clair, sombre, système ; retenu dans `localStorage` (`pono-theme`), lu avant le
  premier affichage (existe, D-022).

## Fichiers

| Fichier                                | Rôle                      |
| -------------------------------------- | ------------------------- |
| `packages/design/style.css`            | jetons, polices           |
| `packages/design/console.css`          | styles des parties UI SDK |
| `apps/web/src/ui/*.tsx`                | enveloppes                |
| `apps/web/src/routes/admin.design.tsx` | page Design system        |
| `apps/web/messages/{fr,en}.json`       | textes                    |

## Vérification

Typage, lint, tests existants ; parcours Playwright au clavier (menu, onglets, palette) et captures
clair et sombre ; contraste mesuré dans le navigateur.
