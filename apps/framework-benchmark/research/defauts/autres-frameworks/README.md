# Les deux défauts restants, vus dans les autres frameworks

Romain a demandé comment les autres frameworks traitent les deux défauts que la branche des correctifs ne corrige pas. Le premier ci-dessous est étudié par des essais lancés ici. Le second l'est par la lecture des documentations et des sources, avec deux essais.

## 1. Une vue reste ouverte alors que sa condition est fausse

Le cas : un bloc conditionnel lit `x` et `d`. Quand il s'ouvre, le composant qu'il monte écrit `d`, ce qui rend la condition fausse. Le bloc doit se refermer.

### Ce que font les autres : essais

Le même cas, écrit dans chaque framework, dans `ecriture-au-montage/`. Sortie complète : `ecriture-au-montage/resultats.txt`.

| Framework                | Écriture dans l'effet de montage                         | Écriture directe dans le corps du composant                            |
| ------------------------ | -------------------------------------------------------- | ---------------------------------------------------------------------- |
| **CraftTS, `main`**      | **reste ouverte** (`craftEffect`)                        | **reste ouverte**                                                      |
| Vue 3.5                  | se referme (`watchEffect`, `onMounted`)                  | se referme                                                             |
| React 19                 | se referme (`useEffect`, `useLayoutEffect`)              | se referme, avec une erreur en console                                 |
| Solid 1.9, celui du banc | se referme (`createEffect`, `onMount`, et les autres)    | se referme                                                             |
| Solid 2.0                | se referme (phase d'application de l'effet, `onSettled`) | **interdit** : erreur `REACTIVE_WRITE_IN_OWNED_SCOPE` en développement |
| Svelte 5                 | se referme (`$effect`, `onMount`)                        | se referme plus tard ; **reste ouverte au premier montage**            |
| Preact Signals, MobX     | se referme (cœur seul, sans rendu)                       |                                                                        |
| alien-signals, cœur seul | reste ouverte                                            |                                                                        |
| Effet brut de Vue        | reste ouverte                                            |                                                                        |

Dans CraftTS, la même écriture faite dans une microtâche, donc après le montage, referme bien la vue.

Le texte d'un bloc que son contenu modifie est à jour partout où la vue se referme.

### Trois façons de faire

**A. Les effets s'exécutent après le rendu.** React, Solid, Svelte et Angular ne lancent pas l'effet d'un composant pendant que le bloc qui le monte s'exécute encore. L'écriture arrive ensuite, et le bloc repart par le chemin ordinaire.

- Svelte : « Your effects run after the component has been mounted to the DOM, and in a microtask after state changes. » (`sveltejs/svelte`, `documentation/docs/02-runes/04-$effect.md`)
- Angular : « Effects always execute **asynchronously**, during the change detection process. » (`angular/angular`, `adev/src/content/guide/signals/effect.md`)
- React : l'effet s'exécute après le commit (`reactjs/react.dev`, `src/content/reference/react/useEffect.md`).

Dans CraftTS, la première exécution d'un `craftEffect` a lieu tout de suite, à l'intérieur de l'effet du bloc. C'est la différence.

**B. Le rendu a le droit de repartir.** Vue lance aussi `watchEffect` tout de suite. Son cœur a la même règle que celui de CraftTS : un effet en cours ignore ce qui l'atteint. Vue lève cette règle pour les seuls effets de rendu des composants, avec une borne de 100.

- La règle : `notify()` sort si l'effet est en cours et n'a pas `ALLOW_RECURSE` (`vuejs/core`, `packages/reactivity/src/effect.ts`).
- L'exception : « #1801, #2043 component render effects should allow recursive updates » (`packages/runtime-core/src/renderer.ts`).
- Sa raison : « Component update functions may update child component props, which in turn trigger flush: "pre" watch callbacks that mutates state that the parent relies on (#1801). » (`packages/runtime-core/src/scheduler.ts`)
- La borne : `RECURSION_LIMIT = 100`, puis « Maximum recursive updates exceeded ». Constaté ici : 102 montages, puis l'erreur.

Vue 3.6 repose sur un portage d'alien-signals, le noyau de CraftTS. Il y fait la même chose, en quelques lignes, après la fin de l'exécution et par le chemin ordinaire (`vuejs/core`, branche `minor`, `packages/reactivity/src/effect.ts`) :

```ts
} finally {
  endTracking(this, prevSub)
  const flags = this.flags
  if (
    (flags & (ReactiveFlags.Recursed | EffectFlags.ALLOW_RECURSE)) ===
    (ReactiveFlags.Recursed | EffectFlags.ALLOW_RECURSE)
  ) {
    this.flags = flags & ~ReactiveFlags.Recursed
    this.notify()
  }
}
```

Le correctif essayé ici lisait le même drapeau, mais bouclait à l'intérieur du corps de l'effet et effaçait trois drapeaux à la main.

**C. L'écriture est interdite, et cela se voit.** Solid 2 refuse une écriture faite dans le corps d'un composant ou dans la phase de calcul d'un effet : « No writes inside owned scope — writing a signal/store from inside a memo, effect compute, or component body throws in dev. Move writes to event handlers or `onSettled`. » (`solid-js` 2.0.6, `CHEATSHEET.md`). React affiche une erreur quand un composant en modifie un autre pendant son rendu. Angular lève `ExpressionChangedAfterItHasBeenCheckedError` en développement quand « a child component changes values on its parent ».

CraftTS dit déjà la même chose dans son message d'erreur de cycle : « Write from an event handler, a method or a mutation, or derive the value with craftComputed. » Mais ici rien n'est signalé : la vue reste fausse sans bruit.

### Une boucle sans fin

Deux branches qui se rouvrent l'une l'autre :

| Framework                    | Ce qui arrive                                                            |
| ---------------------------- | ------------------------------------------------------------------------ |
| Vue 3.5                      | arrêté après 100 passages, erreur levée                                  |
| React 19                     | avertissement « Maximum update depth exceeded », mais la boucle continue |
| Solid 1.9, Solid 2, Svelte 5 | pas d'arrêt en 300 montages (borne de l'essai)                           |

### Ce que cela donne pour CraftTS

CraftTS est seul dans sa case : l'effet s'exécute pendant le montage, comme dans Vue, mais le rendu n'a pas le droit de repartir, et rien n'est signalé. Trois sorties possibles, de la plus légère à la plus lourde :

1. **Signaler (façon C).** En développement, quand l'effet d'un bloc finit en ayant été atteint pendant sa propre exécution, le dire : quel bloc, et que la vue peut être fausse. Rien ne change en production. C'est cohérent avec le message d'erreur de cycle actuel.
2. **Laisser le rendu repartir (façon B).** Reprendre ce que fait Vue 3.6 sur le même noyau : après la fin de l'exécution, pour les seuls effets de rendu, avec la borne de 100 qui existe déjà.
3. **Lancer les effets après le montage (façon A).** C'est le choix le plus répandu, mais il change le moment où tout `craftEffect` s'exécute pour la première fois.

## 2. Une valeur gardée, restaurée pendant l'hydratation

Le cas : à la deuxième visite d'une page rendue par le serveur, le client relit `localStorage` pendant qu'il reprend le HTML. Le serveur n'avait pas cette valeur ; l'arbre du client diffère.

Rapport complet, avec les sources et les citations : `hydratation/rapport.md`.

### Ce que font les autres

Quatre façons de faire reviennent partout.

| Façon de faire                                                 | Qui                                                                                                   | Écart d'affichage | Donnée perdue                           |
| -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | ----------------- | --------------------------------------- |
| Le serveur connaît la valeur : cookie, état écrit dans la page | Nuxt `useCookie`, pinia-plugin-persistedstate sous Nuxt, `cookies()` de Next                          | non               | non                                     |
| La zone n'est rendue que dans le navigateur, ou en deux passes | `<ClientOnly>` (Nuxt, remix-utils), `dynamic(..., { ssr: false })`, `client:only`, drapeau au montage | non               | non                                     |
| La restauration attend la fin de l'hydratation                 | Zustand `skipHydration`, VueUse `initOnMounted`, Jotai, solid-primitives `hydrated`                   | non               | **oui**, à la première écriture précoce |
| Le framework répare l'écart                                    | Vue (avertit, puis ajuste le DOM), Svelte (répare texte et blocs), React (recrée la zone, signale)    | oui, réparé       | non                                     |

- La troisième façon est le correctif écarté ici, et elle a le même défaut ailleurs. Essai avec Zustand 5.1.1 : valeur gardée 5, un ajout avant `rehydrate()`, le stockage passe à 1.
- TanStack Query et Redux Persist l'évitent en ne branchant l'écriture vers le stockage qu'une fois la restauration finie. Cela ne règle pas les lectures : une garde ou une première requête voit encore une session vide.
- CraftTS fait aujourd'hui comme Vue : il recrée le morceau qui diffère et signale un `HydrationMismatchError` en développement. Son guide le décrit déjà (`guide/advanced/ssr-hydration.md`, « Structural identity and local recovery »).

### La seule façon qui règle l'affichage sans toucher aux données

React sépare ce que l'affichage voit pendant l'hydratation de ce que le magasin contient : `useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)`.

> The `getServerSnapshot` function is similar to `getSnapshot`, but it runs only in two situations: It runs on the server when generating the HTML. It runs on the client during hydration. (`reactjs/react.dev`, `src/content/reference/react/useSyncExternalStore.md`)

Zustand s'en sert dans son hook (`pmndrs/zustand`, `src/react.ts`) : le magasin est restauré dès sa création, et le rendu d'hydratation lit l'état initial.

```ts
React.useSyncExternalStore(
  api.subscribe,
  React.useCallback(() => selector(api.getState()), [api, selector]),
  () => selector(api.getInitialState()),
);
```

Essai : valeur gardée 5, le rendu d'hydratation affiche 0, un ajout pendant la fenêtre donne 6 en mémoire et dans le stockage, sans écart ni avertissement. L'écran passe ensuite de 0 à 6.

Cette séparation n'a été trouvée dans aucune bibliothèque de Vue, Svelte, Solid ou Angular.

### Ce que cela donne pour CraftTS

1. **Ne pas différer la restauration.** Les bibliothèques qui le font perdent la donnée de la même façon.
2. **Le comportement actuel est celui de Vue et de Svelte** : réparer, et le dire en développement. Ce n'est pas un défaut du moteur ; c'est le cas que toutes les documentations traitent par un conseil d'écriture.
3. **Écrire ce conseil dans le guide** : garder la valeur là où le serveur peut la lire, ou ne rendre que dans le navigateur la zone qui en dépend.
4. **Plus tard, si le besoin se confirme** : la séparation de React, pour les seules valeurs gardées. Dans un moteur à signaux, le point difficile est une valeur dérivée lue à la fois par l'affichage et par une garde.
