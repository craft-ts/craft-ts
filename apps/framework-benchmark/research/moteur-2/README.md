# Second moteur : façade du banc et sonde S3

**Statut : recherche.** Rien ici n'est publié ni utilisé par craft-ts. Plan : `docs/plans/2026-12-25-moteur-2.md` et `docs/plans/2026-12-25-moteur-2-lot-1.md` (tâche L1-2).

| Fichier                             | Rôle                                                                |
| ----------------------------------- | ------------------------------------------------------------------- |
| `prepare.mjs`                       | écrit une racine de façade : vraies sources, second moteur installé |
| `mesures/s3.json`                   | résultat brut de `page-lab.mjs` pour la série S3                    |
| `../runtime-direct/rt-coeur.ts.txt` | la sonde ; la variante `descriptions` est S3                        |
| `../runtime-direct/prepare.mjs`     | écrit les racines S1, S2 et S3                                      |

## La façade

**La bascule ne vit plus sur cette branche.** `installDirectEngine()` est sur `claude/moteur-2-bascule-179822897828257` ; la façade ne se prépare que là, ou sur une branche qui la contient. La sonde S3 et ses mesures n'en dépendent pas.

```sh
node apps/framework-benchmark/research/moteur-2/prepare.mjs tmp/perf-lab/moteur-2
# puis PAGE_VARIANTS="moteur2=craft-page@tmp/perf-lab/moteur-2"
```

La racine doit rester sous le dépôt (`tmp/…`). Son `libs/component/src/index.ts` réexporte la vraie entrée, appelle `installDirectEngine()` et pose `globalThis.__craftMoteur2 = { countDirectMounts }`. L'appel est explicite parce que le paquet déclare `sideEffects: false` (`libs/component/package.json`) : un simple `import './install'` ne suffirait pas. `countDirectMounts` est exposée sans être appelée, pour qu'aucun observateur ne pèse sur les mesures.

Contrôles faits : `__craftMoteur2` est présent dans la construction `moteur2-plain` et absent de `craft-plain`. Sur un `remount` de la page (échelle 1), les nœuds passent par `directMountNode`, et tous sont encore délégués (`direct` vide) :

| element | component | reactive-text | for | text | if  | match |
| ------- | --------- | ------------- | --- | ---- | --- | ----- |
| 2579    | 1734      | 1321          | 112 | 58   | 57  | 15    |

## S3

```sh
node apps/framework-benchmark/research/runtime-direct/prepare.mjs tmp/perf-lab/s1 coeur
node apps/framework-benchmark/research/runtime-direct/prepare.mjs tmp/perf-lab/s3 coeur descriptions
```

- **Vrai** : le cœur, les balises, `craftComponent`, `pipe` et `withProviders`, `forNode`, `ifNode`, `matchNode`, `normalizeChildren`, `@craft-ts/style`.
- **Reste de la sonde** : le démarrage (`bootstrapCraft`, `provideCraftRootComponent`), le montage, les structures et les liaisons. Le pilote est le pilote actuel, comme S1.
- Le montage lit les nœuds par `kind` après `normalizeChildren`, et le corps d'un composant par `component[CRAFT_COMPONENT].template`.
- S3 lève sur un composant composé ou avec service, sur un `forNode` avec `empty` ou `schedule`, et sur toute autre sorte de nœud. La page n'en emploie aucun.

S1 est inchangé : les JavaScript et CSS construits (`dist/s1`) sont identiques octet pour octet à ceux de la série du lot 0.

Équivalence (`PAGE_CHECK=only`) : `craft`, `moteur2`, `s1`, `s3` et `solid` sont identiques sur 47 états aux échelles 1 et 2. Le marqueur `ifNode(...) requires` est dans `s3-plain` et absent de `s1-plain`.

## Mesure

25 décembre 2026, 19:35 à 19:39 UTC. 4 cœurs, charge 0,80 1,15 1,09 avant et 1,02 1,06 1,06 après, rien d'autre ne tournait. Échelle 1, 11 passes, CPU x1. Une seule série.

```sh
NODE_ENV=production PAGE_SCALES=1 PAGE_RUNS=11 PAGE_COUNT=false PAGE_OUTPUT=tmp/perf-lab/s3-mesure \
PAGE_VARIANTS="craft=craft-page,craft-aa=craft-page,s1=craft-page@tmp/perf-lab/s1,s3=craft-page@tmp/perf-lab/s3,solid=solid-page" \
node apps/framework-benchmark/page-lab.mjs
```

| Variante | Montage (ms) | Remontage (ms) | Montage / Solid | Remontage / Solid | Tas au montage (Mio) | Tas final (Mio) |
| -------- | ------------ | -------------- | --------------- | ----------------- | -------------------- | --------------- |
| craft    | 87,9         | 40,75          | 5,02            | 4,85              | 11,02                | 12,35           |
| craft-aa | 89,8         | 40,45          | 5,13            | 4,82              | 11,02                | 12,35           |
| s1       | 31,7         | 13,35          | 1,81            | 1,59              | 3,65                 | 4,45            |
| s3       | 33,1         | 13,65          | 1,89            | 1,63              | 3,71                 | 4,58            |
| solid    | 17,5         | 8,4            | 1               | 1                 | 2,99                 | 3,47            |

Témoin : `craft-aa / craft − 1` vaut +2,2 % au montage et −0,7 % au remontage. La série est lisible.

**S3 moins S1**, le coût des vraies descriptions : +1,4 ms au montage (+4,4 %, soit +0,08 fois Solid), +0,3 ms au remontage (+2,2 %, +0,04), +0,06 Mio de tas au montage. Au montage, cet écart est plus petit que celui du témoin (1,9 ms).

**Écart avec le lot 0.** S1 donnait 1,61 et 1,61 ; il donne ici 1,81 et 1,59, avec un bundle identique. Au montage, S1 est passé de 30,0 à 31,7 ms et Solid de 18,6 à 17,5 ms. D'une session à l'autre, le rapport au montage bouge donc d'environ 0,2, plus que la distance de S3 au seuil.

## Décision

Règle L1-2, recopiée du plan du lot 1 :

> **L1-2, sonde S3** (sonde S1 sur les vraies descriptions), le pire du montage et du remontage face à Solid :
>
> - 1,8 ou moins : L1-3 ;
> - entre 1,8 et 2,5 : pause ; le coordinateur choisit entre alléger d'abord les descriptions et arrêter ;
> - plus de 2,5 : arrêt.

Le pire des deux est le montage : 33,1 / 17,5 = **1,89**. C'est entre 1,8 et 2,5 : **pause**, le coordinateur choisit.

Cette décision est **provisoire** jusqu'à la série indépendante de l'orchestrateur (7 passes) ; la moins favorable des deux l'emporte. Comme cette première série dépasse déjà 1,8, la seconde ne peut pas ramener la décision à « L1-3 ».

À noter pour le choix : dans cette série, S1 dépasse lui aussi 1,8 au montage (1,81). Alléger les descriptions ne viserait que les 0,08 qui séparent S3 de S1.

## Ce que S3 ne prouve pas

Ni identité par instance, ni registre d'effets, ni adresses ni cibles nommées (`data-craft-name` n'est pas écrit), ni cellules d'entrée, ni injecteur par instance (seul un composant qui fournit des services en a un), ni propriétés d'hôte, contenu projeté ou directives. Un résultat sous un seuil ne dirait rien de leur coût.
