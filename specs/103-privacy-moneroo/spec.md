# 103 — Page de confidentialité ; Moneroo quitte le paiement de Pono

**Branche** : `103-privacy-moneroo` · **Décision** : D-108

## Ce que livre 103

- **`/confidentialite`**, publique : qui édite (Kete), ce que Pono garde, ce qu'il ne voit pas, à qui
  c'est confié (Neon, le fournisseur de sandbox sans le nommer, GitHub, Resend, Chariow, Umami,
  GlitchTip hébergé par Kete), comment c'est protégé, les cookies réels (session, deux de connexion
  de dix minutes, langue), les droits et le contact `contact@kete.digital`. Chaque phrase est lue
  dans le code ou dans la configuration de production du 2026-12-10.
- **Pied de la page publique** : liens « Confidentialité » et « Contact ».
- **Moneroo retiré du paiement de Pono** : l'auteur vend ses forfaits par licence Chariow (D-041,
  D-043). Adaptateur, variables, signature et test retirés ; les tests des périodes payées (D-023,
  D-044) restent, dans `paid-periods.test.ts`. La skill `moneroo-payments`, pour les projets des
  clients, reste.
- **GlitchTip** : vérifié, déjà branché en production (API et console) sur `glitchtip.kete.digital`.

## Preuves

- `proof/privacy-desk.png`, `proof/privacy-tel.png`, `proof/privacy-footer.png`.
- `paid-periods`, `billing`, `offers` : 17 tests verts.
