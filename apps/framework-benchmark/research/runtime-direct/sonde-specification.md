# Sonde du lot 0 : spécification de l'orchestrateur

Écrite par l'orchestrateur (Opus) avant l'exécution. Résultats : `mesures/sonde.json` et `docs/plans/2026-12-25-moteur-2.md`.

## Lot 0, sonde de survie : spécification S1 / S2

**Verdict : S1 et S2 sont faisables sans modifier `libs/`.** Tout vient d'une lecture du code, rien n'a été exécuté. Une seule primitive n'est pas exportée (`ɵcraftDetachedEffect`) : on l'importe par chemin de fichier.

Abréviations : `core/` = `libs/core/src/lib/`, `comp/` = `libs/component/src/lib/`, `rt` = `rt.ts.txt`.

## 1. Disposition de la racine

Nouvelle source `rt-coeur.ts.txt`, copiée en `libs/rt.ts`. Ne pas ajouter de drapeaux à `rt.ts.txt` : réactivité, injection et services y sont supprimés.

| Fichier de la racine                                     | Contenu                                           |
| -------------------------------------------------------- | ------------------------------------------------- |
| `libs/core/src/index.ts`                                 | `export * from '<dépôt>/libs/core/src/index.ts';` |
| `libs/core/src/internal.ts`, `testing.ts`, `devtools.ts` | idem, vers le vrai fichier de même nom            |
| `libs/component/src/index.ts`                            | `export * from '../../rt';`                       |
| `libs/style/src/index.ts`                                | `export {};`                                      |

- `<dépôt>` est un chemin absolu calculé par `prepare.mjs`, avec l'extension `.ts`. `buildVariant` donne déjà des chemins absolus aux alias (`page-lab.mjs:80-97`).
- `rt` importe `@craft-ts/core` et `@craft-ts/core/internal` par les alias : une seule instance du cœur. Les sources du cœur n'importent aucun `@craft-ts/*` (vérifié hors specs).
- La racine doit rester **sous le dépôt** (`tmp/…`, ignoré par git) : `alien-signals` se résout alors vers l'unique copie de `node_modules`.

**`prepare.mjs`** :

- `coeur` choisit la nouvelle source et les alias ci-dessus. Il accepte ensuite `leger` (`LIGHT`, donc S2) et `noeuds` (`NODES`, §3).
- Sans `coeur`, le comportement est inchangé.
- Avec `coeur`, refuser `contrats`, `cedees`, `injecteurs` et `cellules`. Garder la forme `const X: boolean = false;`.

```
prepare.mjs tmp/perf-lab/s1 coeur
prepare.mjs tmp/perf-lab/s2 coeur leger
```

## 2. Démarrage et injection

**Injecteur racine.** Recopier `ɵcreateCraftApplicationInjector` (`comp/bootstrap.ts:63-81`). Ne pas importer ce fichier : il tire tout le rendu par `./bridge`.

```ts
const platform = createBrowserPlatform(window);
const injector = ɵcreateCraftChildInjector([
  ...ɵgetCraftRootDefaultProviders(), provideCraftRuntimeMode(mode),
  provideComponentRegister(createComponentRegister()),
  ...config.providers, provideCraftPlatform(platform),
], createCraftInjector([]), 'CraftApp');
```

- Lancer ensuite les `injector.get(ɵCRAFT_APP_START, [])` dans `runInCraftContext`. Lever si `ɵappStartCompletion(résultats) !== undefined`.
- `craftAppConfig` et `withProviders` sont les vrais. `config.providers` est un tableau, pas une fonction (`core/craft-app-config.ts:147-203`).

**`provideCraftRootComponent` : réécrit.** `(c) => ({ provide: ROOT, useValue: c })`, avec `const ROOT = { debugName: 'ProbeRoot' }`, lu par `injector.get(ROOT)`. La version réelle appelle toute fonction sans marque `CRAFT_COMPONENT` (`comp/craft-host-tokens.ts:20-26`), donc le composant de la sonde.

**`craftComponent(...).pipe(op)` : réécrit.**

- Lire `op[ɵPROVIDERS_CALLBACK]` : le vrai `withProviders` rend cet objet, pas `{ providers }` (`core/with-providers.ts:40-45`).
- Appeler le rappel une fois, au `pipe`, comme le vrai pour un rappel sans paramètre (`comp/component.ts:526-539`).

**Injecteur enfant**, seulement si le composant fournit des services :

```ts
ɵcreateCraftChildInjector(
  [...provideHostName(`component:${name}`), ...providers], ctx.injector, 'CraftComponent')
```

- C'est la forme de `comp/render/interpreter/component-rendered-node.ts:245-258`. J'omets `provideCraftRenderIdentity` et `HostElementRef` : aucun service de la page ne les demande.
- **Le corps du composant et le montage de ses enfants s'exécutent dans `child.run(...)`.** `ɵinject(CraftInjector)` rend l'injecteur courant (`core/host/craft-compat.ts:421-434`), donc l'enfant qui fournit `Page`. `runInCraftContext` et `craftUse` de `main.ts` marchent alors sans rien réécrire.

**Contexte ambiant de la sonde.** `curInj` devient `Ctx = { injector, adapter, services: Map }`, un par injecteur (racine, App). `adapter = runInCraftContext(injector, injectFnWrapper)`, résolu une fois, comme `RenderAmbient.fnAdapter` (`render-context.ts:205-210`).

**`destroy()`.** Dans l'ordre : `dispose(scope)`, `host.textContent = ''`, `platform.history.dispose()`, `injector.destroy()`. Pousser l'injecteur enfant dans la portée du **parent, après** le montage de ses enfants : `dispose` libère alors les liaisons avant lui. Rendre aussi `injector` et `ready: Promise.resolve()`.

## 3. Suivi réactif

**Primitive : `ɵcraftDetachedEffect(fn)`** (`core/host/craft-signal.ts:343-353`), importée par chemin absolu. Elle s'exécute tout de suite, est détachée de l'abonné courant et rend sa fonction d'arrêt. `ɵcraftWatch`, exporté, fait pareil avec l'isolation des erreurs en plus : solution de repli.

```ts
class Binding { kind; target; key; fn; ctx; stop; kept; dead }
// corps de l'effet :
//   apply(b, evaluate(b.fn, b.ctx));
//   if (première passe) b.kept = getActiveSub()!.deps !== undefined;
```

- `getActiveSub` vient d'`alien-signals` ; pendant l'effet, il rend son nœud (`esm/index.mjs:107-127`). Si `deps` est vide, ne garder ni la liaison ni `stop` : rien ne retient plus le nœud.
- Coût : liaison, fermeture, fermeture de `createEffect`, nœud et `stop` lié, soit environ 5 objets, plus un lien par dépendance. Supprimer `spare` (`rt:630`).
- **Structures** (`for`, `if`, `match`) : même primitive. Lire la source en suivi, puis faire tout le reste dans `craftUntracked(() => ctx.injector.run(...))`.
- **Réconciliation : l'envelopper dans `ɵcraftBatch`**, comme le moteur actuel (`control-flow-rendered-nodes.ts:160-168`). Sans lui, `cell.set` vide la file au milieu de la réconciliation. Dans un effet relancé, la fin du lot est retenue jusqu'au retour de l'effet (`craft-signal.ts:454-466`).
- Supprimer `structQueue`, `bindQueue`, `flush`, `mark` et `refresh`. L'ordre devient celui des abonnements. Une liaison d'une ligne retirée peut tourner une fois avant son retrait ; sur cette page, aucune lecture ne lèverait.
- Pas de calcul mémorisé côté rendu : les entrées passent telles quelles, comme `rt:700-705`.

**Option `noeuds`, hors règle de décision**, à écrire seulement si S2 tombe en zone grise. L'objet `Binding` est lui-même le nœud du graphe :

- champs `cleanup, subs, subsTail, deps, depsTail, flags`, et `fn()` sur le prototype, rendant `undefined`. Aucun champ nommé `getter` ou `currentValue` ;
- première passe : `flags = 6`, `setActiveSub(b)`, évaluation, restauration, `flags &= ~4` ;
- libération : recopier `unlink` (`esm/system.mjs:60-87`) et la branche `getter` de `unwatched` (`esm/index.mjs:39-45`).

Une liaison = un objet, plus les liens. Cela contourne la garde de cycles du cœur : acceptable en sonde, pas en bibliothèque.

## 4. Évaluer une liaison

### S1

`executeYieldable(callback, args, injector, fnAdapter?)` (`core/yieldable.ts:371-386`).

```ts
let v = executeYieldable(fn, NO_ARGS, ctx.injector, ctx.adapter);
if (isYieldableReactiveValue(v)) v = executeYieldable(v, NO_ARGS, ctx.injector, ctx.adapter);
```

- Passer `ctx.adapter`, sinon `injectFnWrapper()` est résolu à chaque liaison (`craft-generator-runtime.ts:613-616`).
- Une fonction ordinaire qui rend un générateur (`value: () => text(inputs.field)`) est pilotée (`:619-629`).

### S2

Une liaison de cette page ne cède que **deux** sortes de requêtes :

| Sorte   | Marqueur, garde                                                      | Forme                                                                             | Émise par                                                                                                   | Réponse                                                     |
| ------- | -------------------------------------------------------------------- | --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| lecture | `REACTIVE_READ_REQUEST`, `isReactiveReadRequest`                     | `{ [marqueur]: true, identity, read }`                                            | tout lecteur `state` ou `craftComputed` (`reactive-read.ts:630-641`)                                        | `request.read()`                                            |
| service | `SERVICE_YIELD_REQUEST_MARKER`, garde non exportée : `marqueur in r` | `{ [marqueur]: true, name, exposure?, providedIn, resolve(injector, hostScope) }` | `Service.membre()` (`service-runtime.ts:781-799`) et `Service.membre.méthode(...)` (`:508-509`, `:632-640`) | `craftUntracked(() => r.resolve(ctx.injector, 'function'))` |

Les deux marqueurs sont exportés par `@craft-ts/core`. Les autres sortes n'apparaissent pas : dépendances suivies et exposition (création de primitives), accès par jeton (`Page(undefined, sélecteur)`), démarrage, attentes. **Toute requête inconnue doit lever une erreur** : c'est la preuve que la liste est complète.

```ts
function drive(it, ctx) {
  if (it === null || typeof it !== 'object' || typeof it.next !== 'function') return it;
  let s = it.next();
  while (!s.done) {
    const r = s.value;
    if (REACTIVE_READ_REQUEST in r) s = it.next(r.read());
    else if (SERVICE_YIELD_REQUEST_MARKER in r) s = it.next(serviceOf(r, ctx));
    else throw new Error('sonde : requête inconnue');
  }
  return s.value;
}
```

L'évaluation est `drive(fn(), ctx)`, suivie du même second pas `isYieldableReactiveValue` que S1.

**Mémoriser** l'instance dans `ctx.services`, avec **l'objet requête** pour clé, si `r.exposure !== undefined && r.providedIn !== 'function'`.

Pourquoi c'est valide ici :

- la requête d'un membre est créée une fois par membre et réutilisée (`service-runtime.ts:780-785`, `:797-799`) ;
- l'injecteur garde l'instance (`craft-injector.ts:574-620`) ;
- la page ne fournit ni remplacement de service, ni enveloppe de `yield` ;
- le cache meurt avec le `Ctx` au remontage.

Un appel avec argument crée une requête neuve, sans `exposure` : ne pas la mémoriser.

**Ce que S2 saute** face à `runCraftGenerator` : observateurs de lecture, `ɵnoticeRawPhaseRead` (requêtes distantes seulement), lecteur actif (étiquette pour observateurs), enveloppes de service, suivi des services résolus. Aucun n'a de consommateur sur la page. Pas de `injector.run` par liaison : seul `app.ts:35` appelle `ɵinject`.

**Ce que S2 garde** : le `Proxy` de `Page.x`, les générateurs du raccourci et du lecteur, l'allocation de la requête, et le pilote actuel dans chaque `craftComputed` de service (`craft-computed.ts:170-191`).

## 5. Raccourcis

- **Membre passé directement** (`Page.summary`, `Page.revision`, `Page.search`) : `typeof` rend `function`, donc `rt:758` et `rt:688-690` conviennent. L'appel lit déjà le membre (`service-runtime.ts:804-806`, `service-metadata.ts:73-87`) et rend une valeur. Le second pas de `readResolvedBinding` (`template-bindings.ts:297-304`) ne devrait pas servir ici ; on le garde par fidélité.
- **`forNode(Page.rows)`, `ifNode(Page.noRows)`** : la source est une fonction, évaluée comme une liaison dans l'effet de structure.
- **`yield* Page.model.dispatch(x)`** : l'appel rend un `Proxy` autour d'un générateur (`service-runtime.ts:576-593`), piloté sans traitement spécial. La méthode rend un itérateur déjà terminé.
- **Gestionnaires**, comme `element-rendered-node.ts:717-727`. S2 remplace les deux `executeYieldable` par `drive`.

```ts
ɵcraftBatch(() => ctx.injector.run(() => {
  const r = executeYieldable(handler, [event], ctx.injector, ctx.adapter);
  if (isYieldableMethod(r)) executeYieldable(r, [event], ctx.injector, ctx.adapter);
}));
```

## 6. Élément et index de `forNode`

- **Liste réactive** : `cell = ɵcraftPrivateCell(item)`, `reader = ɵsettledReader(cell)`. Même chose pour l'index si `render.length > 1`. La mise à jour est `cell.set(item)`.
- **Liste fixe** : `ɵsettledValueReader(item)`.

Tous sont exportés par `@craft-ts/core/internal`. Le lecteur lit la cellule, donc s'abonne, puis rend un itérateur terminé au premier `next()` (`yieldable.ts:178-228`) : **rien n'est cédé**, et `yield* element()` marche sous les deux pilotes. Le moteur actuel fabrique déjà l'index et l'élément ainsi (`control-flow-rendered-nodes.ts:73-75`, `:451`). `createYieldableReactiveValue` marcherait aussi, mais ajoute un générateur et trois propriétés définies par lecteur.

Différence voulue : le moteur actuel refait le rendu de la ligne quand l'élément change (`:271-279`) ; la sonde garde le signal par ligne du prototype.

## 7. Pièges

1. Ne pas réutiliser l'itérateur partagé `IT` / `RES` : un vrai lecteur suspend, une autre lecture écraserait `RES`.
2. `readerOf`, `ReadRequest` et `ServiceRequest` du prototype disparaissent. S'il en reste un, la page mesure le faux cœur.
3. `rt` ne doit exporter ni `state`, ni `craftService`, ni `withProviders`, ni `CraftInjector` : ils viennent du cœur.
4. Une erreur dans un effet relancé interrompt la file d'`alien-signals`. `page-lab.mjs` compare les erreurs de page à une liste vide : lire la première, pas l'écart de DOM qui suit.
5. **S1 sous-estime le coût du pilote actuel.** Chaque lecture cherche les observateurs en remontant les injecteurs (`reactive-read.ts:543-554`) ; ici la chaîne a trois niveaux, le moteur actuel en a un de plus par composant ancêtre. L'écrire à côté du résultat.
6. **S1 et S2 n'ont ni identité par instance, ni registre, ni cibles nommées.** Un S2 sous le seuil ne dit rien de leur coût.
7. Seul le pilote doit différer entre S1 et S2. Ne pas activer `noeuds` dans un seul des deux.

## 8. Ordre de travail

1. `prepare.mjs` : ajouter `coeur`. Vérifier que `direct` et `contrats` donnent les mêmes fichiers qu'avant.
2. `rt-coeur.ts.txt` : repartir de `rt:479-1044` (balises, attributs, plages, réconciliation), puis brancher §2 et §3.
3. S1 d'abord : le pilote réel accepte tout, donc un écart vient du rendu. Faire l'équivalence seule :
   ```
   NODE_ENV=production PAGE_CHECK=only PAGE_COUNT=false \
   PAGE_VARIANTS="craft=craft-page,s1=craft-page@tmp/perf-lab/s1" \
   node apps/framework-benchmark/page-lab.mjs
   ```
   Attendu : 47 états identiques aux échelles 1 et 2.
4. S2 : ajouter `LIGHT`, même contrôle. Aucune « requête inconnue » ne doit sortir.
5. Contrôle de fuite : une dizaine de `remount`, puis comparer `heapMiB` à `heapMountMiB`.
6. Mesure, seulement quand aucune autre série ne tourne :
   ```
   NODE_ENV=production PAGE_SCALES=1 PAGE_RUNS=11 PAGE_COUNT=false \
   PAGE_VARIANTS="craft=craft-page,craft-aa=craft-page,direct=craft-page@tmp/perf-lab/direct,s1=craft-page@tmp/perf-lab/s1,s2=craft-page@tmp/perf-lab/s2,solid=solid-page" \
   node apps/framework-benchmark/page-lab.mjs
   ```
   Préparer `direct` avant. La série n'est lisible que si `craft-aa` est à moins de 5 % de `craft` au montage et au remontage.
7. Appliquer la règle du plan à S2, montage **et** remontage. En zone grise seulement, écrire `noeuds` et mesurer `s2` contre `s2-noeuds` : l'écart donne la part de l'effet du cœur. Le reste se trouve dans les raccourcis de service et les calculs du §4.
8. Compléter le README de la sonde et déposer les mesures brutes dans `mesures/`. Ne rien commiter.

**Non vérifié** : la construction réelle de cette racine, l'absence d'écart de DOM due au nouvel ordre des effets, et tout chiffre de performance de S1 ou S2.

**À signaler pour le lot 1** : `ɵcraftDetachedEffect` et `SERVICE_YIELD_WRAPPER` ne sont pas exportés par `internal.ts` ou `index.ts`. Un pilote léger en bibliothèque aura besoin du second pour savoir quand rendre la main au pilote complet.
