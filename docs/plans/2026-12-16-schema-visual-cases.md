# Cas visuels dérivés d'un Effect Schema (prototype)

## Problème

La matrice (`visualMatrix`) énumère les **conditions** à partir des métadonnées
des feuilles de style. Les **données** (`contentCases`) restent déclarées à la
main. Or un Schema dit déjà l'essentiel : littéraux, champs optionnels, bornes.

## Trois régimes, jamais mélangés

| Nature de la donnée                                                   | Technique                                           | Couverture annoncée                       |
| --------------------------------------------------------------------- | --------------------------------------------------- | ----------------------------------------- |
| Discrète : littéraux, booléens, optionnel, nullable, tableaux, unions | énumération                                         | une valeur par cas                        |
| Continue : longueur de chaîne, nombre                                 | bissection bornée par le schema (`findTransitions`) | seuils trouvés entre les points de grille |
| Aléatoire : `Schema.toArbitrary` avec graine                          | invariants seulement (`sampleCases`)                | aucune                                    |

## API

Module `@craft-ts/style-testing/schema-cases`.

```ts
const { cases, skipped, coverage, domains } = schemaCases(Order, {
  bind: { status: statusAxis, tags: 'has-tags' },
  continuous: ['title', 'amount'],
});

contentCases(visualMatrix(sheets), toContentCases(cases));

const { cases: thresholds, search } = await thresholdCases(
  domains['title'],
  (data) => measure(data), // -> LayoutSignature
);

sampleCases(Order, { samples: 50, seed: 3 });
```

Choix :

- **Sous-chemin, pas l'index principal.** `entry-without-renderer.spec.ts`
  impose que l'entrée principale ne charge que `@craft-ts/style` et le calcul de
  contraste. `effect` devient une peer dependency optionnelle.
- **Une graine par chemin.** Ajouter un champ ne change pas la valeur des autres.
- **Valeur de base** : tous les optionnels présents, un élément par tableau.
  Chaque cas ne change qu'un champ.
- **Surcharge refusée par le schema** (contrainte entre champs) : listée dans
  `skipped`, jamais rendue. Le refus dépend de la valeur de base ; il ne prouve
  pas que la valeur du champ est impossible.
- **Couverture** : `coverage.gaps` (point d'axe sans donnée), `branchGaps` (côté
  de branche sans donnée), `unboundLiterals` (littéral sans point d'axe).

## Ce que `Arbitrary` d'Effect fait (4.0.0-rc.112)

- `Schema.toArbitrary(schema)(FastCheck)` rend un arbitraire fast-check du côté
  `Type` ; la graine passe par `FastCheck.sample(arb, { seed, numRuns })`.
- Les checks intégrés portent une annotation `arbitrary.constraint`
  (`minLength`, `maxLength`, `ordered`, `integer`) : c'est aussi là que ce module
  lit les domaines. Les checks personnalisés ne sont que des filtres.
- Valeurs valides mais peu réalistes : chaînes en bruit ASCII, dates en
  l'an 105939. Aucune notion de « texte en mots ».
- Une chaîne sans `isMaxLength` n'a pas de borne exploitable.
- `Declaration` (classes, `Date`, `Option`…) est générable mais opaque.

## Limites

- Les valeurs vivent du côté `Type` ; une transformation (`NumberFromString`) ne
  se décode pas depuis ces valeurs.
- Pas d'énumération dans : `Schema.Class` et autres `Declaration`, `Record`,
  tuples, schémas récursifs (`Suspend`).
- Une seule variation à la fois : pas de croisement entre champs.
- La bissection trouve un seuil par intervalle de grille, sur des entiers.
- Le texte en mots est du faux texte à graine, pas la langue de l'application.
- Une annotation `visualText: 'words'` n'agit pas sur `sampleCases`.

## Quel schema passer : celui de l'application

`Schema.toStandardSchemaV1(s)` ne convertit rien : il ajoute `~standard` à `s`
et rend **le même objet** (`effect` 4.0.0-rc.112, `Schema.ts`). La structure
n'est pas perdue. Il n'y a donc pas de wrapper `craftSchema` : la seule façon de
passer un schema reste `Schema.toStandardSchemaV1`, et aucun site ne migre.

`schemaCases` et `sampleCases` acceptent tout Standard Schema Effect. Un autre
vendor (zod, valibot, objet écrit à la main) est refusé avec une erreur.

| Chemin de lecture                                          | Type                              |
| ---------------------------------------------------------- | --------------------------------- |
| schema exporté à sa déclaration                            | intact                            |
| `serverFunction(…).contract.input`                         | intact                            |
| `serverFunction(…).contract.output`                        | intact, mais `\| undefined` (`!`) |
| `clientContext(s).schema`, `craftRequestContext(…).schema` | intact                            |
| valeur annotée `CraftSchema`                               | `any` (dérivation intacte)        |

Le chemin de lecture depuis un contrat est donc **typé, mais pas sans
friction** : `output` demande un `!`, et la règle de graphe a d'abord refusé
cette écriture avant d'être corrigée (avec le `const` local nommant le schema).

`inputSchemas` / `clientContextSchemas` d'une définition serveur sont des
`readonly CraftSchema[]` élargis. Les références `query`, `mutation` et `state`
ne réexposent pas leur option `schema`.

**Limite :** un schema écrit inline dans un composant, non exporté, reste hors
d'atteinte d'un test. La recette : **exporter le schema**.

`schema-cases.standard.spec.ts` garde l'hypothèse : même objet, même `.ast`,
mêmes cas, à travers les API CraftTS. Si `effect` change, elle devient rouge.

## Contrôle de graphe `state-axis-schema-bound`

Collecteur `collectSchemaAxisBindings` + règle, **off par défaut**. Page
publique : `apps/docs/guide/testing/architecture/state-axis-schema-bound.md`.

Une liaison compte si : le chemin existe et est un ensemble fermé de littéraux ;
chaque point de l'axe est l'un d'eux ; le schema **et** le champ sont déclarés
par l'application (pas par le spec) ; les cas atteignent `contentCases` dans un
test non sauté ; un template écrit l'attribut depuis une valeur.

Ne prouve pas :

- que le template écrit **le champ lié** (deux champs aux mêmes littéraux sont
  indiscernables ; un test fige cette limite) ;
- qu'un autre composant ne porte pas seul l'écriture dynamique du même
  `data-*` ;
- que la matrice est réellement rendue, ni que le spec est inclus par vitest ;
- les axes déclarés hors du dossier du projet (design system partagé).

Il ne signale pas non plus **un champ qu'aucun axe ne style** : la règle part
des axes. La variante `available: false` de `demo.products.list` a été trouvée en
lisant le contrat, pas par la règle.

`demo-with-server-function` est la seule application câblée : un axe
(`availability`) lié à `[].available`, deux axes waivés parce que ce sont des
constantes de vue (`buttonTone`, `linkTone`). Ailleurs, aucune liaison : 16 axes
(`demo`) et 15 (`debug-session-dashboard`), mesurés avec le collecteur.

## Résolution de `@craft-ts/dev-tools` dans les suites d'architecture

Le `tsconfig.json` de `demo-with-server-function` ne couvre que `src` : ses
`paths` ne s'appliquaient pas à `architecture/`. Vite résolvait alors
`node_modules`, avec deux effets selon l'installation :

- `node_modules` antérieur au lockfile (le paquet n'y est pas) : la suite ne se
  charge pas, `Cannot find package '@craft-ts/dev-tools/architecture-graph'` ;
- `npm ci` propre : le paquet **publié** 0.13.0, que le lockfile installe pour
  les paquets MCP, est chargé et la suite passe.

Reproduit sur l'arbre de `main` (7e24f6ae) dans un dossier neuf : résolution vers
`node_modules/@craft-ts/dev-tools/src/scripts/architecture-graph.js`, 26/26, et
toujours 26/26 après avoir ajouté un `throw` dans la source du dépôt. La CI part
du même lockfile ; son journal n'imprime pas le chemin résolu.

Corrigé par un alias dans `vitest.architecture.config.ts`. Les six autres apps et
`attestation-app` résolvent la source.

## Reste à faire

1. Injection de données dans la page via le registry, sans rechargement.
2. Mesure du temps : rendus par seuil et coût d'une suite réelle. Le rendu
   n'est pas mesuré. À inclure : le collecteur désactive le cache du graphe
   pour l'application qui l'active.
3. Essai en navigateur avec `collectLayoutDigest` (le prototype n'est testé
   qu'avec une mesure simulée).
4. Signaler un champ à littéraux ou booléen qu'aucun axe ne style (le sens
   inverse de la règle actuelle).

Les points 1 à 3 ne sont pas contraints par ce qui précède : les cas restent
des valeurs simples, et le contrôle de graphe n'exécute rien.
