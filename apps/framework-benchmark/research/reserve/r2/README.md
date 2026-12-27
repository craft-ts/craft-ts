# R2 : la reprise de la suspension, arrêtée avant la mesure

`R2` devait mesurer une seconde écriture de la suspension des effets d'une vue gardée (`keepAlive`), plus légère que celle mesurée par `R1`. Elle n'a pas été lancée : après cinq relectures adverses, la seconde écriture garde deux défauts que la première n'a pas. La première (`eb3682c1`) reste la version de référence.

Le récit complet, les règles et la décision sont dans `docs/plans/2026-12-25-moteur-2.md`.

## Ce que contient ce dossier

- `preparer.mjs`, `controle.mjs`, `tas.mjs`, `rapport.mjs`, `facade.ts.txt` : les scripts de `R2`, prêts, écrits avant toute mesure. Les deux témoins négatifs de `preparer.mjs` visent le code de la seconde écriture.
- `mesures/indicative.json` : une série de 15 passes, lancée avant le dernier tour de correction pour savoir s'il valait la peine de continuer. Ce n'est pas `R2` et elle ne conclut rien sur le remplacement.
- `reprise/reprise.diff` : la seconde écriture en entier, à appliquer sur `eb3682c1` (`git apply`).
- `reprise/defaut-ligne.spec.ts.txt` et `reprise/defaut-erreur.spec.ts.txt` : les deux essais du relecteur qui la mettent en défaut. `reprise/essais.config.ts.txt` est leur configuration vitest ; les chemins sont ceux d'un dossier `tmp/reserve-libs/dernier/relecture/` à la racine du dépôt.

## La série indicative

Six variantes, identiques à l'affichage sur 47 états. Surcoût médian par rapport à `main`, la page portant l'option :

| Opération            | Première écriture | Seconde écriture |
| -------------------- | ----------------- | ---------------- |
| `mount`              | +12,7 %           | +5,5 %           |
| `theme`              | +17,6 %           | +9,3 %           |
| `sort`               | +15,2 %           | +8,6 %           |
| `remount`            | +4,0 %            | +25,4 %          |
| tas après le montage | +9,2 %            | +3,0 %           |

Les gains de l'option sont les mêmes pour les deux : `tab-back` 1,10 et 1,15 ms contre 12,65 ; `unfilter` 0,95 et 0,90 ms contre 8,5.

La série est bruitée : le témoin s'écarte jusqu'à 29 % sur `mount`. L'écart sur `remount` a été attribué par l'orchestrateur au moment où passe le ramasse-miettes de Chromium ; cette explication n'a pas été revérifiée.

## Les deux défauts restants

- Une ligne gardée de `forNode` reste en retard d'un changement quand un composant placé sous un `ifNode` ou un `forNode` de la ligne met à jour l'élément de cette ligne pendant qu'elle se redessine.
- Après une erreur dans le gabarit d'une ligne gardée, chaque écriture suivante relève l'erreur, et un texte ailleurs sur la page cesse d'être mis à jour.

Les deux viennent de la ligne que son hôte relance sur place (`runNow` dans `craft-signal.ts`).
