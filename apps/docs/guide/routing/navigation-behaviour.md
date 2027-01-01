# Leaving a page, scroll and search params

While a page is waited for, the links leading to it carry
`data-status="pending"`: see [the pending link](/guide/routing/pending-ui#the-link-that-was-followed-data-status-pending).

Router behaviours that no route declaration states by itself: what a navigation
answers, keeping the user on a page with unsaved work, giving Back/Forward their
scroll position back, and deciding which search params a link carries.

## What `navigate` and `navigateByUrl` answer

The promise is answered once the navigation is over: the guards, `redirectTo`,
`holdUntil`, `loadChildren`, `loadComponent`, the redirections and the drawing of
the page are waited for. A navigation that waits for nothing answers at once.

```ts
if (!(await router.navigateByUrl('/orders'))) return;
focusFirstOrder();
```

It is `true` when a page is reached, the one a redirection leads to included, and
`false` when:

- a guard refuses with `stay()`, or a redirection reaches no address;
- no route matches, a page or its chunk fails, or the navigation throws an error
  shown by the error component;
- another navigation replaces it, Back and Forward included, or the application
  is destroyed;
- the outlet that waits for the page is removed, and no other takes over;
- a `NavigationStart` listener calls it: the navigation the listener was told
  about writes its address last;
- a blocker holds it: the answer comes at once, and `proceed()` returns a new
  promise that waits. For a held Back or Forward, it answers once the browser has
  moved;
- the address asked for is already on the way (same path and query): the first
  call keeps the outcome. A double click answers `true` then `false`;
- a page navigates while drawn, or a guard or a `redirectTo` navigates, for
  the 21st time in a row: see below.

A change of the anchor alone ends nothing: the page is the same.

**Do not wait for what the page needs.** A navigation awaited before the code
that lets its page appear waits for itself. Keep the promise, do the work, then
await:

```ts
const arrived = router.navigateByUrl('/account');
session.restore();
await arrived;
```

The same holds in a guard, a source or a `loadChildren` that the target page
waits for: call `navigateByUrl` without awaiting it. With fake timers, advance
the clock before awaiting.

In a `loadChildren`, or a service it reads, nothing reports the mistake: the
outlet stays empty, with no message, until the visitor goes elsewhere. Meanwhile
the same link answers `false` and changes nothing. Once the visitor has left,
coming back shows the page. See
[Do not await a navigation in `loadChildren`](/guide/routing/scaling#do-not-await-a-navigation-in-loadchildren).

Two cases answer without waiting:

- a named navigation that goes back to the previous page of the application
  (`history.back()`);
- a child outlet that appears later, once its parent page is already on screen:
  what that child route waits for is no longer part of the navigation.

A page whose body navigates while it is drawn is followed. After 20 such pages in
a row, with none that stays, the navigation of the next one is ignored, answers
`false` and is reported once to the error handler of the router.

Guards and `redirectTo` functions that call `navigate` or `navigateByUrl` are
bounded the same way. Two that send to each other would do it forever: after 20
such calls with no rest, the next ones are ignored, answer `false`, and one error
is reported. The count starts again once the router rests, or at a navigation
called from anywhere else, so asking again and again for a slow page is never
counted. To redirect, prefer returning the redirection over calling a navigation.
A plain `async` function that navigates after its own `await` is not counted.
The count does not tell a loop from a long chain: more than 20 guards that each
navigate to the next page are cut too, as more than 20 redirections are.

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

| Member      | Meaning                                                                             |
| ----------- | ----------------------------------------------------------------------------------- |
| `status()`  | `'blocked'` while a navigation is held, `'idle'` otherwise                          |
| `next()`    | The URL the held navigation was heading to, `null` when nothing is held             |
| `proceed()` | Agrees to leave; the held move is made once every holder agreed, `false` until then |
| `reset()`   | Drops the held navigation and stays on the page                                     |
| `dispose()` | Stops blocking; also called when the component or service that made it dies         |

Back/Forward cannot be paused: the browser's move is undone, and `proceed()`
then **makes it again**, same direction and same distance, without adding an
entry. The other entries stay where they were, so the opposite button returns to
the page that was left. The page changes once the browser has moved, and not
before: wait for the promise. When the entry no longer exists (a new navigation
was written over it), `proceed()` navigates to the held URL instead.

A held link or `navigate` is still a new entry, and `replaceUrl` still replaces
the current one.

While the browser is on its way, after `proceed()` or a `historyBack`, the last
thing asked wins:

- a navigation, with or without `replaceUrl`, changes the page at once; the
  address is written once the browser is there, on top of the move;
- an anchor is followed again once there. A Forward cannot land after an anchor,
  which drops the entries ahead: `proceed()` then answers `false`;
- a Back of the application answers `true` and goes no further, or `false` when
  a navigation was asked in between.

The router gives up on a Back of the application that has not moved after one
second, and on `proceed()` after ten.

For this the router keeps the position of each entry in `history.state`, under
`ɵcraftIndex`, starting with the first one, and under `ɵcraftAnchors` the number
of anchors followed on the page.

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
