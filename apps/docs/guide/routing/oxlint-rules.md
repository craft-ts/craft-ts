# Oxlint rules

The rule set is not decoration: several checks in this documentation only work
because a rule generated or maintained the code they read. Others enforce the
architecture — no hidden runtime dependencies or direct transport calls — and most of them
**autofix**.

**Install them once** when you set up routing and type-safe DI.
**Then lean on the quick fixes** rather than writing the boilerplate by hand.

::: warning An Oxlint error is not a compile error
A missing autofix does not break the build. If you skip the quick fix after
changing route metadata, the exhaustiveness check may be missing. Run
`oxlint --fix` in CI so it stays in place.
:::

The plugin is exposed from `@craft-ts/dev-tools/oxlint-rules`.

## Keep the start check on {#unchecked-app-config}

`craft-ts/no-unchecked-app-config-outside-tests` is an error in the
`recommended` preset. `uncheckedAppConfig` makes `bootstrapCraft`,
`hydrateCraft`, `renderCraft` and `startCraft` accept a config without checking
its services. The rule reports every use of it from `@craft-ts/component`
outside test files: `*.spec.*`, `*.test.*`, and the `e2e` and `tests` folders.

```ts
// main.ts — refused
import { uncheckedAppConfig } from '@craft-ts/component/testing';

bootstrapCraft({ config: uncheckedAppConfig(appConfig) });
```

Pass the config itself, and provide what the type check reports as missing:

```ts
bootstrapCraft({ config: appConfig });
```

## Route app-local links through Craft

`craft-ts/prefer-craft-router-link` is enabled at `error` in the `recommended`
and `plainFrontend` presets, including generated apps. The demo application's client
source enables the same rule explicitly. It rejects app-relative `href` values
on Craft anchors so the router can capture and replay route changes.

Before — this native anchor reloads the document instead of using the app
router:

```ts
// ❌ app-local destination
a('hero-shop', { href: '/catalogue' }, 'Découvrir la boutique');
```

After — name the Craft route and let `CraftRouterLink` handle the navigation:

```ts
a('hero-shop', {}, 'Découvrir la boutique').pipe(
  CraftRouterLink({ to: 'catalogue' }),
);
```

Or name what the link does, and let its route answer with the address: see
[Named navigations](/guide/routing/named-navigations).

```ts
a('openShop', {}, 'Découvrir la boutique');
```

External destinations remain native links:

```ts
a(
  'documentation',
  { href: 'https://example.com/guide', target: '_blank' },
  'Documentation',
);
```

Static app-relative paths such as `'/catalogue'`, `'catalogue'`, `'./catalogue'`
and `'../catalogue'` are rejected. Absolute URLs, protocol-relative URLs,
fragment links, downloads, and `_blank` links are allowed. A dynamic `href` is
reported because Oxlint cannot tell whether it points inside or outside the
app; mark a deliberately native URL with `data-navigation: 'external'`.

There is no autofix: the author must map the destination to a declared Craft
route (including any route parameters). Use `CraftRouterLink` for anchor
navigation and `CraftRouter.navigate(...)` for navigation initiated by a
button or another action.

## Keep route state in Craft routing

`craft-ts/no-manual-craft-routing` is enabled at `error` in the `recommended`
and `plainFrontend` presets, including generated apps. It catches browser `location`
reads of `hash` and `pathname`, hand-parsed hash route checks, same-app writes
to `location.hash` or `location.href`, `location.assign(...)` / `replace(...)`
calls to app paths, URL-bearing `history.pushState` / `replaceState` calls, and
subscriptions to `popstate` or `hashchange`. These patterns implement route
matching, navigation, or history tracking outside `provideCraftRouter` and
`CraftRouterOutlet`.

Before — the service parses the route and changes it by editing browser history:

```ts
const sessionId = /^#\/sessions\/([^/]+)$/.exec(location.hash)?.[1];
history.pushState({}, '', `#/sessions/${nextSessionId}`);
```

After — declare the path parameter with the route, then use Craft's typed route
helpers and navigation API:

```ts
// In the route declaration:
{
  path: 'sessions/:sessionId',
  pathParams: { sessionId: sessionIdPathParam },
  // Route providers expose SessionIdParams to the page's services.
}

// In a routed service:
const sessionId = yield* SessionIdParams();
const router = yield* CraftRouter();
yield* router.navigate({
  to: 'sessions/:sessionId',
  params: { sessionId: nextSessionId },
});
```

The rule has no autofix: choosing a route and mapping parsed values to its
typed path or query parameters requires understanding the feature. It leaves
fragment links and ordinary `location.search` reads alone. Browser URL work
for a separate protocol (such as a worker or iframe) should remain behind that
protocol's boundary, rather than deciding which app page is active.

`craft-ts/prefer-craft-route-over-page-state` adds a softer warning at `warn`
in the `recommended` and `plainFrontend` presets. A string-valued `state('page', ...)`,
`state('currentPage', ...)`, `state('activePage', ...)`, or
`state('routePage', ...)` can duplicate the route table by storing which page
the URL already selects.

Before — local state selects which routed page is visible:

```ts
const page = yield* state('page', 'sessions');
```

After — declare both pages in `craftRoutes` and let the router activate one in
`CraftRouterOutlet()`:

```ts
import { CraftRouterOutlet, loadCraftComponent } from '@craft-ts/component';
import { craftRoute, craftRoutes } from '@craft-ts/core';

export const { appRoutes } = craftRoutes('app', [
  craftRoute('sessions', {
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./sessions-page')).then(
        (module) => module.SessionsPage,
      ),
    ),
  }),
  craftRoute('sessions/:sessionId', {
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./replay-page')).then((module) => module.ReplayPage),
    ),
  }),
]);

// In the application shell's template:
main(CraftRouterOutlet());
```

This is a review warning, not an error: names such as `page` can also mean
pagination or page-local UI state. Keep those states when they do not choose
the active route. The warning has no autofix.

### Cast a route parameter in its codec {#cast-a-route-parameter-in-its-codec}

A path segment and a query value reach the page as strings. A page that wraps the
read in `Number(...)` casts it by hand, where nothing can report a value that
does not cast: `Number('abc')` is `NaN`, and the page renders it.
`craft-ts/prefer-route-param-codec` is an error in the `recommended` and
`plainFrontend` presets. It reports `Number(...)`, `parseInt(...)`,
`parseFloat(...)`, `Number.parseInt(...)`, `Number.parseFloat(...)`,
`JSON.parse(...)` and `Boolean(...)` applied to a read of a `pathParams` or a
`queryParams` that still yields a string: directly (`yield* userId()`,
`yield* address.page()`), behind a `??`, or through a `const` bound to it. The
rule is typed: it recognises the read by the type the primitive gives it, not
by the name of the service, so it needs type information and leaves a read that
a codec already decoded alone.

Before — the service casts the segment where it reads it:

```ts
const userId = yield* userIdPathParam();
yield* query('userRequest', {
  params: function* () {
    return Number(yield* userId()); // ❌ craft-ts/prefer-route-param-codec
  },
  loader: function* ({ params }) {
    return yield* (yield* ElfServer()).user(params);
  },
});
```

After — the parameter declares the cast once, and the page reads a `number`:

```ts
const userIdPathParam = pathParams('userId', {
  codec: {
    decode: (raw: string): number | AnyCraftException => {
      const id = Number(raw);
      return Number.isSafeInteger(id)
        ? id
        : craftException({ _tag: 'INVALID_USER_ID', scope: 'parse' }, { raw });
    },
    encode: (id: number) => String(id),
  },
});

// In the service:
const userId = yield* userIdPathParam();
yield* query('userRequest', {
  params: function* () {
    return yield* userId();
  },
  loader: function* ({ params }) {
    return yield* (yield* ElfServer()).user(params);
  },
});
```

What a value that does not decode becomes depends on the primitive, so the
message names the one it found:

| Read of       | A value that does not decode                                                                                                                                                                                                                                              |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pathParams`  | Throws or returns a `craftException` from `decode`: the route's `handleExceptions` receives it (`PathParamDecodeError` for a throw) before the page runs. With a `fallbackValue`, the page gets the fallback and the exception stays on `hasException()` / `exception()`. |
| `queryParams` | `codec` and `fallbackValue` are both required: the state falls back to `fallbackValue` and the exception is listed in the `exceptions` of the `queryParams`. It never reaches a route handler.                                                                            |

The rule has no autofix: the codec belongs to the parameter's declaration, in
another file, and choosing what an invalid value means is yours to decide. A
`Number(raw)` inside the `decode` of a codec is the cast itself and stays.

## Choose the owner for query params {#query-params-owner}

`queryParams(...)` supports both a local URL state and a route-owned definition. Yield it directly
inside a service when that service owns the URL state. Put the call in a route's `queryParams` array
when the route owns the keys; `craftRoutes` returns a typed `${CapitalizeName}QueryParams` helper
for the page to read. The helper also types navigation to that route.

```ts
export const { contactsRoutes, ContactsQueryParams } = craftRoutes('contacts', [
  craftRoute('list', {
    ...loadCraftComponent(/* … */),
    queryParams: [
      queryParams('contacts', {
        state: { page: { fallbackValue: 1, codec: pageCodec } },
      }),
    ],
  }),
]);

// contacts-page.service.ts
const address = yield* ContactsQueryParams();
```

A route definition is created lazily when the route resolves it, so it can be declared inline at
module scope. A definition with `queryParamsHandling: ''` cannot be listed on a route because it
would replace other query keys.

## Use Craft state and computed values

`craft-ts/no-direct-craft-reactivity` is enabled at `error` in the `recommended`
and `plainFrontend` presets, including generated apps. It rejects imports of the
low-level `craftSignal` factory from `@craft-ts/core` and `ɵcomputed` from `@craft-ts/core/internal`. They
produce signal-shaped values without the lifecycle, naming, composition, and
runtime tracking provided by Craft primitives.

Before — aliasing the factories makes them look like general purpose signals:

```ts
import { craftSignal as signal } from '@craft-ts/core';
import { ɵcomputed as computed } from '@craft-ts/core/internal';

const count = signal(0);
const doubled = computed(() => count() * 2);
```

After — declare writable values with `state` and derived values with
`craftComputed` inside a Craft service:

```ts
import { craftComputed, craftMethod, craftService, state } from '@craft-ts/core';

const { Counter } = craftService(
  { name: 'Counter', providedIn: 'global' },
  function* () {
    const count = yield* state('count', 0, function* ({ update }) {
      yield* craftMethod('increment', () => update((value) => value + 1));
    });
    yield* craftComputed('doubled', function* () {
      return (yield* count()) * 2;
    });
  },
);
```

There is no autofix: the author must choose the owning service and its scope,
then expose the state methods and computed values that consumers need.

`craft-ts/prefer-craft-computed-for-reactive-array-length` is enabled at
`error` in the recommended preset, including generated apps. It keeps
array-derived presentation state inside the service that owns the reactive
array.

Before — a template decides whether a reactive list is empty or counts its
items:

```ts
hidden: function* () {
  return (yield* (yield* ReplayResumesViewModel()).messages()).length === 0;
},
heading: function* () {
  return plural(
    (yield* (yield* ReplayResumesViewModel()).derived()).length,
    'session',
  );
},
```

After — expose the boolean or count with `craftComputed` in the service, then
read that scalar in the template:

```ts
const hasNoMessages = yield* craftComputed('hasNoMessages', function* () {
  return (yield* messages()).length === 0;
});
const derivedSessionCount = yield* craftComputed(
  'derivedSessionCount',
  function* () {
    return (yield* derived()).length;
  },
);

hidden: function* () {
  return yield* (yield* ReplayResumesViewModel()).hasNoMessages();
},
heading: function* () {
  return plural(
    yield* (yield* ReplayResumesViewModel()).derivedSessionCount(),
    'session',
  );
},
```

There is no autofix because the owning service must choose the scalar API and
its name. Reading `.length` inside that service's `craftComputed` remains
valid.

`craft-ts/no-mutable-craft-service-closure-state` is enabled at `error` in the
`recommended` and `plainFrontend` presets, including generated apps. It rejects a local
service variable that a `craftExpose(...)` callback assigns, increments, or
mutates through a property. Those values persist between calls, but ordinary
JavaScript closures hide their updates from Craft's state graph.

Before — exposed actions mutate closure variables imperatively:

```ts
let watching: Lookup | undefined;
let pollRun = 0;

yield* craftExpose('watch', (lookup: Lookup) => {
    watching = lookup;
    pollRun += 1;
  });
```

After — declare the values with `state()` and make updates named insertions:

```ts
const watcher = yield* state(
  'watcher',
  { lookup: undefined as Lookup | undefined, run: 0 },
  function* ({ update }) {
    yield* craftMethod('start', (lookup: Lookup) =>
      update((current) => ({ lookup, run: current.run + 1 })),
    );
    yield* craftMethod('stop', () =>
      update((current) => ({ lookup: undefined, run: current.run + 1 })),
    );
  },
);

// The service exposes these insertions as watcher.start and watcher.stop.
```

Use the state's reactive value when scheduled work needs to read the current
watch target or generation. The rule has no autofix because the state shape and
its insertion API depend on the service's behavior. It reports direct writes
inside exposed callbacks; writes delegated to helper functions are outside its
static analysis.

### Only provable reads go inside a `craftComputed`

`craft-ts/no-craft-computed-side-effects` and
`craft-ts/prefer-computed-local-dependency` are both enabled at `error` in the
recommended preset, including generated apps, and they share one predicate: a
call is accepted inside a computed only when its type proves it is a read.
`prefer-computed-local-dependency` asks to move a dependency into the computed
that uses it only when that predicate accepts it there, so the two rules never
ask for opposite things.

A generator declared in the same file is judged by its body: it is accepted when
everything it calls is a proven read and it writes no variable outside itself.
An imported generator is still rejected, because its body is not read.

The evidence the predicate accepts:

- a reactive Craft read (`state`, `craftComputed`, a query reader, a component
  input, a `CraftServiceInput`), `settled(...)`;
- the synchronous core capabilities `CraftRouter()` and `CraftGlobalError()`;
- an `@craft-ts/i18n` translator built by `runtime.bind(dependency)`, and the
  reader it returns, when its type proves that the bound `dependency` is a
  reactive Craft read and that the message resolves no service (no DI-aware
  token).

Resolving any other service — abstract or concrete, by `Service()` or by a
shortcut such as `Store.count()` — is not proven: the resolution can
instantiate the implementation inside the computation, with transitive
dependencies such as a `craftEffect` or a write, and neither an abstract
contract nor a service's dependency map proves that it has none.

Before — rejected by `no-craft-computed-side-effects`, because
`HostLocale()` resolves a service inside the computation:

```ts
export const { Greeting, provideGreeting } = craftService(
  { name: 'Greeting', providedIn: 'toProvide' },
  function* () {
    const name = yield* state('name', 'Ada');
    yield* craftComputed('greeting', function* () {
      const locale = yield* HostLocale(); // ❌ resolves a service
      return `${locale}: ${yield* name()}`;
    });
  },
);
```

After — the service body resolves `HostLocale()` once and the computed reads
the value. `prefer-computed-local-dependency` accepts this form: it does not
ask to move a dependency that the computed rule cannot prove pure.

```ts
export const { Greeting, provideGreeting } = craftService(
  { name: 'Greeting', providedIn: 'toProvide' },
  function* () {
    const name = yield* state('name', 'Ada');
    const locale = yield* HostLocale();
    yield* craftComputed('greeting', function* () {
      return `${locale}: ${yield* name()}`;
    });
  },
);
```

A translation read in a computed is accepted when the translator is bound to a
reactive read:

```ts
const language = yield* state('language', 'en');
const t = runtime.bind(language);
const lines = yield* state('lines', [1, 2, 3]);
yield* craftComputed('summary', function* () {
  return yield* t('items', { count: (yield* lines()).length })(); // ✅
});
```

The same reader is rejected when `bind` received a generator that is not a
reactive Craft read (bind it to the `state` that holds the locale), or when the
message uses a DI-aware token: rendering it resolves that token's service, so
read the translation in a template binding instead. Neither rule has an
autofix; the diagnostic names the proof that is missing.

## Imported state and action references

`craft-ts/no-imported-state-actions` is enabled at `error` in the `recommended`
and `plainFrontend` presets. An imported mutable reference remains outside the current
component or service's dependency graph, even when used from a Craft callback.
Resolve its owner with `yield*` in the Craft factory and use the yielded value,
or pass the needed capability to a standalone helper as an explicit input.

Before — a helper closes over state and resource references imported from a
different module:

```ts
import { status, archive } from './shared-state';

export function removeSession(id: string) {
  status.set('Suppression…');
  archive.deleteSession.mutate(id);
}
```

After — pass the required actions from the caller's DI scope:

```ts
type RemoveSessionActions = {
  status: { set(value: string): void };
  deleteSession: { mutate(id: string): unknown };
};

export function removeSession(actions: RemoveSessionActions, id: string) {
  actions.status.set('Suppression…');
  actions.deleteSession.mutate(id);
}
```

The caller resolves `status` and `archive` through its Craft service or
component dependencies, then passes only the capabilities this helper needs.
Inside a service, use the yielded API directly. There is no autofix because the
right owner and lifetime are application decisions.

A boundary shortcut imported from `@craft-ts/core` and delegated with `yield*`,
such as `yield* CraftRandomRuntime.next()`, is accepted: it is the form
`prefer-boundary-shortcut` asks for. The same call without `yield*`, or on a
binding imported from another module, is still reported.

## Keep state writes yieldable

`craft-ts/no-state-facade` rejects a custom callable type that combines a
synchronous state reader with mutation methods such as `set` or `update`. That
shape hides the state's Craft owner and makes writes look like ordinary signal
mutations. Oxlint cannot choose the correct owner or execution boundary, so
there is no automatic fix; replace the facade manually.

Before — rejected: a local facade invents a second state API:

```ts
type StateFacade<T> = (() => T) & {
  set(value: T): void;
  update(change: (current: T) => T): void;
};
```

After — expose insertion methods from `state(...)` and yield their writes:

```ts
const counter = yield* state('counter', 0, function* ({ set, update }) {
  yield* craftMethod('set', set);
  yield* craftMethod('update', update);
});

yield* counter.set(1);
yield* counter.update((value) => value + 1);
```

For a synchronous platform callback, send one intent event and let the owning
state react with `on$()`; do not publish a mutable state facade to the rest of
the feature. `craft-ts/no-imported-state-actions` separately rejects mutation
calls made directly on imported bindings.

## Declare recurring resource triggers as streams

`craft-ts/no-recursive-craft-schedule` reports a scheduled callback that passes
itself back to `schedule(...)`. That pattern creates an imperative recurring
loop: the callback owns both the work and the decision to run again. When the
recurrence triggers a `query`, `mutation`, or `asyncProcess`, declare its cadence
as a stream and pass that stream as the resource's `method` instead.

Before — the callback manually schedules its next run:

```ts
const refreshAgain = () => {
  refreshRequested$.emit(++refreshCount);
  temporal.schedule(refreshAgain, REFRESH_EVERY_MS, {
    owner: 'session-archive',
  });
};
refreshAgain();
```

After — the stream declares when the query runs and the resource owns its
lifetime:

```ts
yield* query('sessions', {
    method: timer(0, REFRESH_EVERY_MS),
    loader: function* () {
      return yield* loadSessions();
    },
  });
```

Import `timer` from `@craft-ts/stream`. Its first value triggers the initial
load, and subsequent values trigger refreshes. The stream is stopped with the
resource owner. There is no autofix: Oxlint cannot infer whether the first run
is immediate or delayed, which value should be emitted as a request parameter,
or which resource should own the recurring work. See
[trigger a resource from a stream](/guide/reactivity/streams#trigger-a-resource-from-a-stream).

## Scope-matched craft service inputs

`craft-ts/require-craft-service-input-scope` is enabled at `error` in the
`recommended` and `plainFrontend` presets, including generated apps. It checks that a
service factory does not take inputs that its scope cannot own:

- `global` factories have no inputs;
- `toProvide` and `manuallyProvidedAtRoot` factories use only `$provided`;
- `function` factories use call-site inputs only; they have no provider for
  `$provided` configuration.

Before — a singleton's value depends on whichever consumer supplies it first:

```ts
craftService(
  { name: 'UserQuery', providedIn: 'global' },
  function* (inputs: { userId: CraftServiceInput<string> }) {
    // ...
  },
);
```

Use `function` when each call has its own inputs. Use a provider scope when
consumers should resolve one configured instance; in a component, pass its
inputs through `withProviders(callback)`:

```ts
craftService(
  { name: 'ProfileContext', providedIn: 'toProvide' },
  function* (inputs: { $provided: { profileId: CraftServiceInput<string> } }) {
    // ...
  },
);

Profile.pipe(
  withProviders(({ profileId }) => [
    provideProfileContext({ profileId }),
  ]),
);
```

The rule reads inline input types and local type aliases. TypeScript also
enforces the scope across aliases and service call sites, where the type system
knows which generated helper is being called. See
[service inputs](/guide/app/craft-service#service-inputs).

There is no autofix: choose whether the service owns shared component/route
state (`toProvide`) or should create a fresh context for each reusable call
(`function`). Pass provider configuration through `$provided`, or pass function
inputs directly to `X(...)`.

## Stable providers inside a dynamic scope

`craft-ts/prefer-stable-dynamic-providers` is enabled at `warn` in the
`recommended` preset, inherited by the `plainFrontend` preset and newly generated apps. It
is a warning on purpose: it only fires when the independence of a provider is
proven, and the rule never rewrites your code (no autofix).

A provider is proven independent when `then` and `else` of
`withDynamicProviders` declare it with the same text and the call does not read
the inputs. Such a provider does not depend on `when`.

Before — warned, `provideShared()` is rebuilt every time `when` changes:

```ts
Page.pipe(
  withDynamicProviders((input) => ({
    when: function* () {
      return (yield* input.userId()) === '1';
    },
    then: () => [provideShared(), provideService1()],
    else: () => [provideShared(), provideService2()],
  })),
);
```

After — declare it once, in the stable parent scope:

```ts
Page.pipe(withProviders(() => [provideShared()])).pipe(
  withDynamicProviders((input) => ({
    when: function* () {
      return (yield* input.userId()) === '1';
    },
    then: () => [provideService1()],
    else: () => [provideService2()],
  })),
);
```

Providers that differ between the branches, that read the inputs, or that sit
in a branch without a counterpart are left alone. Renamed and namespace imports
from `@craft-ts/component` are recognized.

## Fixed component provider lists

`craft-ts/require-fixed-component-provider-list` is enabled at `error` in the
`recommended` preset, inherited by the `plainFrontend` preset and newly generated apps.
It requires `withProviders` to receive a concise arrow returning a
literal array with fixed entries and order.

Before — rejected because the component's provider set can change:

```ts
Profile.pipe(
  withProviders(({ profileId }) =>
    enabled ? [provideProfileContext({ profileId })] : [],
  ),
);
```

After — keep the provider present and let its service consume reactive values:

```ts
Profile.pipe(
  withProviders(({ profileId }) => [
    provideProfileContext({ profileId, enabled }),
  ]),
);
```

Here `enabled` is a reactive reader accepted by the service's configuration.
Variables holding lists, block-bodied callbacks, spreads, conditional or logical
provider selection, and dynamically assembled lists (`map`, `filter`, `concat`)
are rejected. Reactive expressions inside provider arguments are allowed.
Renamed imports and namespace imports from `@craft-ts/component` are recognized;
unrelated local functions with the same name are ignored.

There is **no autofix**: the developer must choose which providers always remain
present. This is a local syntax guarantee for the declared list, not an analysis
of the implementation of each provider helper. See
[providers configured by component inputs](/guide/components/customization#providers-configured-by-component-inputs)
for the service and component example.

## Components typed by hand

`craft-ts/no-craft-component-return-type` is an error in the `recommended` and
`plainFrontend` presets, including generated apps.

Before — the annotation hides the template, and the contracts with it:

```ts
import type { CraftComponent, PropsFromFactory } from '@craft-ts/component';

// ✗ CraftComponent<Props> has no dependency contract, no exceptions, no heading need
export const Panel: CraftComponent<PropsFromFactory<() => never>> = PanelImpl;
```

After — seal the component instead:

```ts
import { sealComponent } from '@craft-ts/component';

// ✓ every contract is kept; only the template tree is dropped
export const Panel = sealComponent(PanelImpl);
```

Why: a check on a component typed this way, or on any component rendering it,
used to pass with a provider missing. The check now fails closed with a message, and the rule reports the annotation in
the editor first. An assertion (`… as CraftComponent<…>`) is reported the same
way.

`oxlint --fix` does not change a `CraftComponent<…>` annotation: removing it
is offered as a suggestion, because the developer chooses between the
inferred type and `sealComponent(...)`. An annotation written directly on a
`craftComponent(...)` call (piped or sealed) is still removed by `--fix`. See
[Composition boundaries](/guide/components/composition-boundaries).

## Generic component templates {#generic-component-templates}

`craft-ts/no-generic-craft-component` is an error in the `recommended` preset.
`craftComponent` reads the contract of its template once, so a type parameter
becomes `unknown` at every call.

Before — a row of any type is accepted:

```ts
// ✗ Row is unknown at each call
const Table = craftComponent('Table', <Row,>(inputs: TableProps<Row>) =>
  table([]),
);
```

After — the type parameters are inferred again at each call:

```ts
// ✓ Row follows the rows given to the table
const Table = craftGenericComponent(
  'Table',
  <Row,>(inputs: TableProps<Row>) => table([]),
  callProps,
);
```

The rule also reads a template declared as a `const` or a `function` in the same
file. It does not follow an imported template.

`oxlint --fix` only rewrites a component that is not exported and that its file
only calls. An exported component, a piped one or a sealed one is reported
without a fix: its consumers have to be read first, because a generic component
is a bare function, with no `.pipe(...)`. Declare its providers with the
`providers` option.

## Lazily loaded components in `deferNode`

`craft-ts/prefer-defer-node-pick` is an error in the `recommended` and
`plainFrontend` presets, including generated apps.

Before — the loader selects the component with `.then(...)`:

```ts
deferNode(
  ({ withRetry }) =>
    withRetry(import('./lazy-message')).then((module) => module.lazyMessage),
  { trigger: 'interaction', placeholder: () => p('Load') },
);
```

After — the loader returns the module, and `.pick` names the export:

```ts
deferNode(({ withRetry }) => withRetry(import('./lazy-message'))).pick(
  'lazyMessage',
  { trigger: 'interaction', placeholder: () => p('Load') },
);
```

Why: written in a template, the `.then` callback is checked after the call
around it has fixed its types. The loaded component then falls back to a
component with no contract, and the services it needs vanish from the
check of the parent (which now fails on it instead of passing). With `.pick`, the component is read from the module's type: its
contract reaches the parent, `'lazyMessage'` must be an export that is a Craft
component, and `props` must match its inputs.

`oxlint --fix` rewrites the call when the selection is `(m) => m.X`,
`(m) => m['X']` or `({ X }) => X` and the options are an object literal
without `resolve`. Otherwise the rule only reports: `resolve` needs the
loaded value itself, and `.pick` does not accept it.

## Component inputs with reserved names

`craft-ts/no-reserved-component-input-name` is enabled at `error` in the
`recommended` preset, inherited by the `plainFrontend` preset and newly generated apps.
A component call sends some keys to its root element instead of the component:
global DOM properties (`id`, `title`, `slot`, `hidden`, `lang`, `dir`, `class`,
`style`, …), every `data-*` and `aria-*` attribute, and DOM events (`error`,
`input`, `change`, `load`, `submit`, `focus`, …) along with their `onXxx` form.
An input declared with one of these names type-checks, but its value becomes an
attribute or an event listener of the root element and never reaches the
component — a provider configured from it by `withProviders` receives
nothing either.

Before — rejected because `title` and `error` never reach `Field`:

```ts
export const Field = craftComponent(
  'Field',
  (inputs: { title: Input<string>; error: Input<string> }) =>
    span([inputs.title, inputs.error]),
);
```

After — give each input a component-specific name:

```ts
export const Field = craftComponent(
  'Field',
  (inputs: { titleText: Input<string>; errorMessage: Input<string> }) =>
    span([inputs.titleText, inputs.errorMessage]),
);

// `title` remains available at the call site: it sets the root element's
// DOM attribute, as on any component.
Field({ titleText: 'Email', errorMessage: 'Required', title: 'Your email' });
```

The rule checks the inputs a `craftComponent(...)` factory declares (inline
types, destructured parameters, local type aliases and interfaces, and imported
types under typed linting), never the keys passed at a call site. The reserved
vocabulary is the one the `@craft-ts/component` runtime uses to split a call's
keys between the root element and the inputs. There is **no autofix**: the
diagnostic suggests a name prefixed with the component's name (`fieldTitle`),
but renaming an input also changes its callers, so choose the name yourself.

## Style modules imported with NodeNext

`craft-ts/style-file-boundary` is enabled at `error` in the recommended preset,
inherited by the `plainFrontend` preset and newly generated apps. A `*.style.ts` may
import another style module, so a design system can be split across several
files. Under `"moduleResolution": "NodeNext"` a relative import has to name the
JavaScript output — `./tokens.style.js` — and the rule accepts that spelling
when the import reaches a **typed** style module: a `tokens.style.ts` source (or
`.tsx`) or a `tokens.style.d.ts` declaration. `.mjs` maps to `.mts`/`.d.mts`
and `.cjs` to `.cts`/`.d.cts`, as in TypeScript.

The `.js` suffix alone proves nothing. If the import lands on a plain
`tokens.style.js`, the values the sheet imports lose their CraftTS token types:
TypeScript types them `any`, or infers whatever the JavaScript happens to
produce, so a sheet can spend a value the design system never declared. The rule asks TypeScript which file the import resolved to; without type
information it looks for the typed file TypeScript would substitute beside the
importing sheet.

Before — rejected because `./tokens.style.js` reaches only a plain JavaScript
file (or nothing):

```ts
// src/tokens.style.js — no tokens.style.ts, no tokens.style.d.ts
export const gap = unit.rem(1);

// src/card.style.ts
import { craftStyles, gap as gapProp } from '@craft-ts/style';
import { gap } from './tokens.style.js'; // ✗ untyped style module

export const card = craftStyles('card', { root: [gapProp(gap)] });
```

After — the import resolves to the typed source (a `tokens.style.d.ts` beside a
shipped `tokens.style.js` works the same way):

```ts
// src/tokens.style.ts
import { unit } from '@craft-ts/style';

export const gap = unit.rem(1);

// src/card.style.ts
import { craftStyles, gap as gapProp } from '@craft-ts/style';
import { gap } from './tokens.style.js'; // ✓ TypeScript reads tokens.style.ts

export const card = craftStyles('card', { root: [gapProp(gap)] });
```

`./tokens.style` and `./tokens.style.ts` stay accepted as before. There is
**no autofix**: write the `*.style.ts` source, or ship its declaration, yourself.

## Classes from another package's `/style` entry {#external-style-entries}

`craft-ts/no-raw-class` is enabled at `error` in the recommended preset,
inherited by the `plainFrontend` preset and newly generated apps. It accepts a class from
a project `*.style` module or from the `/style` entry of a CraftTS package
(`@craft-ts/ui/style`). A class taken from the `/style` entry of any other
package — `@acme/kit/style` — stays refused, even when
`craftStyle({ include: ['@acme/kit'] })` evaluates that package's sheets and the
class has CSS.

Loading the package's CSS does not make its classes part of the project's CraftTS
token and axis model. Bound directly, the class produces a look nobody can trace
back to the project's tokens and axes: its variants are not points of your axes,
its colours are not your theme's, and the next component that needs the same
styling cannot reuse it consistently. The diagnostic
(`externalStyleClass`) names the import and asks for a **local CraftTS adapter**:
a `*.style.ts` module in your project that re-expresses what you need with
`craftStyles`, your tokens (`cssVars`, the palette and scales) and your axes
(`defineStateAxis`, `when`).

Before — rejected because `kit.button` comes from an external `/style` entry:

```ts
// src/save.ts
import { button, craftComponent } from '@craft-ts/component';
import { kit } from '@acme/kit/style';

export const Save = craftComponent('Save', () =>
  button(
    'save',
    { type: 'button', class: [kit.button, kit.danger] }, // ✗ externalStyleClass
    'Save',
  ),
);
```

After — the project's tokens and axes, which the adapter spends:

<<< @/tests/snippets/guide/style/adapter/foundation.style.ts#foundation

The adapter, `kit.style.ts`, keeps only what the screen needs from the kit, and
turns the kit's `danger` modifier class into a point of the project's `tone`
axis:

<<< @/tests/snippets/guide/style/adapter/kit.style.ts#adapter

The component binds the adapter's class and sets the axis by attribute:

<<< @/tests/snippets/guide/style/adapter/save.spec.ts#after

There is **no autofix**: only you can decide which part of the package's styling
the project needs and which of its tokens and axes it maps to. Once nothing
binds the package's classes any more, its `include` entry in `craftStyle` can go
too.

## Presets and configuration

The recommended preset bans TypeScript assertions in authored Craft code;
`as const` stays allowed, since it only narrows a literal:

```ts
// oxlint.config.mts
import craftRules from '@craft-ts/dev-tools/oxlint-rules';
import { defineConfig } from 'oxlint';

export default defineConfig({
  extends: [craftRules.configs.recommended],
});
```

A preset names the plugin and its rules, so `extends` needs nothing else. To
choose the rules one by one, load the plugin and list them:

```ts
// oxlint.config.mts
import craftRules from '@craft-ts/dev-tools/oxlint-rules';
import { defineConfig } from 'oxlint';

export default defineConfig({
  jsPlugins: craftRules.configs.recommended.jsPlugins,
  rules: {
    'craft-ts/prefer-craft-template-blocks': 'error',
    'craft-ts/no-render-writes': 'error',
    'craft-ts/require-reactive-template-bindings': 'error',
    'craft-ts/require-settled-template-read': 'error',
    'craft-ts/no-craft-use': 'warn',
    'craft-ts/require-emit-output': 'error',
    'craft-ts/no-craft-service-return': 'error',
    'craft-ts/no-insertion-return': 'error',
    'craft-ts/no-mutable-craft-service-closure-state': 'error',
    'craft-ts/require-craft-service-input-scope': 'error',
    'craft-ts/no-craft-component-return-type': 'error',
    'craft-ts/prefer-defer-node-pick': 'error',
    'craft-ts/no-reserved-component-input-name': 'error',
    'craft-ts/require-craft-component-for-exported-node-factory': 'error',
    'craft-ts/no-raw-craft-router-url': 'error',
    'craft-ts/no-type-assertions-in-template': 'error',
    'craft-ts/no-explicit-craft-template-return-type': 'error',
    'craft-ts/no-extracted-craft-component-parts': 'error',
    'craft-ts/require-direct-craft-component-template': 'error',
    'craft-ts/no-generic-craft-component': 'error',
    'craft-ts/no-ephemeral-template-form-state': 'error',
    'craft-ts/require-form-for-input-action': 'error',
    'craft-ts/require-craft-fields-in-submitted-forms': 'error',
    'craft-ts/template-element-name-unique': 'error',
    'craft-ts/no-craft-computed-side-effects': 'error',
    'craft-ts/no-external-state-transition': 'error',
    'craft-ts/require-craft-method-for-yieldable-callback': 'error',
    'craft-ts/prefer-direct-yieldable-callback': 'error',
    'craft-ts/prefer-deep-yieldable-for-item': 'warn',
    'craft-ts/require-yieldable-reactive-read': 'error',
    'craft-ts/require-yieldable-template-method': 'error',
    'craft-ts/require-yieldable-insertion-write': 'error',
    'craft-ts/no-craft-service-component-same-file': 'error',
    'craft-ts/max-craft-declarations-per-file': 'error',
    'craft-ts/max-craft-component-lines': 'warn',
    'craft-ts/prefer-craft-http-transport': 'error',
    'craft-ts/no-injection-token': 'error',
    'craft-ts/require-primitive-derived-property': 'error',
    'craft-ts/no-reused-primitive-method': 'error',
    'craft-ts/no-async-await': 'error',
    'craft-ts/no-throw': 'error',
    'craft-ts/no-recursive-craft-schedule': 'error',
    'craft-ts/no-imperative-craft-resource-trigger': 'error',
    'craft-ts/no-attempt-params-replay': 'error',
    'craft-ts/no-imperative-craft-method-actions': 'error',
    'craft-ts/no-remote-work-in-craft-method': 'error',
    'craft-ts/no-type-assertions-in-resource-loader': 'error',
    'craft-ts/no-explicit-resource-loader-type': 'error',
    'craft-ts/no-explicit-craft-insertion-type': 'error',
    'craft-ts/prefer-insert-deep-yieldable': 'error',
    'craft-ts/no-imperative-template-action-chain': 'error',
    'craft-ts/no-dom-closest-in-template-handler': 'error',
    'craft-ts/prefer-query-params-for-filter-state': 'warn',
    'craft-ts/no-imperative-storage-in-craft-method': 'error',
    'craft-ts/no-imperative-storage-in-async-process': 'warn',
    'craft-ts/no-transition-actions': 'error',
    'craft-ts/require-craft-resource-trigger-yield': 'error',
    'craft-ts/no-early-read-in-component-inputs': 'error',
    'craft-ts/require-assert-exhaustive-route-exceptions': 'error',
    'craft-ts/require-craft-exception-handler': 'error',
    'craft-ts/require-catch-tag-exhaustive-reaction': 'error',
    'craft-ts/no-unchecked-app-config-outside-tests': 'error',
    'craft-ts/require-child-route-mount-check': 'error',
    'craft-ts/require-lazy-load-with-retry': 'error',
    'craft-ts/global-exception-registry-match': 'error',
  },
});
```

What each rule does:

- `craft-ts/prefer-craft-template-blocks`: keeps `craftComponent(...)` templates declarative by rejecting ternaries, boolean logical expressions, negations, and imperative control flow; nullish value fallbacks remain valid. Use `ifNode(...)`, `matchNode.exhaustive(...)`, `forNode(...)`, or `deferNode(...)` for render control flow
- `craft-ts/require-craft-computed-for-dynamic-template-lookup`: rejects dynamic object or array lookups in a Craft template when the lookup key comes from a reactive member; move the lookup to a named `craftComputed()` in the component's service and bind that value directly
- `craft-ts/no-render-writes`: rejects detectable `set()`, `update()`, and `mutate()` calls in component templates and render bindings while allowing DOM event and `onXxx` output callbacks
- `craft-ts/no-external-state-transition`: rejects generic `replace`, `set`, `update`, or `patch` calls on a value returned by Craft `state(...)` outside its state insertion. Put the transition behind a named state method that accepts intent and computes the next value internally.
- `craft-ts/no-external-state-mutator`: rejects storing a `state(...)` insertion mutator (`set`, `update`, `patch`, `reload`, `cancelLoading`, or `reset`) in a variable or property declared outside that insertion. Keep the capability private and expose a named method that calls it; aliases and destructured context bindings are followed.
- `craft-ts/no-imported-state-actions`: rejects mutable actions on imported bindings, including inside Craft callbacks. Resolve the owner through Craft DI and pass the needed capability as an explicit function input; the rule has no autofix. The `@craft-ts/core` boundary shortcuts delegated with `yield*` are accepted.
- `craft-ts/no-state-facade`: rejects custom callable state types that combine a synchronous mutation method with a reader. Expose state operations through a `state(...)` insertion and delegate writes with `yield*`.
- `craft-ts/require-reactive-template-bindings`: requires signals, named Craft values, and component inputs to be read inside granular binding callbacks instead of during VNode construction; also keeps derived helper calls, data transformations, composed text and calculations out of those bindings. Static values, Craft readers, presentation conversions, message-catalog interpolation, renderer calls, and event/output callbacks remain valid.
- `craft-ts/require-settled-template-read`: rejects raw Craft async results rendered without an explicit state read. Bind `settledValue` so TypeScript can check loading and exception boundaries.
- `craft-ts/no-craft-use`: warns when `craftUse(...)` appears outside a test file. In business code, prefer a named Craft primitive and `yield*` in its generator. Keep `craftUse` for synchronous test boundaries, including focused tests of a generator. `craftUse(emitOutput(...))` is accepted: a listener or a subscriber that cannot be a generator has no other way to run an output.
- `craft-ts/require-emit-output`: requires a component output to be run with `yield* emitOutput(output, ...args)`. A direct call drops a generator or `craftMethod` handler without running it. The rule autofixes a call statement inside a generator and adds the import; elsewhere make the handler a generator, or use `craftUse(emitOutput(output))` in a listener or subscriber that cannot be one. It needs type information.
- `craft-ts/no-craft-service-return`: forbids returning a value from a `craftService` factory. Its API is assembled from the named values yielded by its generator; use `yield* craftPrivate(...)` for primitives that should stay internal, and `craftExpose(name, value)` for standalone values that belong in the API. The rule autofixes simple returned objects whose properties already match yielded primitive names.
- `craft-ts/no-insertion-return`: requires every insertion — the insertion arguments of `state`, `query`, `mutation`, `asyncProcess`, `queryParams`, `insertSelect`, `insertByIdentifierQuery`, the form insertions and `craftStateMachine`, and the members of `insertStatePipe`, `insertQueryPipe`, `insertQueryParamsPipe`, `insertStateMachinePipe` and `craftPipe` — to be a generator function that never returns. The one exception is an arrow whose whole body is a call to `craftPipe` from `@craft-ts/core`: `(context) => craftPipe(context, a, b)`. Like a `craftService` factory, an insertion exposes the named primitives it yields (`yield* craftMethod('name', …)`, `yield* craftComputed('name', …)`, `yield* craftExpose('name', value)`); `yield* on$(…)` listeners are never exposed. The rule autofixes a final `return { x, y }` whose properties already match yielded primitive names; the `craft-migrate-insertions` codemod converts insertions that return an object. See [Insertions expose what they yield](#insertions-expose-what-they-yield).
- `craft-ts/no-mutable-craft-service-closure-state`: rejects writes to service-local variables from direct `craftExpose(...)` callbacks, including assignments, increments, and property assignments. Declare persistent values with `state(...)` and expose transitions through its insertion; helper-delegated writes are outside this rule's static analysis.
- `craft-ts/no-duplicate-craft-service-exposure`: requires each public key in a `craftService` to occur once, including keys created by named utilities such as `state(...)` and keys created by `craftExpose(...)`. Remove a duplicate exposure or choose a distinct key for a standalone value; the rule does not autofix because removing an API key can affect consumers.
- `craft-ts/no-reexposed-craft-service-utility`: forbids passing a locally declared, publicly yielded utility result back to `craftExpose(...)` under a different key. The utility is already available by its declared key; remove the redundant call and keep the existing key. The rule does not autofix.
- `craft-ts/require-craft-service-input-scope`: keeps global services input-free, limits provider-scoped services to `$provided`, and checks function-scoped inputs. TypeScript also rejects invalid service-helper bindings at call sites.
- `craft-ts/prefer-direct-craft-service-exposure`: reports `craftExpose(...)` wrappers that repeat a yielded service's name, a named primitive result, or a member a primitive's insertion already exposes (`yield* craftMethod('setSearchInput', …)` in `state(...)`), including when the member is renamed; keep the existing nested path (for example, `View.searchInput.setSearchInput`). It also reports a member destructured from a yielded service only to be exposed again: expose it from the shortcut with `craftExpose('save', View.save)`, or yield `View.count()` when the member is a reader (calling a shortcut runs a method). It forbids `craftExpose` inside supported primitive declarations or callbacks, except at the top level of an insertion (`yield* craftExpose('name', value)`), which is how an insertion exposes a value that is not a named primitive. Keep `craftExpose` for standalone or computed values.
- `craft-ts/prefer-craft-computed-for-reactive-generator`: reports a zero-argument generator exposed as a service value when its only statement returns a value derived from a `yield*` read. Declare that value with `yield* craftComputed(name, function* () { ... })`; parameterized generators and multi-step workflows are unaffected.
- `craft-ts/prefer-craft-computed-for-reactive-array-length`: reports `.length` reads from reactive array readers in consumers. Expose a boolean or count through `craftComputed` in the owning service; `.length` inside that computed is allowed, and no autofix is offered because the scalar API needs a domain-specific name.
- `craft-ts/prefer-computed-local-dependency`: reports a dependency yielded outside a `craftComputed` when every use of that dependency is inside that computed and `craft-ts/no-craft-computed-side-effects` would accept it there (a reactive read, `CraftRouter()`, `CraftGlobalError()`, a proven i18n reader — see [Only provable reads go inside a `craftComputed`](#only-provable-reads-go-inside-a-craftcomputed)). Yield it in a generator callback there so the computed records its own dependency; no autofix is offered because the callback may need to become a generator. A service whose resolution is not proven pure stays resolved by the enclosing body.
- `craft-ts/require-craft-component-for-exported-node-factory`: requires an exported function that directly returns a Craft node, such as `button(...)`, to be declared with `craftComponent(...)` so Craft directives and composition remain available. It also reports any function, exported or not, that places a parameter annotated `CraftNodeChildren`, `CraftNodeChild` or `unknown` in a template: the annotation erases what the content needs (see [A layout takes its content through a slot](#layout-content-slot))

### Declare only `state` inside an insertion {#primitive-in-insertion}

`craft-ts/require-primitive-context` (an error in `recommended`) also fails a
primitive declared **inside the insertion callback** of another primitive: the
third argument and following ones of `state`, `query`, `mutation`,
`asyncProcess` and `queryParams`, or the callback of an `insert*` helper. `state`
is the only primitive an insertion may declare, and `craftPipe`, which composes
the insertion it sits in, is not a declaration.

A primitive born in an insertion lives and dies with its host and is invisible
to the rules that read the service level (`prefer-query-params-for-filter-state`,
`actions-only-from-gestures`): it escapes them, it does not satisfy them.

Before — a query declared in the insertion of a state:

```typescript
yield* state('search', '', function* ({ state: current }) {
  // ❌ 'query(...)' is declared inside the insertion of 'state(...)'
  yield* query('results', { params: () => current(), loader: findResults });
});
```

After — the query is declared at the service level and reads the state; a cache
is covered per key with `identifier` and `insertQueryCache`:

```typescript
const search = yield* state('search', '');
yield* query(
  'results',
  { params: search, identifier: (term) => term, loader: findResults },
  insertQueryCache({ staleTime: 60_000 }),
);
```

There is no autofix: moving the declaration changes where the primitive lives, so
the developer chooses. Sharing entities **across** keys is not a per-key cache:
declare an entity cache in a service and let each query feed and read it
([Sharing entities between queries](/guide/state/server-state#sharing-entities-between-queries)).

### Keep state insertion mutators private

A state insertion receives runtime capabilities such as `set`, `update`, and `reset`. They are private to that insertion: storing one in a service or module variable lets code call the setter outside the owning insertion and bypasses the state API. `craft-ts/no-external-state-mutator` is enabled at `error` in the `recommended` and `plainFrontend` presets. It follows renamed destructuring (`{ set: write }`), rest/computed context reads, factory aliases (`const makeState = state`), and statically known object/array aliases. There is no autofix because the intended public method name and event boundary are domain-specific.

Before — the setter escapes through an external binding or array:

```ts
let setSession: ((value: boolean) => unknown) | undefined;
const setters: ((value: boolean) => unknown)[] = [];

state('loggedIn', false, function* ({ set }) {
  // ❌ craft-ts/no-external-state-mutator
  setSession = set;
  setters.push(set);
});
```

After — keep the setter in the insertion and expose intent through a named method:

```ts
state('loggedIn', false, function* ({ set }) {
  yield* craftMethod('signIn', () => set(true));
  yield* craftMethod('signOut', () => set(false));
});
```

Calling a mutator from an internal listener or named method remains valid; returning the raw capability from a published wrapper does not. The rule follows writes to statically known local containers when they later escape, and writes such as `push`, `unshift`, and insertion via `splice` to known external arrays. It keeps an alias when an overwrite might not run and analyzes nested function bodies separately from declaration order. It does not infer retention by arbitrary calls or prove values across module boundaries. `oxlint --fix` does not rewrite these violations.

### Insertions expose what they yield

`craft-ts/no-insertion-return` keeps one insertion syntax. An insertion is a
generator function of the primitive's context; its API is what it yields,
exactly like a `craftService` factory. Returning an object, or writing the
insertion as an arrow function that does not return a generator, fails at
runtime with an error naming this rule. `(context) => craftPipe(context, a, b)`
is accepted: `craftPipe` returns the generator.

Before — the insertion returns its API:

```js
// ❌ craft-ts/no-insertion-return: an insertion must be a generator
state('counter', 0, ({ update, set }) => ({
  increment: () => update((count) => count + 1),
  reset: on$(reset$, () => set(0)),
}));

// ❌ craft-ts/no-insertion-return: an insertion cannot return
state('counter', 0, function* ({ update }) {
  const increment = yield* craftMethod('increment', () =>
    update((count) => count + 1),
  );
  const decrement = yield* craftMethod('decrement', () =>
    update((count) => count - 1),
  );
  return { increment };
});
```

After — yield the named primitives the insertion exposes; listeners are
yielded too, and never exposed:

```ts
state('counter', 0, function* ({ update, set }) {
  yield* craftMethod('increment', () => update((count) => count + 1));
  yield* craftPrivate(craftMethod('decrement', () => update((count) => count - 1)));
  yield* on$(reset$, () => set(0));
});
```

`oxlint --fix` removes a final `return { x, y }` when each property is the
shorthand of a binding `const x = yield* <primitive named 'x'>`, and wraps the
named primitives that were not returned in `craftPrivate(...)`. Any other
return (a renamed key, a member flattened from another primitive, a value that
is not a named primitive) needs a choice: yield it with
`craftExpose('name', value)`, or rename the primitive. A non-generator
insertion is reported without a fix; run the `craft-migrate-insertions`
codemod, which rewrites the former object syntax.

### Keep `craftService` exposure keys unique

Named utilities yielded directly from a `craftService` are already exposed
under their declared name. `craftExpose` also adds a public key, so the same
key must not be used by another utility or another `craftExpose` call.

This rule catches **key collisions**, even when the values are different. The
next rule catches the other case: exposing the **same yielded utility** again
under a different key. Both checks protect the service API, but they diagnose
different mistakes.

Before — `expanded` is exposed by `state(...)` and then exposed again:

```ts
const expanded = yield* state('expanded', false);

// ❌ `expanded` is already a public service key
yield* craftExpose('expanded', expanded);
```

After — yield the primitive once; the service exposes it under `expanded`:

```ts
yield* state('expanded', false);
```

The rule also catches duplicate standalone keys:

```ts
// ❌ both values claim the same public key
yield* craftExpose('format', formatDate);
yield* craftExpose('format', formatCurrency);

// ✅ each value has its own key
yield* craftExpose('formatDate', formatDate);
yield* craftExpose('formatCurrency', formatCurrency);
```

### Do not re-expose a declared service utility

`no-duplicate-craft-service-exposure` catches repeated keys. This rule catches
re-exporting the same utility under a different key: a public utility yielded
from `state`, `query`, `mutation`, or another named primitive already has an
API path, so adding an alias with `craftExpose` creates a redundant second
path.

Before — the local variable is the already-public `state('language')` utility:

```ts
const language = yield* state('language', 'en');

// ❌ creates a second path to the same utility
yield* craftExpose('locale', language);
```

After — keep the primitive's public `language` key:

```ts
yield* state('language', 'en');
```

Neither rule offers `oxlint --fix`: removing or renaming a key can change the
service API, so the author must choose the intended public name and update its
consumers.

### Avoid flattening primitive members with `craftExpose`

Members a named primitive's insertion yields are already available below that
primitive in the service API. Re-exporting one with `craftExpose` creates a
second, flat access path and can make the two paths drift apart.

Before — the method is already available through `searchInput`:

```ts
const searchInput = yield* state('searchInput', '', function* ({ set }) {
  yield* craftMethod('setSearchInput', (value: string) => set(value));
});

// ❌ duplicates searchInput.setSearchInput on the service API
yield* craftExpose('setSearchInput', searchInput.setSearchInput);
```

After — keep the member under its primitive and update consumers to use that
path:

```ts
const searchInput = yield* state('searchInput', '', function* ({ set }) {
  yield* craftMethod('setSearchInput', (value: string) => set(value));
});

yield* View.searchInput.setSearchInput(value);
```

The rule catches these members even when the first `craftExpose` argument
renames them. It also catches methods and properties returned by `query`,
`mutation`, `asyncProcess`, and `queryParams`. It only reports when the
matching member is yielded by the primitive's insertion and the
primitive is publicly yielded. `oxlint --fix` does not rewrite this: update
consumers to the nested path, then remove the redundant `craftExpose` call.

Small node factories are valid when they stay private to the file:

```ts
function filterButton(filter: TodoFilter, label: string) {
  return button('todoFilterButton', { type: 'button' }, label);
}
```

Once the function is exported, use a Craft component so directives and
composition can be applied at the module boundary:

```ts
// ❌ craft-ts/require-craft-component-for-exported-node-factory
export function filterButton(filter: TodoFilter, label: string) {
  return button('todoFilterButton', { type: 'button' }, label);
}

// ✅
export const FilterButton = craftComponent(
  'FilterButton',
  ({
    label,
  }: {
    readonly filter: Input<TodoFilter>;
    readonly label: Input<string>;
  }) => button('todoFilterButton', { type: 'button' }, label),
);
```

The rule also follows named exports such as `export { filterButton }` and
checks exported arrow functions.

#### A layout takes its content through a slot {#layout-content-slot}

A node carries in its type the services, loading states and exceptions of what
it contains. A parameter annotated `CraftNodeChildren` accepts any node and
remembers none of this, so the application compiles without the provider that
the content needs. The same rule therefore reports a function that frames content
received this way, even when it is private to the file:

```ts
// ❌ craft-ts/require-craft-component-for-exported-node-factory
function page(heading: string, body: CraftNodeChildren) {
  return section([h1(heading), body]);
}

page('Cart', p(Cart.total)); // Nothing reports a missing provideCart()
```

Declare a component with a `ContentSlot`, and pass the content with
`content(() => …)`:

```ts
// ✅
const Page = craftComponent(
  'Page',
  (inputs: { readonly heading: Input<string>; readonly body: ContentSlot }) =>
    section([h1(inputs.heading), renderContent(inputs.body)]),
);

Page({ heading: 'Cart', body: content(() => p(Cart.total)) });
```

A generic parameter is not a way out: the element helpers check their children
with a conditional type, which TypeScript cannot resolve inside a generic
function. See [content projection](/guide/components/content-projection).

The rule follows a type alias or an interface declared in the same file, not an
imported one, and it does not read return annotations. Let TypeScript infer the
return type of a function that builds nodes: `(): CraftNodeChildren` erases the
same information.

- `craft-ts/no-type-assertions-in-template`: forbids `as ...` and angle-bracket type assertions in Craft templates (`as const` is allowed); fix the type in the component's service or expose a correctly typed derived value
- `craft-ts/no-explicit-craft-template-return-type`: forbids explicit return annotations on render callbacks inside `craftComponent(...)`. A broad annotation such as `(): CraftNodeChildren` widens the concrete node type, breaks dependency and type-safe DI inference, and can surface as a runtime error. Let the callback return type be inferred:

  ```ts
  const pendingStatusMessage = (message: string) => p(message);

  // Fragments omit the `asyncSlot` ancestor that `asyncStateNode` requires.
  // ❌ The annotation erases the concrete node/dependency information.
  asyncStateNode(users, {
    loading: (): CraftNodeChildren => pendingStatusMessage('Loading…'),
    reloading: (): CraftNodeChildren => pendingStatusMessage('Reloading…'),
  });

  // ✅ The concrete `p(...)` node stays visible to Craft's inference.
  asyncStateNode(users, {
    loading: () => pendingStatusMessage('Loading…'),
    reloading: () => pendingStatusMessage('Reloading…'),
  });
  ```

  The rule is autofixable with `oxlint --fix`. Return annotations on DOM event
  and output callbacks remain allowed because those callbacks do not produce
  rendered children.

- `craft-ts/no-extracted-craft-component-parts`: requires the function passed to
  `craftComponent(...)` to stay inline. Keeping it at the component boundary
  preserves contextual type inference and makes the component's behaviour
  readable in one place.

  Before — an extracted `ReviewTemplate` hides the component's
  two halves behind names at the call site:

  ```ts
  // ❌ craft-ts/no-extracted-craft-component-parts
  const ReviewTemplate = craftTemplate(({ decide }) =>
    div([button({ click: decide }, 'Review')]),
  );

  export const ReviewApp = craftComponent('ReviewApp', ReviewTemplate);
  ```

  After — keep a concise template lambda in the component call:

  ```ts
  // ✅
  export const ReviewApp = craftComponent('ReviewApp', () =>
    div([button('review', { type: 'button' }, 'Review')]),
  );
  ```

  The rule only rejects an identifier in the template argument position. The
  direct concise arrow is the supported form for a component template; use the
  returned node expression inline so `craftComponent(...)` can contextually
  type it.

- `craft-ts/require-direct-craft-component-template`: requires the third
  argument to `craftComponent(...)` to be a concise arrow function whose body
  directly constructs a template node or node array. Keep service setup,
  destructuring, aliases, and other statements outside the component template;
  expose the values the template needs through its view API. The lambda's
  parameters may be named inputs, but may not destructure them. Render and
  event callbacks inside the returned tree are unaffected.

  Before — the component factory resolves a service, destructures its result,
  and only then builds the template:

  ```ts
  // ❌ craft-ts/require-direct-craft-component-template
  const PixelArt = craftComponent(
    'PixelArt',
    function* () {
      const { cells, renderedPixelGrid } = yield* PixelArtView();
      return section({ class: example.card }, [
        button('clear', { click: cells.clearAll }, 'Clear'),
        div({ class: pixel.grid, role: 'grid' }, renderedPixelGrid),
      ]);
    },
  ).pipe(withProviders(() => [providePixelArtView()]));
  ```

  After — return the `section(...)` directly and read each value where it is
  used. This form assumes `PixelArtView` exposes those members on its view API:

  ```ts
  // ✅
  const PixelArt = craftComponent(
    'PixelArt',
    () =>
      section({ class: example.card }, [
        button('clear', { click: PixelArtView.cells.clearAll }, 'Clear'),
        div(
          { class: pixel.grid, role: 'grid' },
          PixelArtView.renderedPixelGrid,
        ),
      ]),
  ).pipe(withProviders(() => [providePixelArtView()]));
  ```

- `craft-ts/no-ephemeral-template-form-state`: forbids `let` / `const` / `var` in a `craftComponent(...)` or `craftDirective(...)` template. Component templates now return their node tree directly, so state and derived values belong in a view service; directive generator templates must also avoid render-local state because they can rerun.
- `craft-ts/require-form-for-input-action`: rejects a button's direct `mutate(...)` or `method(...)` call when it consumes an input-bound value, including through a local record or variable; use `insertForm`, `insertFormAttributes`, and `insertFormSubmit` for mutation-backed forms, then submit a native `form(...)` with a `type: 'submit'` button
- `craft-ts/require-craft-fields-in-submitted-forms`: rejects handwritten text draft bindings in a locally submitted form, when the rule can see the form, its `preventDefault()` submit handler, and the control's `value` + input handler in the same template. Use [a Craft field binding](/guide/forms/#local-submit-without-a-mutation). It does not infer a third-party form's behavior or follow children into other components. No autofix: the model and submit contract must be chosen by the author.
- `craft-ts/template-element-name-unique`: requires named HTML helpers to use a static, unique local name within a component; use the object-first helper form for unnamed elements such as `p({ id: 'hint' }, ...)`
- `craft-ts/no-craft-computed-side-effects`: forbids writes, asynchronous work and unproven service resolution inside `craftComputed`; only reactive reads, `settled(...)`, the synchronous core capabilities and proven i18n readers are allowed (see [Only provable reads go inside a `craftComputed`](#only-provable-reads-go-inside-a-craftcomputed)). The graph-wide counterpart is [`assertCraftComputedPure`](/guide/testing/architecture#assertcraftcomputedpure).
- `craft-ts/no-direct-craft-reactivity`: rejects importing `craftSignal` or `ɵcomputed` from a Craft core module; use `state`, `craftComputed` and the other Craft primitives
- `craft-ts/no-craft-service-component-same-file`: forbids declaring `craftService(...)` and `craftComponent(...)` in the same file; a route-level service provider combined with a lazy-loaded component can break lazy loading, so keep them in separate files
- `craft-ts/max-craft-declarations-per-file`: reports the third and subsequent `craftComponent(...)`, `craftService(...)`, or `craftDirective(...)` declaration of the same kind in a file; keep Craft entities split across focused files
- `craft-ts/max-craft-component-lines`: reports a file that declares a `craftComponent(...)` once it exceeds **700 non-import lines** (`import` statements and blank lines are not counted, so a component with many dependencies is not penalized for its import block). A file this long usually mixes business logic, view logic, and markup that could live in separate, independently testable units:

  ```ts
  // ❌ craft-ts/max-craft-component-lines
  // review-app.ts — 3894 lines: filtering, sorting, diff computation,
  // pagination, and the full markup tree inlined in one component.
  export const ReviewApp = craftComponent(
    'ReviewApp',
    function* (inputs: { readonly subjects: Input<Subject[]> }) {
      const filtered = yield* craftComputed(
        'filtered',
        () => /* 80 lines */ [],
      );
      const diff = yield* craftComputed(
        'diff',
        () => /* 150 lines of diffing */ null,
      );
      // …dozens more computeds and craftMethods…

      return div(
        {},
        /* a thousand-plus lines of markup for the filter bar, the diff
           viewport, the review card list, and the pagination controls */
      );
    },
  );

  // ✅ Business logic moves to a craftService; independent template
  // regions become their own craftComponent, each testable and readable
  // on its own.
  export const { ReviewFilters } = craftService(
    { name: 'ReviewFilters', providedIn: 'global' },
    function* () {
      yield* craftExpose(
        'filter',
        (subjects: Subject[], criteria: FilterCriteria) => /* … */ [],
      );
    },
  );

  export const SubjectDiffViewport = craftComponent(
    'SubjectDiffViewport',
    ({ subject }: { readonly subject: Input<Subject> }) => div({} /* … */),
  );

  export const ReviewApp = craftComponent(
    'ReviewApp',
    function* (inputs: { readonly subjects: Input<Subject[]> }) {
      const { filtered } = yield* ReviewAppView(inputs);

      return div(
        {},
        forNode(filtered, (subject) => SubjectDiffViewport({ subject })),
      );
    },
  ).pipe(withProviders(() => [provideReviewAppView()]));
  ```

  Set a project-specific threshold with `['warn', { max: 600 }]` if 700 lines is
  still too generous for your team.

- `craft-ts/no-injection-token`: forbids authored `InjectionToken` contracts; declare them with `craftService({ name, providedIn: 'abstract' }, abstract<Contract>())`
- `craft-ts/prefer-craft-http-transport`: forbids direct `fetch()` and `XMLHttpRequest` because they bypass typed responses and exceptions, tracing, cancellation, and the architecture graph; use `query()` for reads or `mutation()` for writes with `CraftHttpClient`, or `CraftBinaryHttpClient` for raw binary bodies

### `require-server-function-codec`

Client-exposed server functions declare a schema on both sides of the
transport: the input schema decodes and validates the incoming value, and the
output schema validates the result before it is encoded for the client. These
contracts also let scenario catalogs encode deterministic recipe mocks.

**Before — a boundary whose input or result shape is implicit:**

```typescript
serverFunction('orders.list', inputSchema, { exposure: 'client' });
```

**After — both transport directions have a declared schema:**

```typescript
serverFunction('orders.list', inputSchema, {
  exposure: 'client',
  output: ordersSchema,
});
```

The rule reports the missing input decoder or output encoder separately. There
is no automatic fix because choosing the correct schema is a domain decision.
An opaque third-party protocol may set `codecExemption` to a specific reason
and handling location; vague or empty exemptions fail lint.

- `craft-ts/require-primitive-derived-property`: requires a `computed`, `craftComputed`, or `craftMethod` that depends on one local primitive in the same component/service to be defined in that primitive's insertion, including directly yielded named values and methods. There is no autofix: the reads become `yield*` reads of the insertion context, and the consumers follow the new path. For example, move `yield* craftMethod('increment', function* () { yield* count.increment(); })` into the `count` insertion and expose its method directly.
- `craft-ts/no-reused-primitive-method`: requires an exposed primitive insertion method to have one call site per file, including unchanged aliases; naming an alias is not a call site, binding it is. Create a context-specific insertion method for each distinct use
- `craft-ts/on-only-in-insertions`: rejects service-level `on$(...)` registrations and manual `.subscribe(...)` calls inside `craftService(...)`. Put each reaction in the owning primitive insertion as `yield* on$(source, callback)`. `transitionStep(...)` source registrations remain supported. There is no autofix because moving a reaction changes which primitive owns its state transition.
- `craft-ts/no-imperative-stream-actions`: rejects `.emit(...)` and calls to Craft insertion methods such as `state.update(...)` from callbacks passed to `@craft-ts/stream` operators. Keep state transitions in the owning primitive insertion. There is no autofix because changing event handling requires choosing the source and transition.
- `craft-ts/no-implicit-craft-state`: rejects `@craft-ts/stream` `scan(...)` inside a Craft service, component or generator, and visible mutations of module-level variables in files containing one. Use `state(...)` with insertion reactions for application state. It detects assignments, property writes and common mutations on locally initialized arrays and collections; it cannot prove mutations through arbitrary functions, aliases or imports. Immutable initial values remain valid. There is no autofix because the owning primitive and transitions require a design choice.
- `craft-ts/prefer-craft-long-press`: reports a local pointer/touch hold implementation that combines a start event, release/cancel events, and a timer. Use [`longPress`](/guide/components/directives#long-press) from `@craft-ts/core`; for a genuinely custom gesture, declare its semantic replay boundary with `runCraftReplayTrigger(...)`. No autofix is offered because replacing a gesture requires choosing its handler and options.
- `craft-ts/prefer-craft-pointer-gestures`: reports native pointer listeners with coordinate tracking and drag/swipe phases. Use [`drag` or `swipe`](/guide/components/directives#drag-and-swipe) from `@craft-ts/core`; keep high-frequency preview work presentation-only and put semantic work in the terminal callback. No autofix is offered because gesture intent and thresholds need a human choice.
- `craft-ts/require-craft-replay-trigger`: reports a direct native gesture listener whose callback contains a Craft generator or `executeYieldable(...)` without `runCraftReplayTrigger(...)`. Visual-only listeners and Craft template event bindings remain valid; the rule only claims the callback shapes it can recognize in the current file.
- `craft-ts/no-async-await`: forbids `async` functions, `await`, and `for await...of` because native Promise suspension hides Craft dependencies and can lose cancellation or exception tracking; use generator-based Craft primitives, `craftSleep`, and `CraftHttpClient` instead
- `craft-ts/require-loop-sleep-or-stop`: requires a `while` / `do` / `for` driven by `yield*` or `true` to suspend on `craftSleep` (cancelled with its owner) or to have a `break`, `return` or `throw`; without either it re-runs as fast as the runtime allows. See [page stability](/guide/testing/page-stability#craft-ts-require-loop-sleep-or-stop)
- `craft-ts/no-recursive-craft-schedule`: reports a function passed to `schedule(...)` from inside that same function, including direct variable aliases. Use `timer(...)` from `@craft-ts/stream` as the resource `method` to declare recurring query, mutation, or async process triggers. The rule does not autofix because it cannot infer cadence, initial trigger timing, or emitted request parameters; see [the stream migration example](#declare-recurring-resource-triggers-as-streams).
- `craft-ts/require-generator-resource-loader`: requires `query`, `mutation`, and `asyncProcess` loaders to be generator functions because a plain or async return hides remote dependencies from the resource lifecycle; use `yield*` to keep each suspension tracked
- `craft-ts/no-dead-abort-check-in-query-loader`: reports abort checks and `finally` cleanup in the body of a `query` loader, which is never resumed once aborted; see [the replacement](#do-not-clean-up-after-the-fact-in-a-query-loader)
- `craft-ts/no-redundant-craft-await`: reports `craftAwait` around an HTTP request that a resource loader returns at once; see [the replacement](#return-an-http-request-without-craftawait)
- `craft-ts/no-throw`: forbids `throw` in Craft code because it bypasses the typed resource exception channel, and offers a Quick Fix that returns `craftException({ _tag: 'UNEXPECTED_ERROR' }, { error: ... })`; keep technical boundaries and tests outside this rule when their contracts require thrown errors
- `craft-ts/no-imperative-craft-resource-trigger`: forbids `query.call(...)`, `mutation.mutate(...)`, and `asyncProcess.method(...)` in a `craftEffect` dependency graph, including through `craftGen(...)`. The graph-wide counterpart, including `state` / `source$` writes, is [`assertCraftEffectNoImperativeSync`](/guide/testing/architecture#assertcrafteffectnoimperativesync).
- `craft-ts/no-attempt-params-replay`: forbids handing the `params` of an `events$` event to `mutate`, `call`, `method` or an `emit`, and forbids letting them decide a `reload()`. They describe what happened; replaying them from a reaction is an imperative retry in disguise. See [Attempt params](#no-attempt-params-replay).
- `craft-ts/no-imperative-craft-method-actions`: forbids composing multiple imperative actions in a `craftMethod`, including ones declared in `craftService`; emit one `source$` event and let affected primitives react declaratively. It also reports repeated `state.set` / `state.update` calls on the same state across methods exposed with `craftExpose(...)`, and writes to multiple states in one block of an exposed `craftService` method; emit one source event and let each state react with `on$(...)`. `craftSleep`, native timer calls, and time-based APIs from `@craft-ts/stream` are also forbidden in `craftMethod`: use `asyncProcess` for one-shot asynchronous work, or put a stream such as `timer(...)` / `interval(...)` on the owning query, mutation, or async process. A handler such as `event.preventDefault()` followed by one `mutation.mutate(...)` remains valid. The rule checks exposed named functions and direct state writes, so it does not claim to detect every possible control-flow path.

When one replay operation changes several pieces of state, keep the imperative
method to one event emission. The state owner describes the resulting updates:

`on$` belongs to the primitive insertion that owns the reaction. A stream
operator callback must stay declarative. State transitions belong in the
owning primitive insertion, not in a `tap` callback or a stream accumulator:

```typescript
// ❌ the module variable and stream accumulator retain application state
let total = 0;
const count = events.pipe(scan((value, delta) => value + delta, 0));
function add(delta: number) { total += delta; }

// ✅ state owns its initial value and event-driven transitions
const increment$ = yield* source$<number, 'increment$'>('increment$');
yield* state('count', 0, function* ({ update }) {
  yield* on$(increment$, (delta) => update((value) => value + delta));
});
```

The rules report the module variable mutation and the `scan` inside a Craft
entity. `oxlint --fix` cannot choose the state owner or its transitions.
`on$` used with `transitionStep(...)` remains valid because the machine step
owns that registration.

```typescript
// Before: the exposed method coordinates state updates itself.
function clearImportedSession() {
  session.set(undefined);
  events.set([]);
  loadError.set(undefined);
}

// After: one event carries the intent; each state reacts to it.
const clearImportedSession$ = source$('clearImportedSession');

const session = state('session', initialSession, function* ({ set }) {
  yield* on$(clearImportedSession$, () => set(undefined));
});
const events = state('events', initialEvents, function* ({ set }) {
  yield* on$(clearImportedSession$, () => set([]));
});
const loadError = state('loadError', undefined, function* ({ set }) {
  yield* on$(clearImportedSession$, () => set(undefined));
});

function clearImportedSession() {
  clearImportedSession$.emit();
}
```

`craft-ts/no-reused-primitive-method` rejects reusing one exposed primitive
insertion method at multiple call sites in a file. The graph-wide
`assertPrimitiveMethodsUsedOnce` check enforces that invariant across the
application. The `craftExpose(...)` check above applies the same single-callsite
constraint to direct `set` / `update` calls on a state binding. When several
states must respond to one operation, use a shared `source$` and `on$(...)`.

- `craft-ts/no-event-only-craft-method`: errors by default when a `craftMethod` only calls `preventDefault()`, `stopPropagation()`, or `stopImmediatePropagation()` and then delegates to one action. Bind the action with [`eventAction(...)`](/guide/components/directives#event-actions-and-dom-modifiers) on the element. The architecture rule of the same name is off by default; [turn it on](/guide/testing/architecture#no-event-only-craft-method-off-by-default) in a project that does not run this lint.
- `craft-ts/no-remote-work-in-craft-method`: forbids `CraftHttpClient.*(...)`, and the requests of a client made by `craftHttpClient`, inside `craftMethod` because that action boundary does not own request loading, cancellation, exceptions, or graph dependencies; define the request directly in the `query` or `mutation` loader.
- `craft-ts/no-type-assertions-in-resource-loader`: forbids `as ...` and angle-bracket assertions inside `query`, `mutation`, and `asyncProcess` loaders (`as const` is allowed) because assertions only silence TypeScript and can hide Promise, response, or transport mismatches; repair the request or adapter typing instead.
- `craft-ts/no-type-assertions-in-craft-code`: forbids TypeScript type assertions in authored Craft code, angle-bracket assertions included. `as const` is allowed, and so is the narrow empty seed where an initial value is declared (`state('draft', undefined as Draft | undefined)`, `state('status', null as Status | null)`): the literal is `undefined` or `null`, the asserted union contains that same empty member, and the assertion is a variable initializer, class field, call argument, or a member of an object/array literal in one of those positions. A return value, an assignment, an operand, `null as T`, or a chained `as unknown as T` is still refused. Use correct API typing or `satisfies` for shape validation. Low-level technical adapters may disable this rule locally when an explicit runtime boundary cast is unavoidable.
- `craft-ts/no-explicit-resource-loader-type`: forbids explicit parameter and return annotations on `query`, `mutation`, and `asyncProcess` loaders; let the resource infer its contract from `params`, `method`, and the yielded operations instead of writing `Generator<...>` or `{ params: string }`
- `craft-ts/no-explicit-craft-insertion-type`: forbids explicit parameter and return annotations on the insertions passed to `insert*Pipe` and on the members of `craftPipe(context, ...)`; let the primitive infer the insertion context and what the insertion yields
- `craft-ts/no-craft-primitive-type-assertion`: forbids chained assertions such as `as unknown as Generator<...>` around Craft primitive generators, which can hide the inferred output and dependency contract. It is in no preset, because `no-type-assertions-in-craft-code` already reports those assertions: enable it by name in the files where you turn that general rule off
- `craft-ts/prefer-insert-deep-yieldable`: rejects adapting a property of a primitive result with `deepYieldable(...)`; add `insertDeepYieldable()` to the primitive and read the property directly. A property published by `craftComputed(...)` in the primitive's insertion is not reported: a `craftComputed` takes no insertion, so `deepYieldable(...)` at the read site is its form. See [A `craftComputed` is read differently](#a-craftcomputed-is-read-differently)
- `craft-ts/no-imperative-template-action-chain`: forbids chaining multiple Craft actions in one template event callback, or in a generator passed as a component prop (`trigger: function* () { … }`); it also follows named event handlers from the legacy four-argument `craftComponent(...)` form. Emit one `source$` event and let the query, mutation, and state react through `on$`. With type information, any `yield*` of a service method counts as an action (`yield* View.label.recordConfirm()`), whatever its name; `yield*` of a reactive reader does not (`const user = yield* View.user()`), so a handler can read as many values as it needs around a single action. To act on a list item, read the item and call one action with its data: see [Act on a list item without the DOM](#template-item-action)
- `craft-ts/no-dom-closest-in-template-handler`: forbids `.closest(...)` inside a template event handler (a DOM event property, `onXxx`, or a generator prop such as `trigger: function* () {}`). It is the symptom of an item's data written into the DOM (`value`, `data-id`) and read back from `event.target`; read the item in the handler instead, see [Act on a list item without the DOM](#template-item-action)
- `craft-ts/prefer-query-params-for-filter-state`: warns when a local `state()` is used directly or through a local derivation as `params` for `query` or `asyncProcess`; its message gives both choices: `queryParams()` if the value must survive a reload or be shared by URL, otherwise the resource's own `method` option. It says nothing about a `state` that only feeds `params` and is read nowhere else: `prefer-query-method-over-state-trigger` reports that one, so each `state` gets a single piece of advice. The `state: alias` of a `state` insertion context counts as that state, so `alias()` read in the params is reported too. An `asyncProcess` whose `loader` writes browser storage is left alone: it saves, and has nothing to put in the URL. The graph-wide counterpart, which also sees cross-file dependencies, is [`assertResourceParamsPreferQueryParams`](/guide/testing/architecture/resource-params-query-state).
- `craft-ts/no-imperative-storage-in-async-process`: warns when the `loader` of an `asyncProcess` writes browser storage (`setItem`, `removeItem`, `clear`); reading is accepted. Persist the state with `insertPersisted(craftUnique({ storeName, key }))` instead. When the key is built from the params, one per item, declare the `asyncProcess` in a `craftService` and write through the boundary: ``yield* LocalStorage.setItem(`snooze-${params}`, value)``. The browser global `localStorage` stays reported.
- `craft-ts/no-imperative-storage-in-craft-method`: forbids direct storage calls and imperative location changes in `craftMethod` callbacks, including inside a `craftService`. It checks inline and named callbacks, namespace imports and same-file aliases without reassignment. Unrelated or shadowed bindings are not treated as Craft/browser boundaries. An injected storage/location adapter inside a Craft service remains valid. Before (rejected): `const store = LocalStorage; yield* craftMethod('saveDraft', () => store.setItem('draft', text))`. After: keep the draft in state and attach `insertPersisted(...)`; for app navigation, use `CraftRouter` or model access conditions with a route guard. `oxlint --fix` does not decide which replacement matches the intent.
- `craft-ts/no-transition-actions`: forbids `query.call(...)`, `mutation.mutate(...)`, `asyncProcess.method(...)`, `state.restore(...)`, and `source$.emit(...)` inside `transitionStep(...)`. Trace the event's producer first: emit external events at their real boundary and consume them with `on$(source$, ...)`; for values derived by `on$(toChanges(...), ...)`, keep the value in the machine, register the reaction under its destination `transitionStep(...)`, and pass it to `transit(value)` with a `transitionGuard(({ from, event }) => ...)`. `transit()` targets the step that declares it. If this requires an insertion-level `currentStep()` router or state changes after acceptance, treat it as an API gap. See [Recomputations as transition triggers](/guide/state/state-machines#recomputations-as-transition-triggers).
- `craft-ts/require-craft-resource-trigger-yield`: requires those triggers to use `yield*` inside generator functions, while ordinary UI callbacks may keep imperative calls. It also reports a `reload()` or `refresh()` of a resource whose result is dropped, in any function: on the public face of a resource these are generators, so `users.reload();` runs nothing (write `yield* users.reload()`). The receiver is a resource created in the file, the `resource` an insertion receives, or, with type information, any value typed as a resource action. `location.reload()`, `page.reload()` and the `reload` of an insertion context are left alone
- `craft-ts/no-early-read-in-component-inputs`: a component factory runs once, so a value it reads (`const size = yield* currentSize()`) and passes to a child (`Badge({ size })`) never changes there. Pass the reader itself (`Badge({ size: currentSize })`), or a generator that reads it
- `craft-ts/require-craft-method-for-yieldable-callback`: requires an event callback in a `craftComponent` template — a DOM event prop (`click`, `change`, `onClick`, …) or a component `Output` — to wrap yieldable Craft method calls in `craftMethod(...)`; render callbacks such as `matchNode` handlers, `forNode` renders or slots are not checked. See [Wrap event callbacks that call yieldable methods](#wrap-event-callbacks-that-call-yieldable-methods)
- `craft-ts/prefer-direct-yieldable-callback`: replaces a template generator or generator method that only delegates `yield* callback()` with the callback reference itself (`callback` or `object.method`)
- `craft-ts/prefer-dot-notation-in-event-binding`: requires a statically named event handler to be passed as a reference with dot notation (`click: CounterView.addOne`); reports bracket access and zero-argument calls in the template, and autofixes both to the reference form
- `craft-ts/prefer-direct-yieldable-destructuring`: inlines a `yield*` result into its only object destructuring
- `craft-ts/prefer-boundary-shortcut`: replaces a boundary handle resolved only to call one method on it (`const random = yield* CraftRandomRuntime(); random.next()`) with the boundary shortcut (`yield* CraftRandomRuntime.next()`). See [Yield the boundary shortcut](#yield-the-boundary-shortcut)
- `craft-ts/prefer-deep-yieldable-for-item`: warns when a `forNode` item is read repeatedly through `yield* item()` property accesses; expose a named `insertDeepYieldable('property')` collection and use direct item property readers
- `craft-ts/require-yieldable-reactive-read`: requires Craft reactive readers to be delegated with `yield*` inside generator functions; a named `ifNode` condition callback may return one reader invocation directly
- `craft-ts/no-craft-computed-in-component`: forbids `craftComputed(...)` in a `craftComponent(...)` factory; expose the derived reader from a `craftService(...)` and keep the component focused on rendering.
- `craft-ts/no-component-service-binding`: forbids binding a yielded service result in the component factory; read it in the template callback where it is consumed.
- `craft-ts/no-component-primitive-read`: forbids reading a primitive in the `craftComponent` factory that declares it. See [Read a component's primitive where it is used](#no-component-primitive-read)
- `craft-ts/require-yieldable-template-method`: requires yieldable Craft method calls in a `craftComponent` template to be delegated with `yield*`, or passed as a reference (`click: counter.increment`)
- `craft-ts/require-yieldable-insertion-write`: requires `set(...)`, `patch(...)`, and `update(...)` to be delegated with `yield*` when they are used inside a generator method an insertion yields (`yield* craftMethod('name', function* () { ... })`); writes in the insertion body itself, which run once at setup, are not reported
- `craft-ts/require-assert-exhaustive-route-exceptions`: adds the collection-level `assertExhaustiveRouteExceptions(...)` safety net
- `craft-ts/require-craft-exception-handler`: enforces `craftExceptionHandler(function* (...) {})`; simple handlers are autofixed and ambiguous raw redirects are reported for manual migration
- `craft-ts/require-catch-tag-exhaustive-reaction`: rejects empty `catchTag.exhaustive` handlers and bare `return;` statements so each caught exception triggers a real reaction
- `craft-ts/no-raw-class`: requires every `class:` binding — on an element, in `attrs`, on a component `host` — to trace back to a sheet imported from a `*.style` module: `sheet.key`, a `const` bound to one, an array of them, a typed input (a parameter or a member of one), or a function that only returns one. A string, a template literal, a conditional or an object of booleans is refused. A class assembled at render time is a visual state nothing recorded, so the [visual matrix](/guide/style/testing) would enumerate what the sheets declare while the DOM shows something else; and a sheet declared outside a `*.style.ts` is never evaluated by the build, so its class has no CSS. Make the variation an axis and set a `data-*` attribute. A class from the `/style` entry of a package outside `@craft-ts` (`@acme/kit/style`) is refused with its own message: wrap what you need in a [local CraftTS adapter](#external-style-entries)
- `craft-ts/no-inline-style`: restricts `style:` to `assign(...)` from `@craft-ts/style` — or an array of them, an object spreading only them, a conditional whose branches are all of them, or a function that only returns them. What varies at runtime is a typed variable (`cssVars` + `assign`), read by a sheet; `attrs.style` is always refused
- `craft-ts/no-component-css`: forbids every `.css` import except `virtual:craft-style.css`. Global rules go in [`craftGlobalStyles`](/guide/style/foundation), fonts in `defineFont`
- `craft-ts/no-forbidden-oxlint-disable`: requires a reason on every directive that disables a design-system rule — `// oxlint-disable-next-line craft-ts/no-raw-class -- markdown output carries its own classes`. The reason is what the reviewer decides on in Review Attest. It also forbids disabling the rules listed in `.craft/oxlint-disable-policy.json`. A blanket `oxlint-disable` silences this rule too, so it cannot be reported here; Review Attest lists it
- `craft-ts/no-raw-css-value`: forbids a string or number literal as an argument to a `@craft-ts/style` helper — `p('12px')`, `bg('red')`. The reason given to `asyncSlot.shift('…')` is a sentence, not a value, and is accepted. If the scale is missing the step, add it to the scale; if the value genuinely cannot be proven, `unsafeLength('13px', reason)` compiles and makes the debt countable in the [graph](/guide/style/testing#what-the-graph-adds). A variable read written as a string — `color('var(--host-accent)')` — is reported as `rawVar`: declare the variable with `cssVars(...)` when the view owns it; when the host page owns it, import the host's CraftTS style contract, or write an adapter that provides one ([variables owned by the host page](/guide/style/tokens#host-variables))
- `craft-ts/no-free-has`: forbids a hand-written `:has()` in styles. It reaches across the component boundary, so what a component looks like depends on markup it does not own — a state the matrix cannot enumerate. Use the `descendant` axis, which is a closed set and carries its own test driver
- `craft-ts/style-file-boundary`: restricts a `*.style.ts` to style-vocabulary imports. The [build plugin](/guide/style/setup) imports the file in Node to read what it registered, so an application import would run application code at build time. A relative import of another style module may use the NodeNext spelling (`./tokens.style.js`) only when it reaches a typed `*.style.ts` source or `*.style.d.ts` declaration; see [Style modules imported with NodeNext](#style-modules-imported-with-nodenext)
- `craft-ts/craft-signal-source-name-match`: requires `signalSource(name, ...)` to take a string literal matching the variable or class property it is assigned to, so the name in a trace is the name in the source. A computed name defeats the [architecture graph](/guide/testing/architecture), which reads these names statically
- `craft-ts/require-child-route-mount-check`: adds the missing `assertChildRouteMounts(...)` call + import (Quick Fix) for any `craftRoutes(...)` collection that mounts lazy `loadChildren`, so a `.withParent`-pinned child mounted under the wrong path is a compile error
- `craft-ts/no-awaited-navigation-in-load-children`: reports a `loadChildren` that waits for a router navigation, which leaves the outlet empty with no error; see [what is reported](/guide/routing/scaling#do-not-await-a-navigation-in-loadchildren)
- `craft-ts/require-lazy-load-with-retry`: wraps route `loadComponent` and `loadChildren` imports with the generated `withRetry(...)` loader helper while preserving a statically analyzable import specifier
- `craft-ts/global-exception-registry-match`: keeps `CraftGlobalExceptionRegistry` synchronized with handlers delegating to `globalError()`
- `craft-ts/prefer-craft-router-link`: requires `CraftRouterLink` for app-relative Craft anchor `href`s, and reports ambiguous dynamic hrefs; external URLs, fragment links, downloads, `_blank`, and links marked with `data-navigation: 'external'` remain native. No autofix is offered because the author must choose the declared route and its parameters.
- `craft-ts/no-manual-craft-routing`: rejects browser URL parsing and History API/event handling used to match, select, or change Craft routes; use `CraftActivatedRoute` with typed path/query helpers to read the route, `CraftRouter.navigate(...)` for actions, and `CraftRouterLink(...)` for links. No autofix is offered because route ownership and parameter mapping require a human choice.
- `craft-ts/prefer-craft-route-over-page-state`: warns when string-valued state named `page`, `currentPage`, `activePage`, or `routePage` may duplicate route activation; if it chooses the visible app page, declare routes with `craftRoutes(...)` and render them with `CraftRouterOutlet()`. Pagination and page-local state remain valid. Warning only; no autofix.
- `craft-ts/no-raw-craft-router-url`: rejects reading `CraftRouter.url`; use the typed route parameter helper generated by `craftRoutes(...)` instead of parsing the URL
- `craft-ts/no-craft-component-return-type`: rejects explicit annotations on `craftComponent(...)` results (also piped or sealed) so dependency and template inference remains intact, and rejects typing a component by hand with `CraftComponent<…>` (annotation or assertion), which drops its dependency contract. See [components typed by hand](#components-typed-by-hand)
- `craft-ts/prefer-defer-node-pick`: requires a `deferNode` loader to return the module and name the component export with `.pick(name, options)`, so the loaded component keeps its dependency contract. See [lazily loaded components in `deferNode`](#lazily-loaded-components-in-defernode)
- `craft-ts/no-reserved-component-input-name`: rejects `craftComponent(...)` inputs named like a DOM property (`title`, `id`, `slot`, …), a `data-*`/`aria-*` attribute or a DOM event (`error`, `input`, `onClick`, …); a component call sends those keys to its root element, so the input would never reach the component. See [component inputs with reserved names](#component-inputs-with-reserved-names)

## Put fallbacks after the Craft read

`craft-ts/no-yield-star-nullish-fallback` is an error in `recommended` and
`plainFrontend` presets. `yield*` has lower precedence than `??`, so the first example tries to
pick an iterable **before** it reads the resource. The lint requires the reader
origin to be recognizable (a local Craft state/resource or a resource insertion);
it leaves unrelated generator fallbacks alone. No autofix: it changes behavior.

```ts
// Before: delegates to (todos.value() ?? []).
const items = yield* todos.value() ?? [];
// After: fall back if the yielded data is absent.
const items = (yield* todos.value()) ?? [];
```

## Avoid nested ternaries in application code

New apps generated by `craft create` enable Oxlint's built-in
[`no-nested-ternary`](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-nested-ternary.html)
at `error` for TypeScript application sources (not tests). Existing apps and
users of the Craft plugin presets alone are unaffected. A single ternary is
fine in ordinary code; templates still follow `prefer-craft-template-blocks`.
Rewrite multi-way expressions as named decisions, guard clauses, or an
exhaustive match. There is no `oxlint --fix` for this rule.

```ts
// Before: rejected in generated app code.
const label = loading ? 'Loading' : failed ? 'Unavailable' : 'Ready';

// After: the order of the checks is explicit.
function statusLabel(loading: boolean, failed: boolean) {
  if (loading) return 'Loading';
  if (failed) return 'Unavailable';
  return 'Ready';
}
```

## One emission site per source

`craft-ts/no-multiple-source-emissions` is an error in `recommended`. A
`source$` emitted from several places hides why each emission happens: the
call only shows the payload. Turn it into a
[`sourceGroup$`](/guide/reactivity/source#one-emission-site-per-source-sourcegroup)
and give each call site its own member. Listeners are unchanged: they keep
reading the group as one source.

```ts
// Before: three places call the same emit.
const localPatches$ = source$<PatchBatch, 'localPatches$'>('localPatches$');
localPatches$.emit(selectionPatches); // in select
localPatches$.emit(renamePatches); // in rename — reported
localPatches$.emit(movePatches); // in dragTo — reported

// After: one named member per emission site.
const localPatches$ = sourceGroup$<PatchBatch>()('localPatches$', [
  'boxSelected',
  'boxRenamed',
  'boxMoved',
]);
localPatches$.boxSelected(selectionPatches);
localPatches$.boxRenamed(renamePatches);
localPatches$.boxMoved(movePatches);

// Unchanged.
yield* on$(localPatches$, (patches) => applyPatches(patches));
```

A group member called from two places is reported the same way: give the
second site its own member, even when it sends the same payload. The rule
counts call sites in the code, not emissions at runtime: one `boxMoved(...)`
call that runs on every pointer move is a single site.

The rule follows, within one file, `source$` and `sourceGroup$` declared in a
variable or a class property (also behind `yield*`), simple aliases
(`const moved = group$.boxMoved`), and `.emit(...)`, `['emit'](...)` and member
calls. It does not follow a source passed to another function or file. Test
files are skipped. There is no autofix: naming why a site emits is your choice.

## Review resource and listener lifetimes

These three warnings ship in `recommended` (and therefore in
`plainFrontend`). They point to bugs during loading, teardown or replay, but
stay advisory: a listener may be managed by another owner, an initial write
may be intentional, and a one-shot timer may not need to be restored. There
is no autofix.

### `require-listener-cleanup`

A long-lived target such as `window` can keep a listener after its Craft owner
is rebuilt. Give the listener the lifetime of its effect:

```ts
// Before: the window listener survives the owner.
yield* craftEffect('resize', () => {
  window.addEventListener('resize', resize);
});

// After: remove the same handler from the same target.
yield* craftEffect('resize', (onCleanup) => {
  window.addEventListener('resize', resize);
  onCleanup(() => window.removeEventListener('resize', resize));
});
```

An `AbortSignal` tied to teardown is another option; `{ once: true }` is valid
for a one-shot listener. The rule cannot prove an external signal is aborted.

### `no-mutation-bound-to-state`

`toStream(draft)` emits the value the state starts with, and `toChanges(draft)`
each value it is later restored to. Bound to a mutation's `method`, either may
write before the user acts:

```ts
// Before: an initial draft can trigger a write.
yield* mutation('save', {
  method: toStream(draft),
  loader: saveDraft,
});

// After: call save.mutate(value) from the submit handler.
const save = yield* mutation('save', {
  method: (value: Draft) => value,
  loader: saveDraft,
});
```

### `no-attempt-params-replay`

Every event of `events$` carries the `params` of its attempt, read-only, so a
reaction can say **what** succeeded, failed or was cancelled without reading
any state again. Those params describe the past. They never trigger: a
`mutate`, `call`, `method` or `emit` fed with them, or a `reload()` decided by
them, is the same imperative replay as a hand-written retry loop. The rule
follows `event.params`, its destructuring, its aliases and what is computed from
them, inside `on$(x.events$, …)` and `x.events$.subscribe(…)`. No autofix: which
primitive should depend on what is a design choice.

```ts
// Before: the failure of a submission replays itself.
yield* on$(placeOrder.events$, function* (event) {
  if (event.type === 'failed') yield* placeOrder.mutate(event.params);
});

// After: the reaction only describes. A retry is a new gesture, or a policy
// the resource declares (insertDeferWhenOffline, insertStateReactOnMutation).
yield* on$(placeOrder.events$, function* (event) {
  if (event.type === 'failed') yield* failedSkus.update((all) => [...all, event.params.sku]);
});
```

Not reported: writing the params into a state (`set`, `update`: that is how a
cache is keyed), and a helper that receives them and triggers out of sight.

### `no-event-started-timer`

Restoring state does not emit the original start gesture. If the timer must
resume, derive it from a state that records whether it should be running:

```ts
// Before: ticks start only when the event emits.
const ticks = start$.pipe(switchMap(() => interval(1000)));

// After: ticks also start when running is restored as true.
const resumableTicks = toStream(running).pipe(
  switchMap((active) => (active ? interval(1000) : never())),
);
```

### `no-delayed-transition` {#no-delayed-transition}

A warning. A delayed stream keeps running after the machine has left the step
that was waiting for it, then moves the machine from wherever it is:

```ts
// Before: still fires if the user left `saved` in the meantime.
yield* on$(context.saved$.pipe(delay(2_000)), () => transit());

// After: cancelled as soon as the machine leaves `saved`.
yield* on$(stepHeldFor('saved', 2_000), () => transit());
```

It reports an `on$` inside `transitionStep(...)` when its source goes through
`.pipe(...)` with `delay`, `debounce`, `timer` or `interval` from
`@craft-ts/stream`, and its reaction calls `transit`. A guard does not silence
it. A delayed reaction that does not move the machine is accepted.

If the delay does not depend on the step (debouncing what the user types, then
moving), disable the rule on that line and say why. A delayed source built in the
machine context or imported from another file is not seen. There is no autofix:
only you know which step the delay is tied to. See
[Leave a step after a delay](/guide/state/state-machines#leave-a-step-after-a-delay).

## Check the runtime boundary

- **`server-function-client-match`** (`recommended`): in a `*.fn-client.ts`,
  use the `typeof` server definition from the same family and the same ID. For
  example, replace `craftUnique('users.old')` with `craftUnique('users.list')`
  if that is the declared server ID, or share a `craftHandshake` on both sides.
  This also checks `portableServerFunction` facades. No autofix: the server
  contract may be the side that needs to change.
- **`no-effect-import-in-frontend`** (`plainFrontend` only): replace a direct
  Effect import in a plain frontend file with a plain Craft adapter, or move
  the Effect code into an actual server module. Generated apps apply the preset
  to frontend sources only, excluding server and test files. No autofix; moving
  code is an application decision.

## Let the framework do the step (`declarative` preset)

Use `craftRules.configs.declarative` to review new code, refactors and migrations,
even when normal lint passes. Review changed application files for ordinary
work and the full migrated scope for a migration. `recommended` (or the matching runtime preset)
remains the normal gate for invariants; `declarative` is opt-in and reports
warnings. Fix safe findings or record why the existing behavior is needed.
Check reader identity, pending/error states, cancellation and route transitions
before changing them. The demo enables the preset and `examples/effect-ui`
contains worked examples. A clean lint run does not justify making these
rules blocking: for example, a keyed row can intentionally snapshot its input
for a stable persistence identity.

If the app has not enabled the preset, create a temporary config
beside its Oxlint config, which keeps the existing rules:

```ts
// oxlint.review.config.mts
import craftRules from '@craft-ts/dev-tools/oxlint-rules';
import { defineConfig } from 'oxlint';
import base from './oxlint.config.mts';

export default defineConfig({
  extends: [base],
  overrides: [
    {
      files: ['src/**/*.ts'],
      excludeFiles: ['**/*.spec.ts', '**/*.test.ts'],
      jsPlugins: craftRules.configs.declarative.jsPlugins,
      rules: craftRules.configs.declarative.rules,
    },
  ],
});
```

Run `npx oxlint --config oxlint.review.config.mts src` from the app
without `--fix`, adapt the paths to the review scope, and remove the temporary
config afterwards. A zero exit code only means there are no blocking errors;
read the warnings before finishing the review.

| Rule                                       | Hand-written step                                                                                                                                                                                         | What does it instead                                                                                                                                                              |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `craft-ts/no-reactive-navigation`          | navigating from `on$`, `craftEffect`, or the loader of a primitive whose `params`/`method` react to state                                                                                                 | a `canActivate` guard reading the value (guards stay live while the page is shown) and a redirect in `handleExceptions`                                                           |
| `craft-ts/prefer-resource-reload`          | a number only incremented and read by a resource's `params` (attempt, refresh key)                                                                                                                        | the resource's `reload()`, published from its insertion                                                                                                                           |
| `craft-ts/no-delay-relay-primitive`        | a primitive whose loader only waits and returns its params, read by another primitive's `params` (a debounce)                                                                                             | the wait at the start of the consumer's loader: a query drops its running load when its params change                                                                             |
| `craft-ts/prefer-settled-resource-read`    | a derived computation substitutes an empty collection for a resource value that may still be loading                                                                                                      | use `settled(resource)` with `pendingNode` when the view needs real data; keep `value()` for explicit status handling or intentional partial data                                 |
| `craft-ts/prefer-resource-default-value`   | a `craftComputed` returning only `resource.value() ?? fallback`                                                                                                                                           | consider `defaultValue: fallback` when the fallback belongs to the resource as a whole                                                                                            |
| `craft-ts/prefer-resource-status-flags`    | a `craftComputed` returning `status() === 'loading'`, `=== 'exception'`, or `value() !== undefined`                                                                                                       | consider `isLoading` (also true while reloading), `hasException` (Craft exceptions), or `hasValue` (observe its behavior on error and while values are retained)                  |
| `craft-ts/no-mirrored-resource-value`      | a `state` that directly copies a query or process value, or an `insertStateReactOnMutation` / `insertReactOnQuery` that copies the whole mutation or query value                                          | read the resource value where it is needed                                                                                                                                        |
| `craft-ts/actions-only-from-gestures`      | an action called by another primitive: a loader that runs `count.addOne()`, a service body that calls `query.call('')` or subscribes to `keydown` to close a menu, an insertion that writes another state | the primitive that must change declares it: `params` or `on$` in its own insertion, `reload()`; the gesture (a template event handler) calls the action or emits the event itself |
| `craft-ts/no-untracked-input-read`         | a reactive service input frozen at service creation and used later                                                                                                                                        | pass the reader as params or read it inside the consumer                                                                                                                          |
| `craft-ts/no-sequential-primitive-actions` | multiple primitive actions in one generator block                                                                                                                                                         | check for derived values or a reaction that belongs to the target primitive                                                                                                       |

### Declare a state's reaction to a mutation {#prefer-insert-state-react-on-mutation}

`craft-ts/prefer-insert-state-react-on-mutation` is part of `recommended` and
`plainFrontend`, as an **error**. It offers no autofix, because it cannot prove that the
state wants only successful loader results: the developer chooses the `filter`.
It is an error rather than a warning because it costs nothing where the code is
already declarative, and a warning without autofix is ignored in practice.
The architecture check `mutation-react-on` accepts a mutation read by a state, so
following the advice never contradicts it.

Before — a state rewrites itself in an `on$` over the mutation value:

```typescript
const signIn = yield* mutation('signIn', { method: login, loader: authenticate });
yield* state('last', 0, function* ({ set }) {
  // ⚠ prefer-insert-state-react-on-mutation
  yield* on$(toChanges(signIn.value), (value) => set(value ?? 0));
});
```

After — the state declares the reaction to successful results:

```typescript
yield* state(
  'last',
  0,
  insertStateReactOnMutation(signIn, {
    filter: ({ mutationValue }) => mutationValue !== undefined,
    update: ({ mutationValue }) => mutationValue,
  }),
);
```

The boundary is **local versus remote**. A state that owns purely local data
(a message history with no server source) is a legitimate reader of a mutation.
A state that duplicates remote data (a copy of a stock, a mirrored query value)
stays forbidden: read the query, and reload it with `insertReactOnMutation`.
`no-mirrored-resource-value` reports the direct copy of a query or process value,
and an `insertStateReactOnMutation` whose `update` returns `mutationValue` (or an
`insertReactOnQuery` that `set()`s `queryValue`) as it is. A transformed value is
not reported. Derive the value instead of copying it. See [mutation reactions](/guide/testing/architecture/mutation-reactions).

### Share a list's entities with the queries that read them {#prefer-insert-entity-cache}

`craft-ts/prefer-insert-entity-cache` is part of `recommended` and
`plainFrontend`, as an **error**. It offers no autofix: whether another query
reads the same entity, and which cache they share, is a choice of the
developer. It asks the question where the list is declared, and the answer is
either the cache or a reason.

It reports a `query` whose `loader` answers a **list of objects with an `id`**
(a string or a number), read from the type of the loader: `Promise<User[]>`, a
generator returning `readonly Order[]`, a list that may be an exception
instead. It does not look at:

- a query that already names `insertEntityCache`, alone or composed
  with others, or whose insertions are not written in the call (a
  variable, a spread: they cannot be read from one file);
- a single entity, a list of objects without an `id`, an object that holds a
  list;
- a test or a documentation snippet: `*.spec.ts`, `*.types.spec.ts`,
  `*.test.ts`, and a file under a `tests/` or `e2e/` directory.

Before — a list and a detail load the same user twice, and the detail page
waits for its loader although the list already knows the user:

```typescript
yield* query(
  'usersRequest',
  { params: () => true, loader: () => server.users() },
  // ⚠ prefer-insert-entity-cache
);
```

After — both queries share the entity, and the page of the detail starts from
the listed user ([the cache](/guide/state/server-state#sharing-entities-between-queries)):

```typescript
yield* query(
  'usersRequest',
  { params: () => true, loader: () => server.users() },
  insertEntityCache(UsersCache, { entities: (users) => users }),
);
```

**A list nobody else reads** — a search, a page of a pagination — stays as it is,
with a directive that says why:

```typescript
// oxlint-disable-next-line craft-ts/prefer-insert-entity-cache -- a search: no page reads one of its results
yield* query('search', { params: term, loader: findProducts });
```

The reason is required: `no-forbidden-oxlint-disable` reports a
`craft-ts/prefer-insert-entity-cache` directive without `-- <why>`, as it does
for the design-system rules. A blanket `/* oxlint-disable */` is out of its
reach, as for them.

**Limit.** Oxlint sees one file. The rule cannot know whether a reader of the
same entity exists elsewhere, so it reports every list of entities, and the
reason on a directive is what a reviewer reads. A check on the architecture
graph (two queries of the same element type with no cache in common) would be
more precise; it is not written.

### Prefer a settled read for a derived data view

```ts
// Before: the same total is shown for an empty list and a missing result.
const total = yield* craftComputed('total', function* () {
  const items = (yield* todos.value()) ?? [];
  return items.length;
});
// After: read the settled data; answer its states with an asyncStateNode.
const total = yield* craftComputed('total', function* () {
  const items = yield* settled(todos);
  return items.length;
});
```

`prefer-settled-resource-read` warns only during declarative review. The change
requires a [pending boundary and appropriate exception handling](/guide/components/pending-node),
so there is no autofix. An explicitly status-aware computed is left alone.

### Reactive input reads

```ts
// Before: the getter keeps the value captured on service creation.
const label = yield* inputs.$provided.label();
yield* craftMethod('readLabel', function* () {
  return label;
});

// After: the getter reads the input at the point of use.
yield* craftMethod('readLabel', function* () {
  return yield* inputs.$provided.label();
});
```

A state initializer can intentionally capture an input, for example when
creating a draft that users edit independently of subsequent prop changes.

### Who calls an action

`actions-only-from-gestures` holds one rule: **an action is called by a user
gesture, or by a primitive writing its own value**.

- A template event handler, or a component output such as `press`, calls an
  action or emits an event (`click: Events.cancelAll$.emit`).
- A primitive's insertion writes its own value through its context: `set`,
  `update`, `reload`, `cancelLoading`, including from its reactions
  (`on$(toChanges(delayedReset.status).pipe(filter((status) => status === 'resolved')), () => set(0))`).
- Anywhere else (a loader, a `craftEffect`, a `craftComputed`, a service body,
  a reaction or an insertion that writes _another_ primitive), the call
  orchestrates by hand what the target should declare.

An action is a built-in write (`set`, `update`, `patch`, `reset`, `reload`,
`cancelLoading`, `mutate`, `method`, `call`), a member that an insertion or a
`craftMethod` of the same file declares, or an `emit` / `next` on an event
source (`x$`; `random.next()` is a read). For a service declared in another
file, the rule takes a call with arguments whose result is dropped for a
command. It does not apply that guess in loaders (they call the API), effects
(they write to the outside world, such as storage or history) or templates
(their calls produce bindings).

The warning from `no-sequential-primitive-actions` also asks whether two
writes belong to one gesture. For example, a delayed reset that writes
`count` in its loader can use the insertion shown below. A gesture that
must explicitly perform two actions can keep them together.

A `craftMethod`, or a function published with `craftExpose`, counts as part of
the gesture that calls it. `['warn', { craftMethod: 'report' }]` reports those
too. An arbitrary named helper is not analyzed. One narrow case is checked: a named
handler directly attached to a same-file template event that starts a local
service mutation and then immediately writes a state of that service. If the
write depends on successful completion, move it to `insertStateReactOnMutation`
in the state insertion. Intentional optimistic clearing needs explicit recovery.
There is no autofix.
Navigation is left to `no-reactive-navigation`.

For an entirely local submit, a `craftMethod` can emit one event whether it is
at service level or inside an insertion. Unlike an immediate emission at
insertion setup, the method is invoked by a gesture:

```ts
// Before: emits as soon as the insertion runs.
yield* state('draft', '', function* ({ state: draft }) {
  submitted$.emit(yield* draft());
});

// After: bind this action to the form submit. Each owner reacts via on$.
yield* state('draft', '', function* ({ state: draft }) {
  yield* craftMethod('submitDraft', function* () {
    submitted$.emit(yield* draft());
  });
});
```

This does not allow an insertion method to write another primitive directly.
The architecture rule `source-trigger-ownership` checks that the emitting
method is actually wired to a template gesture. There is no autofix.

```ts
// Before: the loader writes the count.
const count = yield* state('count', 0, function* ({ update }) {
  yield* craftMethod('addOne', () => update((n) => n + 1));
});
yield* asyncProcess('addLater', {
  method: (_press: MouseEvent) => ({}),
  loader: function* () {
    yield* craftSleep(1000);
    yield* count.addOne(); // reported
    return {};
  },
});

// After: the count reacts to the process ending.
const addLater = yield* asyncProcess('addLater', {
  method: (_press: MouseEvent) => ({}),
  loader: function* () {
    yield* craftSleep(1000);
    return {};
  },
});
yield* state('count', 0, function* ({ update }) {
  // `status`, not `value`: the value empties when a run starts, and that is
  // not the process ending.
  yield* on$(
    toChanges(addLater.status).pipe(filter((status) => status === 'resolved')),
    () => update((n) => n + 1),
  );
});
```

In the auth example, a state insertion previously reacted to changes of the sign-in value and a separate process redirected the sign-in page.

```ts
yield* state('session', noSession(), function* ({ set, update }) {
  yield* craftMethod('signOut', () => set(noSession()));
  yield* on$(toChanges(signIn.value), (result) =>
    update((current) => (result?.ok ? result.session : current)),
  );
});
// on the sign-in page
yield* asyncProcess('leaveWhenSignedIn', {
  method: toChanges(session),
  loader: function* () {
    void router.navigate({ to: 'dashboard' });
    return {};
  },
});
```

The state now reacts to successful loader results. The guest route owns the
redirect, and signing out clears the session through its own insertion.

```ts
const signIn = yield* mutation('signIn', { method: credentialsToParams, loader });

yield* state('session', noSession(), insertStatePipe(
  insertStateReactOnMutation(signIn, {
    filter: ({ mutationValue }) => mutationValue.ok,
    update: ({ mutationValue }) => mutationValue.session,
  }),
  function* ({ set }) {
    yield* craftMethod('signOut', () => set(noSession()));
  },
));

export const guestGuard = craftGen(function* () {
  const { session } = yield* AuthSession();
  return (yield* session()) === undefined
    ? true
    : craftException({ _tag: 'ALREADY_SIGNED_IN' });
});
```

There are no automatic fixes in this preset. Check the affected lifecycle,
route, and UI states before replacing a matching pattern.

## Keep derived state in services

`craft-ts/no-craft-computed-in-component` is an error in the `recommended` and
`plainFrontend` presets, including generated apps. A component consumes its view service
and renders its readers; the service owns derived values.

Before — the component derives a filtered list from a data service:

```ts
export const ItemList = craftComponent('ItemList', function* () {
  const store = yield* ItemStore();
  const visibleItems = yield* craftComputed('visibleItems', function* () {
    const items = yield* store.items();
    return items.filter((item) => item.visible);
  });
  return ul(forNode(visibleItems, { track: (item) => item.id }, renderItem));
});
```

After — the service owns the derivation and the component renders it:

```ts
export const { ItemListView } = craftService(
  { name: 'itemListView', providedIn: 'global' },
  function* () {
    const store = yield* ItemStore();
    yield* craftComputed('visibleItems', function* () {
      const items = yield* store.items();
      return items.filter((item) => item.visible);
    });
  },
);

export const ItemList = craftComponent('ItemList', function* () {
  const { visibleItems } = yield* ItemListView();
  return ul(forNode(visibleItems, { track: (item) => item.id }, renderItem));
});
```

There is no autofix: moving a derivation requires choosing its service scope
and updating the service's exposed interface.

## Read a component's primitive where it is used {#no-component-primitive-read}

A component may declare a `state`, a `query`, a `mutation`, an `asyncProcess`,
`queryParams`, a `craftStateMachine` or a `streamSignal`. Its factory is what renders it: a value
read there makes the factory run again, and each run declares the primitive
anew. The state goes back to its initial value, and a query loads, changes its
status and runs the factory again, without end.

`craft-ts/no-component-primitive-read` is an error in the `recommended` and
`plainFrontend` presets. `oxlint --fix` does not move the read: only you know which
binding needs it.

```ts
// ❌ craft-ts/no-component-primitive-read
const Users = craftComponent('Users', function* () {
  const users = yield* query('users', { params: () => true, loader });
  const status = yield* users.status();
  return p(status);
});
```

```ts
// ✅ hand the reader to the binding, or read it inside one
const Users = craftComponent('Users', function* () {
  const users = yield* query('users', { params: () => true, loader });
  return [
    p(users.status),
    p(function* () {
      return (yield* users.value())?.length ?? 0;
    }),
  ];
});
```

`settled(users)` and `craftUse(users.status())` in the factory are reads too.
When the factory itself needs a value derived from the primitive, declare both
in the component's `craftService`.

## Read service values where the template uses them

`craft-ts/no-component-service-binding` is an error in the `recommended` and
`plainFrontend` presets. It reports a `const` bound to a yielded service result, values
destructured from that result, and aliases of those values in the
`craftComponent(...)` factory. Read each service value inside the template
binding that consumes it.

Before — the component factory keeps a service result for a later callback:

```ts
export const ReplayPanel = craftComponent('ReplayPanel', function* () {
  const replay = yield* ReplaySession();
  return button('pause', {
    type: 'button',
    click: function* () {
      replay.seekReplayBeforeSequence(0);
    },
  });
});
```

After — the event binding resolves the service at its use site:

```ts
export const ReplayPanel = craftComponent('ReplayPanel', function* () {
  return button('pause', {
    type: 'button',
    click: function* () {
      (yield* ReplaySession()).seekReplayBeforeSequence(0);
    },
  });
});
```

The rule allows yielded service reads inside template callbacks and does not
autofix, because each value must be moved to the template binding that owns its
use.

## Read a service where a query uses it {#read-a-service-where-a-query-uses-it}

A service body can read a dependency at its top and hand it to a query, or read
it inside the `params` or `loader` that needs it. `craft-ts/prefer-query-inline-service-read`
is an error in the `recommended` and `plainFrontend` presets. It reports a
`const x = yield* Service()` at the top of a `craftService` body whose every use
is inside the `params` or `loader` of a `query`, `mutation` or `asyncProcess`.

Before — `ElfServer` is read at the top, and only the loader uses it:

```ts
function* () {
  const server = yield* ElfServer(); // ❌ craft-ts/prefer-query-inline-service-read
  yield* query('userRequest', {
    params: () => 1,
    loader: function* ({ params }) {
      return yield* server.user(params);
    },
  });
}
```

After — the loader reads it where it serves:

```ts
function* () {
  yield* query('userRequest', {
    params: () => 1,
    loader: function* ({ params }) {
      return yield* (yield* ElfServer()).user(params);
    },
  });
}
```

This is about **locality**, not exposure. A `craftService` exposes only the
named primitives it yields: `ElfServer` and its members are not part of the
service's shortcut or its public type either way, and the dependencies the
service needs are the same in both forms. Nor does the second form cost a
second construction or load: the service is built once per injector, and a read
in `params` or `loader` is one lookup per evaluation, evaluated and loaded as
often as the same query without it. What changes is where a reader finds the
dependency: in the request that needs it, not in the service's preamble.

The rule leaves a read alone when anything else uses it, whether in the body
(`craftExpose('server', server)`), in a `craftComputed` or `craftMethod`, in
another property of the config, or through a destructuring. The editor offers the move as a **suggestion**, never as `oxlint --fix`, because the read
moves from when the service is built to each evaluation. With several uses in one generator
`params` or `loader`, it declares `const x = yield* Service()` once at the top of that
callback. Otherwise, when each use is directly in a generator callback, it reads the service
inline at each use, as above. With an `async` callback, or a use inside a closure of several
callbacks, there is no suggestion: turn the callback into a generator first.

## Promise and transport boundaries

These rules protect the same boundary: asynchronous work must remain visible to
the Craft resource that owns it. A native `Promise` may eventually resolve, but
it does not describe which Craft dependencies were read, where suspension
occurred, or which resource should be cancelled and receive the exception.

### Keep resource loaders generator-based

```ts
// Incorrect: the native Promise hides the request from the Craft lifecycle.
query('usersQuery', {
  loader: async () => (await fetch('/api/users')).json(),
});

// Correct: the resource owns a tracked, yieldable request.
query('usersQuery', {
  loader: function* () {
    return yield* CraftHttpClient.get(({ response }) => ({
      url: '/api/users',
      success: response<User[]>(),
    }));
  },
});
```

`no-async-await` rejects `async`, `await`, and `for await...of` in Craft code.
`require-generator-resource-loader` additionally checks that `query`,
`mutation`, and `asyncProcess` loaders are generators. Use `yield*` for Craft
operations so every suspension stays tracked.

The loader signature should also stay inferred:

```ts
// Incorrect: these annotations can mask a mismatch in the resource contract.
loader: function* ({ params }: { params: string }): Generator<Yielded, Result, unknown> {
  return yield* client({ token: params });
}

// Correct: infer params and the generator result from the resource and body.
loader: function* ({ params }) {
  return yield* client({ token: params });
}
```

`no-explicit-resource-loader-type` reports only annotations on the loader
signature. Type annotations for local variables and function contracts outside
the loader remain allowed.

### Do not clean up after the fact in a query loader

An aborted `query` generator loader is never resumed: the code after `yield*`,
`finally` included, does not run. In the body of that generator
`abortSignal.aborted` is always `false`.

```ts
// Incorrect: the camera is never stopped, the lock never released on abort.
loader: function* ({ abortSignal }) {
  const lock = acquireLock();
  try {
    const stream = yield* craftAwait(openCamera());
    if (abortSignal.aborted && !isCraftException(stream)) stopCamera(stream);
    return stream;
  } finally {
    lock.release();
  }
}

// Correct: neither release depends on the loader being resumed.
loader: function* ({ abortSignal }) {
  const lock = acquireLock();
  const request = openCamera();
  void request.then(
    () => lock.release(),
    () => lock.release(),
  );
  abortSignal.addEventListener(
    'abort',
    () => void request.then(stopCamera, () => undefined),
    { once: true },
  );
  return yield* craftAwait(request);
}
```

`no-dead-abort-check-in-query-loader` reports:

- `aborted`, `reason` and `throwIfAborted()` read in the loader's own body;
- a `finally` whose `try` statement contains a `yield`. It cannot tell whether
  that `yield` suspends, so it reports every one of them.

It covers `query` loaders. It leaves callbacks declared in the loader alone, as well as `mutation` and
`asyncProcess` loaders. It follows a loader and a config declared in the same
file; it does not follow the signal into a helper or an imported
loader. There is no autofix, because only you know what has to be released. See
[Releasing what a loader acquired](/guide/state/server-state#releasing-what-a-loader-acquired).

### Return an HTTP request without craftAwait

A `query`, `mutation` or `asyncProcess` loader already waits for the request it
returns. `craftAwait` gives the same value, the same `HttpError` and the same
cancellation, and adds a `CRAFT_PROMISE_REJECTED` exception to the resource.

```ts
// Incorrect: the wrapper adds nothing.
loader: function* ({ params }) {
  return yield* craftAwait(yield* getItem(params));
},

// Correct.
loader: function* ({ params }) {
  return yield* getItem(params);
},

// Correct: the response is read in the loader, so it has to be awaited.
loader: function* ({ params }) {
  const item = yield* craftAwait(yield* getItem(params));
  return item.id;
},
```

`no-redundant-craft-await` finds the request by its type, so it sees
`CraftHttpClient`, a client made with `craftHttpClient` and a service method. It
needs a `tsconfig.json` that holds the file, and stays silent without one.

It offers a suggestion, not an autofix: the resource loses
`CRAFT_PROMISE_REJECTED`, so remove the reaction that names it, if there is one.

The rule leaves these alone:

- a response read or handled in the loader (`.pipe(catchTag(...))`);
- a promise from an SDK or a browser API, and `craftAwait` with options;
- a return inside a `try`, and a loader followed by `.pipe(...)`, where the
  failure can be caught;
- a loader that is exported or also called by other code.

It also misses a loader imported from another file, a helper the loader delegates
to with `yield*`, a return such as `ok ? yield* craftAwait(request) : undefined`,
and `craftAwait(() => request)`.

### Keep transport and types honest

```ts
// Incorrect: direct fetch bypasses Craft response/error tracking.
const result = await fetch('/api/users');

// Correct: use the Craft client in the owning resource loader.
return (
  yield* CraftHttpClient.get(({ response }) => ({
    url: '/api/users',
    success: response<User>(),
  }))
);
```

For a raw binary body, use `CraftBinaryHttpClient.put(...)`, `.post(...)` or
`.patch(...)`; do not use a type
assertion to force `CraftHttpClient` to accept a `Blob`. An assertion only
silences TypeScript — it does not change the runtime value or transport.
That is why `prefer-craft-http-transport` and
`no-type-assertions-in-resource-loader` report these patterns.

### Preserve primitive inference

The insertion callback already receives a contextual type, and the primitive
already knows the complete type of its generator. Do not repeat either type at
the boundary:

```ts
// ❌ craft-ts/no-explicit-craft-insertion-type
insertQueryPipe(
  function* ({ resource }): Generator<SpaceQueryView, void, unknown> {
    yield* craftComputed('items', () => resource.value());
  },
);

// ❌ craft-ts/no-craft-primitive-type-assertion
const generator = query('spaceItems', config) as unknown as Generator<
  unknown,
  SpaceQueryRef,
  unknown
>;

// ✅
const generator = query(
  'spaceItems',
  config,
  insertQueryPipe(function* ({ resource }) {
    yield* craftComputed('items', () => resource.value());
  }),
);
```

The assertion is especially harmful around a composed insertion pipe: it
replaces the type that carries the derived properties and their dependencies.

### Prefer primitive deep-yieldable insertions

When a property is read from the result of a primitive, expose the deep view at
the primitive boundary. This keeps the property reader connected to the
primitive and avoids an extra adapter:

```ts
// ❌ craft-ts/prefer-insert-deep-yieldable
const spaceQuery = yield* spaceQueryGenerator;
const deepItems = deepYieldable(spaceQuery.items);

// ✅ add insertDeepYieldable() to the query call, then:
const spaceQuery = yield* spaceQueryGenerator;
const items = spaceQuery.items;
```

#### A `craftComputed` is read differently

The rule only reports a property the primitive itself can adapt. A value
published by `craftComputed(...)` is not one: `craftComputed` takes only
`options?: CreateComputedOptions<T>`, with no insertion pipe and no deep option,
so there is no `insertDeepYieldable()` to add on it. The rule therefore leaves
`deepYieldable(...)` at the read site alone when the property is declared with
`craftComputed('name', …)` in the primitive's own insertion, and it never
follows a value that is itself a `craftComputed`. At the read site,
`deepYieldable(...)` is then the right and only form:

```ts
const catalog = yield* state('catalog', { products: [] }, function* () {
  yield* craftComputed('visible', function* () {
    return (yield* products()).filter((product) => product.inStock);
  });
});

// ✅ not reported: a craftComputed cannot take the insertion
const visible = deepYieldable(catalog.visible);

// ❌ reported: `products` belongs to the state, which can take it
const products = deepYieldable(catalog.products);
```

The rule reads the insertions written in the primitive call. A `craftComputed`
declared in an insertion defined elsewhere stays out of its sight.

Expected failures should use `craftException(...)` so they remain typed and
available through the resource's exception state. `no-throw` keeps technical
throws limited to explicit adapter boundaries, where they can be translated
into the Craft exception channel.

### Accessibility (`craft-ts/a11y`)

Spread `craftRules.configs.a11y.rules` to enable the WCAG 2.2 AA preset as
`error`. The rules walk **all** hyperscript in the file (`craftTemplate`,
extracted factories, `h('tag')`), not only `craftComponent` argument 3.

A call counts as an element only when its helper is imported from
`@craft-ts/component`, under its own name or an alias. A parameter named
`label`, or a `select` function of your domain, is not one. The rules also
follow a re-export published by a file of your project (`export * from
'@craft-ts/component'`), through relative and `tsconfig` path imports. They do
not follow a re-export published by another package.

- `prefer-named-html-helpers`: forbids `h('img')` / `h('button')` when a named helper exists
- `require-interactive-local-name`: requires a string-literal first argument on interactive helpers; the local name is the third segment of `data-craft-name="${component}:${tag}:${localName}"` It also reads namespace imports (`html.button(...)`).
- `img-has-alt`, `iframe-has-title`, `button-has-type`, `anchor-has-href`
- `control-has-accessible-name`, `label-has-associated-control`, `heading-has-content`
  — a label is associated with any HTML labelable element (`button`, `input`
  other than hidden, `meter`, `output`, `progress`, `select`, `textarea`) it
  wraps or targets with `htmlFor`, and its text names that control:

  ```ts
  // ❌ a div is not labelable, even with role=switch
  label([span('Dark mode'), div({ role: 'switch', 'aria-checked': 'false' })]);
  // ✅ the wrapping label associates and names the native button
  label([
    span('Dark mode'),
    button({ type: 'button', role: 'switch', 'aria-checked': 'false' }),
  ]);
  ```

  See [Labels and labelable controls](/guide/components/accessibility#labels-and-labelable-controls).

- `no-noninteractive-element-interactions`, `no-positive-tabindex`
- `valid-aria`, `role-has-required-aria`, `target-blank-noopener`
- `prefer-relative-heading`, `require-route-heading-outline`,
  `require-outlet-heading-section`, `no-heading-level-skip`

  A native control already carries its state, so `role-has-required-aria` asks
  for no `aria-checked` on `input[type=checkbox][role=switch]` (or
  `menuitemcheckbox`), nor on a radio input, nor `aria-valuenow` on a range.
  `no-noninteractive-element-interactions` lets a composite widget (`tree`,
  `grid`, `treegrid`, `tablist`, `menubar`, `menu`, `listbox`, `radiogroup`,
  `row`) take the keyboard on its container when it has a `tabIndex`, an
  `aria-activedescendant`, or a focusable element written inside it.

See [Accessibility](/guide/components/accessibility).

The two migration rules also expose a VS Code Oxlint Quick Fix suggestion that inserts a temporary local disable comment with the intended migration note when you need to unblock a file before doing the full refactor.

The template and reactivity rules are intentionally diagnostic-only: replacing a
resource or subscription can change lifecycle and error semantics, so the rule
points at the Craft primitive without applying a potentially unsafe rewrite.

### Why templates use blocks

Craft template blocks preserve the branch structure in the type-level render
contract. A ternary or `condition && node` produces only a computed value, so
the type checker cannot assert which branch renders which content. Keep derived
values and business decisions in the component's state/query layer, then make
the template express visibility explicitly:

```ts
ifNode(
  isReady,
  () => p('Ready'),
  () => p('Loading…'),
);

matchNode.exhaustive(query.exceptions, '_tag', {
  NOT_FOUND: () => p('Not found'),
  FORBIDDEN: () => p('Forbidden'),
});
```

This rule is for Craft's TypeScript templates. It does not rewrite external
template languages.

The same restriction applies to boolean expressions. A negation is still
application logic, even when it is used only for a DOM property:

```ts
// Incorrect: the template derives the disabled state.
button(
  {
    disabled: function* () {
      return !(yield* machine.canGoBack());
    },
  },
  'Back',
);

// Correct: derive it with a named computed and bind the result.
const backDisabled = craftUse(
  craftComputed('backDisabled', function* () {
    return !(yield* history.canGoBack());
  }),
);
return { backDisabled };
```

Keep the template to layout and binding. Move labels, formatted values,
validation state, and other decisions into `state()` or `craftComputed()`.

### Derived values belong to their primitive

When a computed reads only one local primitive, declare it in that primitive's
insertion. This keeps the dependency visible and lets pending/exception
boundaries name the actual source:

```ts
const users = yield* query('users', config, function* ({ resource }) {
  yield* craftComputed('total', function* () {
    return (yield* settled(resource)).length;
  });
});
```

Do not create `craftComputed('total', ...)` beside the query when the
computation depends only on `users`.

### Keep casts and synchronous reads out of templates

Craft templates reject `as ...` / angle-bracket assertions and warn on
`craftUse(...)`. Fix the type or perform the synchronous-to-reactive
conversion in the component logic, then expose a typed reader or generator to
the template:

```ts
const typedStep = machine.stepState as unknown as () => { step: Step };
return { typedStep };

// Template: no cast and no craftUse.
matchNode.exhaustive(typedStep, 'step', steps);
```

`no-craft-use` warns throughout Craft TypeScript outside test files, including
documentation snippets that teach business code. A synchronous read can hide
where a reactive dependency is consumed; declare it in the owning generator
with `yield*` and expose the resulting Craft value. Test files may use
`craftUse` to inspect a value synchronously or to exercise a generator at a
precise boundary. This rule is a warning, so lint does not block code while
the right Craft abstraction is being chosen.

### Form and accessibility diagnostics

The accessibility preset also checks the static structure of hyperscript:

- give every `label` an `htmlFor` matching the control `id`, or wrap the control;
- give named controls and helpers a unique string local name;
- use `button` or `a` for interactions instead of adding `click` to a `div`;
- add a `prefers-reduced-motion` branch whenever component CSS defines an
  animation or transition.

These checks run on Craft TypeScript templates and extracted helper factories,
so moving markup into a local function does not bypass them.

### Reactive values belong in binding callbacks

`require-reactive-template-bindings` uses TypeScript type information to find
reactive reads. Reading a signal while constructing a VNode would make it a
dependency of the structural component render, so the rule rejects this form:

```ts
// Incorrect: count is read by the component template.
p(`Count: ${count()}`);
button({ disabled: isDisabled() }, 'Save');
div({ class: { active: isActive() } });
```

Keep each read inside the callback owned by its DOM binding. Pass a yieldable
reader. When a text needs formatting, build it in a named `craftComputed` and
pass that reader:

```ts
const countLabel = yield* craftComputed('countLabel', function* () {
  return `Count: ${yield* count()}`;
});

p(count);
p(countLabel);
button({ disabled: isDisabled }, 'Save');
div({ class: isActiveClass });
```

Literal and otherwise static values are still allowed, as are reads performed
from DOM events and `onXxx` output callbacks. The rule is type-aware: it
reads the types from the `tsconfig.json` nearest to the file.

The same rule rejects helper calls and data transformations inside a binding,
even when the reactive value was first copied into a local variable. This keeps
derived display values in an insertion or a service `craftComputed`, where the
dependency and its presentation are exposed together.

Before — the template reads a saved session and formats its timestamp itself:

```ts
span({ class: ui.listLinkTitle }, function* () {
  const { session: saved } = yield* item();
  return sessionDate.format(new Date(saved.createdAt));
});
```

After — add the label while building the derived view model, then bind the
already prepared value:

```ts
const derived = yield* craftComputed('derived', function* () {
  const sessions = yield* savedSessions();
  return sessions.map((session) => ({
    session,
    createdAtLabel: sessionDate.format(new Date(session.createdAt)),
  }));
});

span({ class: ui.listLinkTitle }, function* () {
  return (yield* item()).createdAtLabel;
});
```

#### Composed text and calculations

A binding reads a value; it does not build one. The rule also rejects text
composed with `yield*` (template literal or `+`) and arithmetic on reactive
values.

Before:

```ts
p(function* () {
  return `Painted cells: ${yield* paintedCount()}/${total}`;
});
progress({
  value: function* () {
    return (yield* done()) * 100;
  },
});
```

After:

```ts
const paintedLabel = yield* craftComputed('paintedLabel', function* () {
  return `Painted cells: ${yield* paintedCount()}/${total}`;
});
const percent = yield* craftComputed('percent', function* () {
  return (yield* done()) * 100;
});

p(paintedLabel);
progress({ value: percent });
```

For a list row, prepare the label in the computed that builds the rows. For a
component input, compute it in a service provided by the component, or let the
parent pass the finished label.

With [`@craft-ts/i18n`](/guide/i18n/runtime#reactive-translation), the message
in the catalogue composes the text. Give the translation directly to the
template, passing a reader for each reactive parameter. Keep the computed for a
summary that is reused:

```ts
// catalogue: items: plural(count, { one: msg`${count} item`, other: msg`${count} items` })
p(I18n.translate('cart.items', { count: Cart.count }));

const summary = yield* craftComputed('summary', function* () {
  return yield* t('cart.items', { count: count })();
});
p(summary);
```

These remain valid:

- technical identifiers: `id`, `for`, `htmlFor`, `name`, `key`, `href`, `src`,
  `class`, `style`, `data-*`, `aria-labelledby`, `aria-describedby`,
  `aria-controls`, `aria-owns`, `aria-activedescendant` and view transition
  names. Text a user reads or hears (`aria-label`, `title`, `alt`,
  `placeholder`, component inputs) is still checked;
- composed text given to a component input named as an identifier: `id`,
  `for`, `htmlFor`, `data-*`, the `aria-*` references above, or a name ending
  in `Id` or `Ids` (`inputId`). Calculations and derived calls are still
  reported there;
- arithmetic on a `forNode` position, such as `(yield* index()) + 1`;
- a comparison such as `(yield* page()) <= 1`. A calculation inside one of its
  operands is still reported.

There is no autofix: Oxlint cannot choose the owning insertion, computed name,
or view-model shape. Craft primitive reads and calls used to construct render
nodes remain allowed, as do message-catalog interpolation helpers and DOM
event/output callbacks.

### Keep async results visible to the template checker

`craft-ts/require-settled-template-read` is an error in `recommended`
and `plainFrontend`. A raw `value` read does not suspend or carry
exception codes to the template checker. Even an `asyncStateNode` would not
see its loading state.

```ts
// Incorrect: a pending users query can look like an empty list.
return forNode(users.value, { track: (user) => user.id }, renderRow);

// Incorrect: no decision for a successful, empty list.
return forNode(users.settledValue, { track: (user) => user.id }, renderRow);

// Correct: both a pending request and a successful empty list are covered.
return div([
  // (inside an element whose class carries an `asyncSlot`)
  asyncStateNode(users, { loading: () => UsersSkeleton() }),
  forNode(users.settledValue, { track: (user) => user.id, empty: () => p('No users') }, renderRow)
    .pipe(pendingNode())
    .pipe(catchNode.exhaustive({ USERS_UNAVAILABLE: () => RetryPanel() })),
]);
```

For derived data, use `yield* settled(users)` in a `craftComputed` and bind
that computed by reference. A plain lambda such as `p(() => users.settledValue().name)`
is also flagged because it can hide the source from TypeScript. Pick the actual
exception codes and UI for the resource. If the query declares a reload trigger,
add `reloading: () => RefreshIndicator()` to the boundary or an ancestor. When
the indicator belongs somewhere else than around the data, answer the states of
the settled read with [`asyncStateNode`](../components/async-state-node.md) —
the read stays `settledValue`, and the rule has nothing to say about it. A raw
`value` stays flagged even when an `asyncStateNode` names the same resource.
There is no `oxlint --fix`: automatically switching to a suspending
read would change what the user sees. A direct `forNode` over a recognized
resource's `settledValue` with literal options needs `empty`. Use `empty: () => []`
for an intentionally silent result. Ordinary loops, computed aliases and spread
options are not inferred by this check.

The rule checks references and calls such as `users.value` and
`yield* users.value()` in the returned HTML bindings, `heading`, `ifNode`
and `forNode` of a `craftComponent`. It follows imports of local `query`,
`mutation`, `asyncProcess` and their Effect variants. With typed linting it
also recognises service resources by the Craft brand of `settledValue`.
It follows simple built-in conversions such as `String(yield* users.value())`,
but skips events, outputs and unrelated `.value` APIs. It does not follow
shadowed conversions, arbitrary helpers or data copied into locals before the template.

A view that reads `status`, `isLoading`, `hasValue` or `hasException` for
the same resource in the same branch or an enclosing view may handle partial
data manually. A status shown only in the opposite `ifNode` or ternary branch
cannot cover the result. For example, `ifNode(showStatus, () => p(users.status),
() => p(users.value))` is rejected; move the status outside the conditional
or use a settled binding with its boundaries.
The rule leaves that decision to the developer: this exemption is **not**
proof that every state is handled. Prefer [settled reads and typed
boundaries](../components/pending-node.md) for that guarantee.

### Pass simple yieldable callbacks directly

`prefer-direct-yieldable-callback` removes a generator wrapper when the
template only delegates one zero-argument callback. It handles both a value
binding and a generator method:

```ts
// Before: redundant wrappers around the callbacks.
button(
  {
    *click() {
      yield* press();
    },
  },
  function* () {
    return yield* label();
  },
);

// After `oxlint --fix`.
button({ click: press }, label);
```

Member callbacks are supported as well when the access is static and has no
arguments:

```ts
// Before.
span(function* () {
  return yield* counter.increment();
});

// After.
span(counter.increment);
```

The rule leaves callbacks with parameters, extra statements, or additional
computation unchanged. In those cases the generator contains behavior that
cannot be represented by passing the callback reference alone.

### Wrap event callbacks that call yieldable methods

`require-craft-method-for-yieldable-callback` checks the callbacks a template
binds to an event. A plain arrow that calls a yieldable Craft method only builds
an invocation nobody drives, so the action never runs:

```ts
// Before: rejected — the arrow returns an undriven generator.
const updatePageSize = (event: Event) =>
  pagination.updatePageSize(Number((event.target as HTMLSelectElement).value));
select({ change: updatePageSize });
DsButton({ label: 'Save', press: () => View.save() });

// After: the callback is a Craft action the runtime drives.
const updatePageSize = craftMethod('updatePageSize', function* (event: Event) {
  yield* pagination.updatePageSize(
    Number((event.target as HTMLSelectElement).value),
  );
});
select({ change: updatePageSize });
DsButton({ label: 'Save', press: View.save });
```

There is no autofix: name the action with `craftMethod(...)`, or pass the
method reference when the callback only forwards to it.

A callback counts as an event binding when its key is one the runtime binds as
a listener — a DOM event name from the component host vocabulary (`click`,
`input`, `change`, `submit`, `keydown`, …) or any `onXxx` key — or when it is
passed to a component input declared as `Output<Handler>`. Every other
function-valued property renders nodes and is left alone, so this is valid:

```ts
// Valid: render callbacks build nodes, they handle no event.
matchNode.exhaustive(Job.phase, {
  running: () => p(Job.t('loading')),
  finished: () => p(Job.t('done')),
});
```

The rule requires type information, which it reads from the nearest
`tsconfig.json`: it identifies yieldable methods and component outputs from their
types. Without it, the rule reports a single `missingTypeInfo` diagnostic
instead of checking callbacks.

### Act on a list item without the DOM {#template-item-action}

`no-imperative-template-action-chain` refuses a handler that runs two actions.
It does not ask for the item's data to travel through the DOM, and
`no-dom-closest-in-template-handler` refuses that detour: writing the id in a
`value`, then reading it back with `event.target.closest('button')`, rebuilds
what the item already holds.

A `forNode` item is a reader. A handler reads it, which is not an action, and
calls **one** action with what it read:

```ts
// Before: the id goes into the DOM, then comes back through the Event.
button(
  'goToPage',
  { type: 'button', value: page.key, click: PageList.select },
  page.label,
);
// …and, in the action: event.target.closest('button')?.value

// ❌ no-dom-closest-in-template-handler, inline too
button({
  *click(event: Event) {
    const id = (event.target as Element).closest('button')?.value;
    yield* current.select(Number(id));
  },
});
```

After:

<<< @/tests/snippets/guide/routing/oxlint-rules/item-action.spec.ts#item-action

The action takes the id (`select(id: number)`), not an `Event`, so the same
method is called from a test, a route or another handler without a DOM. Two
actions on one gesture are still one `source$` event that each primitive
reacts to through `on$`.

The rule looks at the handlers written in the template, where it can tell a
Craft gesture from DOM infrastructure. It does not follow a call into a helper
function or a module: a `closest` inside `buttonValue(event)` is invisible to
it, and `.closest` stays legitimate in a document listener, a focus helper or
a pointer gesture that has no item to read.

### Destructure directly from `yield*`

`prefer-direct-yieldable-destructuring` removes a temporary when a later
statement only destructures that value and the temporary has no other reads.
This keeps a yielded service result and the values used from it in one
declaration:

```ts
// Before: playback is only an intermediate value for this destructuring.
const playback = yield* ReplayPlayback();
const { send, updateReplayViewport } = playback;

// After `oxlint --fix`.
const { send, updateReplayViewport } = yield* ReplayPlayback();
```

The rule is enabled at `error` in the `recommended` and `plainFrontend` presets, so
generated apps receive it automatically. It reports any temporary whose only
use is an object destructuring. `oxlint --fix` handles adjacent `const`
declarations; when statements separate them, move the destructuring beside its
`yield*` call manually because that preserves the evaluation order. Cases with
type annotations or additional uses are left alone.

### Yield the boundary shortcut

Injectable boundaries expose a shortcut for each of their methods:
`CraftRandomRuntime.next()`, `CraftTemporalRuntime.now()`,
`LocalStorage.getItem(...)`, `BrowserLocation.reload()`, and so on.
`prefer-boundary-shortcut` reports a handle that is resolved only to call one
method on it, once:

```ts
// Before: `random` exists only to be called once.
const random = yield* CraftRandomRuntime();
yield* craftSleep(latency(random.next()));

// After `oxlint --fix`.
yield* craftSleep(latency(yield* CraftRandomRuntime.next()));
```

The inline form `(yield* CraftTemporalRuntime()).dateNow()` becomes
`(yield* CraftTemporalRuntime.dateNow())`. The fix removes the declaration,
replaces the call in place (so argument evaluation order is unchanged), and
adds parentheses where `yield*` would not parse bare, such as an operand of
`2 * (yield* CraftRandomRuntime.next())`.

The rule is enabled at `error` in the `recommended` and `plainFrontend` presets, so
generated apps receive it automatically. It stays silent when the handle is
read more than once, passed to another function, captured by a closure or a
nested generator, read in a loop, destructured, declared with `let`, or used
for a member without a shortcut (`temporal.schedule(...)`): the named handle is
then doing real work. For a service resolver such as `LocalStorageService()`,
`oxlint --fix` applies only when the matching boundary (`LocalStorage`) is
already imported; otherwise the rule reports without a fix, so import the
boundary and remove the unused service import by hand. `ConsoleService().log`
is not covered: `Console.log` records call-site metadata that the service does
not.

### Prefer deep-yieldable `forNode` items

`prefer-deep-yieldable-for-item` detects when a component reads several
properties from the same `forNode` item through repeated `yield* item()` calls.
Keep the original collection available, and expose a named deep-yieldable
view for the component:

```ts
import { insertDeepYieldable, state } from '@craft-ts/core';

// Before: every property read yields the whole item again.
forNode(catalog.products, { track: (product) => product.id }, (product) =>
  article([
    span(function* () {
      return (yield* product()).category;
    }),
    span(function* () {
      return (yield* product()).name;
    }),
  ]),
);

// After: the named view keeps each property read lazy and reactive.
const catalog =
  yield* state('catalog', { products }, insertDeepYieldable('products'));

forNode(
  catalog.deepYieldableProducts,
  { track: (product) => product.id },
  (product) => article([span(product.category), span(product.name)]),
);
```

The rule is diagnostic-only because choosing the insertion belongs to the
primitive that owns the collection. `insertDeepYieldable('products')` leaves
`catalog.products` unchanged and adds `catalog.deepYieldableProducts`.

For a filtered `craftComputed`, keep the filtered list derived. Wrap its reader
once with `deepYieldable(visibleTodos)` in the model, expose it with `craftExpose`,
and pass that exposed reader directly to `forNode`. Do not add a mirror state or
adapt each row in the template.

### Yield insertion writes from generator methods

`require-yieldable-insertion-write` requires `set(...)`, `patch(...)`, and
`update(...)` calls to be delegated with `yield*` when they are used inside a
generator method:

```ts
yield* craftMethod('nextPage', function* () {
  const current = yield* state();
  return yield* patch({ page: current.page + 1 });
});
```

Insertion methods that are not generators
(`craftMethod('reset', () => set(0))`) may return a write directly; the
insertion wrapper consumes that result for them.

## What generates what

Several rules do more than complain — they write code you would otherwise
maintain by hand:

| Rule                                         | Generates                                                     |
| -------------------------------------------- | ------------------------------------------------------------- |
| `require-assert-exhaustive-route-exceptions` | the collection-level exhaustiveness assert                    |
| `require-child-route-mount-check`            | the `assertChildRouteMounts(...)` call and its import         |
| `require-lazy-load-with-retry`               | the `withRetry(...)` wrapper on lazy route imports            |
| `prefer-direct-yieldable-callback`           | replaces redundant generators with direct callback references |
| `prefer-direct-yieldable-destructuring`      | inlines a `yield*` result into its only object destructuring  |
| `prefer-boundary-shortcut`                   | the boundary shortcut call, and removes the single-use handle |

## Other rules of the plugin

The **`recommended`** column gives the level the preset sets; `—` means the rule is not in it.

### Names that match their declaration

A primitive, service member, component or directive takes its name as a string. These rules keep that string equal to the variable it is bound to, so traces, the architecture graph and DI report the right name.

| Rule                                      | What it asks                                                                                                        | `recommended` |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ------------- |
| `craft-ts/craft-component-name-match`     | `craftComponent(name, …)` is named after its variable                                                               | `warn`        |
| `craft-ts/craft-directive-name-match`     | `craftDirective(name, …)` is named after its variable                                                               | `warn`        |
| `craft-ts/craft-state-name-match`         | `state(name, …)` is named after its variable: inside a `craftService`, it is the key the primitive is exposed under | `warn`        |
| `craft-ts/craft-query-name-match`         | the same for `query(name, …)`                                                                                       | `warn`        |
| `craft-ts/craft-mutation-name-match`      | the same for `mutation(name, …)`                                                                                    | `warn`        |
| `craft-ts/craft-async-process-name-match` | the same for `asyncProcess(name, …)`                                                                                | `warn`        |
| `craft-ts/craft-query-params-name-match`  | the same for `queryParams(name, …)`                                                                                 | `warn`        |
| `craft-ts/craft-method-name-match`        | the same for `craftMethod(name, …)`                                                                                 | `warn`        |
| `craft-ts/craft-computed-name-match`      | the same for `craftComputed(name, …)`                                                                               | `warn`        |
| `craft-ts/craft-source-name-match`        | the same for `source$(name)`, and for its name type argument once `T` is written                                    | `warn`        |

### Craft boundaries and runtime

| Rule                                              | What it asks                                                                                                                             | `recommended` |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| `craft-ts/require-primitive-generator-unwrap`     | a primitive call returns a generator: consume it with `yield*` in a generator factory; `craftUse(...)` is advised and autofixed in tests | `warn`        |
| `craft-ts/no-craft-use-in-template`               | no `craftUse(...)` while a component template is built; pass the reactive reader                                                         | —             |
| `craft-ts/no-template-elements-in-craft-service`  | template nodes and blocks stay in `craftComponent`, not in `craftService`                                                                | `error`       |
| `craft-ts/no-server-function-outside-resource`    | a server-function call is returned by a `query`, `mutation` or `asyncProcess` loader                                                     | `error`       |
| `craft-ts/no-invalid-insertion-pipe`              | an insertion pipe has two insertions or more, none empty; `query`, `mutation`, `asyncProcess` take one insertion or a pipe               | `error`       |
| `craft-ts/no-redundant-primitive-insertion`       | an insertion does not re-declare a property the primitive already provides                                                               | `error`       |
| `craft-ts/no-redundant-craft-await`               | a resource loader returns an HTTP request without `craftAwait`                                                                           | `error`       |
| `craft-ts/prefer-query-method-over-state-trigger` | a `state` that only feeds resource `params` becomes `queryParams` (kept across reloads, shared by URL) or `method`                       | `error`       |
| `craft-ts/prefer-browser-boundaries`              | no direct browser global (`window`, `document`, `localStorage`, …) where a [browser boundary](/guide/testing/browser-boundaries) exists  | `warn`        |
| `craft-ts/no-direct-temporal-globals`             | no direct timer or clock read in a Craft module; use the Craft temporal runtime                                                          | `error`       |
| `craft-ts/no-direct-random-globals`               | no `crypto.randomUUID()`, `crypto.getRandomValues()` or other direct randomness in a Craft module; use `CraftRandomRuntime`              | `error`       |
| `craft-ts/app-start-registry-match`               | a `craftService` using `onAppStart` is registered in `CraftAppStartRegistry`                                                             | `warn`        |

### Route checks

The [start call](/guide/routing/setup) checks providers and inputs. These rules
keep that check from being bypassed, and keep hand-written `RouteCheckedDI`
proofs honest where a project still has them.

| Rule                                              | What it asks                                                                                                                                   | `recommended` |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| `craft-ts/no-unchecked-app-config-outside-tests`  | `uncheckedAppConfig`, which turns the start check off, is used in test files only                                                              | `error`       |
| `craft-ts/no-manual-route-provider-list`          | the application provider names given to `RouteCheckedDI` are derived from the app config, not listed by hand                                   | `error`       |
| `craft-ts/no-widened-route-provider-context`      | the provider names of `RouteCheckedDI` are not widened to `string` or `any`                                                                    | `error`       |
| `craft-ts/no-awaited-navigation-in-load-children` | `loadChildren` does not [wait for a navigation](/guide/routing/scaling#do-not-await-a-navigation-in-loadchildren), which would wait for itself | `error`       |

### Security

Also available on their own as `craftRules.configs.security`.

| Rule                                       | What it asks                                                                                           | `recommended` |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------ | ------------- |
| `craft-ts/require-route-security-policy`   | every rendered route declares its `ssr` policy                                                         | `error`       |
| `craft-ts/require-server-function-timeout` | `createServer` with server functions sets `runtimeOptions.timeoutMs` and `runtimeOptions.maxBodyBytes` | `error`       |
| `craft-ts/no-auth-token-in-local-storage`  | no authentication material in `localStorage` or `sessionStorage`                                       | `error`       |
| `craft-ts/no-raw-user-url`                 | a dynamic URL goes through `safeUrl()`, `safeResourceUrl()`, `safeUrlList()` or `safeLocalImageUrl()`  | `error`       |
| `craft-ts/no-unsafe-transfer-state`        | SSR transfer states its policy explicitly                                                              | `error`       |
| `craft-ts/no-unsafe-html`                  | no raw HTML sink, `eval` or `document.write`; `unsafeHtml` needs an `allowUnsafe(...)` exception       | `error`       |
| `craft-ts/no-trust-forwarded-headers`      | `x-forwarded-*` headers are read only in the proxy boundary module                                     | `error`       |

### Tests

`e2e-*` rules come with `craftRules.configs.e2e`.

| Rule                                   | What it asks                                                                                          | `recommended` |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------- | ------------- |
| `craft-ts/e2e-session-contract`        | a Playwright test imports the craft-session `test` fixture and declares its `craftSession` annotation | —             |
| `craft-ts/e2e-user-facing-locators`    | locate by role, label or text, not by CSS class or id                                                 | —             |
| `craft-ts/no-spy-on-system-under-test` | no spy on the system under test returned by the craft test helpers                                    | `error`       |

### Translations and styles

These are opt-in: `craftRules.configs.i18n` and `craftRules.configs.typedCss`.

| Rule                           | What it asks                                                             | `recommended` |
| ------------------------------ | ------------------------------------------------------------------------ | ------------- |
| `craft-ts/require-i18n-text`   | user-visible text and labels come from the typed i18n runtime            | —             |
| `craft-ts/no-i18n-composition` | a visible message is translated whole, with parameters, not concatenated | —             |
| `craft-ts/prefer-hover-axis`   | use the `interaction.hover` axis instead of a hand-written `:hover`      | —             |

### Framework and Angular sources

These are in no preset: enable them by name where they apply.

| Rule                                         | What it asks                                                                               | `recommended` |
| -------------------------------------------- | ------------------------------------------------------------------------------------------ | ------------- |
| `craft-ts/provide-host-name-match-component` | an Angular `@Component` or `@Directive` provides `provideHostName('ClassName')`            | —             |
| `craft-ts/require-component-monitoring`      | an Angular `@Component` or `@Directive` declares `componentMonitoring()`                   | —             |
| `craft-ts/no-authored-craft-token`           | guards the `libs/core` and `libs/component` sources against the removed token architecture | —             |

## Adopting them progressively

On an existing codebase, enable them in waves rather than all at once:

1. **The route safety nets** — the `require-*` rules. Mostly autofixable. They
   generate the proofs; [architecture tests](/guide/testing/architecture#assertroutediproofs)
   (`assertRouteDiProofs`) fail CI if a proof is later removed or left unarmed.
2. **The architecture rules last** —
   `no-craft-service-component-same-file`, `prefer-craft-http-transport`,
   `require-yieldable-reactive-read`,
   `require-yieldable-template-method`, `require-yieldable-insertion-write`.
   These ask for real refactors.

The design system is the only way to style a component. The style rules —
`no-raw-class`, `no-inline-style`, `no-component-css`, `no-raw-css-value`,
`no-free-has`, `style-file-boundary` — are in `craftRules.configs.recommended`
at `'error'`, in **every** file: none of them waits for a file to import
`@craft-ts/style`.

To migrate a project in steps, turn the three binding rules off in **its own**
Oxlint config, with a `TODO` comment the migration removes:

```js
{
  // TODO: remove once this project is migrated to @craft-ts/style.
  files: ['**/src/**/*.ts'],
  rules: {
    'craft-ts/no-raw-class': 'off',
    'craft-ts/no-inline-style': 'off',
    'craft-ts/no-component-css': 'off',
  },
},
```

A genuine bypass — a third-party widget that ships its own CSS, HTML rendered
from markdown — stays possible, one line at a time, with a reason:
`// oxlint-disable-next-line craft-ts/no-component-css -- vendor date picker ships its stylesheet`.

The two migration rules also expose a VS Code quick fix that inserts a temporary
local disable comment with the intended migration note, so you can unblock a
file before doing the full refactor.

## See Also

- [Routing setup](/guide/routing/setup) — where these rules are installed
- [CLI automation](/guide/routing/automation) — the codemods they complement
- [Architecture rules](/guide/testing/architecture) — graph-wide constraints Oxlint cannot see
- [Activating the style system](/guide/style/setup) — what the four style rules are guarding

### Reactive `forNode` indexes

`craft-ts/no-raw-for-index` is an error in both `recommended` and `plainFrontend`,
including generated apps. The render callback receives a reader; calling it
returns a generator. Neither is a scalar position.

```ts
// Rejected: these stringify a function or a generator.
forNode(users, { track: (user) => user.id }, (user, index) =>
  p(`${index}: ${String(index())}`),
);

// Accepted: the binding subscribes to the current position.
forNode(users, { track: (user) => user.id }, (user, index) =>
  p([
    function* () {
      return (yield* index()) + 1;
    },
    ': ',
    function* () {
      return (yield* user()).name;
    },
  ]),
);

// Accepted: forward the reader to an Input<number>.
forNode(users, { track: (user) => user.id }, (_user, index) =>
  Row({ position: index }),
);
```

The rule detects interpolation, explicit string/boolean/number coercion,
boolean tests, scalar operators and `toString`/`valueOf` calls on the reader
or its unconsumed generator. It follows actual Craft imports (including aliases
and namespaces), local named callbacks and immutable local aliases, respecting
shadowed variables and nested lists. Direct bindings, storing or forwarding the
reader, and `yield* index()` remain valid. The numeric index of `track` is
unaffected.

This is local scope analysis without TypeScript services. It does not follow
relative re-exports or imported callbacks, mutable aliases, values transported through object fields,
or helper return values. TypeScript still checks incompatible scalar props and
callback annotations. There is no autofix: choose the generator binding or
action that should subscribe, then read `yield* index()` there.

### Positional form bindings in keyed rows

`craft-ts/no-positional-form-binding-in-keyed-row` is an error in `recommended`
and `plainFrontend`. It reports a `CraftFieldDirective` field selected by the index of
an inline `forNode` row tracked by an item property. The row can keep its identity
while the field follows a different item after removal or reordering. Use a
selector or a writer addressed by the same ID as `track`. There is no autofix.
See [editable keyed rows](/guide/forms/nested#editable-keyed-rows) for the before
and after and for the limits of the detection.
