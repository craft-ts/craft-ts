# Leaving a page, scroll and search params

While a page is waited for, the links leading to it carry
`data-status="pending"`: see [the pending link](/guide/routing/pending-ui#the-link-that-was-followed-data-status-pending).

Three router behaviours that no route declaration states by itself: keeping the
user on a page with unsaved work, giving Back/Forward their scroll position
back, and deciding which search params a link carries.

## Block a navigation: `router.block`

`router.block({ when })` holds back every attempt to leave the current page
while `when()` is `true`: a link, `navigate`, the browser Back/Forward buttons
and — unless `beforeUnload: false` — closing or reloading the tab (the browser
shows its own confirmation). `when` is asked on every attempt and may read
signals.

This is how a page holds its visitor back: a route has no `canDeactivate` guard,
and `craftRoute` refuses one.

```ts
const router = yield* CraftRouter();
const leave = router.block({ when: profile.form.dirty });
```

`when` is the reader of a boolean, such as `profile.form.dirty`, or a plain
function that returns one. Inside a function, do not call a reader:
`profile.form.dirty()` returns a generator, not the value, and the type refuses
it. `when` cannot be asynchronous: answer `true`, ask the question, then call
`proceed()` or `reset()`.

The returned `CraftNavigationBlocker` is what the view renders a « Stay / Leave »
confirmation from:

| Member      | Meaning                                                                                   |
| ----------- | ----------------------------------------------------------------------------------------- |
| `status()`  | `'blocked'` while a navigation is held, `'idle'` otherwise                                |
| `next()`    | The URL the held navigation was heading to, `null` when nothing is held                   |
| `proceed()` | Agrees to leave; the navigation goes through once every holder agreed, `false` until then |
| `reset()`   | Drops the held navigation and stays on the page                                           |
| `dispose()` | Stops blocking; also called when the component or service that made it dies               |

Back/Forward cannot be paused: the browser's move is undone, and `proceed()`
then navigates to the held URL as a **new** history entry. The move is undone by
traversing back, so the other entries stay where they were. For this the router
keeps the position of each entry it writes in `history.state`, under
`ɵcraftIndex`.

`CraftNavigationBlockerOptions` is the shape of the argument (`when`,
`beforeUnload`); `CraftNavigationBlocker` is the handle above. Several blockers
can coexist: a navigation is held by every one whose `when()` is `true`, and each
of them must call `proceed()`. One `reset()` keeps the user on the page, and
`dispose()` withdraws its own hold only. A redirect or `stay()` from a route guard
passes all of them.

A function given as `when` receives the address aimed at, `{ url }`, to let
some destinations through:

```ts
const leave = router.block({
  when: ({ url }) => !url?.startsWith('/checkout'),
});
```

`url` is absent when the tab is closed or reloaded. A reader is given nothing.

## Restore the scroll on Back/Forward: `withScrollRestoration`

```ts
import { provideCraftRouter, withScrollRestoration } from '@craft-ts/core';

provideCraftRouter(appRoutes.toRoutes(), withScrollRestoration());
```

`withScrollRestoration()` returns a `CraftScrollRestorationFeature`, a router
feature like `withHashLocation()`: pass it to `provideCraftRouter`, there is
nothing to configure.

- **History navigation** (Back/Forward) restores the window and every scrollable
  element marked `data-scroll-restoration-id="<unique id>"`.
- **A new navigation to another path** scrolls the window to the top, or to the
  `#hash` target when the URL has one.
- **A change of search params alone** keeps the scroll where it is.
- Positions live **in memory**, per URL without its hash: they do not survive a
  page reload.
- The position is applied once the route of the new page activates, i.e. when its
  DOM is in place. The feature sets `history.scrollRestoration` to `'manual'`
  while the router lives and restores the previous value when it stops.

## Search params a link carries: `retainSearchParams`, `stripSearchParams`

A route can say which search params the URLs built **for it** (links,
`navigate`, `createUrlTree`) keep or drop. They apply to the route and its
children, `retain` first, then `strip`:

```ts
craftRoute('items', {
  component: ItemsPage,
  retainSearchParams: ['theme'],
  stripSearchParams: { page: 1 },
});
```

- `retainSearchParams`: a list of names, or `true` for all of them. A param of the
  current URL is carried over only when the link does not set it itself.
- `stripSearchParams`: a list of names (always removed), or `{ name: default }`
  (removed only when equal to its default).

From `/list?theme=dark`, a link to `items` with `{ page: '1', q: 'a' }` gives
`/items?q=a&theme=dark`; with `{ page: '2', theme: 'light' }` it gives
`/items?page=2&theme=light`.

The two options build one `CraftSearchMiddleware` (`{ retain?, strip? }`) per
route. `applyCraftSearchMiddleware(rules, current, next)` is the pure function
the router calls with the rules of the target route and its ancestors: it
returns a new record and never mutates its inputs. You only need it to unit
test a rule set.
