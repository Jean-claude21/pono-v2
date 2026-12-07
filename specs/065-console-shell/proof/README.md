# Proof — 065 The shell

Run on 2026-12-07 against the local console (demo account, three projects), Chromium 1360×900 and 390×844, light and dark.

| Check                                                                       | Result                                                           |
| --------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| `pnpm check`                                                                | green                                                            |
| `pnpm test` (with the new `journal.test.ts`: own lines only, capped at 100) | 46 files, 372 passed, 3 skipped                                  |
| `G` then `D` → `/decide`; `G` then `J` → `/journal`                         | yes                                                              |
| `?` opens the shortcuts help, `Esc` closes it                               | yes                                                              |
| `C` opens quick add with the focus in the title                             | yes                                                              |
| `Ctrl K`, type « Bureau », Enter → `/`                                      | yes                                                              |
| `?tache=<project>-1` opens the drawer from the address                      | yes (the demo has no code host: the drawer shows the real error) |
| Rail lists the projects with hue and state                                  | 3 projects                                                       |
| Phone: bottom bar with the four entries                                     | visible in both themes                                           |
| Page errors                                                                 | none; only the expected 409 from the demo's missing code host    |
