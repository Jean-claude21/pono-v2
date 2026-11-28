# 036 — Voir le chemin, remettre le projet

Décision : D-050. Origine : les schémas validés par l'auteur le 2026-11-28 (`design/chemin-remise.html`).

## Récits

1. **Voir où on en est.** J'ouvre mon projet et je vois son chemin : mon IA, le sandbox, mon code, la
   règle, mon hébergeur, ma base, chacun avec son état, et ce qui m'attend.
2. **Le voir depuis mon chat.** Je demande où en est mon projet et mon IA me montre le même schéma.
3. **Comprendre une mise en ligne.** Je lis ce qu'elle change en mots simples avant de la valider.
4. **Remettre le projet à mon client.** Je transfère le dépôt, j'exporte la fiche et le code, je
   retire le projet de Pono ; le site reste en ligne.
5. **Copier ma clé d'agent** juste sous le bouton qui la crée.

## Preuves

- Tests : `handover`.
- Réelle : sur `site-cabinet`, après le déploiement, ouvrir la fiche, exporter le zip, `show_project`
  depuis Claude.ai et depuis ChatGPT.
