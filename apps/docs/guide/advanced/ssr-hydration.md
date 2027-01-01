---
description: "Render a CraftTS application on the server, transfer its state and hydrate the page in the browser, with the current limits."
---

# SSR and hydration

Craft can render a complete application to deterministic HTML on the server,
transfer its serializable state, and then attach the browser runtime to the
existing DOM. This runtime path does not require the Craft compiler.

**Use it when** the first response must contain useful HTML without rebuilding
the same component tree during browser startup.

## Render one isolated request

`renderCraft` creates a new platform, injector, primitive registry, in-memory
history, and storage pair for every call. Do not reuse its injector between
requests.

```ts
import { renderCraft } from '@craft-ts/component';
import { appConfig } from './app.config';

const controller = new AbortController();
const rendered = await renderCraft({
  config: appConfig,
  url: '/dashboard?page=2',
  signal: controller.signal,
  timeoutMs: 5_000,
});

// `htmlLang` is not escaped: only what reads as a language tag is written.
const lang = rendered.htmlLang?.match(/^[a-z\d-]+$/i)?.[0] ?? 'en';

return new Response(
  `<!doctype html><html lang="${lang}"><head>${rendered.headHtml}</head><body>${rendered.html}</body></html>`,
  {
    headers: { 'content-type': 'text/html; charset=utf-8' },
  },
);
```

The result separates `rootHtml` and the transfer `snapshot`; `html` combines
both. `renderToString(component, options)` is
the smaller API when no application config is needed.

All app initializers are run before the server render. Aborting the request
rejects pending SSR work with the signal reason. A blocking render that exceeds
`timeoutMs` rejects with `CraftSsrTimeoutError` and lists the pending sources.
A route policy may set a shorter `timeoutMs` for the sources it blocks.

The title, description, canonical link and JSON-LD of the matched routes are not
part of `html`: write `rendered.headHtml` inside `<head>`, and
`rendered.htmlLang` on `<html>`. See [Head per route](/guide/routing/head).

## When the render fails

`renderCraft` rejects when the navigation to `url` breaks, with the error that
broke it. Answer with a 500:

```ts
try {
  const rendered = await renderCraft({ config: appConfig, url });
  return new Response(documentOf(rendered), {
    headers: { 'content-type': 'text/html; charset=utf-8' },
  });
} catch (error) {
  console.error(error);
  return new Response('Internal Server Error', { status: 500 });
}
```

It rejects when:

- a `redirectTo` throws, raises a craft exception, loops, returns to its own
  address or reads a failed source;
- a `canMatch`, `canActivate` or `holdUntil` throws or reads a failed source, or
  the redirection it asks for fails, loops, stays on the refused address or
  leaves the application;
- a craft exception reaches no handler, or its handler throws;
- `loadComponent`, `loadChildren` or the page throws, with no error component
  to show;
- an error component throws while it draws, or a lazy one (`errorComponent`,
  `withErrorComponent()` or `renderComponent()`) fails to load or gives none.

It resolves when the application answers: an error component is displayed (the
route's `errorComponent`, the one given to `withErrorComponent()`, or the one a
handler renders), a guard answers `false`, a handler answers `stay()` or
redirects to a page, no route matches the address, a navigation is replaced by
another one that succeeds, or a query the page displays fails on its own.

A guard cannot send the visitor to another host: the router does not leave the
application, and the server answers no `302`. The server reads the target as
`new URL` does. It renders the page of an absolute address of the origin
declared with [`provideCraftPublicOrigin`](/guide/routing/head), and rejects
the others: another host, another scheme or port, an address with a user name,
`mailto:`, an address nothing reads such as `https://[`. Without that
declaration, it does not know its own address and rejects every absolute one.
A redirection to the refused address itself rejects the render too. In each
case `CraftErrorHandler` receives the error, once, with the refused address and
the target.

In the browser, the history decides: when it refuses to write the address,
`CraftErrorHandler` receives an error whose `cause` is that refusal, and the
outlet stays empty. A redirection to the refused address only warns in the
console. With `withHashLocation()`, the browser writes the target behind `#`:
an absolute address is then read as a path, even one of the same host, and shows
what the routes have for it, the `**` page for instance. Redirect to a path.

The error screen must be an error component. A handler that answers
`globalError()` without one, or a root component that only reads
`CraftGlobalError`, leaves the render with no page, and it rejects.

The server waits for a lazy error component. One that has not answered after
`timeoutMs` makes the render reject with the timeout, even when another
navigation has replaced the one that failed. One that fails to load is
reported to `CraftErrorHandler`, and the render rejects with the failure
it was to show, unless another navigation has replaced the one that failed.
The client loads it again
while it takes over the HTML, so the error screen is drawn a second time.

Failures are still reported to `CraftErrorHandler` as before. A handler that
throws during a server render makes it reject with the failure it was given, and
what it threw is written with `console.error`. The result is
returned whole, so nothing has been sent when the render fails. This also holds
for a refused [form without JavaScript](/guide/app/forms-without-javascript),
rendered again with `renderCraft`: its server function did not run.

## Per-request state

One Node process renders many requests, often at the same time. Everything a
request builds lives on the root injector of its own application and is dropped
with it: `providedIn: 'global'` services, query results, the transfer registry,
`CRAFT_LOCALE_ID`, `CraftGlobalError`, and the runtime counters whose values
reach the HTML, such as `craft-field-exception-<n>` ids. Two concurrent requests
render the same ids and never see each other's services, flows or template
flushers.

The routes are compiled once and `provideCraftRouter(...)` runs once, with the
configuration: every request uses the same route objects. What the router learns
while it answers a request (guard data, guard exceptions, the activated route,
chains started ahead of their outlet, the view-transition payload) is kept per
application, never on the compiled route.

What `loadChildren` and `loadComponent` give is kept per application too, so
they may depend on the request. The server waits for them before it answers, and
`renderCraft` rejects when `loadChildren` fails. A module loaded with `import()`
is still loaded once for the process.

An object your own module creates is shared the same way by every request. An
`I18nRuntime` keeps one active locale: create it inside a `providedIn: 'global'`
service, not at module level, when requests render different locales.

What stays process-wide on purpose is written once, when modules load, and
only read afterwards:

- definitions: services registered by `craftService` (and the appStart services
  `craftAppConfig` picks up), request contexts, style sheets, fonts, keyframes
  and CSS variables, component style scopes;
- hooks a package installs on import, such as the default pending and
  route-load recovery components;
- caches keyed by an object that belongs to one request, held weakly, and
  name caches capped at 4096 entries;
- retried dynamic imports, keyed by chunk URL: modules are shared by the whole
  process anyway;
- browser-only debug tooling (session replay, page bridge, loop-guard banner,
  `activateCraftTemporalRuntime` and `activateCraftRandomRuntime`), which acts
  on the one page of a browser and is not used by a server render.

## Hydrate the existing DOM

Serve the generated `<craft-root>`, style element, and transfer script without
changing them. The browser entry point then uses the same app config. `startCraft`
chooses hydration when the SSR marker is present and falls back to a normal
client mount when the page was not rendered by Craft SSR:

```ts
import { startCraft } from '@craft-ts/component';
import { appConfig } from './app.config';

const app = startCraft({ config: appConfig });
```

Hydration restores the snapshot before creating primitives, claims elements,
text markers, and block boundaries by their structural keys, and attaches
bindings and listeners. A resolved transferred query therefore does not issue
the same initial request again. The transfer script is removed after a successful first pass.

When a start function returns a promise or a stream, hydration waits for it: the
server HTML stays visible but inert until `app.ready` resolves. See
[Waiting for the first render](/guide/app/app-start#waiting-for-the-first-render).

On the server, `renderCraft` waits for that start work too. It counts in the SSR
timeout: `timeoutMs` and the caller's `signal` interrupt the wait.

Call `app.destroy()` when the application host is removed. Pass `host`,
`snapshot`, or `onMismatch` when the defaults are not appropriate.

Use `hydrateCraft` directly when the application needs to force hydration or
pass hydration-specific options.

## What the server HTML shows

Before any script runs, the page shows the values and styles of the client
render: the `value` of a `<textarea>` is written as its content, the `value` of
a `<select>` marks the matching option as `selected`, and a camelCase style such
as `backgroundColor` is written as `background-color`.

Rows written directly in a `<table>`, without a `tbody`, hydrate as they render
on the client: the `<tbody>` the HTML parser adds around them is removed at
hydration (as is the `<colgroup>` it adds around a `<col>`). A rule such as
`tbody > tr` therefore matches only a `tbody` your template writes.

The text children of `<style>`, `<script>`, `<textarea>` and `<title>` are
written as plain text: the parser reads no comment inside these elements, so none
of the hydration markers go there, and hydration renders their children again.
What could close the element early is neutralised: `</style`, `</script` and
`<!--` are rewritten inside the two raw text elements, and the text of the two
others is escaped.

## Input entered before hydration

The server HTML can be filled in before the page is hydrated. What the person
typed, checked or chose is kept: once the listeners are attached, Craft enters
it again, so the application hears it. A text field or a list receives `input`
then `change`; a checkbox or a radio is clicked, which also fires `click`. A
field nobody touched receives no event.

This also covers the values a browser restores by itself after a reload. When
hydration waits for pending work, the field gets its events at the end of that
wait.

## Choose what SSR does with pending data

The boundary that detaches the pending subtree owns its SSR policy; the
indicator belongs to an `asyncStateNode` beside it. A query still only
describes data and its loader.

```ts
div([
  // `page.status` is an `asyncSlot.reserved({ block: unit.rem(12) })`.
  div({ class: page.status }, [
    asyncStateNode(users, { loading: () => UserListSkeleton() }),
  ]),
  div(UserList()).pipe(pendingNode({ ssr: 'block' })),
]);
```

The three modes are:

| Mode       | Server action                          | Initial HTML                         |
| ---------- | -------------------------------------- | ------------------------------------ |
| `block`    | Starts and awaits the suspended source | Resolved content and query snapshot  |
| `fallback` | Does not await the source              | The `asyncStateNode` loading handler |
| `client`   | Does not start the source              | The `asyncStateNode` loading handler |

The shell sent for `fallback` and `client` is the `loading` handler of the
`asyncStateNode` that answers the source: it sits outside the boundary, so the
server renders it while the subtree waits. It sits under an `asyncSlot` like any
loading feedback, and the smart-loading tiers (`provideAsyncTimings`: 300 / 400 /
3000 ms) do not apply on the server nor while hydrating: the indicator is
rendered at once, as the page was, and what the browser hydrates is what the
server sent.

A route can provide the page default:

```ts
craftRoute('dashboard', {
  path: 'dashboard',
  loadComponent: () => import('./dashboard'),
  ssr: { mode: 'block' },
});
```

The nearest local `pendingNode` wins over the route policy. A read that
suspends without either policy fails with
`CraftUnhandledSsrResolutionError`; Craft never silently skips the loader or
waits forever. Reloading queries keep rendering their previous value and do
not suspend.

A route that waits for a query, with `holdUntil` or with `craftUntilSettled` in
a guard, starts it and is awaited whatever the policy: its page cannot be chosen
without the answer.

## Structural identity and local recovery

Hydration keys come from the component and template path, not from a global
counter or random id. Static children use their logical position, blocks use a
stable boundary segment, and `forNode` entries use the declared business key.
Server and client must therefore execute the same template structure and use
stable `forNode` keys.

If a key is absent, a tag differs, text changed, or a dynamic branch no longer
matches, Craft recreates that local subtree and keeps compatible siblings. In
development it also reports a `HydrationMismatchError` containing the key,
expected node, actual node, and reason.

## Transfer snapshot rules

Only values composed of JSON primitives, plain objects, and arrays are
transferred. Functions, `bigint`, class instances, and cycles fail explicitly.
Unreadable or absent primitive values are omitted. Query entries include their
status, resolved value when present, and a plain `{ name, message }` error when
the runtime exposes one.

Only a primitive whose identity is certain is restored: a single instance of its
declaration on each side, outside any `forNode` row. A `#n` number only counts
creations, so it cannot tell which row an instance belongs to. List rows are not
transferred: their state starts from its initializer, their resources load
again, and `CRAFT_TRANSFER_PRIMING_UNMATCHED` is logged. Data that must survive
hydration belongs in one primitive above the list.

`serializeCraftTransferSnapshot` escapes `<`, `>`, `&`, U+2028, and U+2029, so
the JSON cannot close its `application/json` script element. Escaping hides
nothing: the snapshot is readable by whoever receives the page, and by any cache
that stores it.

What keeps a secret out of it is the transfer policy: `transfer.mode: 'deny'`
(the default) sends nothing, `'allowlist'` sends only the addresses of
`transfer.allow`, and `transfer.redact` removes what a listed primitive must not
send.

Craft also holds back a primitive whose own **name**, or one of whose object
keys, looks like a secret (`accessToken`, `password`, `clientSecret`), and
reports it with `CRAFT_TRANSFER_SENSITIVE_WITHHELD`. The whole primitive stays on
the server, so its state starts from its initializer or its resource loads
again: an object is never sent with a field missing. If the field is not a
secret, rename it; there is no exception by name. This is a last safety net, not
a protection: it does not look for secrets inside values, and a secret under any
other name is sent. Do not place secrets in state that reaches the browser.

## Current scope

This first runtime release covers full-page hydration, deterministic HTML,
CSS collection, state/query transfer, async boundary policies, keyed `forNode`
recovery, and local mismatch remounts. Streaming, resumability, islands,
cross-boundary event replay, compiler-generated renderers, and a direct
server-function transport are later work.
