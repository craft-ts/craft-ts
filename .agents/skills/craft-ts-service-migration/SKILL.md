---
name: craft-ts-service-migration
description: Guides one-way migration of existing Angular services to @craft-ts/core craftService patterns. Use when migrating @Injectable classes, inject(...), framework services, service tests, or route DI checks.
---

# craft-ts Service Migration

Use this skill when a task touches dependency injection, service architecture, or migration from an existing Angular codebase to `@craft-ts/core`.

## Target Architecture

- Application/domain services are authored with `craftService(...)`.
- Dependencies are implemented as Craft services or replaced with Craft APIs; runtime Angular DI adapters are not part of the target architecture.
- Components, route guards, resolvers, primitives, and other craft services consume generated `X()` helpers.
- Route DI checks rely on Craft service provider names.

## Migration Workflow

1. Inventory the current dependency:
   - Find `@Injectable`, `inject(...)`, constructor injection, `InjectionToken`, `HttpClient`, `Router`, `Dialog`, `Title`, and app-specific API services.
   - Turn an HTTP interceptor that adds a token, a locale or a base URL into `craftHttpClient({ name, baseUrl }, function* () { ... })`, with a second client without headers for sign-in.
   - Classify each dependency as authored business logic or an external/framework dependency that needs a Craft-native replacement.

2. Choose the right primitive:
   - State or context owned by a component, feature, or route ->
     `craftService({ name, providedIn: 'toProvide' }, function* () { ... })`.
     Mount `provideX()` at that owner; use `withProviders(inputs => [...])` when the
     configuration comes from component inputs. Consumers resolve `X()` without
     repeating those inputs.
   - Reusable logic composed by other services, where each invocation should
     have its own inputs and service context ->
     `craftService({ name, providedIn: 'function' }, function* (inputs) { ... })`.
     Each `X(inputs)` call creates a new context; it is not a cached component
     store. All values are ordinary call-site inputs; function services have
     no provider and cannot declare `$provided`.
   - App-wide singleton -> `providedIn: 'global'`, with no factory inputs.
   - A contract chosen by the mounting site -> `providedIn: 'abstract'`.
   - Replace framework dependencies with Craft APIs or migrate their required behavior into a Craft service.
   - If a dependency cannot be converted automatically, leave the source intact and report it for manual migration; do not generate an interop adapter.
   - Explicit root configuration, including a configured dependency of a
     global service -> `providedIn: 'manuallyProvidedAtRoot'`.

   Factory inputs follow the scope: `global` has none; `toProvide` and
   `manuallyProvidedAtRoot` accept only `$provided`; `function` accepts only
   call-site inputs; `abstract` has no concrete factory.

3. Preserve the public interface deliberately:
   - Expose the smallest useful Craft-native service surface.
   - Avoid pass-through wrappers around framework services.

4. Replace consumption sites:
   - In components/pages and craft service generators: use the generated `X()` helper, typically as `yield* X(...)`.
   - In guards/resolvers/route helpers: use craft helpers and keep thrown exceptions typed.
   - Remove direct Angular `inject(...)` and constructor injection from migrated code.

5. Update DI registration:
   - Add `provideX(...)` where the selected scope requires it.
   - For component-owned inputs, use `withProviders(inputs => [...])` to pass them once
     into a `toProvide` service.
   - Keep route-level providers close to the route that owns the instance.
   - Re-export cumulative route provider names only when child route files need them.

Component providers, before and after (`withComponentProviders` is removed;
`withProviders` takes a callback and builds one stable scope per instance):

```ts
// Before
craftComponent('Profile', t).pipe(withProviders([provideStore()]));
craftComponent('Profile', t).pipe(withComponentProviders(({ id }) => [provideCard({ id })]));
// After
craftComponent('Profile', t).pipe(withProviders(() => [provideStore()]));
craftComponent('Profile', t).pipe(withProviders(({ id }) => [provideCard({ id })]));
```

Primitive, app and route providers, before and after (the `providers` key is gone
from `state`, `query`, `mutation`, `asyncProcess`, `craftMethod`, `craftAppConfig`
and route definitions; `craftService({ providers })` is unchanged). Run
`craft-migrate-providers [files] --write` to rewrite them; it reports uncertain
cases (spread in `craftAppConfig`, route with providers in several places,
`withProviders` from another module, `loadCraftComponent` outside a route list)
as manual diagnostics:

```ts
// Primitive — Before
query('userQuery', { providers: [provideUserApi()], params: () => true, loader });
craftMethod({ name: 'save', providers: [provideLogger()] }, fn);
// Primitive — After (created lazily when `yield*` runs it)
query('userQuery', { params: () => true, loader }).pipe(withProviders(() => [provideUserApi()]));
craftMethod('save', fn).pipe(withProviders(() => [provideLogger()]));

// App — Before
craftAppConfig({ appStart: { Log }, providers: [provideX()] });
// App — After
craftAppConfig({ appStart: { Log } }).pipe(withProviders(() => [provideX()]));

// Route — Before
{ path: 'admin', ...loadCraftComponent(loader, [provideAdmin()] as const), handleExceptions }
// Route — After
craftRoute('admin', { ...loadCraftComponent(loader) }, handleExceptions).withProviders(() => [provideAdmin()]);
```

6. Refresh generated artifacts:
   - Keep route DI checks tied to the migrated Craft component with `ComponentDepsOf`.
   - Check route files mount Craft components with the unary `loadCraftComponent(loader)` (providers go through `craftRoute(...).withProviders(...)`) and keep per-route `RouteCheckedDI` checks.
   - If direct Angular tokens disappeared, remove them from `ProvidedValues`; prefer `never`.

## Route DI Rule

For migrated features, prefer:

```ts
type _CheckFeatureDI = RouteCheckedDI<
  ComponentDeps,
  AppProvidedNames,
  AppProvidedValues,
  'feature'
>;
type _CanRunFeature = CanRun<_CheckFeatureDI>;
```

Keep `ProvidedValues` limited to Craft service values. Migrate remaining framework-token dependencies before declaring a route migration complete.

## Oxlint Expectations

Ensure these rules are enabled for migrated projects:

- `craft-ts/prefer-craft-service`: blocks new `@Injectable` / `@Service` app services.
- `craft-ts/prefer-craft-http-client`: keeps HTTP access inside craft-compatible APIs.
- Route rules: `require-assert-exhaustive-route-exceptions`, `require-pending-component-di-check`, and `require-child-route-mount-check`.

## Review Checklist

- [ ] No new direct Angular `inject(...)` in app code.
- [ ] No new app-authored `@Injectable` service where `craftService` fits.
- [ ] Framework dependencies use Craft-native APIs or have a tracked manual migration diagnostic.
- [ ] Consumption sites use the generated `X()` helper.
- [ ] Route checks use provider names, with `ProvidedValues = never` after migration.
- [ ] Route DI checks derive dependencies with `ComponentDepsOf`.
- [ ] Tests use Craft service testing helpers and `CraftTestBed` where needed.

## When To Push Back

Push back when a change introduces a runtime Angular DI adapter, adds a pass-through `craftService` with no meaningful interface, or disables DI checks to avoid fixing provider registration.
