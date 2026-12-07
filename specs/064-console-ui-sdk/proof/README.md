# Proof — 064 Console on UI SDK

Run on 2026-12-07 against the local console (`/admin/design`, demo account), Chromium 1360×900 and 390×844.

| Check                                                                      | Result                                  |
| -------------------------------------------------------------------------- | --------------------------------------- |
| `pnpm check` (typecheck, lint, format, no hard-coded text)                 | green                                   |
| `pnpm test`                                                                | 45 files, 370 passed, 3 skipped         |
| Page errors and console errors, both themes, desk and phone                | none                                    |
| Palette opens with focus in the search field                               | `command-input` focused                 |
| Typing filters the commands                                                | « Fir » leaves 1 item                   |
| First Escape clears the query, second closes, focus returns to the trigger | yes, focus back on « Palette »          |
| Segmented control: role and arrow keys                                     | `radio`; ArrowRight selects « Tableau » |
| Tabs: arrow keys then Enter                                                | « Planning » selected                   |
| Switch: Space toggles                                                      | `aria-checked` true → false             |

Screenshots: `light-desk.png`, `dark-desk.png`, `light-phone.png`, `dark-palette.png`, `light-toast.png`, `dark-drawer.png`.
