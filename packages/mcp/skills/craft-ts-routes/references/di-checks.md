# Route DI checks

Use `ComponentDepsOf` directly on the Craft component. A separate generated alias can become stale
and must not be used as the input to `RouteCheckedDI`.

```ts
import type { CanRun, RouteCheckedDI } from '@craft-ts/core';

type DetailDI = RouteCheckedDI<
  ComponentDepsOf<(typeof import('./detail'))['default']>,
  AppProvidedNames | 'FeatureStore',
  AppProvidedValues,
  'Detail'
>;
type _CanRunDetail = CanRun<DetailDI>;
```

For lazy components, `loadCraftComponent` carries the same inferred contract onto the route. Keep
one DI check in every `craftRoutes` file, including collections mounted through `loadChildren`.

## What discharges a requirement

- A Craft service leaves the proof by its **name** only (`provide{Name}()` in the app config, an
  ancestor route or the component). A provided value never discharges it, whatever its type.
- An Effect requirement is discharged by a provided **value** that carries every member of the
  service. An open value (`{}`, `object`, `Record<string, …>`, a weak type, a
  service's metadata) discharges nothing.
- A provider with no output still discharges its own name and no other: a service nobody provides
  stays refused (`Missing provider for the B service in path: "page". Fix: withProviders(() => [provideB()])`).
