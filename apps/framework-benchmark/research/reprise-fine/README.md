# F0 : le comptage de la reprise fine

## Résultat

**Décision : « passe ».** Contrôle du relecteur fait : 0 erreur sur 50 liaisons et 0 sur 50 gestionnaires classés à la main, cinq fichiers comptés à la main identiques au script, routes recalculées par un autre script sans écart (clé `relecteur` de `mesures/f0.json`).

**Ce « passe » dépend d'une règle posée avant le comptage** : un service lu par son nom est de classe A. Presque tous les services de la démo sont fournis par leur composant. Si recréer un tel service obligeait à réveiller son composant, les trois seuils tomberaient : 17,7 % des liaisons, 2,4 % des gestionnaires, 9 routes sur 63. Relancer `compter.mjs` réécrit `mesures/f0.json` et efface la clé `relecteur`.

| Seuil du journal                | Mesuré                    | Abandon si | Verdict |
| ------------------------------- | ------------------------- | ---------- | ------- |
| Liaisons extractibles           | 345 / 419 = 82,3 %        | < 60 %     | tenu    |
| Gestionnaires extractibles      | 145 / 169 = 85,8 %        | < 50 %     | tenu    |
| Routes entièrement extractibles | 41 / 63 = 65,1 %          | < 50 %     | tenu    |
| Indéterminés                    | 0 liaison, 0 gestionnaire |            |         |

« Passe » veut seulement dire que l'écriture actuelle ne bloque pas la reprise fine. Ce n'est ni un gain ni une preuve de faisabilité.

**Deux lectures non décisives donnent « abandon » :**

- **Lecture stricte** (tout service fourni par un composant est C) : liaisons 74 / 419 = 17,7 %, gestionnaires 4 / 169 = 2,4 %, routes 9 / 63 = 14,3 %. Les trois seuils tombent. Le « passe » repose donc entièrement sur la règle « un service lu par son nom est A ». Or presque tous les services de la démo sont fournis par leur composant, et le journal classe ce point parmi les risques qui restent après un « passe ». La recréation de ces services à la reprise n'a pas été étudiée.
- **Coquille comprise** (les unités de `app.ts` comptées dans chaque route) : 0 / 63 route entièrement extractible, à cause de 4 liaisons de la navigation, écrites dans des `forNode` (`app.ts:346`, `351`, `365`, `369`). Le verdict des routes l'exclut, comme fixé avant le comptage. Mais dans la démo telle quelle, aucune page ouverte n'est extractible en entier.

## Définitions

Elles ont été fixées avant le comptage (spécification de l'orchestrateur). Les lignes citées sont celles du **début** de l'unité ; chemins relatifs à `apps/demo/src/app/examples/`.

**Liaison réactive** : une expression de gabarit que le moteur évalue dans un effet de rendu (`template-bindings.ts`, `createRenderEffect`), appelable ou génératrice. Positions :

- `texte` : enfant d'élément, ou valeur rendue directement par un rappel de rendu ;
- `attribut` : propriété non événement ;
- `classe`, `style` : appelable à toute profondeur, une seule liaison par propriété ;
- `structure` : l'appel entier à `forNode`, `ifNode`, `matchNode`, `asyncStateNode`, `fieldErrorNode`, `renderContent`, `renderTemplate`, `portalNode`, `withDynamicProviders`, branches comprises. Les liaisons écrites dans les branches comptent aussi ;
- `directive` : argument appelable de `CraftRouterLink` ou `CraftFieldDirective`.

**Gestionnaire** : un couple (élément, événement). La clé est dans `ELEMENT_EVENT_NAMES` (lue dans `libs/component/src/lib/render/host-properties.ts`) ou commence par `on[A-Z]`, ou vient d'`eventAction`.

**Passage** : valeur appelable donnée à une entrée de composant. Compté à part, non décisif.

**Capture** : identifiant dont la déclaration est hors de l'unité. La classe est la pire, dans l'ordre A < B < indéterminé < C.

| Classe      | Capture                                                           | Exemple réel                                                                                                                  |
| ----------- | ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| A           | imports, constantes, fonctions et services de module, globaux     | `primitives/counter/counter.ts:89` (`yield* CounterView.count()`), `:107` (`click: CounterView.count.addOne`)                 |
| B           | en plus, une entrée sérialisable, directe ou héritée d'un service | `effect-ui/uploads.ts:126` (`inputs.upload()`), `effect-ui/counters.ts:90`, `primitives/state-machine-list/task-board.ts:214` |
| C           | ligne de liste                                                    | `primitives/pixel-art/pixel-art.ts:186` (liaison), `:189` (gestionnaire)                                                      |
| C           | état local du corps                                               | `component/loading-orders-dispatch.ts:65` (`entry`)                                                                           |
| C           | entrée non sérialisable                                           | `component/content-projection-actions.ts:31` (`input.trigger`), `component/component-demo.ts:57`                              |
| C           | contenu projeté                                                   | `component/content-projection-card.ts:33` (`input.body`)                                                                      |
| C           | paramètre d'une branche                                           | `primitives/state-machine/text-editor.ts:146` (`reading`)                                                                     |
| C           | paramètre d'un `.map` du corps                                    | `primitives/control-room/control-room-stepper-color.ts:141`                                                                   |
| indéterminé | symbole introuvable, type `any` ou `unknown`                      | aucun cas réel. Exemple **fabriqué** : `span(valeur as unknown)`                                                              |

- **Entrées** : paramètre du gabarit de `craftComponent`, et du rappel de `withProviders`. `Input<T>` vaut selon `T` ; `Output` et `ContentSlot` ne se sérialisent pas. Sérialisable : comme `assertSerializable` (`craft-transfer-snapshot.ts`) : primitives, tableaux et objets simples ; ni fonction, ni classe, ni objet de la bibliothèque standard.
- **Services** : un service lu par son nom est A, même fourni par un composant. Il hérite de la configuration de son `provideX(...)` : B si les entrées passées se sérialisent, C sinon ; le pire des sites. Les services lus par ce service ne sont pas suivis. Les 12 services configurés par des entrées sont tous B (`services` dans le JSON).
- **Fonctions** : une fonction de module est A, et son corps est parcouru pour trouver les services. Une fonction ou variable du corps d'un composant est toujours C.
- **Lignes de liste** : C si l'unité utilise le paramètre de la ligne. Sinon elle garde sa classe, avec `dansLigne`.

## Méthode

`compter.mjs` lit les 168 fichiers `.ts` de `apps/demo/src/app` (hors tests) avec l'API du compilateur (TypeScript 6.0.3). Un nœud est reconnu au `kind` littéral du type rendu par l'appel, ou écrit à la main en littéral d'objet (`routes/slow-page/slow-page.ts`).

**Routes.** Arbre de `craftRoutes` depuis `app.routes.ts`, `loadChildren` suivi : 63 pages, identiques aux 63 chemins du type `DemoRoutePath`. Les fichiers d'une route sont ceux que sa déclaration importe, puis leurs imports de valeur, transitifs, limités à la démo. Le grain est le fichier. La traversée s'arrête à `app.ts`, `app.config.ts` et aux `*.routes.ts`.

**Partage.** Un composant partagé compte une fois dans les totaux et dans chaque route qui l'utilise. La coquille (`app.ts`, `demo-shell.style.ts`, les deux écrans d'erreur) compte dans les totaux, pas dans le verdict des routes. Aucune unité hors route. Les composants de `@craft-ts/ui` et `CraftRouterOutlet` sont hors périmètre.

## Tableaux

### Classes

|               | Total | A   | B   | C   | Indéterminé | Extractible |
| ------------- | ----- | --- | --- | --- | ----------- | ----------- |
| Liaisons      | 419   | 261 | 84  | 74  | 0           | 82,3 %      |
| Gestionnaires | 169   | 120 | 25  | 24  | 0           | 85,8 %      |
| Passages      | 155   | 112 | 7   | 36  | 0           | 76,8 %      |

Par groupe : routes, 338 / 408 liaisons et 138 / 162 gestionnaires ; coquille, 7 / 11 et 7 / 7.

### Positions des liaisons

| Position  | Total | A   | B   | C   | Extractible |
| --------- | ----- | --- | --- | --- | ----------- |
| texte     | 172   | 88  | 50  | 34  | 80,2 %      |
| structure | 128   | 106 | 9   | 13  | 89,8 %      |
| attribut  | 95    | 57  | 21  | 17  | 82,1 %      |
| directive | 14    | 10  | 0   | 4   | 71,4 %      |
| style     | 10    | 0   | 4   | 6   | 40,0 %      |

### Causes de classe C

Une unité peut avoir plusieurs causes ; ici aucune n'en a deux différentes.

| Cause                   | Liaisons | Gestionnaires | Total |
| ----------------------- | -------- | ------------- | ----- |
| ligne de liste          | 61       | 15            | 76    |
| valeur de branche       | 3        | 4             | 7     |
| entrée non sérialisable | 2        | 4             | 6     |
| contenu projeté         | 4        | 0             | 4     |
| itération statique      | 2        | 1             | 3     |
| état local              | 2        | 0             | 2     |

Aucune fonction locale, référence d'élément, service à capture non sérialisable ni paramètre de gabarit hors des passages. Aucun cas « levable ».

### Routes non entièrement extractibles (22)

Unités extractibles / total. `""` est l'accueil.

| Route                | Liaisons | Gestionnaires | Causes                         |
| -------------------- | -------- | ------------- | ------------------------------ |
| `""`                 | 4 / 4    | 1 / 2         | entrée non sérialisable        |
| debounced-web-search | 13 / 17  | 1 / 1         | ligne                          |
| view-transitions     | 1 / 6    | 0 / 0         | ligne                          |
| effect-ui            | 1 / 5    | 0 / 0         | ligne                          |
| effect-ui/posts      | 5 / 6    | 1 / 1         | ligne                          |
| effect-ui/snake      | 4 / 5    | 0 / 0         | ligne                          |
| effect-ui/canvas-art | 3 / 4    | 3 / 3         | ligne                          |
| effect-ui/people     | 6 / 10   | 1 / 1         | ligne                          |
| design-system        | 11 / 11  | 0 / 2         | entrée non sérialisable        |
| content-projection   | 6 / 13   | 2 / 3         | entrée, contenu projeté, ligne |
| loading-lab          | 40 / 49  | 11 / 11       | ligne, état local              |
| list-with-pagination | 7 / 10   | 3 / 3         | ligne, itération statique      |
| granular-mutation    | 6 / 10   | 3 / 4         | ligne, itération statique      |
| entity-cache         | 6 / 7    | 1 / 2         | ligne                          |
| full-demo            | 9 / 10   | 1 / 2         | ligne                          |
| pixel-art            | 4 / 8    | 1 / 3         | ligne                          |
| pixel-art-matrix     | 2 / 7    | 2 / 7         | ligne                          |
| control-room         | 47 / 51  | 16 / 19       | ligne, itération statique      |
| replay-methods       | 3 / 6    | 3 / 4         | ligne                          |
| state-machine-text   | 3 / 6    | 0 / 4         | valeur de branche              |
| playground           | 5 / 9    | 3 / 5         | ligne                          |
| query-params         | 6 / 8    | 3 / 3         | ligne                          |

Trois routes sont vides, sans aucune unité, et comptées extractibles : `css-vars`, `css-vars/inheritance`, `guard-demo`.

## Sensibilités (non décisives)

| Lecture                             | Liaisons | Gestionnaires | Routes           | Décision |
| ----------------------------------- | -------- | ------------- | ---------------- | -------- |
| principale                          | 82,3 %   | 85,8 %        | 41 / 63 (65,1 %) | passe    |
| service fourni par un composant = C | 17,7 %   | 2,4 %         | 9 / 63 (14,3 %)  | abandon  |
| ligne à élément sérialisable = B    | 96,9 %   | 94,7 %        | 55 / 63 (87,3 %) | passe    |
| passages comptés comme liaisons     | 80,8 %   | 85,8 %        | 36 / 63 (57,1 %) | passe    |
| coquille comprise                   | 82,3 %   | 85,8 %        | 0 / 63           | abandon  |
| sans les routes vides               | 82,3 %   | 85,8 %        | 38 / 60 (63,3 %) | passe    |

## Ce que le comptage ne dit pas

- Aucun gain n'est mesuré : ni temps, ni octets, ni mémoire.
- L'instantané ne transfère pas les états des lignes répétées (`craft-transfer-snapshot.ts:32-37, 109-113`).
- Une entrée B n'est sérialisée qu'à sa valeur initiale ; sa mise à jour dépend du parent.
- La recréation d'un service fourni par un composant n'est pas étudiée.
- L'état des services n'est pas vérifié sérialisable.
- La démo n'est pas une application réelle : listes courtes, gabarits presque sans variable locale.

## Limites

- Asymétrie des lignes : une unité qui lit le paramètre d'un `forNode` est C, mais un composant rendu par ligne lit ses propres entrées et peut être B (`effect-ui/counters.ts:90`).
- « Extractible » ne regarde que les captures. Une `structure` A peut contenir des liaisons C.
- Les services lus par un service ne sont pas remontés.
- Zones aveugles : 2 (`herbier/herbier-gallery.ts:81` et `87`, enfants `unknown[]` des fonctions `group` et `stackedGroup`). Les nœuds passés à ces fonctions sont visités à leur site d'écriture.
- `pendingNode`, `catchNode`, `catchTag`, `deferNode`, `scheduleFor`, `track` et `on$` sont inventoriés (`horsComptage`), pas comptés.
- L'échantillon ne voit pas les oublis : le relecteur doit aussi compter à la main les cinq fichiers de `fichiersAControlerEnEntier`.
- Contrôle de l'exécuteur : les exemples de la spécification tombent dans la classe annoncée, et 20 unités tirées au hasard, relues dans la source, sont classées correctement. Ce n'est pas le contrôle du journal.
- Une correction après les premiers totaux : les nœuds écrits en littéral d'objet (`slow-page.ts`) manquaient. Elle ajoute 2 liaisons A et ne change aucune définition ni aucun verdict.

## Commandes

```sh
export PATH=/opt/node24/bin:$PATH
node apps/framework-benchmark/research/reprise-fine/compter.mjs                # mesures/f0.json
node apps/framework-benchmark/research/reprise-fine/compter.mjs --echantillon  # tmp/reprise-fine/echantillon.json
```

Sortie déterministe (deux lancements, mêmes octets). Échantillon : graine 20261227, mulberry32, Fisher-Yates, 50 liaisons et 50 gestionnaires, sans leur classe. Le relecteur classe à la main avant d'ouvrir `mesures/f0.json`. « Non concluant » au-delà de 10 % d'erreurs sur l'ensemble ou sur l'un des deux groupes.
