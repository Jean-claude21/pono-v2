# 065 — Plan

- **API** : `journalRoutes` dans `features/journal` → `GET /v1/journal?limit=` (≤ 100), via
  `withOrganization` et `readJournal` ; noms de projets joints. Test dans `apps/api/tests`.
- **Web**
  - `features/shell/Shell.tsx` réécrit : sections `desk | decide | planning | journal | project |
tools | settings | new | admin`. L'ancien `home` devient `desk`, `connections` devient `tools`,
    `account` devient `settings`.
  - `features/shell/Palette.tsx` réécrit sur `Command` dans un `Dialog` (UI SDK) : actions, aller à,
    projets.
  - `features/shell/QuickAdd.tsx` : dialogue projet + titre → `POST /v1/projects/:id/tasks`.
  - `features/shell/TaskDrawer.tsx` : lit `?tache=<projectId>-<n>`, `GET /v1/projects/:id/tasks`,
    montre titre, état, essais, dernière note, lien GitHub ; « Plein écran » ; `Échap`.
  - `features/shell/shortcuts.ts` : `C`, `G x`, `?`, ignorés dans les champs.
  - `features/shell/toast.tsx` : un `createToaster()` partagé par contexte.
  - `ui/hue.ts` : teinte stable par projet (hachage de l'id → 8 teintes accessibles).
  - Routes `decide.tsx`, `planning.tsx`, `journal.tsx`.
  - Thème : menu clair, sombre, système ; `pono-theme` = `light | dark | system`.
  - Téléphone (< 760 px) : barre du bas, la barre latérale passe dans le menu.
- **CSS** : `console.css`, section « Shell 065 », sur les jetons de 064.
