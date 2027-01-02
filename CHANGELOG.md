## Unreleased

### ⚠️ Breaking Changes

- **core: `proceed()` after a held Back or Forward moves in the history.** It
  pushed the held page as a new entry, so that Back then returned to the page
  just left. It now makes the refused move again: same direction, same distance,
  no new entry, and the router address changes once the browser is there, so
  await the promise before reading it. When it cannot make the move again (an
  entry was added or removed outside the router during the question, or the
  browser has not moved after one second), it navigates to the held address as
  before, as a new entry, without asking again. A held link or `navigate` is
  unchanged.

  ```ts
  // Before: the address had changed as soon as proceed() returned.
  leave.proceed();
  router.url;

  // After
  await leave.proceed();
  router.url;
  ```

- **core, component: `renderCraft` rejects when a navigation breaks.** A
  `redirectTo`, a guard, a `holdUntil` or a `loadComponent` that failed, a
  redirection loop and a craft exception nothing handles resolved with an empty
  page, so a server answered 200 with nothing. The render now rejects with the
  original error. An application that displays an error component, redirects to
  a page or refuses with `false` or `stay()` is not concerned, and neither is the
  browser.

  ```ts
  // Before: `html` holds an empty outlet.
  const { html } = await renderCraft({ config, url });

  // After: the render rejects.
  try {
    const { html } = await renderCraft({ config, url });
  } catch (error) {
    // Answer 500.
  }
  ```

  The render also rejects when the error component cannot be shown: it throws
  while drawing, or a lazy one fails or gives none. A `CraftErrorHandler` that
  throws rejects the render too, instead of stopping the Node process.

  A failed source read by a guard is also reported once to `CraftErrorHandler`
  during a server render, instead of twice.

### 🚀 Features

- **dev-tools: `craft-ts/no-awaited-navigation-in-load-children`**, an error in
  the `recommended` and `plainFrontend` Oxlint presets. It reports a
  `loadChildren` that waits for a router navigation: the page of a child route
  waits for `loadChildren`, so the outlet would stay empty, with no error. Call
  the navigation without waiting for it: `void router.navigateByUrl(url)`.

### 🩹 Fixes

- **core: a route waiting for a query nothing is loading says so.** A guard, a `holdUntil`, a
  `redirectTo` or a `loadChildren` waiting for an `idle` query still waits, and in development warns
  once after 5 seconds, naming the query and the route. A server render that times out on such a wait
  names the query too.
- **core: a bare component given as pending screen is shown.** `pendingComponent: MyScreen` and
  `withPendingComponent(MyScreen)` were accepted by the types and left the screen blank: the component
  was called as a lazy import.
- **core: a guard that throws once its navigation has been replaced is no longer
  silent.** Its answer is still ignored: the screen and the address do not move.
  Its error now reaches `CraftErrorHandler`, once. A cancelled wait, and what
  ends after the application is destroyed, report nothing.
- **core: a `redirectTo` that leaves the application is reported.** For a string
  the outlet stayed empty without a word; a function's answer was written as a
  path (`/https://…`). The router now reads the address itself, behind a hash
  too, and empties the outlet: `CraftErrorHandler` gets an error naming the
  address left, the target, and asking for a path, and a server render rejects.
  Such a target no longer matches another route, a catch-all included, nor the
  path after `//host`. Without `//`, a target such as `data:5` stays the path of
  a route declared under that name; a route with a parameter or `**` no longer
  takes an `http:`, `https:`, `mailto:`, `tel:`, `data:`, `javascript:` or
  `blob:` target. `preload()` reads a `redirectTo` string the same way, and
  reports nothing.
- **core: an absolute `redirectTo` of the application is followed**, string or
  function. Its path, query and fragment are now followed, as for a guard that
  redirects there; behind a hash, `<origin>/#/path` names the route after `#`.
  `preload()` prepares it for a string. A server needs
  `provideCraftPublicOrigin()` for it.

- **core: one Back at a time.** Two `back()` calls before the browser had moved
  went back two pages. A `historyBack` link now also ignores every later click of
  a multi-click, when the page it reaches shows it again under the pointer.
- **core: a navigation asked during `proceed()` wins.** It changes the page at
  once, and its address is written once the browser is there.
- **core: an address the history refuses** (another origin, a state that cannot
  be cloned, too many writes) no longer counts as an entry: `historyBack` could
  then leave the application.

- **core: refusals that send to one another now end.** A guard redirecting to a
  page that refused with `false` or `stay()` was gone back to, refused and
  redirected again, without end, from a nested outlet or when the first address
  loaded was the refused one. Two guarded pages of different outlets redirecting
  to each other did the same. While refusals follow one another, an outlet goes
  back to a refused address once, then to the last other page admitted, or stays
  empty; a refusal once the router rests, or after a browser navigation, goes
  back to the page before. The 20-redirection limit counts across outlets, and
  a layout admitted on the way no longer restarts it: three pages of two
  branches redirecting to one another went round without end.
- **core: a refused page of a child outlet no longer leaves the page empty.**
  Refused while its page was left for an address that led nowhere, before or
  after the navigation was given up, it was never asked for again: the screen
  stayed empty at that address instead of following the redirection or the error
  component of its refusal. The router now goes back to it, as for a first-level
  page. And a live guard of a page being left that fails in `onDestroy` no longer
  throws out of the signal write or stops that return: the error goes to
  `CraftErrorHandler`.
- **component: a `forNode` row that fails to end no longer leaves a stale row.**
  A cleanup throwing as rows were removed, replaced, reordered or cleared went up
  through the signal write and stopped the update. The list now finishes it, as
  the other re-renders do: the errors go to `CraftErrorHandler`, grouped in an
  `AggregateError` when a removed row holds several, the write does not throw,
  and what a handler throws reaches `reportError`.
- **core: a page refused by a live guard leaves the screen at once.** It stayed
  readable while the page its refusal redirects to, or its lazy error screen,
  was waited for; left while its handler had yet to answer, it could stay under
  the next address, most of all with View Transitions. The outlet is now empty
  until something takes its place. A page its guards allow again before that
  (the pending component, or the blank screen once `stayMs` is over, counts) is
  asked for once more when nothing is on the way, whatever answered the
  refusal; where the visitor is going comes first. Refused again, or dropped on
  the way, it does not come back. A navigation held by `block()` stays held. A
  navigation still waiting for a page of a refused layout now answers `true`, as
  for any redirection.
- **core: a page allowed again is refused anew.** A page refused, allowed again
  and kept while a navigation led nowhere stayed on screen when its live guard
  refused a second time.
- **core: an error component that throws is heard in the browser.** What an
  error screen threw while drawing was an unhandled promise rejection, or went
  to `reportError` under a view transition. `CraftErrorHandler` now receives it,
  once, and the outlet stays empty as before.
- **core: a lazy error component that fails to load is heard.** Its loading
  error appeared nowhere. `CraftErrorHandler` now receives it, once, in the
  browser and in a server render. The render still rejects with the failure the
  screen was to show.
- **core: a server render rejects a guard that redirects to another host.** It
  resolved with an empty page and reported nothing. The error names the refused
  address and the target, and goes to `CraftErrorHandler` once. An absolute
  address of the origin declared with `provideCraftPublicOrigin()` now renders
  its page; without that declaration, every absolute address is rejected.
- **core: a guard redirecting to a refused address is heard in the browser.**
  What the history does not write, such as another host, was an unhandled
  promise rejection. `CraftErrorHandler` now receives it once, with the
  refusal as `cause`; the address and the outlet stay as before. With
  `withHashLocation()`, the target is written behind `#` as before.
- **core: a server render tells `CraftErrorHandler` of a guard redirecting to
  its own address.** The render rejected and the handler received nothing.
- **core: a guard that throws is heard.** A plain `Error` thrown by
  `canActivate` or a live guard left the outlet empty, or on its error component,
  with nothing reported. It now goes to `CraftErrorHandler`.
- **core, component: a cleanup that throws no longer leaves a navigation
  unanswered.** The guard of a child outlet failing in `onDestroy` as its parent
  page left stopped the render halfway. A re-render now reports such a failure
  to `CraftErrorHandler` and completes, and so does an outlet going on to another
  page and a live guard judged again: writing the signal it reads no longer
  throws. A `CraftErrorHandler` that throws there, or on a redirect loop or a
  guard error, changes nothing either: what it threw goes to `reportError`.
- **core: a page being left no longer shows anything new.** A nested guard
  accepting late showed its page and its title under the next address, and so
  did a pending component. A nested guard that threw or rendered a component,
  or a failed `loadComponent`, put an error screen there. None of them appears
  now. The error is still reported, and a refused page still leaves the screen.
  When the navigation is given up for an address that leads nowhere, the page
  that stays shows what its nested outlets answered meanwhile.
- **core: the live guards of a page being left stay active until it is
  replaced.** They were dropped as soon as the next navigation started: a
  session lost while the next page was checked left the protected page on screen
  until the wait replaced it. A refusal now takes the page off the screen,
  without changing the address or the wait. The outlet leaving the page does not
  run `handleExceptions`; a nested outlet inside it runs its own, and the answer
  is dropped. If the departure then ends nowhere, or already has, the router goes
  back to that page and its guards and handlers answer, instead of leaving the
  screen empty. A guard whose dependencies change during a departure is therefore run
  again, with its requests, and what it created is released when the page is
  replaced instead of when the departure starts.
- **core: a late refusal inside a page being left no longer moves the
  address.** The guard of a nested outlet, answering after a navigation had gone
  elsewhere, brought the address back and made that navigation answer `false`.
  A nested page refused under a page left is still taken off the screen at once,
  live guards included, but its refusal no longer redirects nor moves the address.
- **core: the view follows the address a page moved to while drawn.** A
  component calling `navigateByUrl` to another query of its own page changed the
  address and stayed on the previous view, as two `ifNode` blocks could. The
  address is now published once more after such a drawing, so what reads
  `router.url` is drawn once more. A server render is unchanged.
- **core: components that write the address already shown while drawn no longer
  raise a reactive cycle.** Two components of one page that read `router.url`
  and write their query key at every drawing woke each other until
  `CraftReactiveCycleError`. Writing the address already shown while drawing
  now wakes nothing. Writes that contradict each other are stopped by the drawn
  navigation bound, which also counts 20 returns to one address.
- **core: a page that writes its typed query params while drawn no longer
  freezes the tab.** A body calling `patch`, `set`, `update` or `reset` at every
  drawing wrote the address for ever. Called while drawing, a write of the same
  values now does nothing. Writes that change them count like navigations called
  while drawing: after 20 pages in a row, they are ignored and reported once. A
  write delayed by `limitUrlUpdates` is not waited for by `navigate()`, and a
  loop through it is slow but not cut.
- **router: guards and `redirectTo` functions that navigate to each other are
  stopped.** A `canActivate` that navigates to a `redirectTo` leading back to it
  froze the tab. After 20 navigations called in a row by guards and `redirectTo`
  functions, with no rest, the next ones answer `false` and one error is
  reported. A navigation called from anywhere else starts the count again.
- core: a page left before it appears, for a redirection that reaches no address (`''`, an error, an exception, a loop) or for a `loadChildren` that fails, is no longer waited for: its link leaves the `pending` status. `getCurrentNavigation()` also answers `null` once a `loadChildren` has ended, whether it loaded or failed.
- **core, component: a navigation called while a page is drawn is matched.** A
  page whose body navigates during its first drawing changed the address but
  could leave the target unshown, until a later, unrelated update. The target is
  now shown, at a navigation, at the first load, after a guard and on the
  server. Loops are bounded: after 20 pages in a row that navigate while being
  drawn, with none that stays, the navigations of the next one are ignored, and
  reported once to the error handler. All the calls of one page count for one,
  and going to the address already shown does not count. The last page drawn
  stays, at its own address, and the application keeps navigating. A page behind
  a guard is drawn again when its query changes: components of such a page that
  write different queries at every drawing are cut this way. A page left while being drawn during hydration is reported as a hydration mismatch,
  then replaced by the page the server rendered.
- **router: the failure of a source read by `redirectTo` is reported once.** The
  source reported it, then the redirection reported it again. A later visit that
  reads the failed source still reports it, once.
- **core: a route guard that reads `settledValue()` waits for the data.**
  `yield* query.settledValue()` in `canMatch`, `canActivate` or `holdUntil`
  compiled, then left a blank screen with no error when the value was not there
  yet. The stage now waits, then goes on from that read, and a server render
  starts each query it waits for. A live `canActivate` does the same with a
  source it meets after the page is displayed, then follows it. A failure of the
  source is raised at the read, where `try` and `catchTag` take it. An answer
  that also changes what the guard read before the wait starts a new judgement
  instead of closing the page with the old one.
- **core: a live guard releases what it created.** A query created in the body
  of a live `canActivate` stayed active until the page was left, so each change
  loaded one more query than the last. It is now released when the guard runs
  again or the page is left. What the guard created on entry stays with the
  page, and shared services are not touched.

### ⚠️ Breaking changes

- **router: `navigate()` and `navigateByUrl()` answer once the navigation is
  over.** The promise waits for the guards, `redirectTo`, `holdUntil`,
  `loadChildren`, `loadComponent`, redirections and the page on screen. It is
  `true` when the page is reached, and `false` when the navigation was refused,
  blocked, replaced by another one, sent nowhere, failed, or asked for an
  address already on the way (the first call keeps the outcome). It is `false`
  too when the outlet that waits is removed, and for a call made by a
  `NavigationStart` listener. It still answers at once when nothing waits.
  Awaiting it in a `loadChildren`, or a service it reads, leaves the outlet
  empty: call it without awaiting.

  A call that was awaited to mean "the address is written" may now last, and
  answer `false`:

  ```ts
  // before
  await router.navigateByUrl('/orders');
  focusFirstOrder();
  // after
  if (!(await router.navigateByUrl('/orders'))) return;
  focusFirstOrder();
  ```

  Code that awaits the navigation before doing what the target page waits for
  (a guard, a source, the routes of a `loadChildren`) now waits for itself:

  ```ts
  // before
  await router.navigateByUrl('/account');
  session.restore();
  // after
  const arrived = router.navigateByUrl('/account');
  session.restore();
  await arrived;
  ```

  With fake timers, advance the clock before awaiting the answer. A named
  navigation that goes back to the previous page of the application
  (`history.back()`) keeps answering at once.

- **router: a `redirectTo` function is never run again.** An ordinary or `async`
  function that reads a source with no value yet cannot wait for it: the page
  stays, and the error handler of the router names the route and the source.
  Migration: make it a generator, and read with
  `yield* source.settledValue()`.
- **router: the address a `redirectTo` function gives is followed after the
  navigation that reached it.** Only a synchronous function that read no service
  was followed before `navigateByUrl` returned; wait for the router to reach the
  page instead of reading `router.url` right after it. A `redirectTo` string is
  unchanged.

- **core: `craftRoute` refuses `canDeactivate`.** The router has no such step:
  the function compiled and was never called, so the visitor left the page
  anyway. Both forms of `craftRoute` now report it. Migration: remove the key
  and call `router.block({ when })` from the page.

- **core, component: a `yield*` of an `any` value is refused.** It typed every
  yield `any`, so no provider was asked for the services read beside it. The
  error is `ERROR_untyped_yield`: on `craftComponent` for a template, on
  `assertExhaustiveRouteExceptions` for `canActivate`, `canMatch`, `holdUntil`
  and `redirectTo`. A generator annotated `Generator<any, …>` is refused too.
  Type the value delegated to, or what the annotation yields.

  ```ts
  // before: compiles, and nobody asks for the provider of A
  craftComponent('Page', function* () {
    yield* A();
    yield* legacy.load(); // legacy: any
    return p('ok');
  });

  // after: the declaration of `legacy.load` says what it yields
  // load: () => Generator<never, void, unknown>
  ```

  A generic helper still compiles. The callers of a helper generic over what a
  template yields are not checked: an `any` passed to it is not reported.

- **core: reading a member through its service keeps the obligations of its
  source.** A `craftComputed` of a service, or a generator binding, that read a
  derived value as `yield* View.rows()` compiled without any `asyncStateNode` or
  `catchNode`, although the source could still be loading or fail. The template
  now asks for them, and the message names the source to answer (`list` below).

  ```ts
  // View.rows is a craftComputed reading Users.list.settledValue()

  // before: compiles, nothing answers the loading of `list`
  div([ul(forNode(View.rows, track, row))]);

  // after: answer the source where the derived value is rendered
  div([
    asyncStateNode(Users.list, { busy: () => p('Loading…') }),
    ul(forNode(View.rows, track, row)),
  ]);
  ```

  When something else already guarantees the value (a route that holds until it
  is settled), say so: `asyncStateNode(Users.list, { busy: noFeedback('…') })`.
  Exception codes are asked for the same way, with a `catchNode` or an
  `exception` handler.

  Event handlers and the `method` of a `mutation` that read through a service
  are concerned too, although they render nothing. Answer the loading on the
  template with `noFeedback`. An exception code takes two answers: catch it in
  the handler with `catchTag`, and give the source an `exception` handler.

  ```ts
  // before: compiles
  button({ *click() { yield* select(yield* View.rows()); } }, 'Pick');

  // after
  div([
    asyncStateNode(Users.list, { busy: noFeedback('the button waits') }),
    button({ *click() { yield* select(yield* View.rows()); } }, 'Pick'),
  ]);
  ```

  Route guards (`canActivate`, `canMatch`) and the `params` of a `query` that a
  route holds with `holdUntil` are concerned for exception codes: reading a value
  that can raise `NOT_FOUND` now asks the route for a `craftExceptionHandler` of
  that code (`ERROR_unhandled_or_extra_route_exceptions`).

- **core: a primitive member cannot take a name its readers could not reach.**
  On `state`, `queryParams`, `query`, `mutation` and `asyncProcess`, `apply`,
  `bind`, `toString`, `then` and `__proto__` are refused where they are declared,
  and the message names the member. `state` and `queryParams` also refuse
  `exceptions` and `hasException`, and `state` refuses `hasSchema`. Through the
  service, such a member compiled and then did nothing, or read the value the
  primitive sets itself. `apply`, `bind`, `toString` and `then` did work from the
  reference inside the service: rename them too.

  The members of `insertByIdentifierQuery` are read on the selected resource and
  are not checked, and neither is a computed `string` name. A helper that is
  generic over the insertion or over a member name compiles, but nothing is
  checked there: a reserved name is not reported, whether a caller passes it or
  the helper writes it itself.

  ```ts
  // before: compiles, a click on `Level.level.apply()` writes nothing
  yield* craftMethod('apply', function* () {
    yield* set(5);
  });

  // after
  yield* craftMethod('applyLevel', function* () {
    yield* set(5);
  });
  ```

  The same applies to an insertion of a `query`, a `mutation` or an
  `asyncProcess`:

  ```ts
  // before: compiles, `Users.list.then()` is never reached
  query('list', config, function* () {
    yield* craftMethod('then', () => load());
  });

  // after
  query('list', config, function* () {
    yield* craftMethod('loadNext', () => load());
  });
  ```

- **router: a `redirectTo` that lets an exception out is refused.** No handler
  runs for a redirect, so the navigation does nothing and draws nothing: the
  exception only reaches `CraftGlobalError()`.
  `assertExhaustiveRouteExceptions` now reports `redirectToRaises`. Catch the
  code inside the redirect.

  An assertion inside a generic function compiles, including one over what a
  guard yields, which was refused before. The routes that are not known there are
  not checked, neither there nor at the callers; the others still are.

  ```ts
  // before: compiles, stays on the previous page when the user is not found
  redirectTo: function* () {
    return (yield* Profile.user.settledValue()).isAdmin ? '/admin' : '/home';
  },

  // after
  redirectTo: function* () {
    return yield* craftGen(function* () {
      return (yield* Profile.user.settledValue()).isAdmin ? '/admin' : '/home';
    })().pipe(
      catchTag('NOT_FOUND', function* () {
        return '/login';
      }),
    );
  },
  ```

- **core: effects created in the same turn as a `state` run in the order they
  have when created later.** Creating a named state read its value once, to
  name its members. Until the end of that turn, the effects that read the value
  then ran before the ones that read `exceptions()`, `hasException()` or
  `hasSchema()`, even when created after them. The value is no longer read at
  creation: an effect that reads `exceptions()`, created before one that reads
  the value, now runs before it after a write, as it already did when both were
  created a turn later. Nothing changes when the value was read earlier in that
  turn, by an insertion for instance.
  - Effects that only read see the same values, as many times.
  - If one of them writes to that state, the other may run fewer times and see
    fewer passing values: with a first effect that reads `exceptions()` and
    writes `3`, a second one that reads the value saw `1` then `3` after a write
    of `1`, and now sees `3` only. To see every value, create the reader of the
    value first.
- **core: `hasSchema`, `exceptions` and `hasException` of a `state` are created
  when they are first read.** Reading, listing and copying them is unchanged.
  Assigning one on the state throws at the assignment; it used to throw at the
  next read. Replace it on a copy: `{ ...count, hasException: fake }`.

### 🩹 Fixes

- **router: a `redirectTo` function runs once per navigation, and waits where
  it stands.** It
  was called outside its injection context by the route matcher, then again
  whenever it waited, threw, or gave no address: a redirection that sends a
  `POST` could send it twice, or for ever. In a generator,
  `yield* source.settledValue()`, `craftUntilSettled` and `craftGen` now wait on
  their line, before as well as after an `await`. What the function throws
  reaches the error handler of the router. `redirectTo` functions whose answers
  send to one another stop after 20 redirections and are reported, however the
  addresses are written and whatever history `provideCraftHistory` is given:
  `/q?`, `/a b` or `/é` used to loop for ever and freeze the tab. The count
  starts again at a page, at `''` and after an error, so a chain the visitor
  interrupts halfway more than 20 times in a row, without any of these, is
  reported as a loop too. Only answers are counted: functions that all call
  `navigateByUrl` and answer nothing can still loop for ever, so answer the
  address instead. A redirection that waits inside
  `loadChildren` routes is followed, and a server render waits for it. "Once"
  has two limits: another navigation made while it waits, to the same address
  included, runs it again; and a server render then the hydration of its page run
  it once each. Do not spend a single-use token there unless the server can
  answer twice.
- **router: the address a `redirectTo` function answers is followed as it is.**
  A synchronous function had it decoded then encoded again: `/f/a%3Fb` became
  `/f/a?b`, another page. Only the `:name` segments of the params of the route
  are filled. A `:name` segment the route has no param for is followed as
  written too, where it used to report a missing route param. In the address
  answered, leading slashes count as one: `//a` leads to `/a`.
- **router: a link no longer throws `Invalid URL` while the page of an address
  like `//[` is waited for.**
- **router: a `redirectTo` function that answers the address it was asked for is
  reported.** Alone or behind a `redirectTo` string, it did nothing and said
  nothing; the error handler of the router now names the loop.
- **router: `getCurrentNavigation()` is `null` again after a redirection that
  reaches no address**, and after one the history refuses, which is reported
  once.
- **router: `router.preload` no longer runs a `redirectTo` function.** It ran
  the writes of a redirection before anyone navigated. A `redirectTo` string is
  still followed.
- **router: the watch of the routes stops with its application.** A test that
  followed a redirection after another one failed with "Cannot create a child of
  a destroyed Craft injector", and a redirection or a lazy route still on its way
  could move the address afterwards.
- **router: an exception that leaves a `redirectTo` is published as the global
  error.** The navigation did nothing and said nothing. It still does not move,
  and `CraftGlobalError` now holds the exception, as for a guard without handler.
- **core: a service member named `call` is reached through its service.**
  `yield* Level.call()` type-checked and returned what the accessor function
  itself answers, without any error. So `Level.call(null)` on a service without
  a `call` member no longer calls the accessor natively: it reads a member that
  is not there. `inject.call` stays the method of a function, and is now typed
  so: `META.inject.call()` promised the member and gave the whole service. The
  names of `Object.prototype` (`valueOf`, `hasOwnProperty`, …) stay native: a
  member bearing one is not reached through `Level.<name>`, although the types
  announce it. Read it from `yield* Level()`.
- **core: an async derived value exposed under another name can be read.**
  `craftExpose('total', count)` in the insertion of a `state` or a `query` typed
  the member `never` for `yield* s.total()`.
- **A route exception handler with a type argument is named.**
  `craftExceptionHandler<E>(…)` forgets what the handler returns, and the
  application was refused for the unknown dependency contract of a component,
  even when the handler only redirected. It is still refused, and the message now
  says to remove the type argument.
- **A child route reads what its parent component provides.** The start check
  reported `Missing provider` for a service that the component of a parent route
  provides, although the child page reads it at run time. Guards, loaders and
  route providers of the child run outside that component and are still refused.
- **A missing member read by `params` is reported once.** Reading a member that
  does not exist in the `params` of a `query` added `TS2589` ("Type instantiation
  is excessively deep") and a refusal about `navigate` on top of the `TS2339`.
- **A waiting or error screen no longer renders child routes.** A
  `CraftRouterOutlet` inside the `pendingComponent` or the error screen of a
  route rendered the child route and ran its guards while the parent was still
  being checked, and even after the parent guard had refused. It now stays empty.
- **stream: `toStream` and `toChanges` no longer lose a value written by their own listener.** It is delivered once the listener returns; a listener that writes a different value at every delivery is stopped after 100 with a `CraftReactiveCycleError`.
- **core: a `state` or `queryParams` member named `name`, `length`, `caller` or `arguments` works.** Creating the primitive used to throw `Cannot assign to read only property`.
- **component: a function under an unknown element key that returns nothing is reported.** `div({ advance: () => … })` runs while rendering; the console now says so, once per key and tag. A standard HTML attribute is never reported.
- **router: a redirection that leads back to the refused address now warns.** The outlet still stays empty, since a refused page must not stay on screen.
- **forms: a custom control is touched when the focus leaves it.** Controls declared with `provideCraftFieldValueControl` or `provideCraftFieldCheckboxControl` stayed `craft-untouched`, so errors shown on touched fields never appeared.
- **style: `cssVars` refuses a variable as the initial value of another one.**
  `kind.color(theme.ink)` compiled, then the build failed in the CSS minifier,
  and a build without it silently lost the `@property` registration. It is now a
  type error, and `cssVars` throws, naming both variables, for a `var()` reached
  through `.or()` or `math.max()`. Give the variable the value itself and write
  `set(badge.ink, theme.ink)` in a sheet.
- **style: a `many()` or `csv()` variable registers its initial values.** The
  `@property` block held `[object Object]`, which the build refuses.
- **lint: `require-reactive-template-bindings` accepts composed identifiers
  given to a component** (`Field({ inputId })`), as it does on an element.
- **lint: `require-i18n-text` ignores CSS colours** and, when one property of an
  object is read, checks that property only.

## 0.26.0 (2026-12-30)

### 🚀 Features

- **browser:** first publication of `@craft-ts/browser`: media queries, `preferredColorScheme`, `preferredReducedMotion` and `windowSize` as read-only values with a mandatory `server` value; `copyText`; the element directives `elementSize`, `elementVisibility`, `reachEnd`, `focusOnMount` and `dismissable` (`@craft-ts/browser/element`); `createFakeBrowser` and `createFakeElementBrowser` (`@craft-ts/browser/testing`).

### ⚠️ Breaking changes

- **browser: `copyText` has a third failure, `CLIPBOARD_WRITE_FAILED`.**
  `CLIPBOARD_DENIED` now means only that the browser refused the permission
  (`NotAllowedError`); every other rejection or throw of the write is
  `CLIPBOARD_WRITE_FAILED`. Both carry the reason in `payload.cause`, typed in
  `copy.exceptions()` (a `catchTag` handler sees it as `unknown`). A
  `catchTag.exhaustive`, a `Record` of messages or route exception handlers that
  list the tags no longer compile: add `CLIPBOARD_WRITE_FAILED`.
- **`catchTag`: the handler receives `_tag`, not `code`.** `exception.code` was
  typed but always `undefined` at runtime; it no longer compiles. Write
  `exception._tag`. `exception.payload` is now typed for `CRAFT_PROMISE_REJECTED`,
  `CRAFT_LAZY_LOAD_ERROR` and `CRAFT_ROUTE_LOAD_ERROR`.
- **A tag that cannot be raised is refused** by `catchTag('X', …)` and by
  `retry({ while: ['X'] })`, for programs and (`retry`) for streams. Fix the
  spelling or remove the stage.
  - This includes `return yield* CraftHttpClient.get(…).pipe(…)`: the exceptions
    of an HTTP call are raised after the program returns, so `catchTag` and
    `retry` never saw them. Write
    `return yield* craftUntilSettled(CraftHttpClient.get(…))` inside the program.
    A generic `HttpError` (network, decoding) is then rethrown as an error.
  - `CraftRetryPolicy` takes the tag type as an optional parameter.
- **A resource typed with a readonly exception list** (`ResourceLike`) now gives
  `craftUntilSettled` the exceptions `AnyCraftException` instead of `never`: a
  route that awaits it must handle them.
- **component, core, browser: an exception raised by a handler must be caught in the handler**, with `catchTag`. This covers DOM events such as `click`, node directives (`dismissable`, `elementVisibility`, `reachEnd`, `elementSize`, `swipe`, `drag`, `eventAction`) and the `Output`s of a component. A `catchNode` or an `asyncStateNode` above never received it, and no longer satisfies the compiler: `ERROR_handler_exception_must_be_caught_in_the_handler` names the tag. It also applies when only one branch raises, `click: () => (ok ? save() : undefined)`.
- **component, core, browser: a handler that returns a program that waits is refused**, with `ERROR_handler_cannot_wait`. `click: () => copyText('a')` used to compile, then threw. Call a method that starts a `mutation`, and read its `exceptions()`.

### 📝 Notes

- **core, ai:** a debug session records the failures of a `query`, a `mutation` and an `asyncProcess` without `identifier`, and its replay shows them: returned `craftException`, refused params and thrown error, without running the loader. Recordings made before still replay, and show no failure. Comparing such an old recording with a newer baseline reports the missing failure as a divergence. The texts of a recorded exception payload are masked like error messages.
- **core:** an error thrown by the loader or the stream of a `query`, `mutation` or `asyncProcess` is no longer silent: it goes to `CraftErrorHandler` (`console.error` by default), once. A thrown value that is not an `Error` is now kept as the `cause` of the resource's error. Tests that expect a quiet console with a throwing loader see this output.
- **component, core:** a binding that throws while the page updates no longer freezes the others. The bindings that read the same value kept their old content, and a server render with the `block` policy waited until its timeout. They are now updated, and the error is still raised by the write that caused it.
- **component, core:** a loader that throws during a server render with the `block` policy no longer leaves an unhandled rejection, which stops a Node server by default. When a component breaks on the end of a load, its error goes to `CraftErrorHandler`.
- **browser:** an invalid `rootSelector`, `rootMargin` or `threshold` of `elementVisibility` or `reachEnd` now throws an `Error` naming the directive, the option and its value, with the browser's error as `cause`.
- **browser:** the fake browser rejects a copy with the cause you choose: `createFakeBrowser({ clipboard: { rejects: new TypeError('defect') } })`.

### Liste des commits

#### 🚀 Features

- **component:** say in development when a block was written to while it rendered ([42605a645](https://github.com/craft-ts/craft-ts/commit/42605a645))

#### 🩹 Fixes

- ⚠️ **browser:** report precise copy and observation failures ([2e63570d7](https://github.com/craft-ts/craft-ts/commit/2e63570d7))
- **browser:** keep the element directive declarations inside the package ([a85f4b927](https://github.com/craft-ts/craft-ts/commit/a85f4b927))
- ⚠️ **component, core, browser:** refuse a handler that raises or waits ([cd45b8760](https://github.com/craft-ts/craft-ts/commit/cd45b8760))
- **core:** run the cleanup of an effect stopped during its own run ([06c2feedc](https://github.com/craft-ts/craft-ts/commit/06c2feedc))
- **core:** move no focus when the router renders on the server ([4c59a694f](https://github.com/craft-ts/craft-ts/commit/4c59a694f))
- ⚠️ **core:** count the exceptions of node directive handlers ([4cd303121](https://github.com/craft-ts/craft-ts/commit/4cd303121))
- **core:** report an error thrown by a resource loader ([9fca4f7c6](https://github.com/craft-ts/craft-ts/commit/9fca4f7c6))
- ⚠️ **core:** type catchTag handlers with \_tag and refuse unreachable tags ([ce0a45087](https://github.com/craft-ts/craft-ts/commit/ce0a45087))
- **core:** show the failure of a mutation in a replay ([6e9e6e9d3](https://github.com/craft-ts/craft-ts/commit/6e9e6e9d3))
- **core:** record the name and message of an error of another realm ([a18322bf1](https://github.com/craft-ts/craft-ts/commit/a18322bf1))
- **core:** keep sibling bindings and SSR alive when a reader throws ([5bedb6082](https://github.com/craft-ts/craft-ts/commit/5bedb6082))

#### ⚠️ Breaking Changes

- **component, core, browser:** refuse a handler that raises or waits ([cd45b8760](https://github.com/craft-ts/craft-ts/commit/cd45b8760))
- **browser:** report precise copy and observation failures ([2e63570d7](https://github.com/craft-ts/craft-ts/commit/2e63570d7))
- **core:** type catchTag handlers with \_tag and refuse unreachable tags ([ce0a45087](https://github.com/craft-ts/craft-ts/commit/ce0a45087))
  `exception.code` no longer compiles in a catchTag handler,
  nor does a tag the program cannot raise. See the CHANGELOG.
- **core:** count the exceptions of node directive handlers ([4cd303121](https://github.com/craft-ts/craft-ts/commit/4cd303121))
  a directive handler that may raise needs a catchNode above
  or has to catch the exception itself.

### ❤️ Thank You

- Romain

## 0.25.0 (2026-12-30)

### ⚠️ Breaking changes

- **component:** a link that has neither a name nor an address is refused: `a({}, 'Tasks')`, `a('Tasks')`, `h('a', 'Tasks')`. Name its navigation, give it an `href`, or pipe `CraftRouterLink(...)`. `attrs: { href }` is refused on `a`: write `href` beside `attrs`, `a({ href: '/terms', attrs: { 'data-key': 'terms' } }, 'Terms')`. The lint rule `anchor-has-href` points at these links.
- **component:** `a('name', {}, …)` without `href` nor `CraftRouterLink(...)` is now a navigation its route must answer. An `href` whose value is `undefined` counts as none. A link that only had a name for tests must be answered or given an `href`.
- **dev-tools:** the architecture rule on unique names accepts several links that name the same navigation. A name shared with a button, a link with an `href` or a `CraftRouterLink` is still refused.
- **core:** the services read by the guards and the head of a route are checked even when its page already misses that service or another one. An unprovided service that the check overlooked is now refused at compile time, naming its path.
- **core:** an exception a guard returns, `return craftException({ _tag: 'NOT_AUTHENTICATED' })`, now counts in `assertExhaustiveRouteExceptions`. Only the ones raised with `yield*` did: a missing handler compiled, then showed the global error page, and a right handler was refused as unexpected beside another exception of the route.
- **core:** a service read on one side of a condition only is now checked, `canActivate: () => (ok ? check() : true)`, in `canActivate`, `canMatch` and `redirectTo`. It was overlooked when the other side was not a generator.

### 📝 Notes

- **component, core:** a link can name what it does, and its route answers where that goes: `a('openProduct', { data: ProductView.openProductData }, 'Open')`, then `handleNavigations: { openProduct: ({ productId }) => ({ to: 'products/:productId', params: { productId } }) }`. Names, data, paths and parameters are inferred and checked; a missing answer does not compile. The table is written with its names: a `Record<string, …>` and a choice between two tables (`ok ? tableA : tableB`) are refused, on a route, in a component and in `renameNavigations`; choose inside the answer, `go: () => ok ? … : …`. An empty table is refused where a link asks for an answer, and an optional key answers nothing. An answer that waits or fails on one of its branches is refused, and so is one annotated with `CraftNavigationHandler`, which hides it: use `satisfies`. Answers may read services, `historyBack({ fallback })` returns to the previous page, `navigate('name', data)` asks the same table without a link, `handleNavigations(children, table)` answers in a component, and `parentRoute` leaves a name to the route above. `CraftRouterLink` is unchanged. See the new "Named navigations" page.
- **core:** a route can leave its page by itself, once a payment is made or a draft is saved: `navigateWhen: { orderPaid: function* () { const orderId = yield* Checkout.paidOrderId(); return orderId ? { to: 'thanks/:orderId', params: { orderId } } : undefined; } }`. A reaction fires when it goes from nothing to a destination while the page is on screen, never for what was already true on arrival, and replaces the page left in the history. One change gives one departure: the outermost route first, then the first reaction written; the others are dropped. A reaction that waits on one of its branches is refused, and so is one annotated with `CraftNavigateWhenReaction`: use `satisfies`. The table is written with its names: a dictionary, one table or another (`ok ? tableA : tableB`) and an empty table are refused. It does not run on the server. The router trace has a stage `navigateWhen` with the name of the reaction, and the architecture graph a node for each one. See the new "Automatic navigations" page.
- **component:** `Panel().pipe(renameNavigations({ back: 'closePanel' }))` gives another name to the navigations that rise from a node. Renaming what a service provided above asks for is refused.
- **component:** links are marked `data-status="pending"` by address, named ones included; clicking a `historyBack` link marks the history-back links while the previous page is on its way.
- **component:** a node directive whose effect reads a value still loading waits for it, like an attribute, instead of breaking the page.
- **dev-tools:** `anchor-has-href` accepts a named link, `a('back', {}, 'Back')`: the types already require its address from the route. It also refuses `attrs: { href }` and `href: undefined`, and says how to write the address.
- **core:** when a route is refused inside `craftRoutes(...)`, the message at the start of the application says to correct that route first.
- **ai:** a replayed page reads the date of its recording from its first instruction, even when it mounts before the session reaches it. A clock shown on the page no longer differs from the recording.
- **ai:** a replay names the recorded call an action no longer makes before the state that call would have changed.
- **ai:** a replay no longer waits ten seconds for the route of the page itself, when the pointer was already over the page while it loaded.

### Liste des commits

#### 🚀 Features

- **component:** let the name of a link be a navigation ([d4605dbe2](https://github.com/craft-ts/craft-ts/commit/d4605dbe2))
- **component:** rename the navigations of a node through a pipe ([57aff9b88](https://github.com/craft-ts/craft-ts/commit/57aff9b88))
- **core:** answer named navigations from the route ([170bac3e6](https://github.com/craft-ts/craft-ts/commit/170bac3e6))
- **core:** mark the history-back links while the previous page is on its way ([dd6392085](https://github.com/craft-ts/craft-ts/commit/dd6392085))
- **core:** read services in the answer of a navigation ([5514a3aac](https://github.com/craft-ts/craft-ts/commit/5514a3aac))
- **core:** refuse navigate in a service that lives above the routes ([02c601921](https://github.com/craft-ts/craft-ts/commit/02c601921))
- **core:** navigateWhen, the reasons a route leaves its page by itself ([0e431930c](https://github.com/craft-ts/craft-ts/commit/0e431930c))
- **demo-ecommerce:** the paid order leads to its own page, from the route ([96ac55e4d](https://github.com/craft-ts/craft-ts/commit/96ac55e4d))
- **dev-tools:** let several links name the same navigation ([de1d8f9ee](https://github.com/craft-ts/craft-ts/commit/de1d8f9ee))

#### 🩹 Fixes

- **ai:** replay a page at the date of its recording, and name the lost call first ([bf5bf15a3](https://github.com/craft-ts/craft-ts/commit/bf5bf15a3))
- **component:** let the effect of a node directive wait like an attribute ([385e6aba9](https://github.com/craft-ts/craft-ts/commit/385e6aba9))
- **component:** links follow the table of navigations rendered now ([8e64fc266](https://github.com/craft-ts/craft-ts/commit/8e64fc266))
- **component:** refuse a link whose data reader waits for an argument ([b2bdd33c0](https://github.com/craft-ts/craft-ts/commit/b2bdd33c0))
- **component:** refuse to rename a navigation a service asks from above ([283462db1](https://github.com/craft-ts/craft-ts/commit/283462db1))
- **component:** read an undefined address as none, in the types and on the page ([cedd9f6cd](https://github.com/craft-ts/craft-ts/commit/cedd9f6cd))
- **component, dev-tools:** say on the anchor how to give a link its address ([995322bcd](https://github.com/craft-ts/craft-ts/commit/995322bcd))
- **component,core:** refuse the navigations that compiled and then broke ([84b765962](https://github.com/craft-ts/craft-ts/commit/84b765962))
- **core:** refuse what the functions of a route miss even when its page misses a service ([39c99e0f6](https://github.com/craft-ts/craft-ts/commit/39c99e0f6))
- **core:** a screen cast to never does not make the route ask for impossible answers ([9b08afacd](https://github.com/craft-ts/craft-ts/commit/9b08afacd))
- **core:** check every form of a navigation answer, and refuse a hidden one ([4d89b58ce](https://github.com/craft-ts/craft-ts/commit/4d89b58ce))
- **core:** count only the names a table surely answers ([2d892552c](https://github.com/craft-ts/craft-ts/commit/2d892552c))
- **core:** forget a back link whose move was refused ([ea775914b](https://github.com/craft-ts/craft-ts/commit/ea775914b))
- **core:** tell a page loaded without loadCraftComponent to use it first ([f1576026c](https://github.com/craft-ts/craft-ts/commit/f1576026c))
- **core:** leave a page once for one change, however many reactions it makes ready ([af1bf1577](https://github.com/craft-ts/craft-ts/commit/af1bf1577))
- **core:** check every form of a reaction, and refuse a hidden one ([fc1ce58fd](https://github.com/craft-ts/craft-ts/commit/fc1ce58fd))
- **core:** count what each branch of a navigateWhen reaction reads ([b3b15fbec](https://github.com/craft-ts/craft-ts/commit/b3b15fbec))
- **core:** count what a guard returns, and reads on one side of a condition ([a0c137d4b](https://github.com/craft-ts/craft-ts/commit/a0c137d4b))
- **dev-tools:** accept a named link in anchor-has-href ([1af9168b3](https://github.com/craft-ts/craft-ts/commit/1af9168b3))
- **navigation:** refuser les tables que les types ne peuvent pas lire ([8007c25a0](https://github.com/craft-ts/craft-ts/commit/8007c25a0))
- **navigation:** refuser la table sans nom là où un lien demande ([b15b53504](https://github.com/craft-ts/craft-ts/commit/b15b53504))
- **navigation:** refuser les tables de navigateWhen que les types ne peuvent pas lire ([d7526ebd3](https://github.com/craft-ts/craft-ts/commit/d7526ebd3))

#### 🔥 Performance

- **component:** leave the code of links out of a bundle without one ([9fecb3036](https://github.com/craft-ts/craft-ts/commit/9fecb3036))
- **component,core:** check named links and renames with fewer types, without any or double casts ([e0fd107ad](https://github.com/craft-ts/craft-ts/commit/e0fd107ad))
- **core:** read how a page is loaded only when its route is refused ([8ca8115d1](https://github.com/craft-ts/craft-ts/commit/8ca8115d1))

### ❤️ Thank You

- Romain

## 0.24.0 (2026-12-29)

### ⚠️ Breaking changes

- **core:** `CraftRouterLink` keeps the services its generator reads. A page whose link reads a service nobody provides is now refused at compile time, naming its path; it used to compile, then fail while rendering.
- **component:** in a `forNode` row, reading `row()` or `index()` no longer hides the services read by the same generator, in a link, an attribute or a text. As a consequence `TemplateRendersStateWhen` no longer answers `true` for any state name when the row reads its state in a generator.
- **core:** `CraftFieldDirective(Service.field)`, or a generator that returns a field, keeps the service it reads. A page that binds a field of a service nobody provides is now refused at compile time, naming its path. `CraftCallbackYields` gives a directive of your own the same check for the callbacks it takes.
- **component:** `eventAction({ click: { action } })` keeps the services its actions read, with the same answer as an ordinary `click`: a missing one is refused at compile time.
- **core:** `drag` and `swipe` keep the services their callbacks read: a missing one is refused at compile time.
- **browser:** `elementSize`, `elementVisibility`, `reachEnd` and `dismissable` keep the services their callbacks and their conditions read: a missing one is refused at compile time.
- **component:** `input(...)` keeps the services its attributes and its events read, like any other element: a missing one is refused at compile time, naming its path. The loading states and exceptions its attributes read are now checked too.
- **component:** `img`, `area`, and any element without children placed in a list (`div([textarea({ value: Page.text })])`), keep what their attributes and their events read: a missing service is refused at compile time, and so is a loading state nobody shows.
- **component:** `fieldErrorNode.exhaustive` and `fieldErrorNode.partial` keep the services their error screens read, on an element as on a component: a missing one is refused at compile time, naming its path.
- **component:** `catchNode.exhaustive` and `catchTag.exhaustive` keep the services their handlers read: a fallback that reads a service nobody provides is refused at compile time, naming its path.
- **component:** a component given a `craftDirective` whose template reads a service needs that service, beside its own: a missing one is refused at compile time. `.pipe(first, second)` with two directives returns the same type as `.pipe(first).pipe(second)`, where it used to forget the inputs, services and exceptions of the component.
- **core:** calling a method of a state (`yield* picks.picked.forget()`) no longer hides what the same generator reads beside it. A service read in that handler and provided nowhere is now refused at compile time, naming its path.
- **core:** the start call now reports a service missing from a guard, a head or a provider of a child route when the page of a parent route reads a service the application provides. It used to compile, then fail when the route opened.

### 📝 Notes

- **core:** the check of the start call no longer stops with TS2589 on a large route collection ([#259](https://github.com/craft-ts/craft-ts/issues/259)). Its cost grew with the square of the number of routes; it is now the sum of the routes. A collection of 1,000 minimal routes, or of 500 routes with services, guards and screens, stays under a third of TypeScript's limit. Existing messages are the same.
- **component:** the declaration files of a component library are much smaller: a node now writes the services it needs, instead of copying the props and the children of its whole subtree. The two heaviest files of `@craft-ts/ui` lose about 75 % of their size. A large template that stopped the build with TS7056 ("exceeds the maximum length the compiler will serialize") can compile again without an annotation.

### Liste des commits

#### 🩹 Fixes

- **browser:** keep the services the element directives read ([35561c2e1](https://github.com/craft-ts/craft-ts/commit/35561c2e1))
- **component:** garder les services lus avec `row()` dans forNode ([5eba4a997](https://github.com/craft-ts/craft-ts/commit/5eba4a997))
- **component:** keep the services an event action reads ([555de2898](https://github.com/craft-ts/craft-ts/commit/555de2898))
- **component:** keep the services an input reads ([eb0da6fd2](https://github.com/craft-ts/craft-ts/commit/eb0da6fd2))
- **component:** keep the services an element without children reads ([8b0a520c1](https://github.com/craft-ts/craft-ts/commit/8b0a520c1))
- **component:** keep the services an error screen of a field reads ([8a63d8c6c](https://github.com/craft-ts/craft-ts/commit/8a63d8c6c))
- **component:** keep the services a fallback reads ([af033fc5f](https://github.com/craft-ts/craft-ts/commit/af033fc5f))
- **component:** keep the services a directive adds to a component ([db3b211be](https://github.com/craft-ts/craft-ts/commit/db3b211be))
- **component:** écrire les dépendances résolues dans les fichiers de déclaration ([a65fc4d10](https://github.com/craft-ts/craft-ts/commit/a65fc4d10))
- **core:** keep the service a bound field is read from ([c05ae9cab](https://github.com/craft-ts/craft-ts/commit/c05ae9cab))
- **core:** keep the services the drag and swipe callbacks read ([8b26c478a](https://github.com/craft-ts/craft-ts/commit/8b26c478a))
- **core:** keep what a handler reads beside a state method ([ca0ba02db](https://github.com/craft-ts/craft-ts/commit/ca0ba02db))
- **core:** check a large route collection at start without TS2589 ([a48a06282](https://github.com/craft-ts/craft-ts/commit/a48a06282))
- **demo-ecommerce:** open products with real links ([1e9a43502](https://github.com/craft-ts/craft-ts/commit/1e9a43502))
- **router:** faire remonter les services lus dans un lien ([486116683](https://github.com/craft-ts/craft-ts/commit/486116683))

### ❤️ Thank You

- Romain

## 0.23.0 (2026-12-29)

### ⚠️ Breaking changes

- **component:** `bootstrapCraft`, `hydrateCraft`, `renderCraft` and `startCraft` now check the config they receive: every route, lazy child route, pending screen, error screen and the root component must find its services and inputs. A missing one is a type error that names the service, the route and the fix. Hand-written `CanRun` proofs of routes keep compiling and can be deleted. The "Upgrading to 0.23" section of the migration page lists what to change.
- **core:** `provideCraftRouter(...)` refuses a list annotated `CraftCompiledRoute[]`, which says nothing about its routes. Pass `routes.toRoutes()` directly.
- **core:** a provider that may be left out of a route (`flag ? [provideX()] : []`) no longer counts as provided. `RouteProvidedServiceNamesOf` follows the same rule. Choose between two implementations instead.
- **dev-tools:** `require-cascade-route-di-check`, `require-pending-component-di-check` and `require-exception-component-di-check` are removed. Delete them from any Oxlint config that names them.
- **dev-tools:** `assertRouteDiProofs` only requires `assertExhaustiveRouteExceptions`; the only violation kind left is `missing-exception-assert`.
- **dev-tools:** the JSON result of route verification no longer has `routeChecks`, and route migration no longer reports `PARENT_CONTEXT_UNKNOWN`. `--parent-names` is accepted and ignored.

### 📝 Notes

- **i18n:** a call of a translator no longer makes the compiler walk the whole catalogue again. The cost was per call and grew with the number of groups in the catalogue, so a large application with nested keys type-checks noticeably faster. Nothing changes in the code or in the errors.
- **dev-tools:** the `typecheck` script of a generated project runs `tsrs` with `--checkers 1`: about the same time, for half the memory or less. In an existing project, add the option to `scripts/typecheck.mjs`.
- **component:** `uncheckedAppConfig(config)`, in `@craft-ts/component/testing`, starts an app that a test leaves incomplete on purpose. The new rule `craft-ts/no-unchecked-app-config-outside-tests`, an error in `recommended`, refuses it elsewhere.
- **core:** a provider typed `unknown` or `any` no longer hides what the rest of the list needs, and a screen listed beside plain providers in a variable keeps its needs.
- **dev-tools:** project and route generators no longer write route DI proofs.
- **dev-tools:** the generated architecture suite no longer writes the seven `rules/` specs that `assertArchitecture` already runs. Existing files are left in place; the architecture guide lists the ones you can remove.
- **dev-tools:** the architecture rule `no-event-only-craft-method` is now off by default; the Oxlint rule of the same name covers it. A project that does not run that lint turns it on with `severity: { 'no-event-only-craft-method': 'error' }`.
- **dev-tools:** `no-craft-primitive-type-assertion`, `provide-host-name-match-component`, `require-component-monitoring` and `no-authored-craft-token` are no longer in any Oxlint preset. They are still exported: enable them by name to keep them. Without the first one, a chained assertion such as `state(...) as unknown as T` is reported by `no-type-assertions-in-craft-code` only, so not in the files where that rule is off.
- **dev-tools:** `prefer-query-params-for-filter-state` and `prefer-query-method-over-state-trigger` no longer give diverging advice on the same `state`. A `state` that only feeds resource `params` is reported by the second only, at `error`; an `oxlint-disable` comment or an `off` aimed at the first no longer needs to cover it, and one aimed at the second is what silences it. Both messages give the choice between `queryParams` and `method`.
- **dev-tools:** `craft-ts/require-craft-component-for-exported-node-factory` now also reports a function, exported or not, that places a parameter annotated `CraftNodeChildren`, `CraftNodeChild` or `unknown` in a template. The annotation erased the services, loading states and exceptions of the content, so a missing provider was not reported. Declare the layout with `craftComponent` and a `ContentSlot`, and pass the content with `content(() => …)`. This can reveal errors that the annotation was hiding.
- **dev-tools:** `craft-ts/no-raw-css-value` accepts the reason given to `asyncSlot.shift('…')`.

### Liste des commits

#### 🚀 Features

- ⚠️ **component:** check every route and screen where the app starts ([087ddbf86](https://github.com/craft-ts/craft-ts/commit/087ddbf86))
- **component:** add uncheckedAppConfig to start an unchecked app in tests ([08c5c05e4](https://github.com/craft-ts/craft-ts/commit/08c5c05e4))
- **core:** carry what routes and screens need in the app config type ([984365c59](https://github.com/craft-ts/craft-ts/commit/984365c59))
- **dev-tools:** report a layout function that erases the needs of its content ([505379665](https://github.com/craft-ts/craft-ts/commit/505379665))
- ⚠️ **dev-tools:** stop requiring and generating route DI proofs ([c11d6ec07](https://github.com/craft-ts/craft-ts/commit/c11d6ec07))

#### 🩹 Fixes

- settle the checks broken by the typed start call ([f3eb0d06b](https://github.com/craft-ts/craft-ts/commit/f3eb0d06b))
- check the specs again when a dependency changes ([b2fd3ee0a](https://github.com/craft-ts/craft-ts/commit/b2fd3ee0a))
- **core:** stop unfolding a plain provider listed on a route ([a88758566](https://github.com/craft-ts/craft-ts/commit/a88758566))
- ⚠️ **core:** stop counting a conditional route provider as provided ([b71aeb2ba](https://github.com/craft-ts/craft-ts/commit/b71aeb2ba))
- **core:** keep the needs of a list that holds an unknown provider ([e0e7540a0](https://github.com/craft-ts/craft-ts/commit/e0e7540a0))
- **core:** keep the need of a screen listed beside a plain provider in a variable ([dc3b981b6](https://github.com/craft-ts/craft-ts/commit/dc3b981b6))
- **demo:** make the two failing nightly scenarios pass again ([294bb46d3](https://github.com/craft-ts/craft-ts/commit/294bb46d3))
- **demo-ssr:** make the page layout a component with a content slot ([1fac12462](https://github.com/craft-ts/craft-ts/commit/1fac12462))
- **dev-tools:** give one piece of advice per state used as resource params ([dc7026cb5](https://github.com/craft-ts/craft-ts/commit/dc7026cb5))
- **dev-tools:** accept the reason given to asyncSlot.shift in style files ([ca0c38e49](https://github.com/craft-ts/craft-ts/commit/ca0c38e49))
- **i18n:** stop walking the catalogue again at each translation ([130eb9c91](https://github.com/craft-ts/craft-ts/commit/130eb9c91))
- **ui:** keep the declaration of the code block writable ([8d3204819](https://github.com/craft-ts/craft-ts/commit/8d3204819))

#### 🔥 Performance

- **dev-tools:** stop generating architecture specs that assertArchitecture already runs ([1ef9676bd](https://github.com/craft-ts/craft-ts/commit/1ef9676bd))
- **dev-tools:** leave the event-only wrapper check to Oxlint by default ([eae34ab4f](https://github.com/craft-ts/craft-ts/commit/eae34ab4f))
- **dev-tools:** take four rules out of the Oxlint presets ([ae86352f1](https://github.com/craft-ts/craft-ts/commit/ae86352f1))

#### ⚠️ Breaking Changes

- **dev-tools:** stop requiring and generating route DI proofs ([c11d6ec07](https://github.com/craft-ts/craft-ts/commit/c11d6ec07))
  remove require-cascade-route-di-check,
  require-pending-component-di-check and require-exception-component-di-check from
  Oxlint configs that name them.
- **core:** stop counting a conditional route provider as provided ([b71aeb2ba](https://github.com/craft-ts/craft-ts/commit/b71aeb2ba))
- **component:** check every route and screen where the app starts ([087ddbf86](https://github.com/craft-ts/craft-ts/commit/087ddbf86))
  bootstrapCraft, hydrateCraft, renderCraft and startCraft refuse a config with a missing provider, or whose type no longer says which routes and root component it holds.

### ❤️ Thank You

- Romain

## 0.22.1 (2026-12-29)

### 📝 Notes

- **dev-tools:** the generated architecture suite now loads the dependency graph once per run and reads it back from a cache. An existing project keeps its own files and keeps working, but `craft-migrate-architecture --check` reports them as drifted. To take the faster version, run `craft-migrate-architecture --write` and review the diff: it overwrites the generated files. Spec files you added to that suite then share one process, so keep mutable state inside the tests.

### Liste des commits

#### 🩹 Fixes

- **component:** keep component names unique per test render ([d37e0660b](https://github.com/craft-ts/craft-ts/commit/d37e0660b))
- **dev-tools:** stop no-state-facade crashing on member-less intersection parts ([13bc5d06e](https://github.com/craft-ts/craft-ts/commit/13bc5d06e))
- **dev-tools:** stop actions-only-from-gestures crashing on a module-level craftMethod ([5ca06b509](https://github.com/craft-ts/craft-ts/commit/5ca06b509))
- **dev-tools:** accept yield\* core boundary shortcuts in no-imported-state-actions ([494bf594c](https://github.com/craft-ts/craft-ts/commit/494bf594c))
- **dev-tools:** keep the unwrap autofix from writing craftUse outside tests ([0a4566530](https://github.com/craft-ts/craft-ts/commit/0a4566530))
- **dev-tools:** offer no insertion-pipe autofix that would not parse ([64878b7db](https://github.com/craft-ts/craft-ts/commit/64878b7db))
- **dev-tools:** drop the redundant i18n check from the generated workflow ([9e025054a](https://github.com/craft-ts/craft-ts/commit/9e025054a))

#### 🔥 Performance

- **component:** read a value and its returned reader as one type ([2259e0770](https://github.com/craft-ts/craft-ts/commit/2259e0770))
- **dev-tools:** skip files without gesture events in the Craft gesture rules ([21234559a](https://github.com/craft-ts/craft-ts/commit/21234559a))
- **dev-tools:** index graph edges in architecture rules ([9138ec3f0](https://github.com/craft-ts/craft-ts/commit/9138ec3f0))
- **dev-tools:** avoid two needless costs while building the graph ([12e876de9](https://github.com/craft-ts/craft-ts/commit/12e876de9))
- **dev-tools:** build the graph once per run in generated architecture suites ([6309d04f9](https://github.com/craft-ts/craft-ts/commit/6309d04f9))
- **i18n:** share one reader type between translations alike ([22f01272b](https://github.com/craft-ts/craft-ts/commit/22f01272b))

### ❤️ Thank You

- Romain

## 0.22.0 (2026-12-28)

### 📝 Notes

- **Upgrading:** the breaking changes and what to change in an application are in the "Upgrading to 0.22" section of the migration page of the documentation.
- **browser:** `@craft-ts/browser` appears in the commit list, but it is still a private prototype and is not published on npm.

### Liste des commits

#### 🚀 Features

- **browser:** prototype mediaQuery with server value, resume and replay ([266f1d150](https://github.com/craft-ts/craft-ts/commit/266f1d150))
- **browser:** keep accessibility preferences out of debug sessions ([53a4dbbf3](https://github.com/craft-ts/craft-ts/commit/53a4dbbf3))
- **browser:** add focusOnMount under @craft-ts/browser/element ([2251bdccc](https://github.com/craft-ts/craft-ts/commit/2251bdccc))
- **browser:** add elementSize, measured with ResizeObserver ([2f9ea149d](https://github.com/craft-ts/craft-ts/commit/2f9ea149d))
- **browser:** add elementVisibility, on IntersectionObserver ([33d2890a6](https://github.com/craft-ts/craft-ts/commit/33d2890a6))
- **browser:** add reachEnd, built on the visibility observer ([7150acc06](https://github.com/craft-ts/craft-ts/commit/7150acc06))
- **browser:** add reduced motion, window size and clipboard sources ([fdecbb757](https://github.com/craft-ts/craft-ts/commit/fdecbb757))
- **browser:** sample the recording of the window size ([bb2b82e33](https://github.com/craft-ts/craft-ts/commit/bb2b82e33))
- **browser:** add dismissable, for outside presses and Escape ([3ce6e1e28](https://github.com/craft-ts/craft-ts/commit/3ce6e1e28))
- **browser:** record the shown value again when a recording restarts ([227a72ad0](https://github.com/craft-ts/craft-ts/commit/227a72ad0))
- **core:** name the correction in the missing-provider proof message ([2649fa154](https://github.com/craft-ts/craft-ts/commit/2649fa154))
- **core:** let a generic member keep its signature through a shortcut ([b1e2c8d2b](https://github.com/craft-ts/craft-ts/commit/b1e2c8d2b))
- **demo:** open the home page cart from "Try online" ([80a5bfd5f](https://github.com/craft-ts/craft-ts/commit/80a5bfd5f))
- **dev-tools:** report composed text and arithmetic in reactive template bindings ([87f283113](https://github.com/craft-ts/craft-ts/commit/87f283113))
- **dev-tools:** report a redundant craftAwait around a returned HTTP request ([12bdb267f](https://github.com/craft-ts/craft-ts/commit/12bdb267f))
- **docs-herbier:** present the framework with one sentence and describe pages to crawlers ([bf18e5ea4](https://github.com/craft-ts/craft-ts/commit/bf18e5ea4))
- **i18n:** accept a Craft reader as a translation parameter ([56f5cfbae](https://github.com/craft-ts/craft-ts/commit/56f5cfbae))
- **router:** set the page language from the head of a route ([0b1f00861](https://github.com/craft-ts/craft-ts/commit/0b1f00861))

#### 🩹 Fixes

- **ai:** do not report the recorder's own storage keys as withheld ([04863cd33](https://github.com/craft-ts/craft-ts/commit/04863cd33))
- **ai:** release app start resources when the application is destroyed ([c6e091078](https://github.com/craft-ts/craft-ts/commit/c6e091078))
- **ai:** destroy the debug session with its application ([895071397](https://github.com/craft-ts/craft-ts/commit/895071397))
- **ai:** keep the debug capture off the server page ([c8c9e58a3](https://github.com/craft-ts/craft-ts/commit/c8c9e58a3))
- **ai:** let producers record their value again when a recording starts ([eb042b027](https://github.com/craft-ts/craft-ts/commit/eb042b027))
- **component:** write the text of style, script, textarea and title without markers ([78236c30a](https://github.com/craft-ts/craft-ts/commit/78236c30a))
- **component:** a list row holding an asyncStateNode no longer renders in a loop ([efc637147](https://github.com/craft-ts/craft-ts/commit/efc637147))
- ⚠️ **component:** a component call in a template callback still requires its inputs ([7014d180e](https://github.com/craft-ts/craft-ts/commit/7014d180e))
- **component:** do not report an input its service reads later ([dd7e30169](https://github.com/craft-ts/craft-ts/commit/dd7e30169))
- **core:** keep the schema members of a state that takes an insertion ([7c9c236be](https://github.com/craft-ts/craft-ts/commit/7c9c236be))
- **core:** keep storing a number while a numeric field is typed through a partial value ([82dd0ccfc](https://github.com/craft-ts/craft-ts/commit/82dd0ccfc))
- **core:** remove the correlation id popstate listener on destroy ([b01b41205](https://github.com/craft-ts/craft-ts/commit/b01b41205))
- **core:** release random runtime overrides in any order ([9e8f65250](https://github.com/craft-ts/craft-ts/commit/9e8f65250))
- **core:** word the application-level provider message like the route one ([a0092faa3](https://github.com/craft-ts/craft-ts/commit/a0092faa3))
- **core:** keep one type for the members of a state holding a union ([b793cf56f](https://github.com/craft-ts/craft-ts/commit/b793cf56f))
- ⚠️ **core:** refuse a public form field where a direct CraftField is expected ([03cf47415](https://github.com/craft-ts/craft-ts/commit/03cf47415))
- **core:** count a slow list as one wave in the loop guard ([7a400e7c7](https://github.com/craft-ts/craft-ts/commit/7a400e7c7))
- **core:** do not count the first loader run of an instance as a restart ([04db757ec](https://github.com/craft-ts/craft-ts/commit/04db757ec))
- **dashboard:** translate recipe run statuses ([c2c0ab8c7](https://github.com/craft-ts/craft-ts/commit/c2c0ab8c7))
- **demo:** read the restricted value as a plain string in its label ([e5817b02c](https://github.com/craft-ts/craft-ts/commit/e5817b02c))
- **dev-tools:** treat fieldErrorNode handlers like catchNode handlers ([2f7a00a10](https://github.com/craft-ts/craft-ts/commit/2f7a00a10))
- **dev-tools:** report an imported helper only when its body returns written text ([8ae0af94a](https://github.com/craft-ts/craft-ts/commit/8ae0af94a))
- **dev-tools:** accept the storage boundary in a service loader and name the insertion pipe ([8a31aedf5](https://github.com/craft-ts/craft-ts/commit/8a31aedf5))
- **docs:** serve the Markdown pages llms.txt links to ([fe043d19f](https://github.com/craft-ts/craft-ts/commit/fe043d19f))
- **docs-ui:** keep the home title on screen beside tall code ([b236dffc8](https://github.com/craft-ts/craft-ts/commit/b236dffc8))
- **i18n:** check I18n.translate like the translator it calls ([95ec6a385](https://github.com/craft-ts/craft-ts/commit/95ec6a385))
- **packaging:** keep the build's temporary files out of the shared node_modules ([38f7687b0](https://github.com/craft-ts/craft-ts/commit/38f7687b0))
- **release:** let a private package follow any version of the group ([7ac4afca8](https://github.com/craft-ts/craft-ts/commit/7ac4afca8))
- **session-trace:** declare where typecheck writes so a cached run restores it ([ea9d576ac](https://github.com/craft-ts/craft-ts/commit/ea9d576ac))

#### ⚠️ Breaking Changes

- **core:** refuse a public form field where a direct CraftField is expected ([03cf47415](https://github.com/craft-ts/craft-ts/commit/03cf47415))
  a field read through a service shortcut is no longer
  assignable to CraftField. Give a declared selector, or type the input
  YieldableReactiveProperties<CraftFieldTree<T>> and read it with yield\*.
- **component:** a component call in a template callback still requires its inputs ([7014d180e](https://github.com/craft-ts/craft-ts/commit/7014d180e))

### ❤️ Thank You

- Romain

## 0.21.0 (2026-12-27)

### 🚀 Features

- **ai:** montrer l'aperçu exact du rapport avant Send et la copie ([8dfc302ae](https://github.com/craft-ts/craft-ts/commit/8dfc302ae))
- **component:** prototype craftGenericComponent ([c230419c4](https://github.com/craft-ts/craft-ts/commit/c230419c4))
- **component:** name generic component types in declaration files ([ce1b88b48](https://github.com/craft-ts/craft-ts/commit/ce1b88b48))
- **component:** export canvas, video, source, kbd and SVG text and gradient helpers ([06cce1b70](https://github.com/craft-ts/craft-ts/commit/06cce1b70))
- **component:** seal a generic component ([a6ea19688](https://github.com/craft-ts/craft-ts/commit/a6ea19688))
- **component:** let img[src] take blob: and raster data: URLs behind a policy option ([8e586e045](https://github.com/craft-ts/craft-ts/commit/8e586e045))
- **component:** take a reader in attrs and report unread component props ([ffcd8da30](https://github.com/craft-ts/craft-ts/commit/ffcd8da30))
- **component:** take plain values and translated text as inputs ([c2464fb43](https://github.com/craft-ts/craft-ts/commit/c2464fb43))
- **component:** export craftGenericComponent and document it ([10f0bdeda](https://github.com/craft-ts/craft-ts/commit/10f0bdeda))
- ⚠️ **core:** support binary POST/PATCH and binary responses, refuse nested files in JSON payloads ([9e3ac5e11](https://github.com/craft-ts/craft-ts/commit/9e3ac5e11))
- ⚠️ **core:** add insertPersisted for state, mutation and asyncProcess ([83210aec0](https://github.com/craft-ts/craft-ts/commit/83210aec0))
- ⚠️ **core,component:** exiger Trusted Types dans la CSP par défaut ([857745676](https://github.com/craft-ts/craft-ts/commit/857745676))
- **demo:** add a page built on a generic table ([f813c3b87](https://github.com/craft-ts/craft-ts/commit/f813c3b87))
- **demo-ecommerce:** porter les filtres du catalogue dans l'URL ([da67408ee](https://github.com/craft-ts/craft-ts/commit/da67408ee))
- **demo-ecommerce:** paginer le catalogue côté serveur, page dans l'URL ([c40b4b68f](https://github.com/craft-ts/craft-ts/commit/c40b4b68f))
- **demo-ecommerce:** faire de l'éditeur de produit un dialogue modal natif ([c1c155f25](https://github.com/craft-ts/craft-ts/commit/c1c155f25))
- ⚠️ **dev-tools:** require component outputs to run through emitOutput ([6acb37cf0](https://github.com/craft-ts/craft-ts/commit/6acb37cf0))
- **dev-tools:** read a generic component as a component in the graph ([fcfbfc2d8](https://github.com/craft-ts/craft-ts/commit/fcfbfc2d8))
- **dev-tools:** add craft-migrate-persisted and migrate the apps to insertPersisted ([b9c10a6b0](https://github.com/craft-ts/craft-ts/commit/b9c10a6b0))
- **dev-tools:** read insertPersisted in the graph and name it in the storage lint rules ([f77b11819](https://github.com/craft-ts/craft-ts/commit/f77b11819))
- **dev-tools:** require primitive names to be unique per owner, not project-wide ([ab4cf62dd](https://github.com/craft-ts/craft-ts/commit/ab4cf62dd))
- **dev-tools:** apply the component lint rules to generic components ([497b555f1](https://github.com/craft-ts/craft-ts/commit/497b555f1))
- **dev-tools:** report Angular decorators that craft-migrate cannot convert ([4512bab78](https://github.com/craft-ts/craft-ts/commit/4512bab78))
- **dev-tools:** refuse a generic template passed to craftComponent ([7d4909f73](https://github.com/craft-ts/craft-ts/commit/7d4909f73))
- **docs:** tell what CraftTS does with a drawing, and fit phones and tablets ([5d57ca831](https://github.com/craft-ts/craft-ts/commit/5d57ca831))
- **router:** tell block's when the address aimed at ([cf4b1693e](https://github.com/craft-ts/craft-ts/commit/cf4b1693e))
- **style:** add reviewed experimental properties and open/indeterminate axes ([bbf713303](https://github.com/craft-ts/craft-ts/commit/bbf713303))

### 🩹 Fixes

- **ai:** start the delays of a lazy first page when the page was created ([c90fa35ad](https://github.com/craft-ts/craft-ts/commit/c90fa35ad))
- **ai:** ne nommer aucun élément enregistré sous data-craft-sensitive ([2e3a5c443](https://github.com/craft-ts/craft-ts/commit/2e3a5c443))
- ⚠️ **ai:** masquer par défaut les textes de la page avant Send et la copie ([52900b17d](https://github.com/craft-ts/craft-ts/commit/52900b17d))
- **ai:** give the send dialog's preview method its own name ([55b2dd91e](https://github.com/craft-ts/craft-ts/commit/55b2dd91e))
- **attestation:** emit the reopen output from the click handler ([34f5d4b8a](https://github.com/craft-ts/craft-ts/commit/34f5d4b8a))
- **benchmark:** follow the current fixture in the runtime comparison ([87a7c6942](https://github.com/craft-ts/craft-ts/commit/87a7c6942))
- ⚠️ **component:** n'accepter que les nœuds faits par une fabrique, refuser base, http-equiv et les URLs animées ([903a13095](https://github.com/craft-ts/craft-ts/commit/903a13095))
- **component:** signaler en développement un booléen qu'un axe de style n'atteindra pas ([4d8bc993e](https://github.com/craft-ts/craft-ts/commit/4d8bc993e))
- **component:** un montage qui lève reprend ce qu'il a inséré ([1552ad9a1](https://github.com/craft-ts/craft-ts/commit/1552ad9a1))
- **component:** vérifier l'unicité des noms de composants par requête sur le serveur ([25dc30677](https://github.com/craft-ts/craft-ts/commit/25dc30677))
- **component:** laisser à la personne le texte qu'elle tape dans un champ nombre ([93b4093e1](https://github.com/craft-ts/craft-ts/commit/93b4093e1))
- **component:** conserver la saisie faite avant l'hydratation et la donner à l'application ([3a85aea51](https://github.com/craft-ts/craft-ts/commit/3a85aea51))
- **component:** écrire dans le HTML serveur les valeurs de textarea et select et les noms CSS des styles ([9f6bc81d7](https://github.com/craft-ts/craft-ts/commit/9f6bc81d7))
- **component:** retirer à l'hydratation le tbody que l'analyseur ajoute autour des lignes ([021a9db48](https://github.com/craft-ts/craft-ts/commit/021a9db48))
- **component:** ne pas écraser une saisie reprise pendant que l'hydratation attend ([293cf76fb](https://github.com/craft-ts/craft-ts/commit/293cf76fb))
- **component:** skipLink compile sous moduleResolution nodenext ([befc1c542](https://github.com/craft-ts/craft-ts/commit/befc1c542))
- **component:** stop listening for early input when hydration fails or is destroyed ([819cd303f](https://github.com/craft-ts/craft-ts/commit/819cd303f))
- **component:** render the title of heading() given as a reader ([ce50f75e1](https://github.com/craft-ts/craft-ts/commit/ce50f75e1))
- **component:** write indeterminate as a property of the live control ([00b0db608](https://github.com/craft-ts/craft-ts/commit/00b0db608))
- ⚠️ **component:** keep an input given as undefined absent ([e66a3573f](https://github.com/craft-ts/craft-ts/commit/e66a3573f))
- **component:** give a reused instance the inputs it was mounted without ([681c27f94](https://github.com/craft-ts/craft-ts/commit/681c27f94))
- **component:** keep projected content across row and matchNode renders ([3d40eb9c2](https://github.com/craft-ts/craft-ts/commit/3d40eb9c2))
- ⚠️ **component:** refuse directives on a component call ([147795745](https://github.com/craft-ts/craft-ts/commit/147795745))
- **component:** compile the generic component prototype with TypeScript 6 ([4ca715790](https://github.com/craft-ts/craft-ts/commit/4ca715790))
- **component:** say how to name an ifNode condition that has no name ([1073581f0](https://github.com/craft-ts/craft-ts/commit/1073581f0))
- ⚠️ **component:** check an optional output at the call site ([c7ec497c2](https://github.com/craft-ts/craft-ts/commit/c7ec497c2))
- **component:** accept late input reads and checked local image URLs ([edffacce5](https://github.com/craft-ts/craft-ts/commit/edffacce5))
- **core:** jouer réellement les transitions de vue du routeur ([03b717c39](https://github.com/craft-ts/craft-ts/commit/03b717c39))
- **core:** lire reportError sur globalThis ([bde95d1e3](https://github.com/craft-ts/craft-ts/commit/bde95d1e3))
- **core:** garder la page vivante avec un % mal formé dans l'adresse ([711119081](https://github.com/craft-ts/craft-ts/commit/711119081))
- **core:** un nettoyage d'effet qui jette ne fait plus manquer la mise à jour aux effets voisins ([9e178feab](https://github.com/craft-ts/craft-ts/commit/9e178feab))
- **core:** libérer un calcul lu hors de tout effet puis abandonné ([b498ff524](https://github.com/craft-ts/craft-ts/commit/b498ff524))
- **core:** un state dérivé d'un calcul en erreur ne garde plus l'ancienne valeur en silence ([09c09d0ca](https://github.com/craft-ts/craft-ts/commit/09c09d0ca))
- **core:** un optimisticPatch avant la première réponse ne bloque plus l'écriture ([ef08b1283](https://github.com/craft-ts/craft-ts/commit/ef08b1283))
- **core:** une mutation optimiste annulée rend l'ancienne valeur ([a72853279](https://github.com/craft-ts/craft-ts/commit/a72853279))
- ⚠️ **core:** ne plus prendre un navigateur de production pour du développement ([a4301b320](https://github.com/craft-ts/craft-ts/commit/a4301b320))
- **core:** un Retour ou une Avance refusés par router.block laissent l'historique intact ([936228520](https://github.com/craft-ts/craft-ts/commit/936228520))
- **core:** des redirections ou des gardes en boucle s'arrêtent avec une erreur claire ([5937aced6](https://github.com/craft-ts/craft-ts/commit/5937aced6))
- ⚠️ **core:** les paramètres de chemin sont encodés à l'écriture et décodés une seule fois à la lecture ([6b54fd9f3](https://github.com/craft-ts/craft-ts/commit/6b54fd9f3))
- ⚠️ **core:** refuse invalid schema values in production too ([09cc07f80](https://github.com/craft-ts/craft-ts/commit/09cc07f80))
- ⚠️ **core:** make a state created from a reader follow it ([204e23319](https://github.com/craft-ts/craft-ts/commit/204e23319))
- **core:** keep readers intact through the facades ([7cba51e73](https://github.com/craft-ts/craft-ts/commit/7cba51e73))
- ⚠️ **core:** refuse a binary body in a JSON payload ([b3e9ab09e](https://github.com/craft-ts/craft-ts/commit/b3e9ab09e))
- **core:** let drag and swipe start from the children of their host ([6d97d1542](https://github.com/craft-ts/craft-ts/commit/6d97d1542))
- **core:** keep focus in a row that a list reorders ([9a75cde1c](https://github.com/craft-ts/craft-ts/commit/9a75cde1c))
- **core:** select a form branch whose name the field handle also uses ([1b777305f](https://github.com/craft-ts/craft-ts/commit/1b777305f))
- ⚠️ **core:** keep the state attributes a template declares on a bound control ([85ce32bc5](https://github.com/craft-ts/craft-ts/commit/85ce32bc5))
- ⚠️ **core:** keep the previous value when a reload fails on the same params ([8047aa4b5](https://github.com/craft-ts/craft-ts/commit/8047aa4b5))
- ⚠️ **core:** cancel the craftSleep of a superseded asyncProcess run ([142f02551](https://github.com/craft-ts/craft-ts/commit/142f02551))
- ⚠️ **core:** give undefined instead of {} for an absent resource exception ([14f356301](https://github.com/craft-ts/craft-ts/commit/14f356301))
- ⚠️ **core:** restore persisted actions without cancelling or replaying them ([111b74c29](https://github.com/craft-ts/craft-ts/commit/111b74c29))
- **core:** accept a state insertion typed ahead for an optional value ([9b327ca13](https://github.com/craft-ts/craft-ts/commit/9b327ca13))
- **core:** expose the member that has the name of its service ([b3d7f068f](https://github.com/craft-ts/craft-ts/commit/b3d7f068f))
- ⚠️ **core:** type a service's own reload and refresh as what they are ([a96c0a819](https://github.com/craft-ts/craft-ts/commit/a96c0a819))
- ⚠️ **core:** refuse craftAwait and craftSleep in a craftMethod body ([989d9fca0](https://github.com/craft-ts/craft-ts/commit/989d9fca0))
- **core:** say why a global service cannot yield a toProvide service ([3d990f8cc](https://github.com/craft-ts/craft-ts/commit/3d990f8cc))
- **core:** keep the exception codes of a primitive for its generic insertions ([5a4b2f80f](https://github.com/craft-ts/craft-ts/commit/5a4b2f80f))
- **core:** type onCleanup in craftEffect without an annotation ([c15603a08](https://github.com/craft-ts/craft-ts/commit/c15603a08))
- **core:** keep the browser from dragging a link during a gesture ([943a101f9](https://github.com/craft-ts/craft-ts/commit/943a101f9))
- **core,component:** explain insertion limits and type the value control provider ([b7f8bde7a](https://github.com/craft-ts/craft-ts/commit/b7f8bde7a))
- **dashboard:** move hard-coded copy to the catalogue ([ad1ffc4cc](https://github.com/craft-ts/craft-ts/commit/ad1ffc4cc))
- **debug-session-dashboard:** keep the Report button off the diagnostic button ([12e48ac63](https://github.com/craft-ts/craft-ts/commit/12e48ac63))
- **debug-session-dashboard:** attendre que la page rejouée soit prête avant de lancer la lecture ([7d54b6417](https://github.com/craft-ts/craft-ts/commit/7d54b6417))
- **demo:** read the gallery toast without a template binding ([934d0c7d5](https://github.com/craft-ts/craft-ts/commit/934d0c7d5))
- **demo-ecommerce:** distinguer une panne de recherche d'un résultat vide, avec nouvel essai ([45bab6672](https://github.com/craft-ts/craft-ts/commit/45bab6672))
- **dev-tools:** forward npm run dev options to Vite in generated apps ([a8bbd066e](https://github.com/craft-ts/craft-ts/commit/a8bbd066e))
- **dev-tools:** keep the layout of route files in route add ([9d0114576](https://github.com/craft-ts/craft-ts/commit/9d0114576))
- **dev-tools:** show a not-found page for an unknown address ([a6e196bb1](https://github.com/craft-ts/craft-ts/commit/a6e196bb1))
- **dev-tools:** describe the route generators for CraftTS, not Angular ([e3117b2ad](https://github.com/craft-ts/craft-ts/commit/e3117b2ad))
- **dev-tools:** give every generated app a browser test and the right Nx root ([16c09034e](https://github.com/craft-ts/craft-ts/commit/16c09034e))
- **dev-tools:** follow service members read through the instance in the graph ([21dde197b](https://github.com/craft-ts/craft-ts/commit/21dde197b))
- ⚠️ **dev-tools:** count every call of a primitive method in primitive-methods-used-once ([38f0da85b](https://github.com/craft-ts/craft-ts/commit/38f0da85b))
- **dev-tools:** allow as const in the type assertion rules ([9c6d597a7](https://github.com/craft-ts/craft-ts/commit/9c6d597a7))
- **dev-tools:** stop refusing native state roles and composite widgets in a11y rules ([551b28c08](https://github.com/craft-ts/craft-ts/commit/551b28c08))
- **dev-tools:** only judge hyperscript helpers imported from @craft-ts/component ([1cec25974](https://github.com/craft-ts/craft-ts/commit/1cec25974))
- **dev-tools:** require yield\* for a resource reload() or refresh() ([01b712b2a](https://github.com/craft-ts/craft-ts/commit/01b712b2a))
- **dev-tools:** judge a local generator by its body in computed read safety ([cb80699b4](https://github.com/craft-ts/craft-ts/commit/cb80699b4))
- **dev-tools:** judge imported helpers by their type in require-i18n-text ([588bbec5e](https://github.com/craft-ts/craft-ts/commit/588bbec5e))
- **dev-tools:** do not advise queryParams for a saving asyncProcess ([8a527e0de](https://github.com/craft-ts/craft-ts/commit/8a527e0de))
- **dev-tools:** leave the reload() of a browser boundary alone ([971534a58](https://github.com/craft-ts/craft-ts/commit/971534a58))
- **dev-tools:** do not read an argument-less imported call as copy ([237bea85b](https://github.com/craft-ts/craft-ts/commit/237bea85b))
- **dev-tools:** read svgText as a text element in the graph ([2df9f3c2e](https://github.com/craft-ts/craft-ts/commit/2df9f3c2e))
- **dev-tools:** find early reads in generic components ([b8aade689](https://github.com/craft-ts/craft-ts/commit/b8aade689))
- **dev-tools:** accept safeLocalImageUrl in a template binding ([c71280fc2](https://github.com/craft-ts/craft-ts/commit/c71280fc2))
- **docs:** donner une marge au texte sous les cartes de l'accueil ([e8e65ec46](https://github.com/craft-ts/craft-ts/commit/e8e65ec46))
- **log-server:** refuser un nom de domaine étranger dans Host ([3e758f1a0](https://github.com/craft-ts/craft-ts/commit/3e758f1a0))
- **release:** pin every CraftTS package of the exported demo ([28bd6a692](https://github.com/craft-ts/craft-ts/commit/28bd6a692))
- **router:** afficher le composant d'erreur quand une page lève au rendu ([93170f8ae](https://github.com/craft-ts/craft-ts/commit/93170f8ae))
- **router:** run a guard once when it redirects or a child address opens ([dfdb68231](https://github.com/craft-ts/craft-ts/commit/dfdb68231))
- **router:** read the reader given to craftUntilDefined and to block's when ([02ab72901](https://github.com/craft-ts/craft-ts/commit/02ab72901))
- ⚠️ **router:** keep following a live guard past a shared resource it waited for ([3bf05de6b](https://github.com/craft-ts/craft-ts/commit/3bf05de6b))
- ⚠️ **router:** replace the history entry of a refused address ([ee9baef6b](https://github.com/craft-ts/craft-ts/commit/ee9baef6b))
- ⚠️ **router:** ask every navigation blocker before leaving ([bfc7b88fe](https://github.com/craft-ts/craft-ts/commit/bfc7b88fe))
- **style:** remplacer les déclarations d'un module réévalué en développement ([2abfae85c](https://github.com/craft-ts/craft-ts/commit/2abfae85c))
- **style:** read every keyword of a grammar made of several bracket groups ([d7be61658](https://github.com/craft-ts/craft-ts/commit/d7be61658))
- **style-testing:** refuser les requêtes d'un autre site sur le serveur de revue ([a5f688b12](https://github.com/craft-ts/craft-ts/commit/a5f688b12))

### ⚠️ Breaking Changes

- **core,component:** exiger Trusted Types dans la CSP par défaut ([857745676](https://github.com/craft-ts/craft-ts/commit/857745676))
- **component:** check an optional output at the call site ([c7ec497c2](https://github.com/craft-ts/craft-ts/commit/c7ec497c2))
  a handler of the wrong type given to an optional output no
  longer compiles.
- **core:** refuse craftAwait and craftSleep in a craftMethod body ([989d9fca0](https://github.com/craft-ts/craft-ts/commit/989d9fca0))
  a craftMethod that waits no longer compiles. Move the waiting
  steps into a craftGen.
- **core:** add insertPersisted for state, mutation and asyncProcess ([83210aec0](https://github.com/craft-ts/craft-ts/commit/83210aec0))
  state, mutation and asyncProcess now persist with
  insertPersisted(identity, options). insertQueryCache is for query only, and
  each refuses the primitives of the other. Stored data keeps the same keys and
  format. The memory-only form of insertQueryCache is gone for these three
  primitives. Run craft-migrate-persisted to rewrite calls and imports.
- **core:** support binary POST/PATCH and binary responses, refuse nested files in JSON payloads ([9e3ac5e11](https://github.com/craft-ts/craft-ts/commit/9e3ac5e11))
  a File, Blob, FormData, ArrayBuffer, URLSearchParams or
  stream nested in an object or a list, or passed to request(), no longer
  type-checks as a JSON payload.
- **core:** type a service's own reload and refresh as what they are ([a96c0a819](https://github.com/craft-ts/craft-ts/commit/a96c0a819))
  a plain or craftMethod member named reload or refresh of a
  service is no longer typed as the lazy action of a resource. A yield\* in front
  of it failed at run time and no longer compiles.
- **core:** restore persisted actions without cancelling or replaying them ([111b74c29](https://github.com/craft-ts/craft-ts/commit/111b74c29))
  insertQueryCache refuses staleTime on state, mutation and
  asyncProcess with a method or source. A persisted state has no default
  keepStoredFor. Interrupted or failed persisted actions are not restarted.
- **core:** give undefined instead of {} for an absent resource exception ([14f356301](https://github.com/craft-ts/craft-ts/commit/14f356301))
  exceptions().params and exceptions().loader are undefined
  when nothing failed, except loader with an identifier, which stays a record.
- **core:** cancel the craftSleep of a superseded asyncProcess run ([142f02551](https://github.com/craft-ts/craft-ts/commit/142f02551))
  a superseded asyncProcess run stops at craftSleep, as a
  query run does. craftAwait still completes and mutation is unchanged.
- **dev-tools:** require component outputs to run through emitOutput ([6acb37cf0](https://github.com/craft-ts/craft-ts/commit/6acb37cf0))
  the recommended preset now reports direct output calls.
- **core:** keep the previous value when a reload fails on the same params ([8047aa4b5](https://github.com/craft-ts/craft-ts/commit/8047aa4b5))
  a resource with preservePreviousValue (the query default)
  now keeps its value when a reload fails on unchanged params, instead of
  becoming undefined.
- **component:** refuse directives on a component call ([147795745](https://github.com/craft-ts/craft-ts/commit/147795745))
  `directives` on a component call no longer compiles.
- **core:** keep the state attributes a template declares on a bound control ([85ce32bc5](https://github.com/craft-ts/craft-ts/commit/85ce32bc5))
  disabled, readonly, required, min, max, pattern, minlength
  and maxlength written in the template of a bound control now apply.
- **router:** ask every navigation blocker before leaving ([bfc7b88fe](https://github.com/craft-ts/craft-ts/commit/bfc7b88fe))
  with several blockers, each one must call proceed(), which
  resolves to false while another still holds the navigation.
- **router:** replace the history entry of a refused address ([ee9baef6b](https://github.com/craft-ts/craft-ts/commit/ee9baef6b))
  Back no longer goes through the address a guard refused, and
  the outlet calls navigateByUrl with replaceUrl.
- **component:** keep an input given as undefined absent ([e66a3573f](https://github.com/craft-ts/craft-ts/commit/e66a3573f))
  a literal undefined input is now received as undefined, not as a reader. A component that calls it without a test throws.
- **router:** keep following a live guard past a shared resource it waited for ([3bf05de6b](https://github.com/craft-ts/craft-ts/commit/3bf05de6b))
  a canActivate that waits for a shared query (craftUntilSettled
  or craftUntilDefined) now runs on past it while the page is open: it can close
  the page, and its side effects run again on each change. Set
  reactiveGuards: false to check on entry only.
  A resource set by hand or restored from a cache (`local`) also counts as
  settled, instead of holding the guard forever.
- **core:** refuse a binary body in a JSON payload ([b3e9ab09e](https://github.com/craft-ts/craft-ts/commit/b3e9ab09e))
  post, put and patch no longer type-check with a FormData, Blob, ArrayBuffer, URLSearchParams or stream payload. It was sent empty.
- **core:** make a state created from a reader follow it ([204e23319](https://github.com/craft-ts/craft-ts/commit/204e23319))
  state(name, reader) no longer keeps the first value. Use a generator factory to copy the source once.
- **dev-tools:** count every call of a primitive method in primitive-methods-used-once ([38f0da85b](https://github.com/craft-ts/craft-ts/commit/38f0da85b))
  `assertPrimitiveMethodsUsedOnce` can report repeated calls it
  did not see before.
- **core:** refuse invalid schema values in production too ([09cc07f80](https://github.com/craft-ts/craft-ts/commit/09cc07f80))
  a server running with NODE_ENV=production used to accept the
  values a schema refuses; it now refuses them. Provide
  provideCraftSchemaValidationPolicy(() => ({ action: 'accept' })) to accept them.
  This replaces what the previous commit on production mode says about schemas.
- **core:** les paramètres de chemin sont encodés à l'écriture et décodés une seule fois à la lecture ([6b54fd9f3](https://github.com/craft-ts/craft-ts/commit/6b54fd9f3))
  une application qui encode ou décode elle-même un
  paramètre de chemin doit retirer cet appel (note de migration 0.21).
- **core:** ne plus prendre un navigateur de production pour du développement ([a4301b320](https://github.com/craft-ts/craft-ts/commit/a4301b320))
  dans un paquet construit, les valeurs refusées par un schéma
  sont acceptées par la politique par défaut, et les contrôles de développement
  sont désactivés. Voir apps/docs/guide/migration/production-mode.md.
- **ai:** masquer par défaut les textes de la page avant Send et la copie ([52900b17d](https://github.com/craft-ts/craft-ts/commit/52900b17d))
  les rapports ne contiennent plus les textes et valeurs de la page.
- **component:** n'accepter que les nœuds faits par une fabrique, refuser base, http-equiv et les URLs animées ([903a13095](https://github.com/craft-ts/craft-ts/commit/903a13095))
  un nœud écrit à la main, { kind: 'element', ... }, est refusé à la compilation et affiché comme du texte. Utiliser h() ou les fabriques.

### ❤️ Thank You

- Romain

## 0.20.0 (2026-12-26)

### 🚀 Features

- **component:** insérer le jeton des formulaires au rendu serveur et réafficher une saisie refusée ([49f225ef9](https://github.com/craft-ts/craft-ts/commit/49f225ef9))
- **core:** interrompre l'appel de fonction serveur d'une query dont le chargement est abandonné ([0c7920e7c](https://github.com/craft-ts/craft-ts/commit/0c7920e7c))
- **core:** marquer `data-status="pending"` sur les liens dont la page est attendue ([559d76547](https://github.com/craft-ts/craft-ts/commit/559d76547))
- **core:** interrompre le GET ou HEAD CraftHttpClient d'une query au chargement abandonné ([f4c603143](https://github.com/craft-ts/craft-ts/commit/f4c603143))
- **core:** protéger le chemin des fonctions serveur avant d'accepter des fichiers ([3461b9b36](https://github.com/craft-ts/craft-ts/commit/3461b9b36))
- ⚠️ **core:** refuser au démarrage de servir en HTTP une fonction serveur non exposée au client ([d66b525c4](https://github.com/craft-ts/craft-ts/commit/d66b525c4))
- **core:** recevoir des fichiers dans une fonction serveur ([19a2d32c0](https://github.com/craft-ts/craft-ts/commit/19a2d32c0))
- **core:** recharger la query des autres onglets avec crossTab sur insertReactOnMutation ([49b99f943](https://github.com/craft-ts/craft-ts/commit/49b99f943))
- **core:** accepter des formulaires sans JavaScript, avec jeton signé, retour local et aucun cache ([eae56f3c6](https://github.com/craft-ts/craft-ts/commit/eae56f3c6))
- **demo-ssr:** déclarer le head par route et le vérifier dans Chromium ([afde0f1bb](https://github.com/craft-ts/craft-ts/commit/afde0f1bb))
- **demo-ssr:** envoyer un fichier à une fonction serveur ([4981e928c](https://github.com/craft-ts/craft-ts/commit/4981e928c))
- **demo-ssr:** ajouter un formulaire avec photo qui fonctionne sans JavaScript ([3a2d2f48c](https://github.com/craft-ts/craft-ts/commit/3a2d2f48c))
- **dev-tools:** signaler les délais qui survivent au pas avec no-delayed-transition ([fb4289d62](https://github.com/craft-ts/craft-ts/commit/fb4289d62))
- **i18n:** ajouter alternatesFor, un chemin par langue déclarée ([beb33f957](https://github.com/craft-ts/craft-ts/commit/beb33f957))
- **router:** donner à chaque route son head (titre, description, canonical, alternates, JSON-LD) ([99d65b52c](https://github.com/craft-ts/craft-ts/commit/99d65b52c))
- **router:** Open Graph dans le head d'une route ([6b5cef1b8](https://github.com/craft-ts/craft-ts/commit/6b5cef1b8))
- **stream:** délai lié à un pas de machine avec stepHeldFor ([eab5331b3](https://github.com/craft-ts/craft-ts/commit/eab5331b3))

### 🩹 Fixes

- **component:** rétablir l'adresse de la page avant d'hydrater une saisie refusée ([6b9b96937](https://github.com/craft-ts/craft-ts/commit/6b9b96937))
- **component:** ne lire le résultat de formulaire que dans son script ([e9c738406](https://github.com/craft-ts/craft-ts/commit/e9c738406))
- **core:** ne plus journaliser comme un délai dépassé le client qui abandonne sa requête ([67322a50e](https://github.com/craft-ts/craft-ts/commit/67322a50e))
- **core:** terminer l'attente d'un lien quand sa navigation est remplacée ([013861347](https://github.com/craft-ts/craft-ts/commit/013861347))
- **core:** n'interrompre automatiquement que les GET et HEAD d'une query abandonnée ([31ab34053](https://github.com/craft-ts/craft-ts/commit/31ab34053))
- **core:** borner le nombre de parties d'un envoi avant de l'analyser ([9b4388061](https://github.com/craft-ts/craft-ts/commit/9b4388061))
- **core:** accepter une liste de fichiers vide envoyée avec un autre fichier ([973375ee3](https://github.com/craft-ts/craft-ts/commit/973375ee3))
- **core:** donner les fichiers au handler d'une fonction portable ([bf161c4ff](https://github.com/craft-ts/craft-ts/commit/bf161c4ff))
- **core:** garder les types des fichiers d'un contrat donné à serverFunction ([330a443ae](https://github.com/craft-ts/craft-ts/commit/330a443ae))
- **core:** borner les en-têtes de chaque partie d'un envoi avant de l'analyser ([116793b3a](https://github.com/craft-ts/craft-ts/commit/116793b3a))
- **core:** durcir les formulaires sans JavaScript après relecture de sécurité ([f5256116a](https://github.com/craft-ts/craft-ts/commit/f5256116a))
- **demo-ecommerce:** écrire la commande, la déconnexion et l'administration dans des mutations ([61adc990f](https://github.com/craft-ts/craft-ts/commit/61adc990f))
- **demo-ssr:** signaler au serveur de production le client qui abandonne sa requête ([ee975b8d8](https://github.com/craft-ts/craft-ts/commit/ee975b8d8))
- **demo-ssr:** contexte de formulaire avec barre finale et page rendue après un refus ([d9d6758e4](https://github.com/craft-ts/craft-ts/commit/d9d6758e4))
- **demo-ssr, demo-ecommerce:** transmettre tous les en-têtes Set-Cookie ([e8e28d6e2](https://github.com/craft-ts/craft-ts/commit/e8e28d6e2))
- **dev-tools:** interrompre le serveur généré quand le client abandonne un POST déjà reçu ([0e361038c](https://github.com/craft-ts/craft-ts/commit/0e361038c))
- **dev-tools:** lire le corps à la demande dans l'adaptateur Node généré ([4626034b1](https://github.com/craft-ts/craft-ts/commit/4626034b1))
- **dev-tools:** nommer le pas à quitter et rendre les minuteurs sans transition à leur règle ([577a0c111](https://github.com/craft-ts/craft-ts/commit/577a0c111))
- **dev-tools:** retirer le chemin du dossier de l'empreinte d'architecture ([a196304d2](https://github.com/craft-ts/craft-ts/commit/a196304d2))
- **router:** garder le head du serveur jusqu'à la fin de l'hydratation ([bfc3e5403](https://github.com/craft-ts/craft-ts/commit/bfc3e5403))
- **router:** n'évaluer le head qu'une fois par rendu serveur ([7ec970b0a](https://github.com/craft-ts/craft-ts/commit/7ec970b0a))
- **router:** ne figer que le head des outlets placés dans la page quittée ([6ad0b963e](https://github.com/craft-ts/craft-ts/commit/6ad0b963e))

### 🔥 Performance

- **core:** le moteur de head arrive par craftRouteHead, et title redevient une chaîne ([0441ea298](https://github.com/craft-ts/craft-ts/commit/0441ea298))
- **core:** raccourcir la validation de head à la déclaration des routes ([68fa01ed2](https://github.com/craft-ts/craft-ts/commit/68fa01ed2))
- **core:** garder le canal entre onglets hors des bundles qui n'utilisent pas crossTab ([916ffeab8](https://github.com/craft-ts/craft-ts/commit/916ffeab8))

### ⚠️ Breaking Changes

- **core:** refuser au démarrage de servir en HTTP une fonction serveur non exposée au client ([d66b525c4](https://github.com/craft-ts/craft-ts/commit/d66b525c4))
  createServer refuse dans functions toute fonction sans
  exposure: 'client'. Pour une fonction appelée par le navigateur, ajouter
  { exposure: 'client' } à ses options, par exemple
  serverFunction(id, input, { exposure: 'client' }). Déplacer les autres dans
  createServer({ functions, internalFunctions: [...] }).

### ❤️ Thank You

- Romain

## 0.19.1 (2026-12-25)

### 🩹 Fixes

- **core:** ne plus afficher une page quittée sous une autre adresse ([ea035d84](https://github.com/craft-ts/craft-ts/commit/ea035d84))
- **release:** écrire le changelog au format vérifié par la CI ([c64a30a1](https://github.com/craft-ts/craft-ts/commit/c64a30a1))

### ❤️ Thank You

- Romain

## 0.19.0 (2026-12-25)

### ⚠️ Breaking Changes

- **core:** un `byValidator.required` ou `byValidator.email` devient `byValidator.cRequired` ou `byValidator.cEmail`, et une instance de classe gardée dans un modèle de formulaire est typée champ par champ : du code qui comptait sur l'ancien type opaque peut ne plus compiler
- **core:** `mockHttpRequestForRoute` demande aussi une réponse pour les requêtes des composants enfants de la route
- **dev-tools:** `require-route-heading-outline` suit les composants et fabriques nommés du même fichier : il peut signaler une fabrique sans `heading()` qu'il ne voyait pas

### Liste des commits

#### 🚀 Features

- **compiler:** compiler chaque balise en un plan, sans toucher au composant ([20883d4f](https://github.com/craft-ts/craft-ts/commit/20883d4f))
- **core:** let the debug replay clock be rebased and released ([75077bc1](https://github.com/craft-ts/craft-ts/commit/75077bc1))
- **core:** sélectionner les lignes par identifiant avec selectFormTree ([82c5d66f](https://github.com/craft-ts/craft-ts/commit/82c5d66f))
- **core:** compter les requêtes HTTP des enfants dans celles d'une route ([5ad0d21f](https://github.com/craft-ts/craft-ts/commit/5ad0d21f))
- ⚠️ **core:** typer les liens avec la valeur décodée des paramètres de chemin ([7aa7d6dc](https://github.com/craft-ts/craft-ts/commit/7aa7d6dc))
- ⚠️ **core:** exiger le handler SCHEMA_VALIDATION_ERROR des sources avec schéma ([143c1b8b](https://github.com/craft-ts/craft-ts/commit/143c1b8b))
- **style:** règle décidant qu'une feuille peut être livrée en valeurs ([93836340](https://github.com/craft-ts/craft-ts/commit/93836340))
- **style:** autoriser encodeURIComponent et refuser l'accès au registre ([b9bf33b4](https://github.com/craft-ts/craft-ts/commit/b9bf33b4))
- **style:** livrer en valeurs les feuilles traitables en construction de production ([f3169530](https://github.com/craft-ts/craft-ts/commit/f3169530))
- **style:** arrêter la construction si une copie du moteur ne lit pas les tables ([641eaaea](https://github.com/craft-ts/craft-ts/commit/641eaaea))
- **style:** juger la copie du moteur feuille par feuille et raccourcir le bilan ([d7bd0658](https://github.com/craft-ts/craft-ts/commit/d7bd0658))
- **style:** garder les feuilles dont les exports sont modifiés par un autre module ([a5ae42ce](https://github.com/craft-ts/craft-ts/commit/a5ae42ce))

#### 🩹 Fixes

- **ai:** do not plan route chain steps as replayed navigations ([fa8086b9](https://github.com/craft-ts/craft-ts/commit/fa8086b9))
- **ai:** bound a replayed navigation from its recorded end ([8307db0a](https://github.com/craft-ts/craft-ts/commit/8307db0a))
- **ai:** keep a replayed navigation in flight while the recorded actions go on ([e0971024](https://github.com/craft-ts/craft-ts/commit/e0971024))
- **ai:** run the delays armed at page load on the replay clock ([90936fd7](https://github.com/craft-ts/craft-ts/commit/90936fd7))
- **ai:** wait for the page to mount before the replay clock moves past it ([15bbb1e8](https://github.com/craft-ts/craft-ts/commit/15bbb1e8))
- **ai:** wait for the recorded route activations before completing a replay ([2df5e738](https://github.com/craft-ts/craft-ts/commit/2df5e738))
- **ai:** wait for the element a replayed call receives before making the call ([1198802b](https://github.com/craft-ts/craft-ts/commit/1198802b))
- **ai:** ne plus relancer la coque de l'application à chaque navigation enregistrée ([70935a37](https://github.com/craft-ts/craft-ts/commit/70935a37))
- **component:** keep composed text when compositionend precedes the last input ([8ad38760](https://github.com/craft-ts/craft-ts/commit/8ad38760))
- **component:** exiger le fournisseur d'un service lu dans une liaison en générateur ([b2461fbf](https://github.com/craft-ts/craft-ts/commit/b2461fbf))
- **component:** exiger le fournisseur d'un service lu par la source d'un bloc ([f17602c2](https://github.com/craft-ts/craft-ts/commit/f17602c2))
- **component:** garder le besoin d'un enfant à côté d'un voisin `string` ([2d0460bb](https://github.com/craft-ts/craft-ts/commit/2d0460bb))
- **component:** exiger le fournisseur d'un service lu par la source d'asyncStateNode ([c8d54e01](https://github.com/craft-ts/craft-ts/commit/c8d54e01))
- **component:** exiger le fournisseur d'un service lu par une source `fonction | valeur` de matchNode ([1177c530](https://github.com/craft-ts/craft-ts/commit/1177c530))
- **component:** ne plus signaler comme écart une source laissée hors du HTML serveur ([0521de6e](https://github.com/craft-ts/craft-ts/commit/0521de6e))
- **component:** garder les items profonds d'un accesseur de service ([7f2397f0](https://github.com/craft-ts/craft-ts/commit/7f2397f0))
- **core:** rethrow the loader error from craftUntilSettled, not its reader ([b1f69707](https://github.com/craft-ts/craft-ts/commit/b1f69707))
- ⚠️ **core:** retirer l'option `collection` de `craftService` ([c8888c5e](https://github.com/craft-ts/craft-ts/commit/c8888c5e))
- **core:** refuse a craftGen factory returning a function, and non-function route steps ([adbbb319](https://github.com/craft-ts/craft-ts/commit/adbbb319))
- **core:** export ServerFunctionDependency from @craft-ts/core/server ([d4c51221](https://github.com/craft-ts/craft-ts/commit/d4c51221))
- **core:** compiler query avec identifier sous TypeScript 6 ([27b66048](https://github.com/craft-ts/craft-ts/commit/27b66048))
- ⚠️ **core:** aligner des types annoncés sur ce qui s'exécute ([9a665988](https://github.com/craft-ts/craft-ts/commit/9a665988))
- ⚠️ **core:** lire les membres d'un formulaire public avec yield\* ([c877f4e3](https://github.com/craft-ts/craft-ts/commit/c877f4e3))
- **core:** paginer en cumulatif une query aux params en lecture seule ([41dcaa96](https://github.com/craft-ts/craft-ts/commit/41dcaa96))
- **core:** comparer les entrées entières du registre de routes écrit à la main ([74e161f8](https://github.com/craft-ts/craft-ts/commit/74e161f8))
- **core:** accepter le montage paresseux à côté de la page qu'il charge ([76dbc995](https://github.com/craft-ts/craft-ts/commit/76dbc995))
- **core:** typer les sélecteurs d'un modèle déclaré en interface ([bbb8554d](https://github.com/craft-ts/craft-ts/commit/bbb8554d))
- **core:** accepter insertEntityCache sous craftPipe sur une query sans identifier ([ad0c5ac7](https://github.com/craft-ts/craft-ts/commit/ad0c5ac7))
- **core:** accepter cancelOnLeave, prefetch et cumulativePages après un autre membre de craftPipe ([93e15b03](https://github.com/craft-ts/craft-ts/commit/93e15b03))
- ⚠️ **core:** refuser fallbackValue sans codec dans pathParams ([f9e71a8c](https://github.com/craft-ts/craft-ts/commit/f9e71a8c))
- **demo:** corriger les types de l'attestation visuelle e2e ([c606dcbb](https://github.com/craft-ts/craft-ts/commit/c606dcbb))
- **demo:** déclarer le codec de personId dans le registre et lier avec le nombre ([5027855d](https://github.com/craft-ts/craft-ts/commit/5027855d))
- **demo-ssr:** transférer la query de la page d'accueil ([e81d454a](https://github.com/craft-ts/craft-ts/commit/e81d454a))
- **demo-ssr:** ne différer que le message de la page /fallback ([7fdd0e5d](https://github.com/craft-ts/craft-ts/commit/7fdd0e5d))
- **deploy:** name craft.deploy.mts in the missing manifest diagnostic ([1523c49d](https://github.com/craft-ts/craft-ts/commit/1523c49d))
- **dev-tools:** ne plus doubler la virgule des imports ajoutés par require-exception-component-di-check ([197f2384](https://github.com/craft-ts/craft-ts/commit/197f2384))
- **dev-tools:** faire passer craft route verify sur une application neuve ([6d84e1e3](https://github.com/craft-ts/craft-ts/commit/6d84e1e3))
- **dev-tools:** rendre exécutable l'application générée dans un espace Nx ([80acebaf](https://github.com/craft-ts/craft-ts/commit/80acebaf))
- **dev-tools:** servir / et déclarer les exceptions exhaustives sans démos ([c08107a3](https://github.com/craft-ts/craft-ts/commit/c08107a3))
- **dev-tools:** écrire du craft-ts avec craft route add et restaurer les fichiers en cas d'échec ([278da4e8](https://github.com/craft-ts/craft-ts/commit/278da4e8))
- **dev-tools:** ne plus laisser un projet à moitié écrit avec craft create --force ([ad4bf372](https://github.com/craft-ts/craft-ts/commit/ad4bf372))
- **dev-tools:** faire passer à craft add form le lint et l'architecture du projet généré ([0cb030b9](https://github.com/craft-ts/craft-ts/commit/0cb030b9))
- **dev-tools:** ne plus casser le contrôle des imports relatifs à la publication ([3f36f8b9](https://github.com/craft-ts/craft-ts/commit/3f36f8b9))
- **dev-tools:** séparer les commandes de démarrage, servir une icône et corriger le README ([044ef268](https://github.com/craft-ts/craft-ts/commit/044ef268))
- **dev-tools:** ne plus prendre les références vendorisées pour des projets dans craft route ([d387bcf2](https://github.com/craft-ts/craft-ts/commit/d387bcf2))
- **dev-tools:** faire passer la passe Oxlint de craft route verify avec le vrai linter ([0042c539](https://github.com/craft-ts/craft-ts/commit/0042c539))
- **dev-tools:** écrire les chemins de route dans le registre des projets générés ([3e38385c](https://github.com/craft-ts/craft-ts/commit/3e38385c))
- **dev-tools:** suivre les composants et fabriques nommés dans require-route-heading-outline ([74c59444](https://github.com/craft-ts/craft-ts/commit/74c59444))
- **dev-tools:** écrire avec `route split` des fichiers qui passent le lint ([d1d4d80b](https://github.com/craft-ts/craft-ts/commit/d1d4d80b))
- **dev-tools:** reprendre l'en-tête `require-yield` du parent dans `route split` ([52dab340](https://github.com/craft-ts/craft-ts/commit/52dab340))
- **dev-tools:** accepter une flèche qui rend craftPipe dans no-insertion-return ([8fb795b1](https://github.com/craft-ts/craft-ts/commit/8fb795b1))
- **dev-tools:** retirer l'autofix faux de require-primitive-derived-property ([b88899ec](https://github.com/craft-ts/craft-ts/commit/b88899ec))
- **function-registry-mcp:** release the port on close and report failed takeovers ([ef1d17fc](https://github.com/craft-ts/craft-ts/commit/ef1d17fc))
- **mcp:** announce the version of the package instead of 0.7.0 ([5c6aba18](https://github.com/craft-ts/craft-ts/commit/5c6aba18))
- **release:** commit the lockfile after publication and tag that commit ([3e4f7110](https://github.com/craft-ts/craft-ts/commit/3e4f7110))
- **release:** merge the hand-written Unreleased notes into the new version ([1de734e0](https://github.com/craft-ts/craft-ts/commit/1de734e0))
- **release:** never inherit NODE_ENV from the shell ([7ab69c34](https://github.com/craft-ts/craft-ts/commit/7ab69c34))
- **router:** display the component named for a failed lazy load ([4cf0de6a](https://github.com/craft-ts/craft-ts/commit/4cf0de6a))

#### 🔥 Performance

- **component:** lire les entrées sans effet quand rien ne peut changer ([7ae060bc](https://github.com/craft-ts/craft-ts/commit/7ae060bc))
- **core:** créer le contenu des injecteurs de composant à la demande ([c09c63d5](https://github.com/craft-ts/craft-ts/commit/c09c63d5))
- **core:** rendre au noyau les effets de rendu sans dépendance ([d9afacb1](https://github.com/craft-ts/craft-ts/commit/d9afacb1))
- **core:** nommer les membres d'un service une seule fois par instance ([b400b587](https://github.com/craft-ts/craft-ts/commit/b400b587))

#### ⚠️ Breaking Changes

- **core:** exiger le handler SCHEMA_VALIDATION_ERROR des sources avec schéma ([143c1b8b](https://github.com/craft-ts/craft-ts/commit/143c1b8b))
  `asyncStateNode` exige `SCHEMA_VALIDATION_ERROR` dans
  `exception` pour une source qui déclare un schéma, et le code entre dans le
  canal d'exceptions de la source.
- **core:** refuser fallbackValue sans codec dans pathParams ([f9e71a8c](https://github.com/craft-ts/craft-ts/commit/f9e71a8c))
  `pathParams('count', { fallbackValue: 0 })` ne compile plus.
  Ajouter un codec, ou retirer fallbackValue et lire une chaîne.
- **core:** typer les liens avec la valeur décodée des paramètres de chemin ([7aa7d6dc](https://github.com/craft-ts/craft-ts/commit/7aa7d6dc))
  un lien vers un paramètre muni d'un codec refuse désormais la
  chaîne et attend la valeur décodée.
- **core:** lire les membres d'un formulaire public avec yield* ([c877f4e3](https://github.com/craft-ts/craft-ts/commit/c877f4e3))
  lire form.value() sans yield* rend désormais un lecteur.
  Remplacement : yield\* form.value(). Les types le demandaient déjà.
  selectX() et forms() ne changent pas.
- **core:** aligner des types annoncés sur ce qui s'exécute ([9a665988](https://github.com/craft-ts/craft-ts/commit/9a665988))
  byValidator.required ou byValidator.email ne compilent plus
  (ces clés valaient toujours undefined) ; utiliser le nom du validateur
  (cRequired, cEmail). Un patch vers une clé absente de l'état ne compile plus.
- **core:** retirer l'option `collection` de `craftService` ([c8888c5e](https://github.com/craft-ts/craft-ts/commit/c8888c5e))
  les types de `craftService` refusent maintenant l'option
  `collection`. La retirer : un service `global` se comporte comme avant, un
  service fourni ne pouvait déjà pas être lu.

### ❤️ Thank You

- Romain

## 0.18.0 (2026-12-24)

### 🚀 Features

- **core:** `loadChildren` accepte un générateur : il lit les services de l'application et attend une requête avec `craftUntilSettled`, pour construire des routes connues seulement à l'exécution. Une route enfant peut ne porter que `data`, affichée par le composant de son parent
- **dev-tools:** le graphe de dépendances montre les routes construites à l'exécution (`craftRoutes('page', pages.map(... craftRoute(...)))`) sous le nom `page:<dynamic>`
- **core:** `craftHttpClient({ name, baseUrl }, function* () { … })` déclare un client HTTP nommé, avec une adresse de base et des en-têtes communs. L’appelant montre ce client et les services lus par ses en-têtes dans ses dépendances. Les requêtes qui portent ces en-têtes refusent les redirections, et ces en-têtes n’apparaissent ni dans les traces, ni dans les sessions enregistrées, ni dans le snapshot SSR
- **core:** un `craftEffect` dont le générateur ne renvoie pas de fonction nomme l'effet dans son erreur
- **core:** `navigate` et `navigateByUrl` n'abonnent plus l'effet appelant à l'URL (il ne ramène plus l'utilisateur en arrière)
- **core:** `equalParams` s’applique à une requête sans `identifier` pilotée par `params` : des paramètres égaux ne relancent plus le loader. Une requête `method` et les modes texte le refusent toujours à la création
- **core:** dans le `loader` d’une requête, `params` n’est plus typé `undefined`
- **docs:** réponses aux accroches d'une migration depuis Angular (prérequis, `ifNode`/`forNode`, événements des éléments personnalisés, routes chargées au démarrage, noms uniques, directive de nœud, service typé `never`)
- **dev-tools:** les messages de `no-remote-work-in-craft-method` et `require-yieldable-reactive-read` donnent la solution (`craftExpose`, `rawReactiveFacade` dans la fonction renvoyée par `craftEffect`)
- **component:** fonction `i` pour l'élément `<i>` ; `prefer-named-html-helpers` signale désormais `h('i', ...)`
- **core, component:** `allowedResourceOrigins` accepte un motif de sous-domaines `https://*.domaine[:port]`, pour les ressources passives seulement ; toute autre entrée contenant `*` est refusée à la création de la politique. Un motif fait confiance à tous les sous-domaines, y compris ceux loués à des tiers, et Craft ne connaît pas la liste des suffixes publics : ne pas utiliser `https://*.co.uk` ou `https://*.github.io`
- **core:** `queryParams` accepte un comparateur `eq`, les tableaux en clés répétées et les codecs `queryParamCodec`. Les liens typés acceptent les valeurs décodées et omettent les valeurs par défaut. Une chaîne reste brute si la valeur par défaut du codec n’est pas une chaîne.
- **core:** `limitUrlUpdates` accepte `queryParamsDebounce(ms)` ou `queryParamsThrottle(ms)` sans retarder l’état local. `provideCraftRouter(routes, withQueryParamsDefaults({...}))` configure les options globales et le traitement final `processUrlSearchParams`.

- **tools:** passer à Nx 24.1.1 ; les targets `typecheck` inférées par `@nx/js/typescript` appellent `tsgo` (`compiler: "tsgo"` dans nx.json), fourni par le paquet local `craft-tsgo` (`tools/tsgo`) qui exécute TypeScript 7 (`@typescript/native`) plutôt que le nightly `@typescript/native-preview` ; les 19 surcharges `typecheck` par projet deviennent une seule commande dans `targetDefaults.typecheck` (le mode `noEmit` inféré par Nx 24 ne gère pas les références de projet, `--build --emitDeclarationOnly` reste nécessaire) ; `npm run typescript:check` vérifie aussi que `tsgo` est en 7.x
- **tools:** le dépôt et sa CI passent à Oxlint, ESLint est retiré. Les targets `lint` viennent du plugin `@nx/oxlint`. `npx oxlint <chemin>` analyse un fichier avec la configuration de son projet, et `npm run dependencies:check` contrôle les dépendances des `package.json`
- **dev-tools:** les projets créés par `craft create` utilisent Oxlint (`oxlint.config.mts`, `npm run lint` lance `oxlint`)
- **dev-tools:** un preset Craft s'utilise directement dans `extends` : `extends: [craftRules.configs.recommended]`
- **dev-tools:** le graphe de dépendances suit une primitive de service renommée dans une variable (`const draft = desk.productDraft`, `const { productDraft: draft } = desk`) et compte comme un appel une méthode sans argument appelée sur l'instance du service (`desk.productDraft.close()`). Des méthodes partagées par plusieurs endroits, invisibles jusqu'ici, peuvent donc apparaître dans les règles d'architecture
- **tools:** migrations Nx 24 : `affected.legacy` reste à `true` (sélection par projet comme avant), `nxReadySignal()` ajouté aux configs Vite des apps servies

### ⚠️ Breaking Changes

- **core:** une `query` sans `identifier` pilotée par `params` compare leur contenu, et non plus leur référence : un objet reconstruit à l'identique ne relance plus le loader, et un loader qui écrit un état lu par ses `params` ne tourne plus en boucle. Des `params` qui lisent un compteur sans le renvoyer ne rechargent donc plus : appeler `reload()`, renvoyer le compteur, ou garder l'ancienne comparaison avec `equalParams: Object.is`. Un objet modifié sur place n'est pas vu comme un changement, et des `params` égaux ne relancent pas un chargement en échec. Une requête `method` ou branchée sur une source, `mutation` et `asyncProcess` ne changent pas
- **component:** quand le corps d'un composant se relance, les effets, les requêtes et les `onDestroy` du passage précédent sont libérés aussitôt. Ils restaient actifs jusqu'au démontage et s'accumulaient. Pour retrouver une durée de vie égale à celle du composant, comme avant, créer l’état, la requête ou l’effet dans un service fourni au composant par `withProviders`, et le résoudre depuis le corps
- **component:** un `onDestroy` enregistré dans le corps d'un composant s’exécute donc à chaque nouveau passage de ce corps, et plus seulement au démontage. S’il écrit un état que ce corps lit, l’écriture ne le relance pas : l’écran ne la montre qu’au passage suivant. Si le corps d’un composant parent lit cet état et repasse des entrées à l’enfant, l’écriture relance le parent, puis l’enfant, qui écrit de nouveau : la boucle est coupée après 100 tours avec l’erreur `Reactive cycle`. Réserver `onDestroy` dans un corps à la libération de ressources ; écrire l’état depuis un gestionnaire, une méthode ou une mutation
- **core:** les services fournis par une route (`craftRoute(...).withProviders`) sont libérés quand sa page quitte l'écran : leurs `onDestroy` s'exécutent, leurs effets s'arrêtent et leurs requêtes en cours sont annulées, y compris une `mutation` qui n'a pas encore répondu. Ils restaient actifs jusqu'à la fermeture de l'application et s'accumulaient à chaque visite. Revenir sur la page créait déjà de nouveaux services : aucun état n'est perdu de ce fait. Une page jamais affichée, refusée ou remplacée pendant ses gardes, libère aussi les siens ; une garde encore en cours qui lit ensuite l'un de ces services échoue à cet endroit, et la suite de son code ne s'exécute pas. Pour un travail qui doit continuer après le départ, ou une référence gardée ailleurs, fournir le service dans l'application ou dans une route parente qui reste affichée
- **core:** `craftUse(...)` lève `CRAFT_DI_NO_INJECTION_CONTEXT` quand il doit construire un service `global` hors d'un contexte d'injection, par exemple après un `await` dans le navigateur. Il créait jusqu'ici une seconde instance, invisible de l'application. Résoudre le service avec `yield*` dans le générateur propriétaire, ou appeler `runInCraftContext(injector, ...)`.
- **core:** un effet ou un corps de composant qui écrit un état et se relance plus de 100 fois pour une même mise à jour est arrêté, et une `CraftReactiveCycleError` (code `CRAFT_REACTIVE_CYCLE`) le nomme, en production aussi. Écrire depuis un gestionnaire d'événement, une méthode ou une mutation, ou dériver la valeur avec `craftComputed`.
- **component:** une fonction de démarrage (`provideAppStart`, `onAppStart`) qui renvoie une promesse ou un flux retarde maintenant le premier rendu de `bootstrapCraft`, `bootstrapCraftOnHost`, `hydrateCraft` et `startCraft`, et une promesse sans fin l'empêche. Pour un travail de fond, ne pas renvoyer la promesse. Pour la même raison, l'enregistrement d'une session et le pont de replay de `@craft-ts/ai` ne retiennent plus le démarrage, et la reprise guidée ne le retient qu'avec un lien de reprise, 10 s au plus
- **core:** `queryParams` remplace désormais l’entrée d’historique par défaut. Utiliser `history: 'push'` ou `replaceUrl: false` pour conserver une entrée par écriture. Les clés répétées dans `CraftQueryParams` sont des `string[]`. Les codecs personnalisés doivent gérer `string | string[]` si une clé peut être répétée.

- **dev-tools:** `@nx/devkit` passe en `^24.1.1` : les projets qui utilisent les générateurs ou exécuteurs de `@craft-ts/dev-tools` doivent être sur Nx 24 (pas de support de Nx 23)

- **dev-tools:** le graphe de dépendances lit le code avec TypeScript 7.1 et non plus avec ts-morph. Un collecteur personnalisé (`collectors`) doit importer `Node` et `SyntaxKind` depuis `@craft-ts/dev-tools/graph-ast` ; importés de `ts-morph`, ils ne correspondent à rien et le collecteur ne trouve plus rien. Les méthodes gardent leur nom, mais le projet est en lecture seule. Dans le graphe, les propriétés d'un type (`outputProperties`, `points`) et le texte des types suivent maintenant l'ordre de TypeScript 7

- **dev-tools:** les règles Craft ne fonctionnent plus qu'avec Oxlint, ESLint n'est plus pris en charge. À changer dans un projet existant :
  - l'import `@craft-ts/dev-tools/eslint-rules` devient `@craft-ts/dev-tools/oxlint-rules`, dans un `oxlint.config.mts` ;
  - la règle `craft-ts/no-forbidden-eslint-disable` devient `craft-ts/no-forbidden-oxlint-disable`, et les commentaires `eslint-disable` deviennent `oxlint-disable` ;
  - le fichier `.craft/eslint-disable-policy.json` devient `.craft/oxlint-disable-policy.json` ;
  - l'option `--no-eslint` des migrations devient `--no-oxlint` ;
  - dans les attestations, les sujets `eslint-disable:` deviennent `oxlint-disable:`

### 🩹 Fixes

- **component:** a `forNode` over a list read from the item of another `forNode` renders again when the projection is deep. It used to throw `'get' on proxy: property 'Symbol(craft-yieldable-value)'`. A function passed to `content()` in several places now keeps the context of each place.
- **Server rendering, routing:** a guard that takes longer than 600 ms no longer stops the Node process of a built server with `TypeError: target.component is not a function`. Bundlers removed the default pending component, so the outlet had nothing to show while the guard ran; the same error happened in a built application outside a server render. One visitor was enough, and no data passed between visitors. Applications that set their own component with `withPendingComponent` were not affected. Checked on `0.17.0`.
- **core:** une route parente écrite sans `data` n'exécute plus les étapes de sa route enfant, qui échouaient faute des services fournis par l'enfant. Elles tournent une seule fois, dans l'outlet de l'enfant : le parent s'affiche donc sans attendre leur réponse, comme un parent avec `data`. Un refus ou une redirection de l'enfant n'a donc lieu que lorsque le parent affiche son outlet imbriqué : tant qu'il ne l'affiche pas, l'adresse ne change pas et la page enfant reste masquée. Pour refuser avant d'afficher le parent, placer la garde sur le parent
- **core:** un composant d'erreur chargé en différé ne remplace plus la page suivante quand il arrive après le départ
- **Security, routing:** only a recognised answer opens a page: `true` for `canMatch`, `true` or an object for `canActivate`. Before, a guard that returned the result of `createUrlTree(...)`, `undefined` or a string opened the page, a generator `canMatch` beside `pathParams` never ran, a page stayed open when its live guard turned to `false`, and `noop()` on `canMatch` skipped `canActivate`. Affected: `0.7.0-beta.15` to `0.17.0`. To check your application, look for guards that return `createUrlTree(...)` or do not return `true` or an object on every branch, and for `canMatch` beside `pathParams`. A string or a number returned as guarded data must now be put in an object.
- **Security, routing:** every `canMatch`, `canActivate` and `holdUntil` declared on a route of the address runs before the page appears. Before, some never ran, or refused without effect, and no message said so. Affected: `0.7.0-beta.15` to `0.17.0`. Your application is concerned if it has one of these routes:
  - a guarded route without `component`, for example with only `data`, under a route that has one;
  - a group (`children` or `loadChildren`, no `component`) with `canMatch`;
  - a guarded group above a page that has its own `canMatch`, `canActivate` or `holdUntil`;
  - a step beside `redirectTo`, or on a route written without `craftRoute(...)`: both now throw an error.
- **Security, routing:** `canMatch`, `canActivate` and `holdUntil` run again when a path param of their route, or of a route above it, changes, and when a query param they read changes. Before, going from `/shops/1` to `/shops/2` kept the answer and the guarded data of the first shop. Affected: `0.7.0-beta.15` to `0.17.0`, for any guarded route whose path, or a path above it, has a param. The page is created again after the check, so its local state is lost and its guards may send more requests.
- **Security, routing:** a preload no longer lets a visitor in. `router.preload`, and links with `preload: 'intent'` or `'render'`, kept the answers of `canMatch`, `canActivate` and `holdUntil` for 30 seconds, and the navigation used them without asking again: a visitor who had signed out meanwhile saw the protected page, which stayed open with `reactiveGuards: false` or a guard waiting for a query. The navigation now runs every step again, on what the preload already loaded. The same applies to what a page left behind for a nested outlet it had not yet shown, and to a nested outlet the page above mounts after it has appeared (behind a button, after a lazy load): a page with `holdUntil` starts the steps of the route below ahead, and such an outlet reused their answers for up to 30 seconds. It now runs them again; an outlet mounted with its parent page is unchanged. As a consequence, the steps and their exception handlers run at the preload and again at the navigation: keep them free of side effects.
- **core:** une requête `method` ne démarre plus deux chargements par appel, dont un aussitôt abandonné, à partir du deuxième appel
- **core:** après une hydratation SSR, une requête dont les `params` renvoient un objet ne recharge plus la valeur déjà transférée
- **core:** `provideCraftLoopGuard` compte les vrais démarrages de loader : une boucle où chaque chargement remplace le précédent est maintenant signalée
- **core:** une erreur levée par un fournisseur garde son message quand elle traverse plusieurs injecteurs, au lieu de devenir « No provider for Craft token »
- **core:** les arguments d'`equalParams` sont typés à partir de `params`, sans annotation
- **dev-tools:** `craft` lancé par le lien de `node_modules/.bin` s'exécute, au lieu de sortir avec le code 0 sans rien afficher
- **dev-tools:** la migration d'architecture écrit le chemin de `main.ts` depuis la racine du workspace dans un monorepo, et signale un `--project` introuvable
- **dev-tools:** la migration d'architecture n'ajoute sa référence qu'à un `tsconfig.json` qui a déjà `references`, sans le reformater, et rend alors `tsconfig.architecture.json` `composite`, ce qui évite TS6306 et TS6310. Relancer la migration sur un projet déjà migré
- **dev-tools:** `craft-graph` ajoute l'extension au fichier écrit quand un seul format est demandé
- **dev-tools:** `craft organize apply` refuse deux destinations identiques avant de déplacer quoi que ce soit, retire les dossiers qu'il a vidés, et accepte un dépôt atteint par un lien symbolique
- **dev-tools:** `craft organize` et la règle de placement demandent de revoir, et non de supprimer, un fichier atteint seulement par des imports de types
- **core:** un effet, et les `params`, `loader` et `craftComputed` écrits en fonctions simples, gardent l'injecteur de leur création quand une écriture hors contexte les relance.
- **component:** une ressource passive (image, source, vidéo, son, piste, input, fond, `url()` d'un style) d'une origine refusée perd son attribut avec un `console.warn` au lieu de faire tomber la page. Les éléments actifs, les schémas interdits et `//hôte` lèvent toujours. Un test qui attendait l'erreur sur une image doit maintenant vérifier que l'attribut est absent
- **component:** `customElement` transmet les types de ses enfants comme `div` : dépendances de services, sources asynchrones sans état d’attente et exceptions non traitées sont maintenant signalées à la compilation. Une sortie déclarée facultative (`pick?: Output<…>`) est acceptée
- **component:** `renderCraft` attend aussi les flux renvoyés au démarrage, et `timeoutMs` comme `signal` interrompent cette attente
- **component, core:** `bootstrapCraft`, `bootstrapCraftOnHost`, `hydrateCraft` et `startCraft` attendent le travail de démarrage avant le premier rendu. `CraftAppRef.ready` se résout au montage et rejette si le démarrage échoue
- **ai:** l'enregistrement d'une session et le pont de replay ne retiennent plus le démarrage de l'application, et la reprise guidée ne le retient qu'avec un lien de reprise, 10 s au plus
- **Security, server rendering:** two requests rendered at the same time no longer share guard data, guard exceptions, prepared guards or the active route. A page could contain the data of another visitor. Applications that render on a server should upgrade; no code change is needed.
- **Server rendering:** `renderCraft` waits for `loadChildren`, so the first request no longer gets an empty page, and it rejects when the children cannot be loaded. What `loadChildren` and `loadComponent` give is kept per request. Hydration keeps the server DOM of a page under a lazy route.
- **Server rendering:** a route that waits for a query, with `holdUntil` or with `craftUntilSettled` in a guard, now starts it. `renderCraft` used to wait until its timeout and reject.
- **Server rendering:** with `transfer.mode` set to `'allowlist'` or `'legacy'`, a page under a route such as `users/:id`, `tab/:id?` or `**` can transfer its state. `renderCraft` used to reject with `CRAFT_TRANSFER_SNAPSHOT_INVALID`.
- **Hydration:** a restored query is readable as soon as it is restored. A page under a `loadComponent` route could draw the loading slot over the server content and report a hydration mismatch.
- **dev-tools:** `assertRouteDiProofs` reconnaît une preuve `ValidateCascadeRoutesFile` écrite dans le fichier `craftAppConfig` qui importe les routes. Elle ne force plus le cycle d'import que `assertNoAppConfigRouteCycles` refuse
- **dev-tools:** `no-throw` ne prend plus un import de type de `craftException` pour un import utilisable, et la correction de `require-exception-component-di-check` n'ajoute plus de virgule en trop

- **dev-tools, cli, style-testing:** borner le peer `typescript` à `<7` : ces paquets appellent l'API JavaScript du compilateur, que TypeScript 7 ne fournit plus
- **tools:** appeler explicitement le binaire TypeScript 7 (`@typescript/native`) via `tools/tsc.mjs` pour le typecheck, et vérifier avec `tools/check-typescript-versions.mjs` que `tsc` est en 7.x et le paquet `typescript` en 6.x

- **component, core:** compatibilité des types avec TypeScript 7.1 : `CraftNode` n'est plus défini à partir de lui-même (erreur TS5115), et un `params` générateur de `query`, `mutation` et `asyncProcess` transmet bien sa valeur au `loader`, pas le générateur
- **core, component:** exposer `ConcreteServiceApi` et `HeadingNode` dans les entrées `/internal` : avec TypeScript 7.1, les fichiers `.d.ts` d'une bibliothèque construite sur Craft pouvaient pointer vers un chemin interne du paquet
- **core:** une valeur calculée dans l'insertion d'une requête et lue par un raccourci (`Vue.requete.valeur`) garde la bonne origine de ses exceptions : `asyncStateNode` peut les traiter, au lieu d'être refusé avec `ERROR_async_state_handles_exceptions_not_raised_here`
- **dev-tools:** `require-reactive-template-bindings` accepte un appel comme `I18n.translate(...)` dans les réponses de `catchNode.exhaustive`
- **dev-tools:** un projet créé par `craft create` compile et passe le lint dès le départ : sa page d'accueil répond maintenant au chargement de sa requête, et à l'erreur `HttpError` quand il a un serveur
- **debug-session-dashboard:** lire la dernière valeur d'un paramètre d'URL répété, qui est maintenant un `string[]`

### 🔥 Performance

- **tools, dev-tools:** passer le typecheck et les builds de TypeScript 7.0.2 à 7.1.2. Le typecheck de la démo passe d'environ 14 s à 6 s.
- **dev-tools:** le graphe de dépendances ne parcourt plus qu'une fois chaque morceau de code, et ne refait plus la recherche des fonctions serveur à chaque appel. Le graphe produit est identique.
- **dev-tools:** l'analyse du graphe de dépendances passe à TypeScript 7.1, exécuté par `tsrs` (sa version en Rust) : environ quatre fois plus rapide sur la démo (de 33 s à 8 s)
- **tools:** tous les contrôles de types et les builds passent par `tsrs`, en local et dans la CI : environ trois fois plus rapide sur la démo. Les fichiers produits sont identiques à ceux de TypeScript 7.1. `CRAFT_TSC=typescript` relance une commande avec le compilateur d'origine (`@typescript/native`), qui ne sert plus que de référence pour le graphe et pour `type-limits`
- **dev-tools:** les projets générés contrôlent leurs types avec `tsrs` au lieu de `@typescript/native`. `craft route add`, `craft route verify` et `craft i18n check` utilisent `tsrs` dans un projet qui en dépend, et `tsc` dans les autres

### Liste des commits

#### 🚀 Features

- **ai:** ne pas enregistrer les en-têtes HTTP communs ([576c4a4b](https://github.com/craft-ts/craft-ts/commit/576c4a4b))
- **component:** ajouter la fonction i ([3f98a299](https://github.com/craft-ts/craft-ts/commit/3f98a299))
- **core:** remplacer par défaut l’entrée d’historique des paramètres ([c3c912f7](https://github.com/craft-ts/craft-ts/commit/c3c912f7))
- **core:** comparer les valeurs par défaut avec le codec ([124816b6](https://github.com/craft-ts/craft-ts/commit/124816b6))
- **core:** préserver les clés répétées dans les URL ([ef32887d](https://github.com/craft-ts/craft-ts/commit/ef32887d))
- **core:** fournir des codecs de paramètres et valider le JSON synchrone ([16cd5e37](https://github.com/craft-ts/craft-ts/commit/16cd5e37))
- **core:** limiter les écritures URL avec debounce et throttle ([5d40da80](https://github.com/craft-ts/craft-ts/commit/5d40da80))
- **core:** encoder les valeurs décodées des liens selon la route cible ([835d6447](https://github.com/craft-ts/craft-ts/commit/835d6447))
- **core:** configurer les paramètres et le traitement final des URL dans le routeur ([bfaaae68](https://github.com/craft-ts/craft-ts/commit/bfaaae68))
- **core:** comparer les paramètres d'une requête sans identifiant ([0b34dc5a](https://github.com/craft-ts/craft-ts/commit/0b34dc5a))
- **core:** ajouter des en-têtes HTTP communs par origine ([847c88e4](https://github.com/craft-ts/craft-ts/commit/847c88e4))
- **core:** emitOutput appelle un Output depuis un générateur ([543b6c5a](https://github.com/craft-ts/craft-ts/commit/543b6c5a))
- **core:** accepter un générateur dans loadChildren ([69822fdf](https://github.com/craft-ts/craft-ts/commit/69822fdf))
- **core:** déclarer un client HTTP nommé avec craftHttpClient ([93bb350c](https://github.com/craft-ts/craft-ts/commit/93bb350c))
- **core:** retirer provideCraftHttpHeaders au profit de craftHttpClient ([21dd3b0b](https://github.com/craft-ts/craft-ts/commit/21dd3b0b)) (jamais publié avant cette version)
- **core,component:** accepter un motif de sous-domaines dans allowedResourceOrigins ([04eb47d7](https://github.com/craft-ts/craft-ts/commit/04eb47d7))
- ⚠️ **dev-tools:** analyser le graphe de dépendances avec TypeScript 7.1 ([e3fd2c5f](https://github.com/craft-ts/craft-ts/commit/e3fd2c5f))
- **dev-tools:** suivre une primitive de service renommée dans le graphe ([1bf3204e](https://github.com/craft-ts/craft-ts/commit/1bf3204e))
- **dev-tools:** montrer les routes construites à l'exécution dans le graphe ([d9025962](https://github.com/craft-ts/craft-ts/commit/d9025962))
- **dev-tools:** suivre les clients HTTP nommés dans le graphe ([bf3e6388](https://github.com/craft-ts/craft-ts/commit/bf3e6388))
- **dev-tools:** reconnaître les clients HTTP nommés dans les règles Oxlint ([4028095b](https://github.com/craft-ts/craft-ts/commit/4028095b))
- **tools:** configurer Oxlint à côté d'ESLint, avec les mêmes règles ([fdda0867](https://github.com/craft-ts/craft-ts/commit/fdda0867))
- ⚠️ **tools:** passer le dépôt, la CI et les projets générés à Oxlint, retirer ESLint ([735cb024](https://github.com/craft-ts/craft-ts/commit/735cb024))

#### 🩹 Fixes

- **ai:** ne plus retenir le démarrage pour l'enregistrement et le replay ([81a19ce1](https://github.com/craft-ts/craft-ts/commit/81a19ce1))
- **component:** borner l'attente du démarrage au rendu serveur et attendre les flux ([a49e673b](https://github.com/craft-ts/craft-ts/commit/a49e673b))
- **component:** retirer une ressource passive refusée sans faire tomber la page ([73343c65](https://github.com/craft-ts/craft-ts/commit/73343c65))
- **component:** customElement transmet les dépendances de ses enfants, outputs optionnels ([a7c7e834](https://github.com/craft-ts/craft-ts/commit/a7c7e834))
- **component:** customElement signale les exceptions non traitées de ses enfants ([53d70195](https://github.com/craft-ts/craft-ts/commit/53d70195))
- ⚠️ **component:** libérer ce qu'un corps de composant a créé quand il se relance ([0375c505](https://github.com/craft-ts/craft-ts/commit/0375c505))
- **component:** forNode imbriqué sur une projection profonde, content() d'une fonction partagée ([5b1b7c05](https://github.com/craft-ts/craft-ts/commit/5b1b7c05))
- **component:** publier le type de l'écran d'attente sans chemin du dépôt ([ae4b9c36](https://github.com/craft-ts/craft-ts/commit/ae4b9c36))
- **component,core:** attendre le travail de démarrage avant le premier rendu ([5c5356d9](https://github.com/craft-ts/craft-ts/commit/5c5356d9))
- **core:** garder l'écriture d'URL immédiate après destruction du queryParams ([1a78fb46](https://github.com/craft-ts/craft-ts/commit/1a78fb46))
- **core:** garder l'injecteur d'un effet à chaque passage ([43d36eff](https://github.com/craft-ts/craft-ts/commit/43d36eff))
- **core:** garder l'injecteur des params, loader et computed écrits en fonctions simples ([f1d09965](https://github.com/craft-ts/craft-ts/commit/f1d09965))
- **core:** refuser un service global demandé par craftUse sans contexte ([1a1ed1c3](https://github.com/craft-ts/craft-ts/commit/1a1ed1c3))
- **core:** arrêter et nommer un effet qui boucle sur lui-même ([50cb4e49](https://github.com/craft-ts/craft-ts/commit/50cb4e49))
- **core:** ne plus typer params undefined dans le loader d'une requête ([f98c57bc](https://github.com/craft-ts/craft-ts/commit/f98c57bc))
- **core:** ne plus abonner un effet à l'URL quand il navigue ([208dc03f](https://github.com/craft-ts/craft-ts/commit/208dc03f))
- **core:** expliquer l'erreur d'un craftEffect dont le générateur ne renvoie rien ([04baf3ae](https://github.com/craft-ts/craft-ts/commit/04baf3ae))
- **core:** isoler l'état des routes entre les requêtes serveur ([78a02641](https://github.com/craft-ts/craft-ts/commit/78a02641))
- **core:** attendre et isoler les routes chargées au rendu serveur ([f1fed690](https://github.com/craft-ts/craft-ts/commit/f1fed690))
- **core:** démarrer au rendu serveur la query attendue par une garde ([f77d83fe](https://github.com/craft-ts/craft-ts/commit/f77d83fe))
- **core:** accepter le chemin d'une route dans l'instantané SSR ([b63d9b03](https://github.com/craft-ts/craft-ts/commit/b63d9b03))
- **core:** rendre lisible aussitôt la valeur d'une query restaurée ([4742e5d7](https://github.com/craft-ts/craft-ts/commit/4742e5d7))
- ⚠️ **core:** comparer par contenu les params d'une query ([ea8da0ab](https://github.com/craft-ts/craft-ts/commit/ea8da0ab))
- **core:** ne charger qu'une fois par appel d'une query method ([2704b06c](https://github.com/craft-ts/craft-ts/commit/2704b06c))
- **core:** compter les démarrages de loader dans le garde de boucles ([b9221981](https://github.com/craft-ts/craft-ts/commit/b9221981))
- **core:** typer les arguments d'equalParams à partir de params ([f13196de](https://github.com/craft-ts/craft-ts/commit/f13196de))
- **core:** n'ouvrir une page que sur une autorisation reconnue ([a3261351](https://github.com/craft-ts/craft-ts/commit/a3261351))
- **core:** exécuter les gardes de toutes les routes de l'adresse ([03104db2](https://github.com/craft-ts/craft-ts/commit/03104db2))
- **core:** revérifier l'accès quand l'adresse change ([34d3d25f](https://github.com/craft-ts/craft-ts/commit/34d3d25f))
- **core,component:** exposer les types nommés par les .d.ts sous TypeScript 7.1 ([50058963](https://github.com/craft-ts/craft-ts/commit/50058963))
- **core,component:** garder l'écran d'attente par défaut dans une application construite ([edf24560](https://github.com/craft-ts/craft-ts/commit/edf24560))
- **core,dev-tools:** traiter les exceptions d'une valeur calculée dans une requête ([6989bcdc](https://github.com/craft-ts/craft-ts/commit/6989bcdc))
- **debug-session-dashboard:** lire la dernière valeur d'un paramètre d'URL répété ([8997e812](https://github.com/craft-ts/craft-ts/commit/8997e812))
- **demo-ecommerce:** corriger quatre défauts d'architecture ([5516393f](https://github.com/craft-ts/craft-ts/commit/5516393f))
- **dev-tools:** répondre au chargement et à l'erreur dans la page d'accueil générée ([52ecca72](https://github.com/craft-ts/craft-ts/commit/52ecca72))
- **dev-tools:** poser data-tone sur le lien du design system généré ([3ff488ef](https://github.com/craft-ts/craft-ts/commit/3ff488ef))
- **dev-tools:** ignorer les configs Oxlint des références dans les projets générés ([bcf153fa](https://github.com/craft-ts/craft-ts/commit/bcf153fa))
- **dev-tools:** lancer craft par le lien de node_modules/.bin ([28c4a827](https://github.com/craft-ts/craft-ts/commit/28c4a827))
- **dev-tools:** écrire les bons chemins d'architecture dans un monorepo ([fe695d46](https://github.com/craft-ts/craft-ts/commit/fe695d46))
- **dev-tools:** ne plus casser le tsconfig de l'app en ajoutant l'architecture ([5bb08d80](https://github.com/craft-ts/craft-ts/commit/5bb08d80))
- **dev-tools:** ajouter l'extension au fichier écrit par craft-graph ([34b760ef](https://github.com/craft-ts/craft-ts/commit/34b760ef))
- **dev-tools:** vérifier toutes les destinations avant de déplacer un fichier ([af6cc510](https://github.com/craft-ts/craft-ts/commit/af6cc510))
- **dev-tools:** ne plus proposer de supprimer un fichier de types utilisé ([4fcf782a](https://github.com/craft-ts/craft-ts/commit/4fcf782a))
- **dev-tools:** donner la solution dans deux messages de règles ([88831b04](https://github.com/craft-ts/craft-ts/commit/88831b04))
- **lockfile:** synchroniser package-lock avec dev-tools 0.17.0 ([ec050d0d](https://github.com/craft-ts/craft-ts/commit/ec050d0d))
- **lockfile:** régénérer package-lock avec npm 11.17 (celui de Node 24.19 en CI) ([9287f624](https://github.com/craft-ts/craft-ts/commit/9287f624))
- **mcp:** écrire docs-index.json de façon atomique et faire dépendre test de build ([c4bc9844](https://github.com/craft-ts/craft-ts/commit/c4bc9844))
- **playwright-sessions:** replacer les commentaires oxlint-disable sur leur ligne ([b220f269](https://github.com/craft-ts/craft-ts/commit/b220f269))
- **router:** un préchargement ne laisse plus jamais entrer ([80ff3712](https://github.com/craft-ts/craft-ts/commit/80ff3712))
- **router:** relancer les gardes d'un outlet monté après la page parente ([2f3398ed](https://github.com/craft-ts/craft-ts/commit/2f3398ed))
- **router:** ne plus exécuter les étapes d'une route enfant dans l'outlet d'un parent sans data ([f4a1eab7](https://github.com/craft-ts/craft-ts/commit/f4a1eab7))
- **router:** ignorer un composant d'erreur ou une préparation qui arrive après le départ de la route ([815388de](https://github.com/craft-ts/craft-ts/commit/815388de))
- ⚠️ **router:** libérer les services d'une route quand sa page est quittée ([5445cf19](https://github.com/craft-ts/craft-ts/commit/5445cf19))
- **types:** fermer les types circulaires refusés par TypeScript 7.1 ([d051bad6](https://github.com/craft-ts/craft-ts/commit/d051bad6))

#### 🔥 Performance

- **dev-tools:** éviter les parcours répétés du graphe de dépendances ([e36a47c7](https://github.com/craft-ts/craft-ts/commit/e36a47c7))
- **dev-tools,tools:** passer le graphe et les contrôles de types à tsrs ([d36c0816](https://github.com/craft-ts/craft-ts/commit/d36c0816))
- **tools,dev-tools:** passer tous les contrôles de types et les builds à tsrs ([f8ec195a](https://github.com/craft-ts/craft-ts/commit/f8ec195a))

#### ⚠️ Breaking Changes

- **router:** libérer les services d'une route quand sa page est quittée ([5445cf19](https://github.com/craft-ts/craft-ts/commit/5445cf19))
  les services fournis par une route s'arrêtent quand sa page
  quitte l'écran, et leurs requêtes en cours sont annulées, mutations comprises.
  Fournir dans l'application, ou dans une route parente, ce qui doit continuer.
- **component:** libérer ce qu'un corps de composant a créé quand il se relance ([0375c505](https://github.com/craft-ts/craft-ts/commit/0375c505))
- **core:** comparer par contenu les params d'une query ([ea8da0ab](https://github.com/craft-ts/craft-ts/commit/ea8da0ab))
- **tools:** passer le dépôt, la CI et les projets générés à Oxlint, retirer ESLint ([735cb024](https://github.com/craft-ts/craft-ts/commit/735cb024))
- **dev-tools:** analyser le graphe de dépendances avec TypeScript 7.1 ([e3fd2c5f](https://github.com/craft-ts/craft-ts/commit/e3fd2c5f))
  un collecteur personnalisé doit importer Node et
  SyntaxKind depuis @craft-ts/dev-tools/graph-ast et non plus de ts-morph.

### ❤️ Thank You

- Romain

## 0.17.0 (2026-12-20)

### 🚀 Features

- ⚠️ **component:** rendre le feedback async obligatoire et exhaustif à la compilation ([5c285b8a6](https://github.com/craft-ts/craft-ts/commit/5c285b8a6))
- **component:** une phase affichée décharge l'obligation et asyncStateNode répond à un computed dérivé ([ac72f7dfa](https://github.com/craft-ts/craft-ts/commit/ac72f7dfa))
- ⚠️ **component:** slots typés pour placer le feedback async sans décalage de layout ([1ad474a7f](https://github.com/craft-ts/craft-ts/commit/1ad474a7f))
- **component:** smart loading avec provideAsyncTimings ([8f703310b](https://github.com/craft-ts/craft-ts/commit/8f703310b))
- ⚠️ **component:** placement du feedback déduit du slot du conteneur + doc à jour ([381a012ae](https://github.com/craft-ts/craft-ts/commit/381a012ae))
- ⚠️ **core:** exiger un reloading pour les queries relancées par params ou method ([168dd9859](https://github.com/craft-ts/craft-ts/commit/168dd9859))
- **dev-tools:** règle d'architecture layout-stable prouvée par mesure de CLS ([de928efdf](https://github.com/craft-ts/craft-ts/commit/de928efdf))

### 🩹 Fixes

- **ci:** obligations async, setup de timings instantanés et lint/typage des apps touchées par la branche ([651f08ded](https://github.com/craft-ts/craft-ts/commit/651f08ded))
- ⚠️ **core:** statut 'reloading' quand une valeur précédente est conservée ([fe1487c3a](https://github.com/craft-ts/craft-ts/commit/fe1487c3a))
- **core:** typer les casts et avertissements ajoutés par la branche sans échapper au typage ([4e0c1e071](https://github.com/craft-ts/craft-ts/commit/4e0c1e071))
- **demo:** retirer le texte vide des pastilles décoratives et régénérer les catalogues d'architecture ([9eb53dc8d](https://github.com/craft-ts/craft-ts/commit/9eb53dc8d))
- **lockfile:** sync dev-tools 0.16.0 ([829d74f9b](https://github.com/craft-ts/craft-ts/commit/829d74f9b))

### ⚠️ Breaking Changes

- **component:** placement du feedback déduit du slot du conteneur + doc à jour ([381a012ae](https://github.com/craft-ts/craft-ts/commit/381a012ae))
- **component:** slots typés pour placer le feedback async sans décalage de layout ([1ad474a7f](https://github.com/craft-ts/craft-ts/commit/1ad474a7f))
- **core:** statut 'reloading' quand une valeur précédente est conservée ([fe1487c3a](https://github.com/craft-ts/craft-ts/commit/fe1487c3a))
- **core:** exiger un reloading pour les queries relancées par params ou method ([168dd9859](https://github.com/craft-ts/craft-ts/commit/168dd9859))
  `() => true` en params est élargi en boolean et exige un
  reloading ; écrire `() => true as const` pour une valeur constante.
- **component:** rendre le feedback async obligatoire et exhaustif à la compilation ([5c285b8a6](https://github.com/craft-ts/craft-ts/commit/5c285b8a6))
  des templates qui compilaient sans feedback de chargement ou
  de rechargement sont désormais refusés par TypeScript.

### ❤️ Thank You

- Claude Opus 5.5
- Romain

## Unreleased

### ⚠️ Breaking changes

- **all packages:** Node.js 24.11+ (the current LTS) is now required: `engines.node` moves from `>=20.19.0` to `>=24.11.0`, and Node 20 and 22 are no longer tested. Projects generated by `craft create` declare the same engine and run their CI on Node 24. Migration: upgrade to Node 24.
- **core, component:** typing only (no runtime change). The loading and reloading obligations of async data now also cover the cases that used to slip through. A template that no longer compiles gets an `ERROR_async_source_loading_without_a_handler` or `ERROR_async_source_reloaded_without_a_reloading_handler` naming the source; answer it with `asyncStateNode(source, { busy | loading | reloading })`, or `noFeedback('reason')` when showing nothing is intended.
  - A raw read of a query, mutation or asyncProcess (`.value`, `.status`, `.isLoading`, and `resource.value/status/isLoading`) in a binding or in a generator `craftComputed` carries the same loading (and reloading, when the source can reload) obligation as `settled()`. It propagates through derived computeds. `hasValue()` and function-form computeds (which cannot read a yieldable ref) are not tracked.
  - A query whose `params` read reactive values now keeps its reload obligation inside its insertions (a `craftComputed` over `settledState` used to lose it, so removing `reloading` still compiled).
  - An `asyncProcess` that declares `preservePreviousValue` (any function, `() => false` included: TypeScript widens it) requires `reloading`, `busy` or `noFeedback`, because a second run keeps the old value on screen. The specialised stream and schema overloads are not covered yet.
  - A `query` run again keeps the previous value on screen, so it now owes `reloading` (or `busy` / `noFeedback`) in two more cases: a plain (non-generator) `params` function, which may read a signal the type cannot see, and a `method` with an argument, including through the computeds of an insertion. A `params` that cannot change owes nothing: a generator without reactive read (`function* () { return 'a'; }`) or a function returning one literal typed as such (`() => true as const`). A bare `() => true` is widened to `boolean` by TypeScript and is no longer seen as constant. At runtime the public `status()` now reads `'reloading'` on that second run (see the behaviour change below).
  - Insertions now receive the reload marker of their query: `insertReactOnMutation` accepts it, and `insertReactOnQuery` accepts a branded `value`.
  - A `mutation` keeps accepting `loading` alone even with `preservePreviousValue`: the renderer reuses the `loading` handler for a repeated mutation run when there is no `reloading` handler.
- **component, core:** typing and runtime. Showing the phase now discharges the obligation: a read of `isLoading` or `status` (of the resource or of a computed derived from it) placed in `disabled`, `aria-busy`, a rendered text child, `class` or a `data-*` attribute answers `loading` (and `reloading` for a reloadable source). A read shown nowhere discharges nothing, and `.value()` keeps its obligations. Tests that expected `status()`/`isLoading()` in a text child to be an error are inverted. `asyncStateNode` plus `disabled: x.isLoading` on one source is accepted (no `ERROR_async_state_handled_twice`). Existing `noFeedback(...)` that only said "the button follows isLoading" can be removed.
- **core:** a run that starts while a previous value is kept now reports `status() === 'reloading'` instead of `'loading'`, whatever starts it: a changed `params` signal, a `method` called again, or `reload()`. It applies to `query`, to `asyncProcess` and `mutation` configured with `preservePreviousValue`, and to each entry of a grouped (`identifier`) resource. Without a kept value (first load, a `defaultValue` alone, `preservePreviousValue: () => false`) the status stays `'loading'`. `isLoading()` is `true` in both cases (unchanged). Migration: code that tested `status() === 'loading'` to detect a rerun with data on screen must also test `'reloading'` (or read `isLoading()`). `asyncStateNode` renders the same views as before, and a mutation without a `reloading` handler still reuses its `loading` handler.
- **component, style:** a loading feedback must now declare what it takes from the layout. `asyncStateNode` with a `loading`, `reloading`, `busy` or `observe` handler needs an ancestor styled with `asyncSlot.overlay`, `asyncSlot.stack`, `asyncSlot.reserved({ block, inline })` or `asyncSlot.shift('reason')`, otherwise `craftComponent` reports `ERROR_async_feedback_without_a_slot`. Migration: put a slot on the container.

  ```ts
  // Before
  status: [minBlockSize(unit.rem(1.5))],
  // After
  status: [asyncSlot.reserved({ block: unit.rem(1.5) })],
  ```

  Only `asyncSlot.shift('reason')` (a reason is mandatory) lets the feedback move the page. The renderer marks the element of a feedback in flight with `data-craft-async-slot`.

- **style:** the `asyncPhase` axis (and `when(asyncPhase.*)`) accepts paint properties only (`opacity`, colour, `filter`, `transform`…): a layout property is a type error, and throws at registration if the type is bypassed. Migration: `shiftsLayout('reason', ...declarations)` for an intended move.
- **dev-tools:** `layout-stable` obligations are no longer owed for feedbacks under `overlay`, `reserved` or `shift` (the library and the types make them stable), nor for `asyncPhase` / `observePhase`. They remain for `asyncSlot.stack` and for a class the scanner cannot read.

### 🚀 Features

- **component, core, style:** smart async loading. `provideAsyncTimings({ after: 300, minimum: 400, slow: 3000 })` delays only the _displayed_ phase: no indicator for a fast answer, a minimum display time, and a slow tier. New site options on `asyncStateNode` (`timing: 'smart' | 'immediate'`, `slow`), the `asyncTiming` element prop and the `asyncPhase.slow` style axis (`data-async-slow`, paint only). Mutations and `asyncProcess` default to `immediate`. `status()`, `isLoading()` and `aria-busy` stay immediate; no timers on the server or while hydrating. Whether an indicator replaces the data (held back for its minimum time) or lies over it (data shows at once) is not an option: the renderer reads it from the nearest `asyncSlot` above — `overlay` lies over, `stack`, `reserved` and `shift` replace — so a site cannot contradict its container. (An `asyncStateNode` option `placement` was never released; there is nothing to migrate.)
- **component, core:** `asyncStateNode` and the `asyncPhase` option accept a computed (`craftComputed` over `settled()` or raw reads, or a service shortcut) and follow the aggregated phase of the resources it read; no `craftExpose` needed just to answer a derived value.
- **component:** `noFeedback(reason)` assumes explicitly that a phase of an `asyncStateNode` (`loading`, `reloading`, …) shows nothing: it lifts the obligation like a handler, renders nothing, and carries a literal, non-empty reason.
- **component:** `asyncStateNode(source, { busy })` answers `loading` and `reloading` with one indicator; an explicit `loading` or `reloading` wins over `busy`.
- **style, component:** `asyncPhase` is an official state axis of `@craft-ts/style` (`idle`, `loading`, `reloading`, `resolved`, `local`, `exception`, emitted on `data-async-phase`). The element option `asyncPhase: resource` (or `[a, b]`, the most urgent phase wins) binds it reactively to an existing element, so a class can animate it in pure CSS (`when(asyncPhase.reloading, [...])`). It discharges `loading` only if the element's class styles `asyncPhase.loading`, and `reloading` only if it styles `asyncPhase.reloading`; otherwise `ERROR_async_source_*` stays. `observePhase` writes the attribute without answering anything. `prefers-reduced-motion` is handled by the global foundation: animations and transitions are neutralised, static declarations stay.
- **dev-tools:** `layout-stable:<component>.<sources>#<phase>` obligations: every `asyncStateNode` feedback (`loading`, `reloading`, `busy`) and `asyncPhase` option must be proven, by a browser test, not to shift the layout. Opt in with `buildBehaviorCatalog(graph, { layoutFeedback: true })`; prove with `expectStableLayout(page, scenario, { maxCls: 0 })` from `@craft-ts/dev-tools/layout-proof` (counts shifts after a click, writes proofs only for feedback actually shown); excuse with a `behavior-unproven` waiver. The demo's `architecture` target depends on a new cached `layout-proofs` target (Playwright, chromium, only the specs calling `expectStableLayout`, on a bare Vite server) that cleans `.craft/layout-proofs/` first; the behaviours CI job installs chromium and runs on `ubuntu-24.04` for it.

### 🩹 Fixes

- **dev-tools:** `input-action-form` no longer takes a statically `readOnly` or `disabled` `input`/`textarea` for a user input, so a read-only field displaying an action's result does not force a form.

## 0.16.0 (2026-12-19)

### 🚀 Features

- ⚠️ **core:** unifier queryParams local et route-owned ([f9e9c17fb](https://github.com/craft-ts/craft-ts/commit/f9e9c17fb))
- ⚠️ **core:** retirer Effect du moteur de server functions (middlewares en générateurs) ([1c6c1491f](https://github.com/craft-ts/craft-ts/commit/1c6c1491f))

### 🩹 Fixes

- **build:** aligner le lockfile sur @craft-ts/dev-tools 0.15.0 ([2b7b1b4fb](https://github.com/craft-ts/craft-ts/commit/2b7b1b4fb))
- **core:** ramener queryParams unifié sous les cliquets any et warnings ([539e0e73c](https://github.com/craft-ts/craft-ts/commit/539e0e73c))

### ⚠️ Breaking changes

- **core:** unify local and route-owned query params. Migration: replace `routeQueryParams(` with `queryParams(`. For inline route declarations, put `queryParams(...)` in `craftRoute(..., { queryParams: [...] })` and read it with the helper returned by `craftRoutes` (for example, `pagination` gives `PaginationQueryParams()`).
- **core:** `@craft-ts/core` no longer depends on Effect. Server middleware now uses Craft generators; handlers may return a value, a Promise, or a Craft generator. Replace Effect service requirements with the server DI resolver.

  ```ts
  // Before
  .server(() => Effect.gen(function* () {
    const repository = yield* Repository;
    return { value: yield* repository.find(id) };
  }))
  .handler(() => Effect.gen(function* () {
    const repository = yield* Repository;
    return yield* repository.find(id);
  }))

  // After
  .server(function* ({ resolve }) {
    const repository = resolve(Repository);
    return { value: yield repository.find(id) };
  })
  .handler(function* ({ resolve }) {
    const repository = resolve(Repository);
    return yield repository.find(id);
  })
  ```

  `exposeErrors(...)` now describes Craft exceptions returned from the handler or middleware. Use `craftException(...)` for typed failures.

### ❤️ Thank You

- Claude Opus 5.5
- Romain

## 0.15.0 (2026-12-18)

### 🚀 Features

- require independent template coverage for declared resource reloads ([6199a9b3d](https://github.com/craft-ts/craft-ts/commit/6199a9b3d))
- **cli:** add craft-ts di-diagnostics for the dependency-injection codes ([80d5d5e68](https://github.com/craft-ts/craft-ts/commit/80d5d5e68))
- **component:** add deterministic craftScene test API ([16674062d](https://github.com/craft-ts/craft-ts/commit/16674062d))
- **component:** share one pending indicator across initial loads and refreshes ([ccffddf42](https://github.com/craft-ts/craft-ts/commit/ccffddf42))
- **component:** add pendingNode.only and switch exhaustive skeletons to the next pending source ([424206ab8](https://github.com/craft-ts/craft-ts/commit/424206ab8))
- **component:** asyncStateNode and the idle obligation ([#123](https://github.com/craft-ts/craft-ts/pull/123))
- **core:** add generated state machine checks ([fcb2fd117](https://github.com/craft-ts/craft-ts/commit/fcb2fd117))
- **core:** give the injector's four errors a stable `CRAFT_DI_*` code ([2a3386a33](https://github.com/craft-ts/craft-ts/commit/2a3386a33))
- **core:** insertCancelOnLeave, a switchMap per key for an indexed query ([1acf7b289](https://github.com/craft-ts/craft-ts/commit/1acf7b289))
- **core:** craftEntityCache and insertEntityCache ([8447c91e2](https://github.com/craft-ts/craft-ts/commit/8447c91e2))
- **core:** insertEntityCacheStorage ([506794fb0](https://github.com/craft-ts/craft-ts/commit/506794fb0))
- ⚠️ **core:** route query params are definitions read by yield\*, an array per route ([3bf3954b2](https://github.com/craft-ts/craft-ts/commit/3bf3954b2))
- **core:** add query method settlement hook ([b2a3293da](https://github.com/craft-ts/craft-ts/commit/b2a3293da))
- **demo:** share entities between a list and a detail with craftEntityCache ([00add311e](https://github.com/craft-ts/craft-ts/commit/00add311e))
- ⚠️ **deploy:** remove the `functions` field from the deployment manifest ([e0c7de897](https://github.com/craft-ts/craft-ts/commit/e0c7de897))
- ⚠️ **dev-tools:** craft create no longer generates an Effect project ([49477b3f2](https://github.com/craft-ts/craft-ts/commit/49477b3f2))
- **dev-tools:** lint a service read hoisted away from its loader, and a cast of a route parameter ([783e09ecb](https://github.com/craft-ts/craft-ts/commit/783e09ecb))
- **dev-tools:** prefer-insert-entity-cache ([afadfa46d](https://github.com/craft-ts/craft-ts/commit/afadfa46d))
- ⚠️ **stream:** toChanges, and remove afterRecomputation ([69c21b386](https://github.com/craft-ts/craft-ts/commit/69c21b386))

### 🩹 Fixes

- scope reload subscriptions to live readers and isolate registry snapshots ([3a7f0aa85](https://github.com/craft-ts/craft-ts/commit/3a7f0aa85))
- **ai:** the chat no longer redraws on the recorder's own performance events ([85238a77e](https://github.com/craft-ts/craft-ts/commit/85238a77e))
- **component:** respect virtual time budget and allow named intermediate work ([62115980f](https://github.com/craft-ts/craft-ts/commit/62115980f))
- **component:** keep craftScene to the renderCraftComponent contract ([939f70d70](https://github.com/craft-ts/craft-ts/commit/939f70d70))
- **component:** track settled list reads and delegate refetch UI to ancestors ([f5ce6d596](https://github.com/craft-ts/craft-ts/commit/f5ce6d596))
- **component:** refuse an asyncStateNode source that cannot answer, and correct the effect changelog sentence ([f38663a6a](https://github.com/craft-ts/craft-ts/commit/f38663a6a))
- **core:** preserve machine check failure signatures ([60960ff2b](https://github.com/craft-ts/craft-ts/commit/60960ff2b))
- **core:** keep check errors compatible with erasable syntax ([424d347ff](https://github.com/craft-ts/craft-ts/commit/424d347ff))
- **core:** refuse an Effect middleware on a portable server function ([0dc36a88d](https://github.com/craft-ts/craft-ts/commit/0dc36a88d))
- **core:** strip the route helper names only from what the providers yield ([7a601b827](https://github.com/craft-ts/craft-ts/commit/7a601b827))
- **core:** a batch ended inside a re-running effect no longer runs the other effects inside it ([f6c963597](https://github.com/craft-ts/craft-ts/commit/f6c963597))
- **core:** registry wrapper reads the primitive runtime context without throwing ([7620ec4a8](https://github.com/craft-ts/craft-ts/commit/7620ec4a8))
- **core:** record settled method query invocations ([3485c5222](https://github.com/craft-ts/craft-ts/commit/3485c5222))
- **core:** typecheck cancellation proof test ([a35ff8d43](https://github.com/craft-ts/craft-ts/commit/a35ff8d43))
- **core:** prevent reactive query call loops ([b509a4b31](https://github.com/craft-ts/craft-ts/commit/b509a4b31))
- **dashboard:** prevent replay source query loop ([6bc1f8714](https://github.com/craft-ts/craft-ts/commit/6bc1f8714))
- **demo:** render people search results under a settled loading boundary ([9d56d9490](https://github.com/craft-ts/craft-ts/commit/9d56d9490))
- **demo:** close the effect-ui prefer-browser-boundaries block to specs ([d7490a4ad](https://github.com/craft-ts/craft-ts/commit/d7490a4ad))
- **demo:** build the local types from the tsconfig references ([7673fc39a](https://github.com/craft-ts/craft-ts/commit/7673fc39a))
- **dev-tools:** the architecture graph sees portableServerFunction in a functions.ts file ([ee135396a](https://github.com/craft-ts/craft-ts/commit/ee135396a))
- **dev-tools:** let a list item hand its data to one action, and refuse closest() in template handlers ([e55a66fad](https://github.com/craft-ts/craft-ts/commit/e55a66fad))
- **release:** point the lockfile at the published dev-tools 0.14.0 ([13fb643b1](https://github.com/craft-ts/craft-ts/commit/13fb643b1))
- **release:** change only the dev-tools entry of the lockfile ([e5bf47a29](https://github.com/craft-ts/craft-ts/commit/e5bf47a29))
- **session-trace:** read the calls of a CraftHttpClient, recorded as their decoded value ([cef576f46](https://github.com/craft-ts/craft-ts/commit/cef576f46))
- **style:** create the folder of the style graph dump before writing it ([160a32c28](https://github.com/craft-ts/craft-ts/commit/160a32c28))

### ⚠️ Breaking Changes

- **core:** route query params are definitions read by yield\*, an array per route ([3bf3954b2](https://github.com/craft-ts/craft-ts/commit/3bf3954b2))
- **deploy:** remove the `functions` field from the deployment manifest ([e0c7de897](https://github.com/craft-ts/craft-ts/commit/e0c7de897))
- **stream:** toChanges, and remove afterRecomputation ([69c21b386](https://github.com/craft-ts/craft-ts/commit/69c21b386))
- **dev-tools:** craft create no longer generates an Effect project ([49477b3f2](https://github.com/craft-ts/craft-ts/commit/49477b3f2))

### ❤️ Thank You

- Romain
- RomainDood

## 0.14.0 (2026-12-16)

Upgrade all `@craft-ts/*` packages together. The full guide is "Upgrading to 0.14" in the documentation (`resources/migration`).

Read two parts before anything else: the changes of behaviour that no compiler reports, and, if your server transfers state to the browser, **Security**: in 0.13 the built-in filter on sensitive names never matched a primitive by its own name, and never recognised camelCase names such as `accessToken`.

### ⚠️ Breaking changes: behaviour that changes with no compile error

- **`queryParams` only writes its own keys:** the default is now `queryParamsHandling: 'merge'`. A write used to replace the whole query string, so two `queryParams` of one route erased each other. It now keeps every parameter it does not declare. Code that relied on the wipe to start from a clean URL says so: `queryParamsHandling: ''`, on the `queryParams` or per call (`filters.set(value, { queryParamsHandling: '' })`). The router's `navigate` is unchanged.
- **Primitives are created when `yield*` runs them:** `state`, `query`, `mutation`, `asyncProcess` and `craftMethod` used to be created by the call itself. A call that is never driven by `yield*` or `craftUse(...)` now creates nothing: no loader runs and nothing is registered.
- **Query reactions follow mutation attempts, not statuses:** `insertReactOnMutation` used to watch the status and value of the mutation. It now runs once per attempt.
  - A query created after a mutation has resolved no longer applies that past result.
  - A `set` or `update` written directly on the mutation no longer runs the reaction.
  - A streaming mutation runs `update` and `patch` for its first item only.
- **Bound `value` and `checked` are controlled:** on an element that handles `input` or `change`, the field is put back to the state's value as soon as the handler returns. A handler that ignores or refuses the edit no longer leaves the typed text on screen. A handler that writes the bound state later (debounced, or after an `await`) sees the field revert until the write lands: bind the field to a state written at once, and debounce what reads it.
- **One DOM handler, one publication:** the writes of a handler are batched, and the DOM is updated once it returns, not between two writes. Inside any batch, a value written back to what it was is no longer published.
- **`insertFormSubmit` ignores a second `submit()`** while the previous one is in flight. It used to start a new mutation that replaced it; `concurrency: 'switch'` keeps that behaviour.
- **Nested routes load in parallel:** a child's `canActivate` and `holdUntil` start as soon as the guards of its parent have passed, without waiting for the data of the parent. A route whose guard or data needs what only exists once the parent is displayed sets `resolveAfterParent: true`.
- **List rows are no longer restored from the server:** the `#n` of a primitive address counts creations, so it cannot say which row an instance is, and a list rendered with other items in the browser showed one row the data of another. A transferred value is now taken only when the server had one instance of the declaration, the browser creates one, and neither is in a `forNode` row. Otherwise a `state` starts from its initializer, a query loads again and `CRAFT_TRANSFER_PRIMING_UNMATCHED` is logged, even when both sides render the same list. The server no longer writes row values into the HTML: the snapshot gains an optional `untransferred` list of addresses. A 0.13 browser bundle rejects that field, so deploy server and browser together. To keep the transfer, hold the data in one primitive above the repeated part.
  - The rule counts instances and does not compare their inputs: outside `forNode`, two `ifNode` branches rendering one component with different inputs still give one instance on each side. Do not transfer such a primitive.
- **The transfer allowlist can now send what it did not:** `transfer.allow` entries are matched without their `#n` ordinals. An entry that had silently stopped matching in 0.13 matches again, so check that every listed primitive may be written into the HTML.
- **Fewer primitives are transferred:** one whose own name, or one of whose object keys, is treated as sensitive (`token`, `accessToken`, `password`, `session`, …, see **Security**) now stays on the server as a whole, and `CRAFT_TRANSFER_SENSITIVE_WITHHELD` reports it. It starts from its initializer or loads again. 0.13 removed a key such as `token` and sent the rest of the object.
- **Session recordings, guided resume and `page` withhold more:** values whose name says secret, including names that 0.13 let through (`credentials`, `jwt`, `pwd`, `signingKey`, a bare `session`), are now withheld. A primitive, a source and the arguments of a method are judged on their own name, not only object keys, and a JSON Web Token is masked whatever its name. So what 0.13 recorded may now read `[REDACTED]` or `craft-ref:…`, and `page` refuses to fill more fields. A replay, resume or recipe that relied on such a value can now fail until the live app or a person supplies it, and a scenario comparing HTTP bodies exactly may no longer match.

### ⚠️ Breaking changes

- **Components:** `withComponentProviders` is removed and `withProviders` now takes a callback, like `craftRoute(...).withProviders(helpers => [...])`: `withProviders(() => [provideCart()])` or `withProviders(({ profileId }) => [provideProfileContext({ profileId })])`. The list form `withProviders([...])` no longer exists.
  - Wherever it sits in `.pipe(...)`, `withProviders` builds one stable scope per rendered instance: the list and its order are fixed, and the services stay alive when an input, the template or a host prop changes. Several `withProviders` in a pipe keep their declaration order. A provider that reads a signal in its factory no longer makes the scope reactive: pass a reader (`Input<T>`) in the service's `$provided`, or choose providers with `withDynamicProviders`.
  - Migrate: run `craft-migrate-components --write`, which rewrites `withComponentProviders(` to `withProviders(` and `withProviders([` to `withProviders(() => [`. A list held in a variable becomes `withProviders(() => list)`; route `.withProviders(` calls are unchanged.
  - An abstract service implemented with an exception raises it as soon as the scope is built, whether the provider list was static or built from inputs; the template no longer has to read the service for the handlers to run.
  - ESLint: `craft-ts/require-fixed-component-provider-list` now targets `withProviders`.
- **Providers via pipe:** one way to attach providers, `.pipe(withProviders(() => [...]))`, exported by `@craft-ts/core` and shared by components, primitives and applications. `@craft-ts/component` no longer exports `withProviders`: import it from `@craft-ts/core`. No codemod moves an existing `withProviders` import (`craft-migrate-components` only rewrites `withComponentProviders`). There is no function form either: `withProviders(cb)(Component)` becomes `Component.pipe(withProviders(cb))`, and the type parameters are now `<Providers, Input>`. A service counts as provided only through a fixed list (a literal, a tuple or an `as const` constant): a conditional, widened or filtered list proves nothing. The callback is read once.
  - Primitives: `state`, `query`, `mutation`, `asyncProcess` and `craftMethod` lose the `providers: [...]` config key. They are now created lazily, when `yield*` runs them, so the pipe can add providers before creation: `query('users', { ... }).pipe(withProviders(() => [provideUserApi()]))` and `craftMethod('x', fn).pipe(withProviders(() => [...]))`. The services those piped providers satisfy are removed from the host service's dependencies (DI proof at the `yield*`). `providePrimitiveResourceRuntimeObserver(...)` and `provideFnWrapper(...)` go through the same pipe.
  - App: `craftAppConfig({ providers: [...] })` becomes `craftAppConfig().pipe(withProviders(() => [...]))`, or `craftAppConfig({ appStart: { Log } }).pipe(...)`. It can be piped several times from a shared base.
  - Routes: the `providers: [...]` key, the raw `providersFn` key and the second argument of `loadCraftComponent(loader, [providers])` are removed. `loadCraftComponent(loader)` is unary; `craftRoute(path, def, handlers?).withProviders(helpers => [...])` is the only way left.
  - Services: the `providers: [...]` key of `craftService` is removed. A service takes its own providers through `.pipe(withProviders(() => [...]))` on what `craftService(...)` returns: `craftService({ name: 'Checkout', providedIn: 'toProvide' }, function* () { yield* CartApi(); }).pipe(withProviders(() => [provideCartApi()]))`. The services those providers satisfy are removed from the service's dependencies (a fixed list only: a conditional or widened list proves nothing), and the dependencies of the providers themselves are added. It can be piped several times, the lists adding up in order, and is absent from `providedIn: 'abstract'`. A `global` service still cannot yield a `toProvide` one, piped or not. The dependency graph draws a `provides` edge from the service to each piped provider.
  - Unchanged: `provideX({ ... })` for `$provided`.
  - ESLint: the `craft-ts/prefer-inline-route-providers` rule is removed.
  - Migrate: run `craft-migrate-providers [files] --write` (options `--root`, `--check`, `--fail-on-manual`, `--core-module`). Uncertain cases (a spread in `craftAppConfig`, a route with providers in several places, `withProviders` imported from another module, `loadCraftComponent` outside a route list) are reported as manual diagnostics. The `providers` key of `craftService` is not covered by the codemod: move it by hand.
- **Route `resolve` is replaced by `holdUntil`:** a route no longer awaits a value, it names the query it waits for, and the component reads that query. The target mounts once the query has settled, its exceptions feed `handleExceptions` (the compiler checks that each has a handler), and pending phases, `stay`, redirects and preloading work as before.

  ```ts
  // Before
  craftRoute('users', {
    ...loadCraftComponent(() => import('./users')),
    resolve: craftResolve(function* () {
      return yield* loadUsers();
    }),
  });
  // component: injectUsersResolvedData()

  // After
  craftRoute('users', {
    ...loadCraftComponent(() => import('./users')),
    holdUntil: function* () {
      return (yield* UsersService()).users;
    },
  });
  // component: yield* users.settledValue()
  ```

  Removed with it: the `resolve` route field, the generated `injectXxxResolvedData()` helpers, `craftResolve`, `CraftResolveFn` and `CraftResolveResultFn`. A rule such as "an empty report is an error" moves into the loader of the query, and a route can no longer swap an exception for a fallback value. A `noop()` handler mounts the target while the held query is still in exception.

- **Inline route children are refused:** `children: [craftRoute(...)]` compiled, but the guards, providers and other metadata of the child never ran. Declare the child in its own collection and write `children: childRoutes.toRoutes()`. It is a type error, and compiling such routes throws.
- **One cache insertion:** `insertStoragePersister` is merged into the new `insertQueryCache`, in memory with `insertQueryCache(options?)`, persisted with `insertQueryCache(craftUnique({ storeName, key }), options?)`. `cacheTime` becomes `keepStoredFor` (default 300000 ms). `StoragePersisterIdentity` and `StoragePersisterOptions` are removed. The storage format is unchanged: keep the same `storeName` and `key` and stored values are read back.

  ```ts
  // Before
  insertStoragePersister(craftUnique({ storeName: 'app', key: 'users' }), {
    staleTime: 30_000,
    cacheTime: 600_000,
  });
  // After
  insertQueryCache(craftUnique({ storeName: 'app', key: 'users' }), {
    staleTime: 30_000,
    keepStoredFor: 600_000,
  });
  ```

  Carrying `staleTime` over changes what it does: it used to judge the restored value only. It now also judges the value in memory, and the reload policies (`insertReloadOnFocus`, …) declared after the cache skip reloading while the data is fresh. A cache with a `staleTime` declared after a reload policy is a type error.

- **Transfer redactors are keyed by address:** `transfer.redact` is no longer one `(address, value)` function, whose comparison with an address stopped matching as soon as an ordinal moved, but a map: `redact: { 'component:App / state:user': (value) => ({ ...(value as User), email: undefined }) }`. A redactor applies to every instance with that host chain and name. The function form fails the render with `CRAFT_SECURITY_POLICY_INVALID`; there is no codemod.
- **Resource origins live in the security policy:** `safeResourceUrl` and `safeUrlList(…, true)` no longer take `allowedOrigins`. List the origins in `provideCraftSecurityPolicy({ dom: { allowedResourceOrigins } })`, which the renderer already enforced. A list that was narrower than the policy no longer restricts anything.
- **`query` refuses `equalParams` without `identifier`:** it was silently ignored. It is now a type error and throws at creation. Use `equal`.
- **DOM events:** `currentTarget` is typed from the element that carries the handler (`value`, `checked`, `selectedOptions` without a cast), and `event.target` is no longer narrowed to that element, since any descendant can dispatch. Remove `(event: Event)` annotations, which widen `currentTarget` again.
- **Initialization exceptions:** what only runs on a call (a `mutation`, a `query` or `asyncProcess` driven by `method`, an `asyncProcess` driven by a source) no longer declares its loader exceptions as initialization exceptions, so routes and components stop asking for handlers that could not run.
- **Dependency proofs are stricter:** a provided value left open no longer discharges a requirement, a provider whose name widened to `string` proves nothing, and the requirements of a query's generator `params` or `loader` now reach its owner. An application that compiled can now report a missing provider it did miss.
- **Validators and machines:** `cValidate` must return `CraftException` values or `undefined`; any other value used to be ignored and now throws. In `craftStateMachine`, a step without a context factory no longer exposes `context: unknown`.
- **Reaction types:** `mutationParams` is no longer wrapped in `NonNullable`, and a literal returned by a state reaction no longer narrows the state it targets.
- **Dead abort checks in `query` loaders are errors:** `recommended`, and with it `effect` and `plainFrontend`, enables `craft-ts/no-dead-abort-check-in-query-loader` as `error`. In generator loaders of `query` and in `queryEffect` loaders, it reports `abortSignal.aborted`, `reason` and `throwIfAborted()`, which never see an abort there, and a `finally` around a `yield`, which is skipped once the attempt is aborted. Release from `abortSignal.addEventListener('abort', …)`, with `request.then(release, release)`, or with `Effect.ensuring`.
- **Reading a primitive in the component factory that declares it is an error:** `recommended`, and with it `effect` and `plainFrontend`, enables `craft-ts/no-component-primitive-read` as `error`. A factory that reads a `state`, `query`, `mutation`, `asyncProcess`, `queryParams`, `craftStateMachine`, `streamSignal` or Effect adapter it declares (`yield* users.status()`, `settled(users)`, `craftUse(users.status())`) runs again on each change and declares a new one, without end for a query. Pass the reader to a binding (`p(users.status)`), read it inside a binding, or declare the primitive in the component's `craftService`. There is no autofix. No file of this repository is refused.
- **ESLint:** `recommended` reports more errors, see **Lint and architecture verdicts**.

### Security

- **SSR transfer: a primitive named `token` or `password` was written into the HTML in clear.** The built-in filter on sensitive names tested the primitive's address (`component:App#0 / state:token#1`), where the name is followed by `#`, which the filter did not accept as the end of a word. It therefore never matched a primitive by its own name. It now tests the name. Concerned: applications whose `transfer.mode` is `'allowlist'` (with such a primitive listed) or `'legacy'`, and direct calls of `captureCraftTransferSnapshot` without a policy. The default, `'deny'`, transfers nothing.
- **SSR transfer: camelCase names were never recognised.** `accessToken`, `refreshToken`, `authToken`, `passwordHash`, `clientSecret`, `userPassword`, `jwt` and `credentials` were sent, as primitive names and as object keys. The filter now also reads the words of a name and judges the last one, so `tokenExpiresAt` or `passwordPolicy` still travel, as do `sessionId`, `userSession`, `tokens`, `designTokens`, `nextPageToken` and `cookies`. A recognised key, at any depth, keeps the whole primitive on the server, so the browser never receives an object with a field missing. `CRAFT_TRANSFER_SENSITIVE_WITHHELD` names the primitive and the key, in `'legacy'` mode too. If the field is not a secret, rename it: there is no exception by name, and `transfer.redact` does not bring a withheld primitive back.
- **It remains a safety net on names, not a protection.** It does not look for secrets inside values: a secret held under `value`, `data`, `userPass`, `accesstoken`, `otp` or inside a text is sent. What protects a secret is `transfer.mode: 'deny'` (the default), an explicit allowlist and `transfer.redact`.
- **What to do:**
  - Do not rely on the filter. Use `mode: 'allowlist'`, list only what may be public, and give every listed primitive that can hold a secret a `transfer.redact` entry that removes it (returning `undefined` sends nothing for that primitive).
  - Look at the HTML your server renders, in the snapshot script, for the values of your listed primitives (of every primitive in `'legacy'` mode), including the fields inside them.
  - If a secret was rendered by 0.13 or earlier, rotate it and purge the caches that may hold those pages.

### Added

- **Query cache and reload policies:** `insertQueryCache` with `staleTime`, `gcTime` (with `identifier`), and, persisted, `keepStoredFor` and `validate`. New `insertReloadOnVisible`, `insertReloadOnReconnect`, `insertReloadOn(source$)` and `insertReloadInterval(ms)`. `insertReloadOnFocus` now works on queries with an `identifier`, and listens through `BrowserWindow.eventTarget()`: a test that faked `BrowserWindow.onFocus` must fake that instead. `insertQueryPrefetch` prefetches query entries.
- **`insertCumulativePages`:** declarative "load more" on a query with an `identifier`: `pages()`, `items()`, `hasFurtherPages()`, `isExtending()` and `extend`. It cannot be composed with a finite `gcTime`. `parseLinkHeader` reads `Link` pagination headers.
- **`insertDeferWhenOffline`:** a mutation asked for while offline is kept and sent when the connection returns, with `deferredCount()`, `deferred()` and `isDeferring()`. In memory only.
- **`events$`** on `query`, `mutation` and `asyncProcess`: every `started` attempt is followed by exactly one `resolved`, `failed` or `cancelled` (with its `reason`), and each event carries the typed `params` of its attempt. In `insertReactOnMutation`, `update` and `patch` receive `mutationValue`, and `reload.onMutationException` receives `mutationError`.
- **Router:** `holdUntil`; `router.block({ when })` with Back and `beforeunload`; `router.preload` and link `preload: 'intent' | 'render'`; `withScrollRestoration()`; the `retainSearchParams` and `stripSearchParams` route fields; `attemptedUrl` in route exception handlers.
- **Contracts:** `ContractOf`, `SuccessOf`, `ExceptionsOf`, `ExceptionCodesOf`, `RequirementsOf` and `PendingSourcesOf` read the contract of a program, service, reactive value, resource, stream, component or route (`CraftRouteOf`).
- **`sourceGroup$`:** one source with a named emitter per emission site.
- **HTTP:** response decoders receive the `headers` and `status` of the response.
- **Schema-driven visual cases:** `@craft-ts/style-testing/schema-cases` derives data cases, layout thresholds and seeded samples from an Effect Schema (`effect` is an optional peer). The architecture rule `state-axis-schema-bound` reports the `data-*` axes no schema feeds; it is off by default.
- **Behaviour proofs:** `routeRenders` declares a route whose intended behaviour is to render a component for an exception, so that it can be proven without ever activating.

### Fixed

- **A primitive declared in a component factory no longer subscribes the component:** creating it read reactive values under the render of the factory, which then ran again and declared it again. A `query` or an `asyncProcess` reloaded without end, a `state` lost its value on every update, a `mutation` lost its outcome and a `streamSignal` opened a new stream. Services were not affected. Reading the primitive in that factory still runs it again, see **Breaking changes**.
- `insertSelect` threw a `ReferenceError` outside a browser (SSR, terminal, text and test hosts), and recorded `.state` instead of `<name>.state` in traces.
- An exception raised by a `craftGen` program in `params` or `method` threw instead of reaching the resource.
- Generator loaders: with `methodSchema` or `paramsSchema`, with an `identifier`, or returning a `craftException` themselves, they lost their value type, exceptions or requirements, or did not compile.
- Form members exposed with `craftExpose` were typed `never` through the service shortcut, and a settled member read through a shortcut lost its exception codes.
- Route providers holding a Craft service resolved to `any`, which hid missing providers and could end in TS2589.
- `state` with a configuration typed `any` was typed as an error; `AsEffect` projected every program's errors as `never`.
- A `renderComponent(...)` answer from a route exception handler could loop forever.
- A child route could read the guard data of its parent before it was published.
- Controlled inputs no longer lose IME composition, and a `select` keeps its value when its options arrive later.
- A throwing watcher no longer aborts the others.
- `stackedSource` no longer writes `console.log` on every `set`.
- ESLint autofixes of `global-exception-registry-match` and `prefer-relative-heading` produce code that compiles; `require-interactive-local-name` only checks helpers imported from `@craft-ts/component`; `e2e-session-contract` no longer reads `regex.test()` as a test; `prefer-insert-deep-yieldable` leaves `craftComputed` alone.

### Type checking

- **Global exception registry:** `CraftGlobalHandledException` and `injectCraftGlobalError` take the registry as a type parameter, defaulting to `CraftGlobalExceptionRegistry`. Declaring them no longer reads the registry entries, each of which names `typeof <routes>`: checking the library file used to infer the application's whole `craftRoutes(...)` call. Code that consumes the union is unchanged.
- **Route lists:** the routing guide recommends exporting the compiled list with an explicit type (`export const appRouteList: readonly CraftCompiledRoute[] = appRoutes.toRoutes()`) and mounting it in the app config, so the config does not infer the route collection a second time. The demo does it.
- On the demo, the two changes take the type check from 27.8 to 17.8 million instantiations (TypeScript 7.0.2), and the slowest file from 9.2 to 4.0 s.
- **Silent compiler limits:** `npm run type-limits` type-checks the demo with a trace and fails when the check hits the instantiation or union cross-product limit, which TypeScript skips without a diagnostic, or when deep comparisons that give up (`recursiveTypeRelatedTo`) exceed a ceiling. The demo is at 0, 0 and 599 (the ceiling is 690; it was 703 before this release).
- **Services with many dependencies:** the dependency map of a service is built by one mapped type over the union of what it yields, instead of a fold over `UnionToTuple` of that union. The fold was quadratic and nested one deferred merge per yielded service: a component using a service that yields about twenty-five services to provide failed with TS2589 and its DI proof read "contract could not be computed". The budget gains a scenario with forty. The nested tree used by the test helpers (`setupCraftServiceTest`) is unchanged.
- **Component tests check their providers:** `renderCraftComponent(Component, { providers })` refuses at compile time a test that leaves a service of the component unprovided, and names it (`'services to provide': 'Audit'`). The services the component provides itself through `withProviders` are taken into account; only a fixed list proves a service. A component typed by hand or cast to `never` is not checked. `CraftComponentMissingProviders<Component, Providers>` gives the same list. `ProvidedServiceNames` is exported from `@craft-ts/core` and stops unfolding the recursive `CraftServiceProvider` type, which hit TS2589 on a provider typed as `CraftServiceProvider`.
- **One DI proof per route file:** `ValidateCascadeRoutesFile` matches a `craftComponent` input (a yieldable reader) with the path params and data of its route by the value it reads. It used to compare the generator itself, so every such input was reported as unprovided and the proof could not be used on Craft components. It also visits the routes with a mapped type instead of a recursion that hit TS2589 around 200 routes; `npm run type-budget` now checks a file of 200 routes. The demo proves `app.routes.ts` and `effect-ui.routes.ts` with one alias each instead of 57 hand-written `CanRun<RouteCheckedDI<…>>`, which also listed route providers by hand.

### Lint and architecture verdicts

A project that upgrades can fail a check that passed.

- **New errors in the ESLint `recommended` preset:** `no-attempt-params-replay`, `no-component-primitive-read`, `no-dead-abort-check-in-query-loader`, `no-external-state-mutator`, `no-multiple-source-emissions`, `no-positional-form-binding-in-keyed-row`, `no-yield-star-nullish-fallback`, `prefer-boundary-shortcut` (autofix), `require-craft-fields-in-submitted-forms` and `server-function-client-match`. `prefer-insert-state-react-on-mutation` and `require-child-route-mount-check` (autofix) become errors.
- **Wider rules:** `require-primitive-context` refuses a primitive other than `state` declared inside an insertion (declare it in the service, and cache by key with `identifier` and `insertQueryCache`); `no-mirrored-resource-value` also reports a state that copies a mutation or query value through a reaction.
- **New warnings:** `require-listener-cleanup`, `no-mutation-bound-to-state` and `no-event-started-timer`. A `plainFrontend` preset adds `no-effect-import-in-frontend`.

### Repository (contributors)

- ESLint forbids bare browser globals (`no-restricted-globals`) in the libraries.
- CI runs `npm run eslint:globs`, which fails on an ESLint glob that matches nothing under `nx lint`, and on a source file no lint target reads. Lint targets cover their whole project, and a change of lint rules invalidates their cache.
- The tests of `libs/core` run in the `node` environment: a spec that needs a DOM declares `// @vitest-environment jsdom`.

## 0.13.0 (2026-12-09)

### ⚠️ Breaking changes

Upgrade all `@craft-ts/*` packages together. The full guide is "Upgrading to 0.13" in the documentation (`resources/migration`).

- **Insertions** are generators that yield what they expose; returning an object throws. Run `craft-migrate-insertions --write`.
- **Components:** `craftComponent(name, template)` takes no configuration. Use `.pipe(withProviders(() => [...]))`; `craft-migrate-components` handles the simple cases.
- **`seals` / `seal()`** → `assertContextSatisfied(node)`. Only an ancestor now satisfies `requires(...)`.
- **`projection<Contract>()`** is removed → `RequiredContent` / `KeyedComponentNode`.
- **AI tooling** moved to `@craft-ts/ai` (`craftAiLauncherPosition` from `@craft-ts/ai/style`); the other AI exports are removed.
- **`attest review`** now needs `@craft-ts/ai` installed (optional peer of `@craft-ts/style-testing`).
- **Core entry points:** test helpers → `@craft-ts/core/testing`; dev tools → `@craft-ts/core/devtools` (was `/dev-tools`); `ɵ` hooks → `@craft-ts/core/internal`.
- **Server functions and adapters** → `@craft-ts/core/server`; `effect` is an optional peer.
- **Renames:** `provideAppInitializer` / `APP_INITIALIZER` → `provideAppStart`; `EnvironmentProviders` → `CraftProviders`; `ɵInjector` / `ɵEnvironmentInjector` → `CraftInjector`; `ɵrunInInjectionContext` → `runInCraftContext`; `ɵisCraftDevMode` → `isCraftDevMode`.
- **Removed:** `collectActivatedRouteProps` (use `collectMatchProps`); `source$().preserveLastValue()` (use `{ replay: 1 }`); route `componentDeps`; `CRAFT_REPLAY_HOVER_ATTRIBUTE` (use `CRAFT_REPLAY_STATE_ATTRIBUTES.hover`); `setupTestingService`; the style helpers `scrollAxisLock` and `windowDrag`.
- **`source$` / `on$`:** `value()` updates before subscribers run; a throwing subscriber no longer blocks the others; later emits after the owner is destroyed are ignored; stream failures go to Craft's error handler.
- **Style:** no `@craft-ts/core` peer; `CRAFT_CHANNELS` / `CRAFT_REQUIREMENT` are string keys.
- **Visual attestation:** pages must declare `scenarios`; the `review-attest` `template` flag is removed.
- **SSR:** call `registerCraftSyncTemplateFlush` in an injection context or pass an injector; boundary ids restart at 0 per application.
- **Dev tools:** no Angular peers or `ts-node`; `typescript >=6` is a peer. Libraries are now compiled with TypeScript 7.
- **Registry MCP:** the 16 `registry.<kind>.<op>` tools → `registry.resource`; `CRAFT_REGISTRY_LEGACY_TOOLS=1` restores the old names.

### 🚀 Features

- ⚠️ **ai:** move the AI tooling out of core and component into @craft-ts/ai ([9178743f](https://github.com/craft-ts/craft-ts/commit/9178743f))
- **component:** add withDynamicProviders and its stable-provider lint warning ([4e75c315](https://github.com/craft-ts/craft-ts/commit/4e75c315))
- ⚠️ **core:** insertions expose what they yield ([92d029fc](https://github.com/craft-ts/craft-ts/commit/92d029fc))
- ⚠️ **core:** make source$ a hot CraftStream shared with @craft-ts/stream ([ef9b342b](https://github.com/craft-ts/craft-ts/commit/ef9b342b))
- **demo-ecommerce:** add an end-to-end agent debugging demo ([73303660](https://github.com/craft-ts/craft-ts/commit/73303660))
- **devtools:** add a browser DevTools extension for CraftTS apps ([70cf3c0e](https://github.com/craft-ts/craft-ts/commit/70cf3c0e))
- **guided-resume:** implement live-testing recommendations ([f9425361](https://github.com/craft-ts/craft-ts/commit/f9425361))
- **log-mcp:** code mode for guided resume (session.execute, recipe.compose) ([9c8aacac](https://github.com/craft-ts/craft-ts/commit/9c8aacac))
- ⚠️ **style:** make @craft-ts/style and style attestation usable without the CraftTS renderer ([93b74807](https://github.com/craft-ts/craft-ts/commit/93b74807))
- **ui:** publish @craft-ts/ui ([2dec88ae](https://github.com/craft-ts/craft-ts/commit/2dec88ae))

### 🩹 Fixes

- ⚠️ release what we publish, keep effect out of @craft-ts/core ([98aab7d9](https://github.com/craft-ts/craft-ts/commit/98aab7d9))
- clear the failing CI and behaviour checks on main ([f09acd1c](https://github.com/craft-ts/craft-ts/commit/f09acd1c))
- align the docs, template converter and same-file rule with craftComponent(name, template) ([c9a3c8f5](https://github.com/craft-ts/craft-ts/commit/c9a3c8f5))
- build referenced declarations before the ui, docs-ui and dashboard typechecks ([82240133](https://github.com/craft-ts/craft-ts/commit/82240133))
- make the published packages, exported demos and starters installable ([a03f2659](https://github.com/craft-ts/craft-ts/commit/a03f2659))
- **component:** verify DOM selectors on projected content ([20aaac75](https://github.com/craft-ts/craft-ts/commit/20aaac75))
- **component:** let a layout's providers answer the content put in its slot ([d20a6051](https://github.com/craft-ts/craft-ts/commit/d20a6051))
- **component:** block backslash protocol-relative URLs, keep comments closed and hydrate missing nodes in place ([75730ddc](https://github.com/craft-ts/craft-ts/commit/75730ddc))
- **component:** stop a template binding whose first evaluation throws ([19a85b7e](https://github.com/craft-ts/craft-ts/commit/19a85b7e))
- **component:** stop the component render effect after an initial render failure ([0225a8c5](https://github.com/craft-ts/craft-ts/commit/0225a8c5))
- **core:** build a yielded service outside its consumer's tracking ([2c06bc59](https://github.com/craft-ts/craft-ts/commit/2c06bc59))
- ⚠️ **core:** keep SSR runtime registries on each application's root injector ([e02bc84b](https://github.com/craft-ts/craft-ts/commit/e02bc84b))
- ⚠️ **core:** let libraries built on Craft emit their declarations ([0b8f989f](https://github.com/craft-ts/craft-ts/commit/0b8f989f))
- **core:** re-export the component brand keys as types ([d1c7ae15](https://github.com/craft-ts/craft-ts/commit/d1c7ae15))
- **core:** write CraftFieldDirective state classes through the renderer ([074a08ed](https://github.com/craft-ts/craft-ts/commit/074a08ed))
- **core:** write CraftFieldDirective control state through the renderer ([76329375](https://github.com/craft-ts/craft-ts/commit/76329375))
- **core:** keep a source$ in its service's type once its payload is typed ([38ebeb8f](https://github.com/craft-ts/craft-ts/commit/38ebeb8f))
- **dev-tools:** create the starter i18n runtime per application ([4604e3e0](https://github.com/craft-ts/craft-ts/commit/4604e3e0))
- **dev-tools:** let a fresh starter pass its own lint and architecture checks ([091ca90e](https://github.com/craft-ts/craft-ts/commit/091ca90e))
- **guided-resume:** make live recipe authoring work on apps without a registry bridge ([d0ce08cd](https://github.com/craft-ts/craft-ts/commit/d0ce08cd))
- **guided-resume:** address the review of the live-recipe PR ([6345c2d3](https://github.com/craft-ts/craft-ts/commit/6345c2d3))
- **render:** discharge context obligations only at ancestors ([43deb9b9](https://github.com/craft-ts/craft-ts/commit/43deb9b9))

### 🔥 Performance

- **component:** release detached subtrees without removing their nodes one by one ([ac11449f](https://github.com/craft-ts/craft-ts/commit/ac11449f))

### ⚠️ Breaking Changes

- **core:** let libraries built on Craft emit their declarations ([0b8f989f](https://github.com/craft-ts/craft-ts/commit/0b8f989f))
- **core:** make source$ a hot CraftStream shared with @craft-ts/stream ([ef9b342b](https://github.com/craft-ts/craft-ts/commit/ef9b342b))
  source$ emit updates value() before notifying; a throwing
  subscriber no longer prevents later ones (error rethrown afterwards); source$
  completes its subscribers when its owner is destroyed and ignores later emits;
  on$ callbacks on sources run in the host craft context and returned
  generators are driven; on$ reports stream failures to CraftErrorHandler instead
  of throwing into the producer; the CraftStream carrier moved to
  @craft-ts/core/internal (still re-exported by @craft-ts/stream); the pipe
  generator now writes libs/core/src/lib/stream-kernel/craft-stream-pipe.generated.ts.
- **ai:** move the AI tooling out of core and component into @craft-ts/ai ([9178743f](https://github.com/craft-ts/craft-ts/commit/9178743f))
  @craft-ts/core and @craft-ts/component no longer export any
  AI symbol. Import provideSendContextToAi, provideCraftDebugSessionCapture,
  provideCraftDebugReplayBridge, provideCraftGuidedResume(Chat) and the other
  remaining names from @craft-ts/ai, and craftAiLauncherPosition from
  @craft-ts/ai/style. The other AI exports are removed.
- **core:** keep SSR runtime registries on each application's root injector ([e02bc84b](https://github.com/craft-ts/craft-ts/commit/e02bc84b))
  registerCraftSyncTemplateFlush registers into the application
  of the given injector (default: the current injection context) and must be
  called inside one; boundary ids now restart at 0 for every application.
  The SSR guide lists what stays process-wide on purpose: definitions and
  registries filled at import time, weak or capped caches, retried dynamic
  imports, and browser-only debug tooling.
- **style:** make @craft-ts/style and style attestation usable without the CraftTS renderer ([93b74807](https://github.com/craft-ts/craft-ts/commit/93b74807))
  CRAFT_CHANNELS and CRAFT_REQUIREMENT are now string-literal
  keys instead of unique symbols, and @craft-ts/style no longer has a peer
  dependency on @craft-ts/core.
- release what we publish, keep effect out of @craft-ts/core ([98aab7d9](https://github.com/craft-ts/craft-ts/commit/98aab7d9))
  server-function APIs are imported from @craft-ts/core/server.
- **core:** insertions expose what they yield ([92d029fc](https://github.com/craft-ts/craft-ts/commit/92d029fc))
  an insertion must be a generator function that yields what
  it exposes. An insertion returning an object (arrow or `return { … }`) now
  throws at creation and is a type error. Run `craft-migrate-insertions --write`
  to migrate; see guide/migration/insertions-yield.

### ❤️ Thank You

- Claude Opus 5.5
- Romain

## 0.12.0 (2026-11-30)

### 🚀 Features

- combine declarative Craft examples and migration guidance ([3760730cb](https://github.com/craft-ts/craft-ts/commit/3760730cb))
- **component:** swappable render hosts, a text host and a terminal app ([21f0490f0](https://github.com/craft-ts/craft-ts/commit/21f0490f0))
- **demo:** add an Effect UI section rewritten the Craft way ([b49083536](https://github.com/craft-ts/craft-ts/commit/b49083536))
- **demo:** add effect-ui-direct, the Effect UI examples written declaratively ([ab3f2e874](https://github.com/craft-ts/craft-ts/commit/ab3f2e874))
- **dev-tools:** add the declarative ESLint preset ([71aa477ec](https://github.com/craft-ts/craft-ts/commit/71aa477ec))

### 🩹 Fixes

- clear the 0.12.0 release gates ([3dba10963](https://github.com/craft-ts/craft-ts/commit/3dba10963))
- **component:** address the review of the render hosts ([4f9ee7462](https://github.com/craft-ts/craft-ts/commit/4f9ee7462))
- **core:** give asyncProcess insertions cancelLoading and reload ([c259d029e](https://github.com/craft-ts/craft-ts/commit/c259d029e))
- **core:** execute on$ stream callbacks in their declaring injector ([85689777b](https://github.com/craft-ts/craft-ts/commit/85689777b))
- **deps:** sync package-lock.json with the 0.11.5 manifests ([bb61e43e8](https://github.com/craft-ts/craft-ts/commit/bb61e43e8))
- **release:** run the affected test suites one at a time ([3aa4fe283](https://github.com/craft-ts/craft-ts/commit/3aa4fe283))
- **tools:** give the demo contrast analysis an 8 GB heap ([577057872](https://github.com/craft-ts/craft-ts/commit/577057872))

### ❤️ Thank You

- Claude Opus 5.5
- Claude Sonnet 5.5
- Romain

## 0.11.5 (2026-11-26)

### 🚀 Features

- **component:** add sealComponent to keep a component's contracts without its template tree ([ae6cf6978](https://github.com/craft-ts/craft-ts/commit/ae6cf6978))
- **component,dev-tools:** load a deferred component by naming its module export with pick ([1a4379343](https://github.com/craft-ts/craft-ts/commit/1a4379343))
- **dev-tools:** report components typed by hand with CraftComponent<…> ([46b899d45](https://github.com/craft-ts/craft-ts/commit/46b899d45))

### 🩹 Fixes

- **component,core:** close the template-test escape hatch and name degraded contracts ([bf7a37d01](https://github.com/craft-ts/craft-ts/commit/bf7a37d01))
- **core:** keep query types when a pipe contains a mutation reaction ([48f2eb1bb](https://github.com/craft-ts/craft-ts/commit/48f2eb1bb))
- **core:** skip routes with no component in ValidateCascadeRoutesFile ([3e3d9272b](https://github.com/craft-ts/craft-ts/commit/3e3d9272b))
- **core,component:** fail DI proofs closed when a component contract is lost ([848a6723d](https://github.com/craft-ts/craft-ts/commit/848a6723d))
- **dashboard:** find replay elements without the CSS global ([3d44dab92](https://github.com/craft-ts/craft-ts/commit/3d44dab92))
- **demo:** seal ControlRoom instead of typing it by hand ([01042332a](https://github.com/craft-ts/craft-ts/commit/01042332a))

### ❤️ Thank You

- Romain

## 0.11.4 (2026-11-25)

### 🚀 Features

- **core:** add identifier query insertions ([2b6f511b2](https://github.com/craft-ts/craft-ts/commit/2b6f511b2))
- **core,dev-tools:** add craftLiteral and let require-i18n-text accept marked technical values ([#49](https://github.com/craft-ts/craft-ts/issues/49))
- **dev-tools:** reject component inputs named like host DOM properties or events ([#39](https://github.com/craft-ts/craft-ts/issues/39))

### 🩹 Fixes

- **component:** reject node directives piped onto non-element nodes ([#38](https://github.com/craft-ts/craft-ts/issues/38))
- **core:** fall back to getRandomValues when crypto.randomUUID is missing ([#42](https://github.com/craft-ts/craft-ts/issues/42))
- **core:** resolve the log server URL lazily so provideCraftDevTools no longer breaks bootstrapCraft ([#41](https://github.com/craft-ts/craft-ts/issues/41))
- **core:** seal component dependency contracts at component boundaries ([#40](https://github.com/craft-ts/craft-ts/issues/40))
- **dev-tools:** declare aria-query as a dependency of the ESLint rules ([#37](https://github.com/craft-ts/craft-ts/issues/37))
- **dev-tools:** resolve graph reads by TypeScript symbol, not by name ([#43](https://github.com/craft-ts/craft-ts/issues/43))
- **dev-tools:** accept NodeNext style imports that resolve to typed style modules ([#47](https://github.com/craft-ts/craft-ts/issues/47))
- **dev-tools:** only check event bindings in require-craft-method-for-yieldable-callback ([#50](https://github.com/craft-ts/craft-ts/issues/50))
- **dev-tools:** ignore \_-prefixed arguments in the generated no-unused-vars rule ([#45](https://github.com/craft-ts/craft-ts/issues/45))
- **dev-tools:** only suggest moving a dependency into a craftComputed that accepts it ([#44](https://github.com/craft-ts/craft-ts/issues/44))
- **dev-tools:** accept a bound i18n translator read in a craftComputed when its type proves it pure ([#46](https://github.com/craft-ts/craft-ts/issues/46))
- **dev-tools:** explain no-raw-class refusals of external /style entries and point to a local CraftTS adapter ([#51](https://github.com/craft-ts/craft-ts/issues/51))
- **dev-tools:** associate labels with every HTML labelable element and name controls from their label ([#52](https://github.com/craft-ts/craft-ts/issues/52))
- **dev-tools:** only count text siblings as composition in no-i18n-composition children arrays ([#53](https://github.com/craft-ts/craft-ts/issues/53))
- **dev-tools:** report mutation-react-on per mutation so a waiver can target one primitive ([#56](https://github.com/craft-ts/craft-ts/issues/56))
- **replay:** capture transport definitions in initializer ([c56054bcf](https://github.com/craft-ts/craft-ts/commit/c56054bcf))
- **replay:** surface replay transport injection errors and cover custom adapter replay ([#57](https://github.com/craft-ts/craft-ts/issues/57))
- **style:** default the evaluation alias of @craft-ts/style to the installed package entry ([#36](https://github.com/craft-ts/craft-ts/issues/36))
- **style,dev-tools:** guide undeclared CSS variable reads to the host's style contract or an adapter ([#55](https://github.com/craft-ts/craft-ts/issues/55))

### ❤️ Thank You

- Romain

## 0.11.3 (2026-11-21)

### 🚀 Features

- **style:** add testable upper container bounds, focus-visible and ARIA state axes
- **dev-tools:** guide agents from transition action errors to declarative machine handling
- **component:** render owned portals with SSR and hydration ([5d7c1fd33](https://github.com/craft-ts/craft-ts/commit/5d7c1fd33))
- **core:** hide raw reactive reader API ([8e1fa7996](https://github.com/craft-ts/craft-ts/commit/8e1fa7996))
- **demo:** add a control room page to measure large interactive pages ([682e4eddb](https://github.com/craft-ts/craft-ts/commit/682e4eddb))

### 🩹 Fixes

- restore Effect teardown and demo collection interactions ([35dafc70b](https://github.com/craft-ts/craft-ts/commit/35dafc70b))
- align service shortcuts, field bindings, testing registers and SDK awaits ([8f960c4d8](https://github.com/craft-ts/craft-ts/commit/8f960c4d8))
- clear lint and release gates ([8b4464dc7](https://github.com/craft-ts/craft-ts/commit/8b4464dc7))
- align docs snippet with Craft lint rules ([6da20ec52](https://github.com/craft-ts/craft-ts/commit/6da20ec52))
- stabilize release test fixtures ([2843a331d](https://github.com/craft-ts/craft-ts/commit/2843a331d))
- **architecture:** retain event ownership through component outputs and action aliases ([455d2d04d](https://github.com/craft-ts/craft-ts/commit/455d2d04d))
- **ci:** synchronize the npm lockfile for clean installs ([df08e18fb](https://github.com/craft-ts/craft-ts/commit/df08e18fb))
- **ci:** keep standalone benchmark configs out of Vitest inference ([a0183782b](https://github.com/craft-ts/craft-ts/commit/a0183782b))
- **ci:** align Nx package-manager detection with npm installs ([628ef6e36](https://github.com/craft-ts/craft-ts/commit/628ef6e36))
- **ci:** bound graph memory and retain shadowed binding identities ([1291085a6](https://github.com/craft-ts/craft-ts/commit/1291085a6))
- **component:** preserve the injector for scalar match sources ([51a8ce207](https://github.com/craft-ts/craft-ts/commit/51a8ce207))
- **component:** render typed SVG nodes with native namespaces ([fedbdad6c](https://github.com/craft-ts/craft-ts/commit/fedbdad6c))
- **core:** stop teardown loads and forward provided-service shortcut arguments ([d61231e84](https://github.com/craft-ts/craft-ts/commit/d61231e84))
- **dashboard:** read bridge values and restore replay page loading ([4206f33e4](https://github.com/craft-ts/craft-ts/commit/4206f33e4))
- **demo:** give interactions distinct actions and cover the control room route ([d923ba5c8](https://github.com/craft-ts/craft-ts/commit/d923ba5c8))
- **i18n:** align cardinal plurals and generated catalogues with CLDR ([636f151cf](https://github.com/craft-ts/craft-ts/commit/636f151cf))
- **testing:** observe prepared HTTP requests without executing them twice ([5fe7995dd](https://github.com/craft-ts/craft-ts/commit/5fe7995dd))

### 🔥 Performance

- **component:** create renderer effects through a direct EffectRef entry ([276768127](https://github.com/craft-ts/craft-ts/commit/276768127))
- **component:** keep renderer-only reactive data in private cells ([87cacc829](https://github.com/craft-ts/craft-ts/commit/87cacc829))
- **component:** reuse a component's HostName/HostTagList declarations ([a7aa64d9c](https://github.com/craft-ts/craft-ts/commit/a7aa64d9c))
- ⚠️ **component:** run a component's template again only when it has to ([3294ef423](https://github.com/craft-ts/craft-ts/commit/3294ef423))
- **core:** run plain craftEffect bodies without a dedicated scope ([eb77f743a](https://github.com/craft-ts/craft-ts/commit/eb77f743a))
- **core:** share the standard environment injector declarations ([5eb83a0a3](https://github.com/craft-ts/craft-ts/commit/5eb83a0a3))
- **core:** resolve useValue records through one shared method ([1bf9f8b37](https://github.com/craft-ts/craft-ts/commit/1bf9f8b37))
- **core:** allocate an injector's default cache and children on demand ([c735d48b9](https://github.com/craft-ts/craft-ts/commit/c735d48b9))
- **core:** skip the driver for an empty target wrapper chain ([cf67b8548](https://github.com/craft-ts/craft-ts/commit/cf67b8548))
- **core:** extend a runtime-built identity's hydration key ([45fef441f](https://github.com/craft-ts/craft-ts/commit/45fef441f))
- **core:** stop inscribing the empty target release ([7eff125f8](https://github.com/craft-ts/craft-ts/commit/7eff125f8))
- **core,component:** do the renderer's bookkeeping when it is asked for ([62f07669f](https://github.com/craft-ts/craft-ts/commit/62f07669f))
- **core,component:** read a forNode item without a generator object ([3f4ed1a92](https://github.com/craft-ts/craft-ts/commit/3f4ed1a92))
- **core,component:** resolve an absent optional service without an error ([ef10ac475](https://github.com/craft-ts/craft-ts/commit/ef10ac475))

### ⚠️ Breaking Changes

- **component:** run a component's template again only when it has to ([3294ef423](https://github.com/craft-ts/craft-ts/commit/3294ef423))
  a template that relied on running again at every render of
  its parent to read a non-reactive value (a module variable, a clock) is no
  longer refreshed by it. A composed component whose inputs and host properties
  are unchanged no longer rebuilds its injector when its parent renders.
  The effects of an updated component are no longer destroyed and recreated,
  so the effect reports read after a sequence of actions are the same ones in
  another order. runtime-only.mjs gets RUNTIME_ONLY_EXERCISED_ORDER_MAY_CHANGE
  to compare them as a set.

### ❤️ Thank You

- Claude Fable 5.2
- Claude Opus 5.5
- Romain

## 0.11.14 (2026-11-20)

### 🚀 Features

- **component:** render owned portals with SSR and hydration ([5d7c1fd33](https://github.com/craft-ts/craft-ts/commit/5d7c1fd33))
- **core:** hide raw reactive reader API ([8e1fa7996](https://github.com/craft-ts/craft-ts/commit/8e1fa7996))
- **demo:** add a control room page to measure large interactive pages ([682e4eddb](https://github.com/craft-ts/craft-ts/commit/682e4eddb))

### 🩹 Fixes

- restore Effect teardown and demo collection interactions ([35dafc70b](https://github.com/craft-ts/craft-ts/commit/35dafc70b))
- align service shortcuts, field bindings, testing registers and SDK awaits ([8f960c4d8](https://github.com/craft-ts/craft-ts/commit/8f960c4d8))
- clear lint and release gates ([8b4464dc7](https://github.com/craft-ts/craft-ts/commit/8b4464dc7))
- align docs snippet with Craft lint rules ([6da20ec52](https://github.com/craft-ts/craft-ts/commit/6da20ec52))
- stabilize release test fixtures ([2843a331d](https://github.com/craft-ts/craft-ts/commit/2843a331d))
- **architecture:** retain event ownership through component outputs and action aliases ([455d2d04d](https://github.com/craft-ts/craft-ts/commit/455d2d04d))
- **ci:** synchronize the npm lockfile for clean installs ([df08e18fb](https://github.com/craft-ts/craft-ts/commit/df08e18fb))
- **ci:** keep standalone benchmark configs out of Vitest inference ([a0183782b](https://github.com/craft-ts/craft-ts/commit/a0183782b))
- **ci:** align Nx package-manager detection with npm installs ([628ef6e36](https://github.com/craft-ts/craft-ts/commit/628ef6e36))
- **ci:** bound graph memory and retain shadowed binding identities ([1291085a6](https://github.com/craft-ts/craft-ts/commit/1291085a6))
- **component:** preserve the injector for scalar match sources ([51a8ce207](https://github.com/craft-ts/craft-ts/commit/51a8ce207))
- **component:** render typed SVG nodes with native namespaces ([fedbdad6c](https://github.com/craft-ts/craft-ts/commit/fedbdad6c))
- **core:** stop teardown loads and forward provided-service shortcut arguments ([d61231e84](https://github.com/craft-ts/craft-ts/commit/d61231e84))
- **dashboard:** read bridge values and restore replay page loading ([4206f33e4](https://github.com/craft-ts/craft-ts/commit/4206f33e4))
- **demo:** give interactions distinct actions and cover the control room route ([d923ba5c8](https://github.com/craft-ts/craft-ts/commit/d923ba5c8))
- **i18n:** align cardinal plurals and generated catalogues with CLDR ([636f151cf](https://github.com/craft-ts/craft-ts/commit/636f151cf))
- **testing:** observe prepared HTTP requests without executing them twice ([5fe7995dd](https://github.com/craft-ts/craft-ts/commit/5fe7995dd))

### 🔥 Performance

- **component:** create renderer effects through a direct EffectRef entry ([276768127](https://github.com/craft-ts/craft-ts/commit/276768127))
- **component:** keep renderer-only reactive data in private cells ([87cacc829](https://github.com/craft-ts/craft-ts/commit/87cacc829))
- **component:** reuse a component's HostName/HostTagList declarations ([a7aa64d9c](https://github.com/craft-ts/craft-ts/commit/a7aa64d9c))
- ⚠️ **component:** run a component's template again only when it has to ([3294ef423](https://github.com/craft-ts/craft-ts/commit/3294ef423))
- **core:** run plain craftEffect bodies without a dedicated scope ([eb77f743a](https://github.com/craft-ts/craft-ts/commit/eb77f743a))
- **core:** share the standard environment injector declarations ([5eb83a0a3](https://github.com/craft-ts/craft-ts/commit/5eb83a0a3))
- **core:** resolve useValue records through one shared method ([1bf9f8b37](https://github.com/craft-ts/craft-ts/commit/1bf9f8b37))
- **core:** allocate an injector's default cache and children on demand ([c735d48b9](https://github.com/craft-ts/craft-ts/commit/c735d48b9))
- **core:** skip the driver for an empty target wrapper chain ([cf67b8548](https://github.com/craft-ts/craft-ts/commit/cf67b8548))
- **core:** extend a runtime-built identity's hydration key ([45fef441f](https://github.com/craft-ts/craft-ts/commit/45fef441f))
- **core:** stop inscribing the empty target release ([7eff125f8](https://github.com/craft-ts/craft-ts/commit/7eff125f8))
- **core,component:** do the renderer's bookkeeping when it is asked for ([62f07669f](https://github.com/craft-ts/craft-ts/commit/62f07669f))
- **core,component:** read a forNode item without a generator object ([3f4ed1a92](https://github.com/craft-ts/craft-ts/commit/3f4ed1a92))
- **core,component:** resolve an absent optional service without an error ([ef10ac475](https://github.com/craft-ts/craft-ts/commit/ef10ac475))

### ⚠️ Breaking Changes

- **component:** run a component's template again only when it has to ([3294ef423](https://github.com/craft-ts/craft-ts/commit/3294ef423))
  a template that relied on running again at every render of
  its parent to read a non-reactive value (a module variable, a clock) is no
  longer refreshed by it. A composed component whose inputs and host properties
  are unchanged no longer rebuilds its injector when its parent renders.
  The effects of an updated component are no longer destroyed and recreated,
  so the effect reports read after a sequence of actions are the same ones in
  another order. runtime-only.mjs gets RUNTIME_ONLY_EXERCISED_ORDER_MAY_CHANGE
  to compare them as a set.

### ❤️ Thank You

- Claude Fable 5.2
- Claude Opus 5.5
- Romain

## 0.11.2 (2026-11-19)

### 🚀 Features

- **component:** render owned portals with SSR and hydration ([5d7c1fd33](https://github.com/craft-ts/craft-ts/commit/5d7c1fd33))
- **core:** hide raw reactive reader API ([8e1fa7996](https://github.com/craft-ts/craft-ts/commit/8e1fa7996))
- **demo:** add a control room page to measure large interactive pages ([682e4eddb](https://github.com/craft-ts/craft-ts/commit/682e4eddb))

### 🩹 Fixes

- restore Effect teardown and demo collection interactions ([35dafc70b](https://github.com/craft-ts/craft-ts/commit/35dafc70b))
- align service shortcuts, field bindings, testing registers and SDK awaits ([8f960c4d8](https://github.com/craft-ts/craft-ts/commit/8f960c4d8))
- clear lint and release gates ([8b4464dc7](https://github.com/craft-ts/craft-ts/commit/8b4464dc7))
- align docs snippet with Craft lint rules ([6da20ec52](https://github.com/craft-ts/craft-ts/commit/6da20ec52))
- stabilize release test fixtures ([2843a331d](https://github.com/craft-ts/craft-ts/commit/2843a331d))
- **architecture:** retain event ownership through component outputs and action aliases ([455d2d04d](https://github.com/craft-ts/craft-ts/commit/455d2d04d))
- **ci:** synchronize the npm lockfile for clean installs ([df08e18fb](https://github.com/craft-ts/craft-ts/commit/df08e18fb))
- **ci:** keep standalone benchmark configs out of Vitest inference ([a0183782b](https://github.com/craft-ts/craft-ts/commit/a0183782b))
- **ci:** align Nx package-manager detection with npm installs ([628ef6e36](https://github.com/craft-ts/craft-ts/commit/628ef6e36))
- **ci:** bound graph memory and retain shadowed binding identities ([1291085a6](https://github.com/craft-ts/craft-ts/commit/1291085a6))
- **component:** preserve the injector for scalar match sources ([51a8ce207](https://github.com/craft-ts/craft-ts/commit/51a8ce207))
- **component:** render typed SVG nodes with native namespaces ([fedbdad6c](https://github.com/craft-ts/craft-ts/commit/fedbdad6c))
- **core:** stop teardown loads and forward provided-service shortcut arguments ([d61231e84](https://github.com/craft-ts/craft-ts/commit/d61231e84))
- **dashboard:** read bridge values and restore replay page loading ([4206f33e4](https://github.com/craft-ts/craft-ts/commit/4206f33e4))
- **demo:** give interactions distinct actions and cover the control room route ([d923ba5c8](https://github.com/craft-ts/craft-ts/commit/d923ba5c8))
- **i18n:** align cardinal plurals and generated catalogues with CLDR ([636f151cf](https://github.com/craft-ts/craft-ts/commit/636f151cf))
- **testing:** observe prepared HTTP requests without executing them twice ([5fe7995dd](https://github.com/craft-ts/craft-ts/commit/5fe7995dd))

### 🔥 Performance

- **component:** create renderer effects through a direct EffectRef entry ([276768127](https://github.com/craft-ts/craft-ts/commit/276768127))
- **component:** keep renderer-only reactive data in private cells ([87cacc829](https://github.com/craft-ts/craft-ts/commit/87cacc829))
- **component:** reuse a component's HostName/HostTagList declarations ([a7aa64d9c](https://github.com/craft-ts/craft-ts/commit/a7aa64d9c))
- ⚠️ **component:** run a component's template again only when it has to ([3294ef423](https://github.com/craft-ts/craft-ts/commit/3294ef423))
- **core:** run plain craftEffect bodies without a dedicated scope ([eb77f743a](https://github.com/craft-ts/craft-ts/commit/eb77f743a))
- **core:** share the standard environment injector declarations ([5eb83a0a3](https://github.com/craft-ts/craft-ts/commit/5eb83a0a3))
- **core:** resolve useValue records through one shared method ([1bf9f8b37](https://github.com/craft-ts/craft-ts/commit/1bf9f8b37))
- **core:** allocate an injector's default cache and children on demand ([c735d48b9](https://github.com/craft-ts/craft-ts/commit/c735d48b9))
- **core:** skip the driver for an empty target wrapper chain ([cf67b8548](https://github.com/craft-ts/craft-ts/commit/cf67b8548))
- **core:** extend a runtime-built identity's hydration key ([45fef441f](https://github.com/craft-ts/craft-ts/commit/45fef441f))
- **core:** stop inscribing the empty target release ([7eff125f8](https://github.com/craft-ts/craft-ts/commit/7eff125f8))
- **core,component:** do the renderer's bookkeeping when it is asked for ([62f07669f](https://github.com/craft-ts/craft-ts/commit/62f07669f))
- **core,component:** read a forNode item without a generator object ([3f4ed1a92](https://github.com/craft-ts/craft-ts/commit/3f4ed1a92))
- **core,component:** resolve an absent optional service without an error ([ef10ac475](https://github.com/craft-ts/craft-ts/commit/ef10ac475))

### ⚠️ Breaking Changes

- **component:** run a component's template again only when it has to ([3294ef423](https://github.com/craft-ts/craft-ts/commit/3294ef423))
  a template that relied on running again at every render of
  its parent to read a non-reactive value (a module variable, a clock) is no
  longer refreshed by it. A composed component whose inputs and host properties
  are unchanged no longer rebuilds its injector when its parent renders.
  The effects of an updated component are no longer destroyed and recreated,
  so the effect reports read after a sequence of actions are the same ones in
  another order. runtime-only.mjs gets RUNTIME_ONLY_EXERCISED_ORDER_MAY_CHANGE
  to compare them as a set.

### ❤️ Thank You

- Claude Fable 5.2
- Claude Opus 5.5
- Romain

## 0.11.1 (2026-11-19)

### 🚀 Features

- **component:** render owned portals with SSR and hydration ([5d7c1fd33](https://github.com/craft-ts/craft-ts/commit/5d7c1fd33))
- **core:** hide raw reactive reader API ([8e1fa7996](https://github.com/craft-ts/craft-ts/commit/8e1fa7996))
- **demo:** add a control room page to measure large interactive pages ([682e4eddb](https://github.com/craft-ts/craft-ts/commit/682e4eddb))

### 🩹 Fixes

- restore Effect teardown and demo collection interactions ([35dafc70b](https://github.com/craft-ts/craft-ts/commit/35dafc70b))
- align service shortcuts, field bindings, testing registers and SDK awaits ([8f960c4d8](https://github.com/craft-ts/craft-ts/commit/8f960c4d8))
- clear lint and release gates ([8b4464dc7](https://github.com/craft-ts/craft-ts/commit/8b4464dc7))
- align docs snippet with Craft lint rules ([6da20ec52](https://github.com/craft-ts/craft-ts/commit/6da20ec52))
- stabilize release test fixtures ([2843a331d](https://github.com/craft-ts/craft-ts/commit/2843a331d))
- **architecture:** retain event ownership through component outputs and action aliases ([455d2d04d](https://github.com/craft-ts/craft-ts/commit/455d2d04d))
- **ci:** synchronize the npm lockfile for clean installs ([df08e18fb](https://github.com/craft-ts/craft-ts/commit/df08e18fb))
- **ci:** keep standalone benchmark configs out of Vitest inference ([a0183782b](https://github.com/craft-ts/craft-ts/commit/a0183782b))
- **ci:** align Nx package-manager detection with npm installs ([628ef6e36](https://github.com/craft-ts/craft-ts/commit/628ef6e36))
- **ci:** bound graph memory and retain shadowed binding identities ([1291085a6](https://github.com/craft-ts/craft-ts/commit/1291085a6))
- **component:** preserve the injector for scalar match sources ([51a8ce207](https://github.com/craft-ts/craft-ts/commit/51a8ce207))
- **component:** render typed SVG nodes with native namespaces ([fedbdad6c](https://github.com/craft-ts/craft-ts/commit/fedbdad6c))
- **core:** stop teardown loads and forward provided-service shortcut arguments ([d61231e84](https://github.com/craft-ts/craft-ts/commit/d61231e84))
- **dashboard:** read bridge values and restore replay page loading ([4206f33e4](https://github.com/craft-ts/craft-ts/commit/4206f33e4))
- **demo:** give interactions distinct actions and cover the control room route ([d923ba5c8](https://github.com/craft-ts/craft-ts/commit/d923ba5c8))
- **i18n:** align cardinal plurals and generated catalogues with CLDR ([636f151cf](https://github.com/craft-ts/craft-ts/commit/636f151cf))
- **testing:** observe prepared HTTP requests without executing them twice ([5fe7995dd](https://github.com/craft-ts/craft-ts/commit/5fe7995dd))

### 🔥 Performance

- **component:** create renderer effects through a direct EffectRef entry ([276768127](https://github.com/craft-ts/craft-ts/commit/276768127))
- **component:** keep renderer-only reactive data in private cells ([87cacc829](https://github.com/craft-ts/craft-ts/commit/87cacc829))
- **component:** reuse a component's HostName/HostTagList declarations ([a7aa64d9c](https://github.com/craft-ts/craft-ts/commit/a7aa64d9c))
- ⚠️ **component:** run a component's template again only when it has to ([3294ef423](https://github.com/craft-ts/craft-ts/commit/3294ef423))
- **core:** run plain craftEffect bodies without a dedicated scope ([eb77f743a](https://github.com/craft-ts/craft-ts/commit/eb77f743a))
- **core:** share the standard environment injector declarations ([5eb83a0a3](https://github.com/craft-ts/craft-ts/commit/5eb83a0a3))
- **core:** resolve useValue records through one shared method ([1bf9f8b37](https://github.com/craft-ts/craft-ts/commit/1bf9f8b37))
- **core:** allocate an injector's default cache and children on demand ([c735d48b9](https://github.com/craft-ts/craft-ts/commit/c735d48b9))
- **core:** skip the driver for an empty target wrapper chain ([cf67b8548](https://github.com/craft-ts/craft-ts/commit/cf67b8548))
- **core:** extend a runtime-built identity's hydration key ([45fef441f](https://github.com/craft-ts/craft-ts/commit/45fef441f))
- **core:** stop inscribing the empty target release ([7eff125f8](https://github.com/craft-ts/craft-ts/commit/7eff125f8))
- **core,component:** do the renderer's bookkeeping when it is asked for ([62f07669f](https://github.com/craft-ts/craft-ts/commit/62f07669f))
- **core,component:** read a forNode item without a generator object ([3f4ed1a92](https://github.com/craft-ts/craft-ts/commit/3f4ed1a92))
- **core,component:** resolve an absent optional service without an error ([ef10ac475](https://github.com/craft-ts/craft-ts/commit/ef10ac475))

### ⚠️ Breaking Changes

- **component:** run a component's template again only when it has to ([3294ef423](https://github.com/craft-ts/craft-ts/commit/3294ef423))
  a template that relied on running again at every render of
  its parent to read a non-reactive value (a module variable, a clock) is no
  longer refreshed by it. A composed component whose inputs and host properties
  are unchanged no longer rebuilds its injector when its parent renders.
  The effects of an updated component are no longer destroyed and recreated,
  so the effect reports read after a sequence of actions are the same ones in
  another order. runtime-only.mjs gets RUNTIME_ONLY_EXERCISED_ORDER_MAY_CHANGE
  to compare them as a set.

### ❤️ Thank You

- Claude Fable 5.2
- Claude Opus 5.5
- Romain

## 0.11.0 (2026-11-11)

### 🚀 Features

- sessions:check, the suite base against head on this machine ([dc5616c62](https://github.com/craft-ts/craft-ts/commit/dc5616c62))
- sessions:check --approve, and approved changes pass the check ([6eda63227](https://github.com/craft-ts/craft-ts/commit/6eda63227))
- sessions:check --select writes the app's suite, and the check replays it ([81bd0dd9c](https://github.com/craft-ts/craft-ts/commit/81bd0dd9c))
- **attest,playwright-sessions:** approve the very difference a session shows ([d27d7a15f](https://github.com/craft-ts/craft-ts/commit/d27d7a15f))
- ⚠️ **component:** make forNode indexes reactive ([e135eeec9](https://github.com/craft-ts/craft-ts/commit/e135eeec9))
- **component:** replay with the state recomputed and the actions dispatched ([d119e90c2](https://github.com/craft-ts/craft-ts/commit/d119e90c2))
- **component:** replay a person's gestures, and the part of a session that finished ([4772db9d2](https://github.com/craft-ts/craft-ts/commit/4772db9d2))
- **component:** dispatch on the recorded selector when the Craft address is gone ([3ea30af45](https://github.com/craft-ts/craft-ts/commit/3ea30af45))
- **component:** follow a page reload in a replay, as a tab of its own ([59ae75ddb](https://github.com/craft-ts/craft-ts/commit/59ae75ddb))
- **component,log-server,dashboard:** a session ends after half an hour without input ([60bfb472d](https://github.com/craft-ts/craft-ts/commit/60bfb472d))
- **core:** name each invocation the way the behaviour catalog does ([2bb5b00c6](https://github.com/craft-ts/craft-ts/commit/2bb5b00c6))
- **core:** a shortcut call runs a method; craftExpose exposes it ([77e97f6a4](https://github.com/craft-ts/craft-ts/commit/77e97f6a4))
- **dashboard,playwright-sessions:** a tab of a replay in several is photographed alone ([cf90156ef](https://github.com/craft-ts/craft-ts/commit/cf90156ef))
- **debug-dashboard:** rework the replay dashboard UX and fix its links ([ec4545e1a](https://github.com/craft-ts/craft-ts/commit/ec4545e1a))
- **debug-dashboard:** rework UX and enforce lint rules ([825d26927](https://github.com/craft-ts/craft-ts/commit/825d26927))
- **debug-dashboard:** show which behaviours no test proves, and the sessions that ran them ([5fa70be1b](https://github.com/craft-ts/craft-ts/commit/5fa70be1b))
- **debug-dashboard:** write the e2e of a behaviour seen in a session ([d644ce4ce](https://github.com/craft-ts/craft-ts/commit/d644ce4ce))
- **debug-session-dashboard:** show an app's regression suite and replay its sessions ([866a0d095](https://github.com/craft-ts/craft-ts/commit/866a0d095))
- **debug-session-dashboard:** replay the whole suite from its page ([bfeb0a270](https://github.com/craft-ts/craft-ts/commit/bfeb0a270))
- **debug-session-dashboard:** approve a change from the Suite page ([e27cd5b52](https://github.com/craft-ts/craft-ts/commit/e27cd5b52))
- **debug-session-dashboard:** base and head side by side on the Suite page ([9fed459bc](https://github.com/craft-ts/craft-ts/commit/9fed459bc))
- **demo-ecommerce:** the week's promotion, counting down to its end ([85bbe2679](https://github.com/craft-ts/craft-ts/commit/85bbe2679))
- **dev-tools:** enforce yieldable state facades ([f9ce4459b](https://github.com/craft-ts/craft-ts/commit/f9ce4459b))
- **dev-tools:** compute the folder layout from imports and enforce it ([d97281b08](https://github.com/craft-ts/craft-ts/commit/d97281b08))
- **dev-tools:** owe a test for every user-triggerable behaviour ([81b1da134](https://github.com/craft-ts/craft-ts/commit/81b1da134))
- **dev-tools:** prove behaviours from e2e reference traces ([3f26ece75](https://github.com/craft-ts/craft-ts/commit/3f26ece75))
- **dev-tools:** prove behaviours from service and template tests ([144015a15](https://github.com/craft-ts/craft-ts/commit/144015a15))
- **dev-tools:** count a step as a proof only when an assertion follows it ([b08f8ae70](https://github.com/craft-ts/craft-ts/commit/b08f8ae70))
- **dev-tools:** break each proven behaviour and check its tests notice ([e0bb94b6d](https://github.com/craft-ts/craft-ts/commit/e0bb94b6d))
- **dev-tools:** finish lot 1 of the behaviour tests in every app ([1b2478c4a](https://github.com/craft-ts/craft-ts/commit/1b2478c4a))
- **dev-tools:** let template tests render the view they are given ([37d8f9873](https://github.com/craft-ts/craft-ts/commit/37d8f9873))
- **dev-tools:** compare the unit proofs with the base branch's ([e8a90faf1](https://github.com/craft-ts/craft-ts/commit/e8a90faf1))
- **dev-tools:** mutate the e2e tests too ([21047e9c9](https://github.com/craft-ts/craft-ts/commit/21047e9c9))
- **dev-tools:** ask every behaviour for its proof, the first time too ([7d6ea8fc6](https://github.com/craft-ts/craft-ts/commit/7d6ea8fc6))
- **graph-mcp:** name the recorded sessions a change touches ([666fbdb8d](https://github.com/craft-ts/craft-ts/commit/666fbdb8d))
- **graph-mcp:** export the relevant sessions; a stylesheet reaches every session ([05ef34f17](https://github.com/craft-ts/craft-ts/commit/05ef34f17))
- **log-server:** replay a session as the regression suite does, on request ([48d3d8636](https://github.com/craft-ts/craft-ts/commit/48d3d8636))
- **log-server:** replay a list of sessions as the suite does ([7d3df5a51](https://github.com/craft-ts/craft-ts/commit/7d3df5a51))
- **log-server:** leave out of the golden set the sessions the resume tooling opened, and those recorded before version 8 ([7ea5d7689](https://github.com/craft-ts/craft-ts/commit/7ea5d7689))
- **log-server:** serve the last check and approve a change through it ([954029569](https://github.com/craft-ts/craft-ts/commit/954029569))
- **log-server:** serve the pictures of the last check ([b4284316d](https://github.com/craft-ts/craft-ts/commit/b4284316d))
- **log-server:** some tabs of a session copied into a session of their own ([c3a953887](https://github.com/craft-ts/craft-ts/commit/c3a953887))
- **log-server,component:** closing the tab in use ends its session ([2b2f038ba](https://github.com/craft-ts/craft-ts/commit/2b2f038ba))
- **playwright-sessions:** replay a golden set and compare base and head ([22357d476](https://github.com/craft-ts/craft-ts/commit/22357d476))
- **playwright-sessions:** photograph the page a session without action opens on ([4b2559352](https://github.com/craft-ts/craft-ts/commit/4b2559352))
- **playwright-sessions:** the base replayed n times to tell the noise ([530b1dede](https://github.com/craft-ts/craft-ts/commit/530b1dede))
- **session-trace:** choose a golden set of recorded sessions by coverage ([56adfe253](https://github.com/craft-ts/craft-ts/commit/56adfe253))
- **sessions-check,log-server:** the sessions of an app's suite kept in the repository ([53ecc79b8](https://github.com/craft-ts/craft-ts/commit/53ecc79b8))

### 🩹 Fixes

- a session with no action replays to its end ([0a9e8ffd0](https://github.com/craft-ts/craft-ts/commit/0a9e8ffd0))
- **component:** record a call returning a Craft exception as failed ([39f926a4b](https://github.com/craft-ts/craft-ts/commit/39f926a4b))
- **component:** wait as long for an action's element when dispatching it ([a897f8cd2](https://github.com/craft-ts/craft-ts/commit/a897f8cd2))
- **component:** hold a replayed app's startup requests until its recorded answers arrive ([fdddbd65f](https://github.com/craft-ts/craft-ts/commit/fdddbd65f))
- **component:** keep every kept operation's result when cutting a session's end ([0ab77a350](https://github.com/craft-ts/craft-ts/commit/0ab77a350))
- **component:** wait for a state to land before calling a replay gap ([3c4999643](https://github.com/craft-ts/craft-ts/commit/3c4999643))
- **component,demo-ecommerce:** a replay gives Date the hour of the recording ([a5a84804f](https://github.com/craft-ts/craft-ts/commit/a5a84804f))
- **core:** prove a behaviour by what a user triggered, and tell lazy routes apart ([04351cee4](https://github.com/craft-ts/craft-ts/commit/04351cee4))
- **core:** a shortcut onto a craftMethod exposes it instead of running it ([2bb561090](https://github.com/craft-ts/craft-ts/commit/2bb561090))
- **core:** render lists read through a service shortcut, prove guards and async loaders ([a50e6c29f](https://github.com/craft-ts/craft-ts/commit/a50e6c29f))
- **core:** keep a promised loader's success when called, turn it into a failure when it fails ([54771f7ee](https://github.com/craft-ts/craft-ts/commit/54771f7ee))
- **core:** read the correlation id without tracking it ([2af6e9a27](https://github.com/craft-ts/craft-ts/commit/2af6e9a27))
- **core:** keep the time a replay adapter gives a transport message ([7dadacedb](https://github.com/craft-ts/craft-ts/commit/7dadacedb))
- **core:** a scheduled callback runs in the flow that scheduled it ([e3dcb42c7](https://github.com/craft-ts/craft-ts/commit/e3dcb42c7))
- **core,component:** replay a click that navigates, a value set right before submit, a cut selector ([1d1664020](https://github.com/craft-ts/craft-ts/commit/1d1664020))
- **core,component:** a replay reads the hour of the recording ([347a95d13](https://github.com/craft-ts/craft-ts/commit/347a95d13))
- **core,demo-ecommerce:** a suspended flow no longer lends its click to what runs meanwhile ([05b0c9476](https://github.com/craft-ts/craft-ts/commit/05b0c9476))
- **debug-dashboard:** start the dashboard again after the folder reorganization ([6a674c5bd](https://github.com/craft-ts/craft-ts/commit/6a674c5bd))
- **debug-dashboard:** drop the placeholders the i18n migration left in 41 messages ([86574430f](https://github.com/craft-ts/craft-ts/commit/86574430f))
- **debug-session-dashboard:** keep the replay's cues out of its pictures ([f25657f45](https://github.com/craft-ts/craft-ts/commit/f25657f45))
- **debug-session-dashboard:** wait for a tab's app before asking for its replay bridge ([4bdc17723](https://github.com/craft-ts/craft-ts/commit/4bdc17723))
- **debug-session-dashboard:** keep a session's unfinished end in the journal ([0eb1192a1](https://github.com/craft-ts/craft-ts/commit/0eb1192a1))
- **debug-session-dashboard:** say a forced recovery happened when it restores a checkpoint ([e70ade1ac](https://github.com/craft-ts/craft-ts/commit/e70ade1ac))
- **debug-session-dashboard:** open the comparison's replay frames on this dashboard ([7b6f461d4](https://github.com/craft-ts/craft-ts/commit/7b6f461d4))
- **dev-tools:** rerun an e2e mutant when its test changes ([4f1dd628f](https://github.com/craft-ts/craft-ts/commit/4f1dd628f))
- **dev-tools:** stop rules from flagging data and declarations, follow named cross-file calls ([1542678a2](https://github.com/craft-ts/craft-ts/commit/1542678a2))
- **playwright-sessions:** a runner that only replays the suite is not a session config ([a94ca0431](https://github.com/craft-ts/craft-ts/commit/a94ca0431))
- **release:** unblock release preflight checks ([7e9f4f0bf](https://github.com/craft-ts/craft-ts/commit/7e9f4f0bf))
- **release:** avoid invalid generated project references ([680a1b5ea](https://github.com/craft-ts/craft-ts/commit/680a1b5ea))
- **release:** restore generated architecture catalogs ([40717e5fd](https://github.com/craft-ts/craft-ts/commit/40717e5fd))
- **release:** discard generated build metadata ([0e3e02acb](https://github.com/craft-ts/craft-ts/commit/0e3e02acb))
- **tests:** align replay contracts and browser storage ([99cb25525](https://github.com/craft-ts/craft-ts/commit/99cb25525))
- **ui:** a hidden tooltip no longer widens the page ([851171eee](https://github.com/craft-ts/craft-ts/commit/851171eee))

### 🔥 Performance

- **mcp:** batch agent work and expose bridge timings ([94bf75dc1](https://github.com/craft-ts/craft-ts/commit/94bf75dc1))

### ⚠️ Breaking Changes

- **component:** make forNode indexes reactive ([e135eeec9](https://github.com/craft-ts/craft-ts/commit/e135eeec9))
  forNode render callbacks receive InputValue<number> instead
  of a number. Consume the current position with yield\* index(). Tracking
  callbacks continue to receive numeric indexes.

### ❤️ Thank You

- Claude Opus 5.5
- Romain

## 0.10.0 (2026-10-31)

### 🚀 Features

- add scenario-based replay tolerances ([ef71f5430](https://github.com/craft-ts/craft-ts/commit/ef71f5430))
- extend replay tooling and demo coverage ([f40a123cb](https://github.com/craft-ts/craft-ts/commit/f40a123cb))
- capture e2e session histories ([f506e2f8f](https://github.com/craft-ts/craft-ts/commit/f506e2f8f))
- add E2E session comparison replay ([74f4fa774](https://github.com/craft-ts/craft-ts/commit/74f4fa774))
- implement functional recovery plan ([e109372d8](https://github.com/craft-ts/craft-ts/commit/e109372d8))
- share one session trace normalizer and comparator ([5bc1cb82d](https://github.com/craft-ts/craft-ts/commit/5bc1cb82d))
- finalize each e2e session once, by its exact id ([951051560](https://github.com/craft-ts/craft-ts/commit/951051560))
- read the e2e comparison and place both replays on its events ([97e1e1dc2](https://github.com/craft-ts/craft-ts/commit/97e1e1dc2))
- let the e2e baseline replay check the state of replayed methods ([08a3b5be3](https://github.com/craft-ts/craft-ts/commit/08a3b5be3))
- improve guided session resume ([29656e51e](https://github.com/craft-ts/craft-ts/commit/29656e51e))
- harden guided resume workflows ([af9c6afa8](https://github.com/craft-ts/craft-ts/commit/af9c6afa8))
- add mocked guided resume network profiles ([8bb6b0bcb](https://github.com/craft-ts/craft-ts/commit/8bb6b0bcb))
- mock Craft HTTP client calls in guided resumes ([ec5746897](https://github.com/craft-ts/craft-ts/commit/ec5746897))
- improve guided resume workflows ([8d54e4156](https://github.com/craft-ts/craft-ts/commit/8d54e4156))
- add scenario codecs and recipe prevalidation ([e53fa7e64](https://github.com/craft-ts/craft-ts/commit/e53fa7e64))
- prepare 0.10.0 release ([fd64ecdd0](https://github.com/craft-ts/craft-ts/commit/fd64ecdd0))
- **architecture:** keep query params within the route that owns the URL ([652049edd](https://github.com/craft-ts/craft-ts/commit/652049edd))
- **architecture:** enforce lazy route import boundaries ([a09564047](https://github.com/craft-ts/craft-ts/commit/a09564047))
- **component:** simplify and theme AI context tools with draggable launcher ([b1bb574ed](https://github.com/craft-ts/craft-ts/commit/b1bb574ed))
- **component:** customize AI context panel ([3b5f52ba7](https://github.com/craft-ts/craft-ts/commit/3b5f52ba7))
- **core:** provide replay-aware common interactions ([4fcc4eae7](https://github.com/craft-ts/craft-ts/commit/4fcc4eae7))
- **core:** add replay-aware drag and swipe gestures ([8b5a2f0c6](https://github.com/craft-ts/craft-ts/commit/8b5a2f0c6))
- **core:** add typed route path parameters ([6e2ed90ba](https://github.com/craft-ts/craft-ts/commit/6e2ed90ba))
- **core:** wait for route activation during replay ([8b453461a](https://github.com/craft-ts/craft-ts/commit/8b453461a))
- **dashboard:** dire ce que « Reprendre ici » vient de faire ([1c2075bcf](https://github.com/craft-ts/craft-ts/commit/1c2075bcf))
- **debug-session:** add local replay dashboard ([87d83c659](https://github.com/craft-ts/craft-ts/commit/87d83c659))
- **debug-session:** orchestrate reliable session replay ([22bc61d70](https://github.com/craft-ts/craft-ts/commit/22bc61d70))
- **debug-session:** prepare replay thumbnails in the archive and show them in the dashboard ([b7a3ebde5](https://github.com/craft-ts/craft-ts/commit/b7a3ebde5))
- **debug-session:** replay hover interactions ([bcfc69d88](https://github.com/craft-ts/craft-ts/commit/bcfc69d88))
- **debug-session-dashboard:** restart replay from beginning ([c2f0af259](https://github.com/craft-ts/craft-ts/commit/c2f0af259))
- **debug-session-dashboard:** redraw with the Herbier design system, no CSS ([d099d2bdc](https://github.com/craft-ts/craft-ts/commit/d099d2bdc))
- **debug-session-dashboard:** replay notes as dismissible toasts with a history ([872933916](https://github.com/craft-ts/craft-ts/commit/872933916))
- **debug-session-dashboard:** add a linear time progress bar to the replay ([a322f80e2](https://github.com/craft-ts/craft-ts/commit/a322f80e2))
- **debug-session-dashboard:** open the app live from the state of a recording ("Déboguer ici") ([2f133cfc6](https://github.com/craft-ts/craft-ts/commit/2f133cfc6))
- **debug-session-dashboard:** put the timeline over the replay like a video, thumbnails as points ([995ed7135](https://github.com/craft-ts/craft-ts/commit/995ed7135))
- **debug-session-dashboard:** route pages with hash location ([72a24c5f8](https://github.com/craft-ts/craft-ts/commit/72a24c5f8))
- **demo:** add CraftTS ecommerce app ([3ef32594a](https://github.com/craft-ts/craft-ts/commit/3ef32594a))
- **demo:** add a temporal stream replay example ([18f875274](https://github.com/craft-ts/craft-ts/commit/18f875274))
- **dev-tools:** add craft-ts/no-direct-craft-reactivity ([0cd329f40](https://github.com/craft-ts/craft-ts/commit/0cd329f40))
- **dev-tools:** keep replayed app code off direct temporal globals ([57669936d](https://github.com/craft-ts/craft-ts/commit/57669936d))
- **dev-tools:** warn on manual Craft routing ([87aacb2c2](https://github.com/craft-ts/craft-ts/commit/87aacb2c2))
- **replay:** capture semantic long press and route loads ([53b90a583](https://github.com/craft-ts/craft-ts/commit/53b90a583))
- **resume:** identité enregistrée, ressources vivantes, écarts évalués (C2-C4) ([52d3ebe2f](https://github.com/craft-ts/craft-ts/commit/52d3ebe2f))
- **resume:** lire une session pour la reprise guidée (G1) ([f737c253f](https://github.com/craft-ts/craft-ts/commit/f737c253f))
- **resume:** conduire l'onglet vers un point enregistré (G2) ([251e015ac](https://github.com/craft-ts/craft-ts/commit/251e015ac))
- **resume:** rendre la main à la personne (G3) ([2e060aa74](https://github.com/craft-ts/craft-ts/commit/2e060aa74))
- **resume:** figer et rouvrir un point de reprise (G4) ([b4d86a852](https://github.com/craft-ts/craft-ts/commit/b4d86a852))
- **resume:** méthode pour l'IA et e2e d'une reprise simulée (G5) ([f4f34ed90](https://github.com/craft-ts/craft-ts/commit/f4f34ed90))
- **resume:** barrière XHR, lectures distinguées, récit sans polling, pont en url ([6595b7a03](https://github.com/craft-ts/craft-ts/commit/6595b7a03))
- **resume:** suivre la reprise depuis le dashboard (proposition C) ([b0c6557a7](https://github.com/craft-ts/craft-ts/commit/b0c6557a7))
- **resume:** la demande de reprise porte sa méthode ([3abaceacc](https://github.com/craft-ts/craft-ts/commit/3abaceacc))
- **resume:** demander l'objectif, puis une mise en place qui tient seule ([9cf7d70c2](https://github.com/craft-ts/craft-ts/commit/9cf7d70c2))
- **ui:** one Herbier design system library, used by the docs and the demo ([17905d5f3](https://github.com/craft-ts/craft-ts/commit/17905d5f3))

### 🩹 Fixes

- satisfy dashboard architecture checks ([2aa643af3](https://github.com/craft-ts/craft-ts/commit/2aa643af3))
- read the e2e session contract the way Playwright does ([fb61fe13f](https://github.com/craft-ts/craft-ts/commit/fb61fe13f))
- mark the first divergence of a decoded comparison ([9d7497de2](https://github.com/craft-ts/craft-ts/commit/9d7497de2))
- give each pilot test the initial store, stop a stalled replay early ([a91ba84ac](https://github.com/craft-ts/craft-ts/commit/a91ba84ac))
- keep the replay going when the app repeats a recorded request ([4ca680111](https://github.com/craft-ts/craft-ts/commit/4ca680111))
- scope guided HTTP mock exceptions correctly ([4ceb0739b](https://github.com/craft-ts/craft-ts/commit/4ceb0739b))
- stabilize release checks and async handlers ([af086835d](https://github.com/craft-ts/craft-ts/commit/af086835d))
- install release workspace with pnpm ([23db3f7c9](https://github.com/craft-ts/craft-ts/commit/23db3f7c9))
- bypass Nx cache in release preflight ([db7986894](https://github.com/craft-ts/craft-ts/commit/db7986894))
- satisfy stream lint for no-injector cleanup ([2d43b7231](https://github.com/craft-ts/craft-ts/commit/2d43b7231))
- **component:** provenance correcte des références de session (C6) ([1bf88d30a](https://github.com/craft-ts/craft-ts/commit/1bf88d30a))
- **component:** drop the removed navigate command from interaction replay ([9abc3dcbf](https://github.com/craft-ts/craft-ts/commit/9abc3dcbf))
- **debug-session:** reject replay interactions with an invalid CSS selector ([d9120f03a](https://github.com/craft-ts/craft-ts/commit/d9120f03a))
- **debug-session:** make thumbnail seeking reliable and show the fast replay ([336cae706](https://github.com/craft-ts/craft-ts/commit/336cae706))
- **debug-session:** make replay difference notice dismissible ([2235311b6](https://github.com/craft-ts/craft-ts/commit/2235311b6))
- **demo:** close examples menu on outside click ([bf4dceeb1](https://github.com/craft-ts/craft-ts/commit/bf4dceeb1))
- **demo:** restore pixel matrix runtime and layout ([8b462a872](https://github.com/craft-ts/craft-ts/commit/8b462a872))
- **dev-tools:** lire une primitive n'appelle pas ses méthodes (C5) ([ef24c4479](https://github.com/craft-ts/craft-ts/commit/ef24c4479))
- **docs-ui:** make the docs layout fit a phone ([b130a4e7b](https://github.com/craft-ts/craft-ts/commit/b130a4e7b))
- **docs-ui:** keep the last sidebar group reachable on desktop ([330bde502](https://github.com/craft-ts/craft-ts/commit/330bde502))
- **replay:** rejouer un appel dont un argument a été expurgé ([b4770ae10](https://github.com/craft-ts/craft-ts/commit/b4770ae10))
- **resume:** corriger ce que l'essai réel de reprise a trouvé ([56fa5ce37](https://github.com/craft-ts/craft-ts/commit/56fa5ce37))

### ❤️ Thank You

- Claude Opus 5.5
- Claude Sonnet 5.5
- Romain

## 0.9.3 (2026-10-15)

### 🚀 Features

- **core,component:** dev loop guard, page alert and expectRouteToSettle ([ce5b4af75](https://github.com/craft-ts/craft-ts/commit/ce5b4af75))
- **dev-tools:** architecture rules requiring page stability tests ([767c36ae0](https://github.com/craft-ts/craft-ts/commit/767c36ae0))
- **dev-tools:** eslint rule require-loop-sleep-or-stop ([2b1954a38](https://github.com/craft-ts/craft-ts/commit/2b1954a38))

### 🩹 Fixes

- **component,dev-tools:** stop publishing declarations that point outside the package ([805e1b7e0](https://github.com/craft-ts/craft-ts/commit/805e1b7e0))
- **core:** run primitive observers untracked so provideSendContextToAi cannot loop a page ([1582acdc4](https://github.com/craft-ts/craft-ts/commit/1582acdc4))
- **docs-herbier:** list the page stability guide in the testing sidebar ([23ab28f57](https://github.com/craft-ts/craft-ts/commit/23ab28f57))
- **docs-ui:** drop the home figure caption and centre the mark on small screens ([c6f8b0200](https://github.com/craft-ts/craft-ts/commit/c6f8b0200))
- **release:** wait up to 10 minutes for npm to list the published versions ([23d8e1d82](https://github.com/craft-ts/craft-ts/commit/23d8e1d82))
- **release:** re-resolve the lockfile before npm ci ([c57892bf3](https://github.com/craft-ts/craft-ts/commit/c57892bf3))
- **release:** never untrack the whole index when no path is generated ([085ecefbc](https://github.com/craft-ts/craft-ts/commit/085ecefbc))

### ❤️ Thank You

- Claude Sonnet 5.5
- Romain

## 0.9.2 (2026-10-14)

### 🚀 Features

- **docs-ui:** dress the home page with the craft-ts mark and numbered, emblemed cards ([6506129a0](https://github.com/craft-ts/craft-ts/commit/6506129a0))

### 🩹 Fixes

- **release:** sync lockfile with the published @craft-ts/dev-tools 0.9.1 ([ffcb360b0](https://github.com/craft-ts/craft-ts/commit/ffcb360b0))

### ❤️ Thank You

- Claude Sonnet 5.5
- Romain

## 0.9.1 (2026-10-14)

### 🚀 Features

- **docs-herbier:** publish the Markdown of each page, llms files and a per-page head ([4f1187dde](https://github.com/craft-ts/craft-ts/commit/4f1187dde))
- **docs-ui:** give headings the ids VitePress gave them, and read {#id} ([1f0caaed7](https://github.com/craft-ts/craft-ts/commit/1f0caaed7))
- **docs-ui:** write each page as the Markdown an agent reads ([527fe53a8](https://github.com/craft-ts/craft-ts/commit/527fe53a8))

### 🩹 Fixes

- **docs-herbier:** scroll to the anchor of a page opened with one ([e1e7e2fc6](https://github.com/craft-ts/craft-ts/commit/e1e7e2fc6))
- **docs-ui:** keep the page's h1 the only one in the HTML ([936b75725](https://github.com/craft-ts/craft-ts/commit/936b75725))
- **docs-ui:** do not time-limit syntax highlighting ([a433112d0](https://github.com/craft-ts/craft-ts/commit/a433112d0))
- **release:** point directory imports at index.js and gate on resolution ([c92d4a84a](https://github.com/craft-ts/craft-ts/commit/c92d4a84a))
- **release:** sync lockfile with the published @craft-ts/dev-tools 0.9.0 ([888a727e1](https://github.com/craft-ts/craft-ts/commit/888a727e1))
- **release:** do not build script-built packages in the imports check ([dc1b5531c](https://github.com/craft-ts/craft-ts/commit/dc1b5531c))

### 🔥 Performance

- **core:** raise one error for a missing provider and remember the security policy ([80f5e1a09](https://github.com/craft-ts/craft-ts/commit/80f5e1a09))
- **docs-herbier:** fetch the search index on the first sign of intent ([6e2b4a907](https://github.com/craft-ts/craft-ts/commit/6e2b4a907))
- **docs-herbier:** serve the author portrait at the size it is drawn ([7358d6e01](https://github.com/craft-ts/craft-ts/commit/7358d6e01))
- **docs-ui:** shrink the logo masks and simplify the contours ([823788597](https://github.com/craft-ts/craft-ts/commit/823788597))

### ❤️ Thank You

- Claude Sonnet 5.5
- Romain

## 0.9.0 (2026-10-13)

### 🚀 Features

- **codemod:** core renames, operator-type hints and a minimal import diff ([dd8042dc8](https://github.com/craft-ts/craft-ts/commit/dd8042dc8))
- **component:** drive a component from one service-aware template ([60d6fbab6](https://github.com/craft-ts/craft-ts/commit/60d6fbab6))
- **component:** lier un membre de service au point d'usage ([2f5ea1e53](https://github.com/craft-ts/craft-ts/commit/2f5ea1e53))
- **component:** export and replay debug sessions ([0b1f9b0ad](https://github.com/craft-ts/craft-ts/commit/0b1f9b0ad))
- **component:** require session recording opt-in ([7ecf75c1e](https://github.com/craft-ts/craft-ts/commit/7ecf75c1e))
- **core:** add hash location routing ([#12](https://github.com/craft-ts/craft-ts/pull/12))
- **core:** expose a craftService's named primitives, forbid return ([e0feb673c](https://github.com/craft-ts/craft-ts/commit/e0feb673c))
- **core:** craftExpose exposes any value on a craftService ([17fda6118](https://github.com/craft-ts/craft-ts/commit/17fda6118))
- **core:** accept service property shortcuts in insertFormSubmit ([56b1a90e6](https://github.com/craft-ts/craft-ts/commit/56b1a90e6))
- **core:** deep service shortcuts that read reactive members ([b2e04c293](https://github.com/craft-ts/craft-ts/commit/b2e04c293))
- **core:** keep reload private to insertions ([8ec219c77](https://github.com/craft-ts/craft-ts/commit/8ec219c77))
- **demo-stream:** a real app exercising typed streams and their observability ([43a3a384e](https://github.com/craft-ts/craft-ts/commit/43a3a384e))
- **demo-stream:** style the demo with the design system ([01b0069d5](https://github.com/craft-ts/craft-ts/commit/01b0069d5))
- **dev-tools:** migrate-service-auto-expose codemod ([dd78ceaba](https://github.com/craft-ts/craft-ts/commit/dd78ceaba))
- **dev-tools:** no-craft-service-return and primitive name-match rules ([ec4c8977b](https://github.com/craft-ts/craft-ts/commit/ec4c8977b))
- **dev-tools:** tell a reactive read from an action in no-imperative-template-action-chain ([fc3d38ef2](https://github.com/craft-ts/craft-ts/commit/fc3d38ef2))
- **dev-tools:** link every service read in the graph and warn on unused services ([618bd93f0](https://github.com/craft-ts/craft-ts/commit/618bd93f0))
- **dev-tools:** link every service read in the graph and warn on unused services ([1d11ecb94](https://github.com/craft-ts/craft-ts/commit/1d11ecb94))
- **docs-herbier:** the docs drawn with docs-ui, next to the VitePress site ([44d2d34c2](https://github.com/craft-ts/craft-ts/commit/44d2d34c2))
- **docs-herbier:** move between pages without loading them ([be80d1f6f](https://github.com/craft-ts/craft-ts/commit/be80d1f6f))
- **docs-ui:** documentation components baseline (renamed from storm-ui) ([ba3898836](https://github.com/craft-ts/craft-ts/commit/ba3898836))
- **docs-ui:** Herbier foundation, icons, and restyled callout, code and prose ([06a8bc418](https://github.com/craft-ts/craft-ts/commit/06a8bc418))
- **docs-ui:** button, icon button, badge and kbd ([a8bb602e9](https://github.com/craft-ts/craft-ts/commit/a8bb602e9))
- **docs-ui:** navigation, tabs, copy button and code groups ([99ccabb20](https://github.com/craft-ts/craft-ts/commit/99ccabb20))
- **docs-ui:** field, switch, toast, dialog, menu and tooltip ([347801fa6](https://github.com/craft-ts/craft-ts/commit/347801fa6))
- **docs-ui:** layout, home, 404, search, footer, decor and site model ([ae7eaa20c](https://github.com/craft-ts/craft-ts/commit/ae7eaa20c))
- **docs-ui:** lint presets, preview harness, layout fixes ([7da34ff1e](https://github.com/craft-ts/craft-ts/commit/7da34ff1e))
- **docs-ui:** site model, node entry, modal dialog fix, plan status ([562ad14b3](https://github.com/craft-ts/craft-ts/commit/562ad14b3))
- **docs-ui:** seasonal variants of Herbier, chosen like the light/dark mode ([6b646bf4e](https://github.com/craft-ts/craft-ts/commit/6b646bf4e))
- **docs-ui:** the craft-ts logo, recoloured by season and by day or night ([7a005c346](https://github.com/craft-ts/craft-ts/commit/7a005c346))
- **docs-ui:** draw the craft-ts logo from its own pixels, with real gradients ([ed232c748](https://github.com/craft-ts/craft-ts/commit/ed232c748))
- **stream:** typed streams replacing RxJS, Effect adapters and migration codemod ([2e920b116](https://github.com/craft-ts/craft-ts/commit/2e920b116))
- **stream:** observability hooks for typed streams ([8c44676df](https://github.com/craft-ts/craft-ts/commit/8c44676df))
- **stream:** traceStage operator to mark pipeline points in traces ([4d8f365c6](https://github.com/craft-ts/craft-ts/commit/4d8f365c6))
- **stream:** aggregate, emptiness, forkJoin, partition and other missing RxJS operators ([76643c32b](https://github.com/craft-ts/craft-ts/commit/76643c32b))
- **stream:** audit, sampleTime, delayWhen and codemod coverage for the new operators ([c0c8d631b](https://github.com/craft-ts/craft-ts/commit/c0c8d631b))
- **stream-effect:** craftTemporalClock — one clock for craft and Effect ([f3c62e7e3](https://github.com/craft-ts/craft-ts/commit/f3c62e7e3))

### 🩹 Fixes

- migrate demo and review app services to exposed APIs ([a69fe9e03](https://github.com/craft-ts/craft-ts/commit/a69fe9e03))
- make the merged branch typecheck, lint and test clean ([7c6ffcdc7](https://github.com/craft-ts/craft-ts/commit/7c6ffcdc7))
- prepare Craft 0.9.0 release gates ([73794adc4](https://github.com/craft-ts/craft-ts/commit/73794adc4))
- clear Craft 0.9.0 release gates ([2f44fa1a7](https://github.com/craft-ts/craft-ts/commit/2f44fa1a7))
- restore typed template testing and mutation insertion ([0115fc740](https://github.com/craft-ts/craft-ts/commit/0115fc740))
- declare mutation computations in owner generator ([36a17e2cb](https://github.com/craft-ts/craft-ts/commit/36a17e2cb))
- keep menu and quickstart views reactive ([f77f3e430](https://github.com/craft-ts/craft-ts/commit/f77f3e430))
- unblock release checks for pagination and pnpm ([b5684e4f0](https://github.com/craft-ts/craft-ts/commit/b5684e4f0))
- order dependent typechecks in release preflight ([3afc9c35c](https://github.com/craft-ts/craft-ts/commit/3afc9c35c))
- **attestation-app:** enforce ESLint and architecture rules ([34bf6473c](https://github.com/craft-ts/craft-ts/commit/34bf6473c))
- **component:** start session recording at app launch ([ca25e3664](https://github.com/craft-ts/craft-ts/commit/ca25e3664))
- **core:** give each scope its own service inputs ([3bc95397e](https://github.com/craft-ts/craft-ts/commit/3bc95397e))
- **core:** slot helpers yield never, untyped exposure names its cause ([0f341dffb](https://github.com/craft-ts/craft-ts/commit/0f341dffb))
- **core:** on$ takes a service exposing one source, inputs yield read requests ([99012c92f](https://github.com/craft-ts/craft-ts/commit/99012c92f))
- **core:** publish a router outlet change as one step ([208fe2db0](https://github.com/craft-ts/craft-ts/commit/208fe2db0))
- **core:** publish a form field change as one step ([0036706d9](https://github.com/craft-ts/craft-ts/commit/0036706d9))
- **core:** follow the URL in queryParams as one step ([2559c6d09](https://github.com/craft-ts/craft-ts/commit/2559c6d09))
- **core:** replace the records of a resourceById as one step ([1a8d24eee](https://github.com/craft-ts/craft-ts/commit/1a8d24eee))
- **core:** record a machine moment and move its cursor as one step ([842515181](https://github.com/craft-ts/craft-ts/commit/842515181))
- **core:** keep injected services internal by default ([d039a855d](https://github.com/craft-ts/craft-ts/commit/d039a855d))
- **core:** restore typed shortcut and test behavior ([83ad76014](https://github.com/craft-ts/craft-ts/commit/83ad76014))
- **demo-ssr:** follow the transfer addresses the service scope adds ([e857c4f35](https://github.com/craft-ts/craft-ts/commit/e857c4f35))
- **dev-tools:** read the template where a component now keeps it ([2cf940e50](https://github.com/craft-ts/craft-ts/commit/2cf940e50))
- **dev-tools:** two more rules were reading declarations as bindings ([c14b1a3cd](https://github.com/craft-ts/craft-ts/commit/c14b1a3cd))
- **dev-tools:** only consume craftComputed imported from core ([d27ae6909](https://github.com/craft-ts/craft-ts/commit/d27ae6909))
- **dev-tools:** primitive unwrap sees through type assertions ([9f799af59](https://github.com/craft-ts/craft-ts/commit/9f799af59))
- **dev-tools:** route verification fixture uses a generator service ([e09b09791](https://github.com/craft-ts/craft-ts/commit/e09b09791))
- **dev-tools:** dependency graph sees primitives through craftPrivate/craftUse ([43f64191c](https://github.com/craft-ts/craft-ts/commit/43f64191c))
- **dev-tools:** scaffolders emit services without return ([a4bd2efd3](https://github.com/craft-ts/craft-ts/commit/a4bd2efd3))
- **docs-ui:** a closed search dialog no longer shows at the foot of the page ([16b6aae29](https://github.com/craft-ts/craft-ts/commit/16b6aae29))
- **docs-ui:** light a single section in the top bar ([2b6bb4420](https://github.com/craft-ts/craft-ts/commit/2b6bb4420))
- **docs-ui:** a menu row states its own face, so a button row is not grey ([c0b29bb5d](https://github.com/craft-ts/craft-ts/commit/c0b29bb5d))
- **release:** sync lockfile with published packages ([fc53884f6](https://github.com/craft-ts/craft-ts/commit/fc53884f6))

### ❤️ Thank You

- Claude Opus 5
- Claude Opus 5.5
- Claude Sonnet 5.5
- Romain
- RomainDood

## 0.8.8 (2026-09-25)

### 🚀 Features

- **dev-tools:** add deterministic architecture organizer ([b807f2dc4](https://github.com/craft-ts/craft-ts/commit/b807f2dc4))
- **review:** attest folder layout proposals ([e2d04c9f2](https://github.com/craft-ts/craft-ts/commit/e2d04c9f2))
- **style:** make the design system the only way to style a component ([d61cbe40d](https://github.com/craft-ts/craft-ts/commit/d61cbe40d))
- **style:** migrate quickstart-effect, demo-ssr and the server-function demo ([94cf45a17](https://github.com/craft-ts/craft-ts/commit/94cf45a17))
- **style:** migrate demo-effect and demo to the design system ([e653c6971](https://github.com/craft-ts/craft-ts/commit/e653c6971))
- **style:** migrate the review app to the design system ([a068f2155](https://github.com/craft-ts/craft-ts/commit/a068f2155))
- **style:** generate projects that style only through @craft-ts/style ([07c4e8bcc](https://github.com/craft-ts/craft-ts/commit/07c4e8bcc))

### 🩹 Fixes

- restore release checks and starter variants ([6b6ed8089](https://github.com/craft-ts/craft-ts/commit/6b6ed8089))
- **release:** discard generated check snapshots ([a0da645f4](https://github.com/craft-ts/craft-ts/commit/a0da645f4))
- **review:** break bootstrap service cycles ([a0e3e991e](https://github.com/craft-ts/craft-ts/commit/a0e3e991e))
- **review:** do not pre-transform modules in the review server ([7f4327d26](https://github.com/craft-ts/craft-ts/commit/7f4327d26))
- **review-app:** resolve architecture checks ([96ca70b39](https://github.com/craft-ts/craft-ts/commit/96ca70b39))
- **review-app:** stabilize capture checks ([974b5364b](https://github.com/craft-ts/craft-ts/commit/974b5364b))
- **style:** isolate example test dependency ([a3d60c734](https://github.com/craft-ts/craft-ts/commit/a3d60c734))
- **style-testing:** omit app tests from package assets ([e764e970c](https://github.com/craft-ts/craft-ts/commit/e764e970c))

### ❤️ Thank You

- Claude Opus 5.5
- Romain

## 0.8.7 (2026-09-16)

### 🚀 Features

- expand generated project attestation configuration ([071cdc195](https://github.com/craft-ts/craft-ts/commit/071cdc195))
- **cli:** craft agents sync for projects created earlier ([8fa6e0cf4](https://github.com/craft-ts/craft-ts/commit/8fa6e0cf4))
- **create:** ship the graph MCP skill and a graph script in generated projects ([be0a3402e](https://github.com/craft-ts/craft-ts/commit/be0a3402e))
- **create:** point Claude Code at the graph before a Grep ([8274b58ac](https://github.com/craft-ts/craft-ts/commit/8274b58ac))
- **create:** name the graph tools for Codex, Cursor and Gemini too ([bd307ea26](https://github.com/craft-ts/craft-ts/commit/bd307ea26))
- **dev-tools:** per-node graph metrics, hotspots and metric thresholds ([647063381](https://github.com/craft-ts/craft-ts/commit/647063381))
- **dev-tools:** graph report and architectureViolations ([a418e59d2](https://github.com/craft-ts/craft-ts/commit/a418e59d2))
- **dev-tools:** coverage per node and per route ([edea533f8](https://github.com/craft-ts/craft-ts/commit/edea533f8))
- **dev-tools:** node documentation and an enriched graph explorer ([770f60802](https://github.com/craft-ts/craft-ts/commit/770f60802))
- **graph-mcp:** query the dependency graph from external projects ([3d8bda266](https://github.com/craft-ts/craft-ts/commit/3d8bda266))

### 🩹 Fixes

- preserve named elements through field directives ([f4719ac37](https://github.com/craft-ts/craft-ts/commit/f4719ac37))
- **cli:** read 'would create' in the agents sync dry run ([dc77303c6](https://github.com/craft-ts/craft-ts/commit/dc77303c6))

### 🔥 Performance

- **dev-tools:** index property accesses once for primitive method usage edges ([79a1fc804](https://github.com/craft-ts/craft-ts/commit/79a1fc804))

### ❤️ Thank You

- Claude Opus 5
- Romain

## 0.8.6 (2026-09-13)

### 🩹 Fixes

- make webhook context release-safe ([17c4e27a3](https://github.com/craft-ts/craft-ts/commit/17c4e27a3))

### ❤️ Thank You

- Romain

## 0.8.5 (2026-09-13)

### 🩹 Fixes

- **security:** ignore HTML comparisons in release check ([dc0f4f50f](https://github.com/craft-ts/craft-ts/commit/dc0f4f50f))

### ❤️ Thank You

- Romain

## 0.8.4 (2026-09-11)

### 🚀 Features

- add unified attestation devtool ([e06849b65](https://github.com/craft-ts/craft-ts/commit/e06849b65))
- **attest:** stable graph identity, code slices, and the attestation ledger ([f1622a10d](https://github.com/craft-ts/craft-ts/commit/f1622a10d))
- **attest:** the CLI, the layout digest, and the first human loop ([f9abecf8e](https://github.com/craft-ts/craft-ts/commit/f9abecf8e))
- **attest:** i18n axes, the browser suite, docs and the recorded measurements ([21e335ce4](https://github.com/craft-ts/craft-ts/commit/21e335ce4))
- **attest:** close the loop from a real route to a written verdict ([c4a986a96](https://github.com/craft-ts/craft-ts/commit/c4a986a96))
- **attest:** derive obligations from component templates ([f52452879](https://github.com/craft-ts/craft-ts/commit/f52452879))
- **review:** type the rejection, and refuse one filed on the wrong subject ([512e9fb94](https://github.com/craft-ts/craft-ts/commit/512e9fb94))
- **review:** drive the frozen document from outside it ([df7b58071](https://github.com/craft-ts/craft-ts/commit/df7b58071))
- **review:** show the page as it is, and say which part is being judged ([57b865db1](https://github.com/craft-ts/craft-ts/commit/57b865db1))
- **review:** three columns, and one reason that can point at several groups ([c39e93b78](https://github.com/craft-ts/craft-ts/commit/c39e93b78))
- **review:** references are chips in the reason, and say what they point at ([e83a8ef1e](https://github.com/craft-ts/craft-ts/commit/e83a8ef1e))
- **review:** English and French, light and dark, both taken from the machine first ([4d5fc3cc4](https://github.com/craft-ts/craft-ts/commit/4d5fc3cc4))
- **review:** selecting is referencing, and every control says what it does ([e4b77d3ae](https://github.com/craft-ts/craft-ts/commit/e4b77d3ae))
- **style:** add contrast analysis tooling ([70bfdcebc](https://github.com/craft-ts/craft-ts/commit/70bfdcebc))
- **style-testing:** capture the region, and say what nobody could see ([42d45c120](https://github.com/craft-ts/craft-ts/commit/42d45c120))
- **style-testing:** freeze the page at the moment it was measured ([119f84e29](https://github.com/craft-ts/craft-ts/commit/119f84e29))

### 🩹 Fixes

- unblock release validation ([39f908397](https://github.com/craft-ts/craft-ts/commit/39f908397))
- handle long press events consistently ([17e7d50e3](https://github.com/craft-ts/craft-ts/commit/17e7d50e3))
- **attest:** close a false negative found by running the plan's own check ([c1aae2d4d](https://github.com/craft-ts/craft-ts/commit/c1aae2d4d))
- **review:** name the controls, match the palette, say what went wrong ([7f1fa2fb2](https://github.com/craft-ts/craft-ts/commit/7f1fa2fb2))
- **review:** judge the card on screen, and say what the outlines mean ([3a70ee004](https://github.com/craft-ts/craft-ts/commit/3a70ee004))
- **review:** make "fit to window" fit the window ([a13684166](https://github.com/craft-ts/craft-ts/commit/a13684166))
- **review:** lift what is covering the component, and say what that is ([05af23d60](https://github.com/craft-ts/craft-ts/commit/05af23d60))
- **review:** stop imposing a colour scheme on the replay, and thin the card ([44fbaa7be](https://github.com/craft-ts/craft-ts/commit/44fbaa7be))

### ❤️ Thank You

- Claude Opus 5
- Romain

## 0.8.3 (2026-09-04)

### 🚀 Features

- strengthen primitive method architecture checks ([dea0f04aa](https://github.com/craft-ts/craft-ts/commit/dea0f04aa))

### 🩹 Fixes

- make demo action methods context-specific ([c2c5cc334](https://github.com/craft-ts/craft-ts/commit/c2c5cc334))

### ❤️ Thank You

- Romain

## 0.8.2 (2026-09-04)

### 🚀 Features

- update runtime and tooling compatibility ([1564697ae](https://github.com/craft-ts/craft-ts/commit/1564697ae))

### 🩹 Fixes

- enforce URL-backed resource params in starters ([cbc3f623e](https://github.com/craft-ts/craft-ts/commit/cbc3f623e))
- unblock 0.8.2 release checks ([0845774b6](https://github.com/craft-ts/craft-ts/commit/0845774b6))

### ❤️ Thank You

- Romain

## 0.8.1 (2026-09-01)

### 🚀 Features

- **dev-tools:** detect state-backed resource params ([1783c1f42](https://github.com/craft-ts/craft-ts/commit/1783c1f42))
- **dev-tools:** enforce primitive method usage architecture ([14163b211](https://github.com/craft-ts/craft-ts/commit/14163b211))
- **eslint:** require components for exported node factories ([48f9ef009](https://github.com/craft-ts/craft-ts/commit/48f9ef009))

### 🩹 Fixes

- **demo-effect:** use distinct title input methods ([52372e283](https://github.com/craft-ts/craft-ts/commit/52372e283))
- **release:** keep workspace lockfile installable ([fb9299755](https://github.com/craft-ts/craft-ts/commit/fb9299755))
- **server-function:** expose public user error status ([34846032b](https://github.com/craft-ts/craft-ts/commit/34846032b))

### ❤️ Thank You

- Romain

## 0.8.0 (2026-08-30)

### 🚀 Features

- Enhance craft-service with provided input handling and branded service providers ([e3507f898](https://github.com/craft-ts/craft-ts/commit/e3507f898))
- add demo component for sending context to AI ([296c10eb5](https://github.com/craft-ts/craft-ts/commit/296c10eb5))
- add track functionality for dependency management in craftService ([56009ea07](https://github.com/craft-ts/craft-ts/commit/56009ea07))
- enhance route and service handling with typed providers and yield support ([c36489c38](https://github.com/craft-ts/craft-ts/commit/c36489c38))
- add route providers documentation and enhance abstract service functionality ([8c3a4dbcd](https://github.com/craft-ts/craft-ts/commit/8c3a4dbcd))
- implement generator-based redirectTo for type-safe dependency tracking in routes ([8223b4e27](https://github.com/craft-ts/craft-ts/commit/8223b4e27))
- introduce craftGen for reusable generator factories and enhance routing guards ([45e8f398f](https://github.com/craft-ts/craft-ts/commit/45e8f398f))
- enhance routing guards to support observables and async results ([6b2a77093](https://github.com/craft-ts/craft-ts/commit/6b2a77093))
- update version to 0.5.1-beta.0 in package.json ([5b2cace79](https://github.com/craft-ts/craft-ts/commit/5b2cace79))
- add per-file DI checks and ESLint workflow documentation ([f097662a7](https://github.com/craft-ts/craft-ts/commit/f097662a7))
- add yieldable template contracts ([da8ebf169](https://github.com/craft-ts/craft-ts/commit/da8ebf169))
- add fine-grained component reactivity ([31c1a78a6](https://github.com/craft-ts/craft-ts/commit/31c1a78a6))
- render Craft nodes through a native DOM adapter ([316c73908](https://github.com/craft-ts/craft-ts/commit/316c73908))
- run craftHttpClient on fetch ([97cc30f69](https://github.com/craft-ts/craft-ts/commit/97cc30f69))
- run craft reactivity on alien-signals ([77d2023cf](https://github.com/craft-ts/craft-ts/commit/77d2023cf))
- replace Angular EnvironmentInjector with CraftInjector ([57ababc6c](https://github.com/craft-ts/craft-ts/commit/57ababc6c))
- replace Angular Router with a Craft history matcher ([de4b1b854](https://github.com/craft-ts/craft-ts/commit/de4b1b854))
- list reloading page clients so agents can see ghosts ([c18641310](https://github.com/craft-ts/craft-ts/commit/c18641310))
- drop Angular peers from core and ship @craft-ng/angular ([e508a56ab](https://github.com/craft-ts/craft-ts/commit/e508a56ab))
- delete the Angular island and run the core suite without Angular ([2820439c1](https://github.com/craft-ts/craft-ts/commit/2820439c1))
- boot, build and serve the demo without Angular ([de1808c8d](https://github.com/craft-ts/craft-ts/commit/de1808c8d))
- add Effect server function architecture demo ([ef34067eb](https://github.com/craft-ts/craft-ts/commit/ef34067eb))
- enforce Effect v4 diagnostics ([d4147d7d9](https://github.com/craft-ts/craft-ts/commit/d4147d7d9))
- detect server functions defined outside \*.fn-serveur.ts files ([454e6ef0d](https://github.com/craft-ts/craft-ts/commit/454e6ef0d))
- add SSR and hydration runtime ([803b66a05](https://github.com/craft-ts/craft-ts/commit/803b66a05))
- pass npm OTP during release ([10b7c4c6f](https://github.com/craft-ts/craft-ts/commit/10b7c4c6f))
- make craftMiddleware yieldable ([59c24215d](https://github.com/craft-ts/craft-ts/commit/59c24215d))
- seal level 2 and record the matrix of the design system ([e80bcffc3](https://github.com/craft-ts/craft-ts/commit/e80bcffc3))
- context obligations that stop the build — wave 3, tasks 23 to 26 ([721d90c0e](https://github.com/craft-ts/craft-ts/commit/721d90c0e))
- style queries from the CLI and from MCP — wave 4, task 29 ([9d98b4963](https://github.com/craft-ts/craft-ts/commit/9d98b4963))
- **component:** merge component host properties ([099883b95](https://github.com/craft-ts/craft-ts/commit/099883b95))
- **component:** infer Angular directive inputs from node props ([50546af64](https://github.com/craft-ts/craft-ts/commit/50546af64))
- **component:** support configured Angular directive pipes ([e1076eb9b](https://github.com/craft-ts/craft-ts/commit/e1076eb9b))
- **component:** add scoped style registry and customization docs ([55f64325e](https://github.com/craft-ts/craft-ts/commit/55f64325e))
- **component:** CSS variables contract for craft components ([dc6d2e8ab](https://github.com/craft-ts/craft-ts/commit/dc6d2e8ab))
- **component:** settledValue + pendingBlock, type-safe suspension ([15a77abae](https://github.com/craft-ts/craft-ts/commit/15a77abae))
- **component:** pendingBlock reloading slot, and reliable boundary recovery ([7dbf7675f](https://github.com/craft-ts/craft-ts/commit/7dbf7675f))
- **component:** add fieldControl a11y prop bundles ([0b24c0210](https://github.com/craft-ts/craft-ts/commit/0b24c0210))
- **component:** add disclosureControl ARIA linking ([c775e3394](https://github.com/craft-ts/craft-ts/commit/c775e3394))
- **component:** add buttonControl with opt-in keepFocusable ([27f80e66b](https://github.com/craft-ts/craft-ts/commit/27f80e66b))
- **component:** keep liveRegion mounted as an optional landmark ([db7403eaf](https://github.com/craft-ts/craft-ts/commit/db7403eaf))
- **component:** add getByRole and getByLabel template queries ([d0aacf433](https://github.com/craft-ts/craft-ts/commit/d0aacf433))
- **component:** add clickFocus for gesture-sync focusing ([410cf0067](https://github.com/craft-ts/craft-ts/commit/410cf0067))
- **component:** propagate contract channels through every node ([b489b88b5](https://github.com/craft-ts/craft-ts/commit/b489b88b5))
- **component:** add scheduled each rendering ([2d7833b5c](https://github.com/craft-ts/craft-ts/commit/2d7833b5c))
- **core:** infrastructure CraftPrimitiveGen + craftUse ([03e2fc658](https://github.com/craft-ts/craft-ts/commit/03e2fc658))
- ⚠️ **core:** state/query/mutation/asyncProcess/queryParam retournent un générateur ([847ae73c5](https://github.com/craft-ts/craft-ts/commit/847ae73c5))
- ⚠️ **core:** suppression de track() ([f8780ce67](https://github.com/craft-ts/craft-ts/commit/f8780ce67))
- **core:** re-run loader on every imperative method call ([d72118d90](https://github.com/craft-ts/craft-ts/commit/d72118d90))
- **core:** add craftLazy for lazy service imports; rename untilSettled → craftUntilSettled ([c23c61696](https://github.com/craft-ts/craft-ts/commit/c23c61696))
- **core:** add craftMatch for exhaustive literal-union pattern matching ([1b2197c5e](https://github.com/craft-ts/craft-ts/commit/1b2197c5e))
- **core:** add Craft runtime registry ([02181eac5](https://github.com/craft-ts/craft-ts/commit/02181eac5))
- **core:** add Standard Schema validation primitives ([dfe47a4d2](https://github.com/craft-ts/craft-ts/commit/dfe47a4d2))
- **core:** add typed insertion pipes ([79d0ec936](https://github.com/craft-ts/craft-ts/commit/79d0ec936))
- **core:** sync document lang and dir through BrowserDocument ([b65847b5f](https://github.com/craft-ts/craft-ts/commit/b65847b5f))
- **core:** carry opaque contract channels through the vnode ([1460885ce](https://github.com/craft-ts/craft-ts/commit/1460885ce))
- **core:** craftStateMachine ([d6b5a6f51](https://github.com/craft-ts/craft-ts/commit/d6b5a6f51))
- **core:** accept bare transitions without transitionSetup ([04410fcd7](https://github.com/craft-ts/craft-ts/commit/04410fcd7))
- **core:** addressable primitive registry ([cc4cab6f0](https://github.com/craft-ts/craft-ts/commit/cc4cab6f0))
- **core:** machine history and back navigation ([da6c755c9](https://github.com/craft-ts/craft-ts/commit/da6c755c9))
- **core:** persist a machine history across a reload ([58ade6b3d](https://github.com/craft-ts/craft-ts/commit/58ade6b3d))
- **core:** mark replay writes, and stop poisoning unsettled resources ([2ec0e6046](https://github.com/craft-ts/craft-ts/commit/2ec0e6046))
- **core:** freeze a resource's params while its value is being restored ([fdaf15f7a](https://github.com/craft-ts/craft-ts/commit/fdaf15f7a))
- **core:** restore a resource without detaching it from its loader ([6f326bc95](https://github.com/craft-ts/craft-ts/commit/6f326bc95))
- **core:** tell apart hosts that can exist several times ([cace84347](https://github.com/craft-ts/craft-ts/commit/cace84347))
- **core:** do not record a moment identical to the current one ([4b37a5fd2](https://github.com/craft-ts/craft-ts/commit/4b37a5fd2))
- **demo:** add the yield\* Effect example, with a live pump trace ([347aa2df9](https://github.com/craft-ts/craft-ts/commit/347aa2df9))
- **demo:** profile editor state machine example ([273333c9b](https://github.com/craft-ts/craft-ts/commit/273333c9b))
- **demo:** history and back navigation on the profile editor ([84e3af6d3](https://github.com/craft-ts/craft-ts/commit/84e3af6d3))
- **demo:** one state machine per row ([94f743ede](https://github.com/craft-ts/craft-ts/commit/94f743ede))
- **demo:** a mini design system built on @craft-ts/style ([a649c2055](https://github.com/craft-ts/craft-ts/commit/a649c2055))
- **demo-effect:** route the sync/async members example and unblock syncEffect ([8f1349442](https://github.com/craft-ts/craft-ts/commit/8f1349442))
- **dev-tools:** codemod migrate-primitive-generators ([25c08b7a1](https://github.com/craft-ts/craft-ts/commit/25c08b7a1))
- **dev-tools:** règle require-primitive-generator-unwrap + maj des codemods ([3655a7e44](https://github.com/craft-ts/craft-ts/commit/3655a7e44))
- **dev-tools:** add template migration tooling ([5e2ae2ebd](https://github.com/craft-ts/craft-ts/commit/5e2ae2ebd))
- **dev-tools:** enforce Craft HTTP transports ([a75157c47](https://github.com/craft-ts/craft-ts/commit/a75157c47))
- **dev-tools:** forbid Angular input output APIs ([4a37fd954](https://github.com/craft-ts/craft-ts/commit/4a37fd954))
- **dev-tools:** enforce yielded resource triggers ([2c240a813](https://github.com/craft-ts/craft-ts/commit/2c240a813))
- **dev-tools:** prevent colocated craft services and components ([f6ee5d329](https://github.com/craft-ts/craft-ts/commit/f6ee5d329))
- **dev-tools:** extend architecture graph backends ([cd59da6e5](https://github.com/craft-ts/craft-ts/commit/cd59da6e5))
- **dev-tools:** make craftStateMachine a host in the dependency graph ([8f62caaee](https://github.com/craft-ts/craft-ts/commit/8f62caaee))
- **dev-tools:** style nodes in the graph, and the predicates over them ([f1d99ed67](https://github.com/craft-ts/craft-ts/commit/f1d99ed67))
- **dev-tools:** limit craft declarations per file ([2000dc3ea](https://github.com/craft-ts/craft-ts/commit/2000dc3ea))
- **effect:** wave-0 throwaway prototype — yield\* Effect in the craft pump ([cfdbaa49b](https://github.com/craft-ts/craft-ts/commit/cfdbaa49b))
- **effect:** wave 2 — the @craft-ts/effect bridge, on Effect v4 ([d26970345](https://github.com/craft-ts/craft-ts/commit/d26970345))
- **effect:** wave 3, and close the 2.6 scope leak ([39a4e7157](https://github.com/craft-ts/craft-ts/commit/39a4e7157))
- **effect:** close finding 0.1-b — Effect errors checked at compile time ([407eb146f](https://github.com/craft-ts/craft-ts/commit/407eb146f))
- **effect:** task 3.3 — fine dependency-graph edges, completing wave 3 ([0b088eb9e](https://github.com/craft-ts/craft-ts/commit/0b088eb9e))
- ⚠️ **effect:** task 1.4 — service scope becomes providedIn ([f5b19d144](https://github.com/craft-ts/craft-ts/commit/f5b19d144))
- ⚠️ **effect:** land wave 1 — \_tag discriminant and providedIn scope ([d81618e4e](https://github.com/craft-ts/craft-ts/commit/d81618e4e))
- **effect:** add Effect-aware Craft adapters ([3a0372526](https://github.com/craft-ts/craft-ts/commit/3a0372526))
- **effect:** add Effect quickstart and adapter boundaries ([395b28801](https://github.com/craft-ts/craft-ts/commit/395b28801))
- **effect:** restrict Effect usage to loaders ([f5fe9d051](https://github.com/craft-ts/craft-ts/commit/f5fe9d051))
- **effect:** computedEffect becomes the Effect counterpart of craftComputed ([0aded2d30](https://github.com/craft-ts/craft-ts/commit/0aded2d30))
- **forms:** type submit exception rules ([608753c08](https://github.com/craft-ts/craft-ts/commit/608753c08))
- **forms:** support composed field insertions ([9dff8d8cb](https://github.com/craft-ts/craft-ts/commit/9dff8d8cb))
- **forms:** enforce grouped exception handling ([d807b88ea](https://github.com/craft-ts/craft-ts/commit/d807b88ea))
- **graph:** polish dependency graph visualization ([fa25d06d8](https://github.com/craft-ts/craft-ts/commit/fa25d06d8))
- **mcp:** ship a consumer MCP server, Agent Skills, and llms.txt ([690579d04](https://github.com/craft-ts/craft-ts/commit/690579d04))
- **mcp:** treat architecture tests as the agent graph contract ([e48effa3f](https://github.com/craft-ts/craft-ts/commit/e48effa3f))
- **release:** add local multi-repo release command ([1ba043621](https://github.com/craft-ts/craft-ts/commit/1ba043621))
- **release:** actionable git sync errors with fix commands ([e5892e6f3](https://github.com/craft-ts/craft-ts/commit/e5892e6f3))
- **routes:** implement exhaustive route exception handling and child route mounting checks ([9bb55e54e](https://github.com/craft-ts/craft-ts/commit/9bb55e54e))
- **routes:** make guarded data yieldable ([dddcd437c](https://github.com/craft-ts/craft-ts/commit/dddcd437c))
- **server-functions:** client boundary V2 — client middleware, client context, craftHandshake ([ec044d1a7](https://github.com/craft-ts/craft-ts/commit/ec044d1a7))
- **server-functions:** craftHandshakeMiddleware remplace requireClientDI ([83e1ddd9f](https://github.com/craft-ts/craft-ts/commit/83e1ddd9f))
- **style:** sketch the design system so the API problems surface now ([ae7e5901b](https://github.com/craft-ts/craft-ts/commit/ae7e5901b))
- **style:** turn the sketch into the package — wave 1 of the plan ([bf23cdae3](https://github.com/craft-ts/craft-ts/commit/bf23cdae3))
- **style:** seal level 1 with lint rules and migrate the witness component ([d5a422bd4](https://github.com/craft-ts/craft-ts/commit/d5a422bd4))
- **style:** the axis vocabulary — wave 2, tasks 12 to 14 ([cc1cb6bcd](https://github.com/craft-ts/craft-ts/commit/cc1cb6bcd))
- **style:** the axis budget and the branch sum — wave 2 complete ([fd112467f](https://github.com/craft-ts/craft-ts/commit/fd112467f))
- **style-testing:** the visual matrix — wave 2, tasks 17 to 20 ([92f23fc6d](https://github.com/craft-ts/craft-ts/commit/92f23fc6d))
- **tooling:** add local log server and logs MCP server ([70849b684](https://github.com/craft-ts/craft-ts/commit/70849b684))

### 🩹 Fixes

- using afterRecomputation with readonly source ([ae220a7a3](https://github.com/craft-ts/craft-ts/commit/ae220a7a3))
- improve documentation clarity and correct typos across multiple files ([52859fb64](https://github.com/craft-ts/craft-ts/commit/52859fb64))
- preserve demo template input state ([29efc15e6](https://github.com/craft-ts/craft-ts/commit/29efc15e6))
- stop leaking Angular types from craft public indexes ([1fcc0de6a](https://github.com/craft-ts/craft-ts/commit/1fcc0de6a))
- keep SignalSource yieldable and HostSignal readonly ([4568fc9a3](https://github.com/craft-ts/craft-ts/commit/4568fc9a3))
- keep defer interaction listening on non-element parents ([4009ed18b](https://github.com/craft-ts/craft-ts/commit/4009ed18b))
- preserve HTTP error status and repeated query params ([029955af7](https://github.com/craft-ts/craft-ts/commit/029955af7))
- connect Craft and Angular reactive graphs ([57a6deade](https://github.com/craft-ts/craft-ts/commit/57a6deade))
- preserve Angular signal consumers during Craft swap ([970da1484](https://github.com/craft-ts/craft-ts/commit/970da1484))
- retrace mixed Angular and Craft effect graphs ([b3e81262d](https://github.com/craft-ts/craft-ts/commit/b3e81262d))
- lazy Craft-to-Angular computed invalidation ([032b0a78f](https://github.com/craft-ts/craft-ts/commit/032b0a78f))
- evaluate craftComputed once per invalidation ([754254a37](https://github.com/craft-ts/craft-ts/commit/754254a37))
- recover thrown craftComputed and restore craftWatch options ([b88138a25](https://github.com/craft-ts/craft-ts/commit/b88138a25))
- restore Angular injection context in host injector run ([c34846c4e](https://github.com/craft-ts/craft-ts/commit/c34846c4e))
- keep interpreter queries and derived readers live ([7e3ca19ca](https://github.com/craft-ts/craft-ts/commit/7e3ca19ca))
- destroy linked Craft watches and finish TestBed migration ([d6566282f](https://github.com/craft-ts/craft-ts/commit/d6566282f))
- destroy linked Craft watches on resource and form eviction ([0e922b435](https://github.com/craft-ts/craft-ts/commit/0e922b435))
- destroy parallel form field state on eviction ([1e6d676f8](https://github.com/craft-ts/craft-ts/commit/1e6d676f8))
- bind parallel form item injectors to form DestroyRef ([e0cd77c8b](https://github.com/craft-ts/craft-ts/commit/e0cd77c8b))
- drop the page MCP client card on goodbye, not on every socket close ([8f204b85a](https://github.com/craft-ts/craft-ts/commit/8f204b85a))
- target the single ready page tab even when a reloading card remains ([c5c34c8bc](https://github.com/craft-ts/craft-ts/commit/c5c34c8bc))
- assign a new page clientId instead of evicting an already-open tab ([a432f387e](https://github.com/craft-ts/craft-ts/commit/a432f387e))
- treat a silent page WebSocket as reloading via protocol ping ([e5256f192](https://github.com/craft-ts/craft-ts/commit/e5256f192))
- load lazy route components and keep param signals live ([05d0672d0](https://github.com/craft-ts/craft-ts/commit/05d0672d0))
- wait for hello/ok, goodbye on tab close, and back off page MCP reconnects ([71ce4d274](https://github.com/craft-ts/craft-ts/commit/71ce4d274))
- resolve loadChildren and flush view transitions synchronously ([afed71f53](https://github.com/craft-ts/craft-ts/commit/afed71f53))
- keep page MCP navigate optional and destroy the badge on stop ([29947f596](https://github.com/craft-ts/craft-ts/commit/29947f596))
- stop stay loops and query remounts on Craft matches ([f64463a6c](https://github.com/craft-ts/craft-ts/commit/f64463a6c))
- say page targets one ready tab and wire demo navigate for goto ([5827e9132](https://github.com/craft-ts/craft-ts/commit/5827e9132))
- slice Craft matches per nested outlet depth ([61d43048a](https://github.com/craft-ts/craft-ts/commit/61d43048a))
- reuse parent outlets and honor Craft redirects ([52a4584b2](https://github.com/craft-ts/craft-ts/commit/52a4584b2))
- keep in-flight loadComponent across match reuse ([5c6eba9dd](https://github.com/craft-ts/craft-ts/commit/5c6eba9dd))
- close Craft router seam without Angular Router ([450f979ca](https://github.com/craft-ts/craft-ts/commit/450f979ca))
- isolate view-transition state and skipLocationChange url ([6ecb805c5](https://github.com/craft-ts/craft-ts/commit/6ecb805c5))
- clear view-transition state on skip and recover without Angular Router ([2caa38f7c](https://github.com/craft-ts/craft-ts/commit/2caa38f7c))
- subscribe Craft router trace to CRAFT_ROUTER events ([437265811](https://github.com/craft-ts/craft-ts/commit/437265811))
- move remaining Angular islands and restore TestBed tests ([b10e83e34](https://github.com/craft-ts/craft-ts/commit/b10e83e34))
- close Angular island cut without runtime require ([73df561d6](https://github.com/craft-ts/craft-ts/commit/73df561d6))
- restore DestroyRef on the Angular island ([d98612f99](https://github.com/craft-ts/craft-ts/commit/d98612f99))
- restore lib typecheck, CI coverage, and router contracts ([11b78e6e4](https://github.com/craft-ts/craft-ts/commit/11b78e6e4))
- keep TestBed remainder off CI until ngc is green ([8b5814702](https://github.com/craft-ts/craft-ts/commit/8b5814702))
- import CraftPendingComponentHost from @craft-ng/angular ([7fd880ee9](https://github.com/craft-ts/craft-ts/commit/7fd880ee9))
- treat Angular injection context as in-context for craftEffect ([c0fe42425](https://github.com/craft-ts/craft-ts/commit/c0fe42425))
- survive a destroyed Angular host injector and load templates as text ([7dba18049](https://github.com/craft-ts/craft-ts/commit/7dba18049))
- break the core<->angular build cycle and restore the interpreter suite ([56390ed6b](https://github.com/craft-ts/craft-ts/commit/56390ed6b))
- build both packages without Angular in the output ([c0fd44c7d](https://github.com/craft-ts/craft-ts/commit/c0fd44c7d))
- typecheck the demo cleanly ([820abcab7](https://github.com/craft-ts/craft-ts/commit/820abcab7))
- make a bound <select> show the value it is bound to ([ad110b12c](https://github.com/craft-ts/craft-ts/commit/ad110b12c))
- keep server function demo dependency free ([3e1b1b8b2](https://github.com/craft-ts/craft-ts/commit/3e1b1b8b2))
- support first publication after package rename ([aa8e97827](https://github.com/craft-ts/craft-ts/commit/aa8e97827))
- make demo release sync idempotent ([edcd82bef](https://github.com/craft-ts/craft-ts/commit/edcd82bef))
- push release commits before publishing ([a391b5ee5](https://github.com/craft-ts/craft-ts/commit/a391b5ee5))
- stabilize release validation ([caac4c930](https://github.com/craft-ts/craft-ts/commit/caac4c930))
- resume partial package releases ([72cf096bf](https://github.com/craft-ts/craft-ts/commit/72cf096bf))
- sync standalone demo style dependencies ([7ed98948c](https://github.com/craft-ts/craft-ts/commit/7ed98948c))
- allow demo cache reset reload ([3a32ddab3](https://github.com/craft-ts/craft-ts/commit/3a32ddab3))
- make demo architecture release-safe ([ad8f063fb](https://github.com/craft-ts/craft-ts/commit/ad8f063fb))
- infer generator query params correctly ([5e0643923](https://github.com/craft-ts/craft-ts/commit/5e0643923))
- exclude vendored references from nx graph ([1796136b8](https://github.com/craft-ts/craft-ts/commit/1796136b8))
- **architecture:** index fnUntraced Effect operations ([a547dfd15](https://github.com/craft-ts/craft-ts/commit/a547dfd15))
- **component:** accept literal element nodes ([28c752000](https://github.com/craft-ts/craft-ts/commit/28c752000))
- **component:** serialize htmlFor and boolean aria attributes ([2ddc6c2b8](https://github.com/craft-ts/craft-ts/commit/2ddc6c2b8))
- **component:** serialize boolean false on aria attributes ([594fc4314](https://github.com/craft-ts/craft-ts/commit/594fc4314))
- **component:** treat an explicit empty liveRegion label as provided ([1b6d4c104](https://github.com/craft-ts/craft-ts/commit/1b6d4c104))
- **component:** tighten getByRole errors and accessible names ([450eb2d34](https://github.com/craft-ts/craft-ts/commit/450eb2d34))
- **component:** restore RegExp lastIndex after getByRole name match ([85df08f54](https://github.com/craft-ts/craft-ts/commit/85df08f54))
- **component:** hide closed disclosure panels and clear label htmlFor ([5f04420d9](https://github.com/craft-ts/craft-ts/commit/5f04420d9))
- **component:** keep DOM listeners across patches and inherit parent route props ([51d1ae725](https://github.com/craft-ts/craft-ts/commit/51d1ae725))
- **component:** let a pendingBlock survive a synchronous suspension ([428603f00](https://github.com/craft-ts/craft-ts/commit/428603f00))
- **core:** yield insertion state reads and writes ([83c9a18f1](https://github.com/craft-ts/craft-ts/commit/83c9a18f1))
- **core:** attach runtime meta to abstract inject helpers ([aeb0dc240](https://github.com/craft-ts/craft-ts/commit/aeb0dc240))
- **core:** keep the persister independent of effect timing ([aae62441e](https://github.com/craft-ts/craft-ts/commit/aae62441e))
- **core:** keep sibling dependency maps when a primitive has none ([7f30357c0](https://github.com/craft-ts/craft-ts/commit/7f30357c0))
- **core:** close the type holes the spec type-check uncovered ([7b83102b6](https://github.com/craft-ts/craft-ts/commit/7b83102b6))
- **correlation-id:** stop every binding from depending on the correlation id ([eda8dceb0](https://github.com/craft-ts/craft-ts/commit/eda8dceb0))
- **demo:** use craft query status type ([c79a51d0c](https://github.com/craft-ts/craft-ts/commit/c79a51d0c))
- **demo:** keep app start callback synchronous ([c2939da22](https://github.com/craft-ts/craft-ts/commit/c2939da22))
- **demo:** give the pagination demos the boundary they were missing ([d16e4d9c6](https://github.com/craft-ts/craft-ts/commit/d16e4d9c6))
- **demo:** restore the btn class on the pagination buttons ([b287029b5](https://github.com/craft-ts/craft-ts/commit/b287029b5))
- **demo:** pass direct yieldable callback lint ([b77848001](https://github.com/craft-ts/craft-ts/commit/b77848001))
- **demo:** satisfy Craft lint rules ([10ef7a4e2](https://github.com/craft-ts/craft-ts/commit/10ef7a4e2))
- **demo:** allow local filter state in middleware example ([e0e50b3d6](https://github.com/craft-ts/craft-ts/commit/e0e50b3d6))
- **demo:** allow adapter casts in teaching loaders ([e54666bf8](https://github.com/craft-ts/craft-ts/commit/e54666bf8))
- **docs:** keep reactive snippet bindings granular ([a118c458a](https://github.com/craft-ts/craft-ts/commit/a118c458a))
- **effect:** route httpDeps were silently empty after the scope rename ([b8adf7911](https://github.com/craft-ts/craft-ts/commit/b8adf7911))
- **effect:** six more silently-broken type positions, found by sweeping ([1149e617c](https://github.com/craft-ts/craft-ts/commit/1149e617c))
- **effect:** merge main, and purge the old API the compiler could not see ([b1076de2f](https://github.com/craft-ts/craft-ts/commit/b1076de2f))
- **effect:** align examples and starters with Effect patterns ([106b87f4e](https://github.com/craft-ts/craft-ts/commit/106b87f4e))
- **effect:** type todo mutation failures ([7abcef32d](https://github.com/craft-ts/craft-ts/commit/7abcef32d))
- **mutation:** run the loader once per call, on the right params ([e4f1075ae](https://github.com/craft-ts/craft-ts/commit/e4f1075ae))
- **pagination:** keep the previous rows while the next page loads ([d4b416c53](https://github.com/craft-ts/craft-ts/commit/d4b416c53))
- **pagination:** make `state` agree with the rows on screen ([7e26f84ea](https://github.com/craft-ts/craft-ts/commit/7e26f84ea))
- **release:** install dependencies before local builds ([cd65e34ba](https://github.com/craft-ts/craft-ts/commit/cd65e34ba))
- **release:** publish fixed-group packages from dist ([09d60da52](https://github.com/craft-ts/craft-ts/commit/09d60da52))
- **release:** sync internal dependencies and demo tooling ([812fd0e07](https://github.com/craft-ts/craft-ts/commit/812fd0e07))
- **release:** retry npm registry verification ([8fc95908a](https://github.com/craft-ts/craft-ts/commit/8fc95908a))
- **release:** keep correlation tracking disabled in target ([72c35d82d](https://github.com/craft-ts/craft-ts/commit/72c35d82d))
- **release:** disable target log forwarding ([d34036b55](https://github.com/craft-ts/craft-ts/commit/d34036b55))
- **release:** version @craft-ng/mcp from its package.json ([f56c276a9](https://github.com/craft-ts/craft-ts/commit/f56c276a9))
- **release:** allow package-lock.json in the version bump ([bde68e9fd](https://github.com/craft-ts/craft-ts/commit/bde68e9fd))
- **release:** pack @craft-ng/mcp from an absolute path ([f11297394](https://github.com/craft-ts/craft-ts/commit/f11297394))
- **release:** sync Effect demo i18n dependencies ([03e358965](https://github.com/craft-ts/craft-ts/commit/03e358965))
- **release:** sync internal dependency ranges before versioning ([aa3c932fa](https://github.com/craft-ts/craft-ts/commit/aa3c932fa))
- **release:** update workspace lock entries locally ([2585de2a5](https://github.com/craft-ts/craft-ts/commit/2585de2a5))
- **router:** keep the route component alive across a param change ([6d9933048](https://github.com/craft-ts/craft-ts/commit/6d9933048))
- **signals:** stop alien-signals from overruling craft's own semantics ([5c95e956d](https://github.com/craft-ts/craft-ts/commit/5c95e956d))
- **signals:** let a self-referential read stay undefined, not throw ([d11dbe6a9](https://github.com/craft-ts/craft-ts/commit/d11dbe6a9))
- **style:** give the plugin's imports real specifiers ([f9e0d929e](https://github.com/craft-ts/craft-ts/commit/f9e0d929e))

### 🔥 Performance

- **insert-select:** stop a selected item from depending on the whole collection ([21471f16b](https://github.com/craft-ts/craft-ts/commit/21471f16b))

### ⚠️ Breaking Changes

- **effect:** land wave 1 — \_tag discriminant and providedIn scope ([d81618e4e](https://github.com/craft-ts/craft-ts/commit/d81618e4e))
  two public API renames.
  craftException({ code }) -> craftException({ \_tag })
  craftService({ scope }) -> craftService({ providedIn })
  Everything the Effect dossier needed is now on one branch: waves 0 through 3,
  finding 0.1-b closed, and the 2.6 scope leak fixed.
  Measured before merging (tools/effect-typecost/bench-wave1.mjs):
  type-check published build -0.00% instantiations; component specs -0.03%;
  effect specs -0.04% (marginally CHEAPER, because
  EffectExceptionOf collapsed from a transposition to the
  identity once craft adopted \_tag). Core specs read +0.89%, but
  that program carries 32 diagnostics more than its baseline and
  TypeScript explores further in error recovery — the figure is
  confounded, not a cost.
  runtime identical. Discrimination is 6.8 ns/op on both sides; the
  apparent +7.5% on isCraftException sits inside the reference
  branch's own noise band (11.9-13.3 ns over three runs).
  MIGRATION HAZARD, and it is not visible in those numbers. `scope ->
providedIn` fails loudly: the field is required, so every call site errors.
  `code -> _tag` can fail SILENTLY: exception plumbing written as
  `X extends { code: infer C }` or `Extract<X, { readonly code: string }>`
  resolves to `never` instead of erroring. That is how route exhaustiveness
  stayed switched off across several commits here while every library test
  passed. Anyone with generic types over craft exceptions should grep for those
  two shapes before trusting a green build.
  tools/craft-migrate-errors/ ships the codemod that did ~90% of this.
- **effect:** task 1.4 — service scope becomes providedIn ([f5b19d144](https://github.com/craft-ts/craft-ts/commit/f5b19d144))
- **core:** suppression de track() ([f8780ce67](https://github.com/craft-ts/craft-ts/commit/f8780ce67))
- **core:** state/query/mutation/asyncProcess/queryParam retournent un générateur ([847ae73c5](https://github.com/craft-ts/craft-ts/commit/847ae73c5))

### ❤️ Thank You

- Claude
- Claude Fable 5
- Claude Opus 4.8
- Claude Opus 5
- Claude Sonnet 5
- Cursor @cursoragent
- Romain

## 0.7.0-beta.22 (2026-08-29)

### 🩹 Fixes

- **release:** sync Effect demo i18n dependencies ([03e358965](https://github.com/craft-ts/craft-ts/commit/03e358965))

### ❤️ Thank You

- Romain

## 0.7.0-beta.21 (2026-08-29)

### 🩹 Fixes

- exclude vendored references from nx graph ([1796136b8](https://github.com/craft-ts/craft-ts/commit/1796136b8))

### ❤️ Thank You

- Romain

## 0.7.0-beta.20 (2026-08-29)

### 🚀 Features

- **dev-tools:** limit craft declarations per file ([2000dc3e](https://github.com/craft-ts/craft-ts/commit/2000dc3e))

### 🩹 Fixes

- **architecture:** index fnUntraced Effect operations ([a547dfd1](https://github.com/craft-ts/craft-ts/commit/a547dfd1))
- **core:** close the type holes the spec type-check uncovered ([7b83102b](https://github.com/craft-ts/craft-ts/commit/7b83102b))
- **demo:** satisfy Craft lint rules ([10ef7a4e](https://github.com/craft-ts/craft-ts/commit/10ef7a4e))
- **docs:** keep reactive snippet bindings granular ([a118c458](https://github.com/craft-ts/craft-ts/commit/a118c458))
- **effect:** align examples and starters with Effect patterns ([106b87f4](https://github.com/craft-ts/craft-ts/commit/106b87f4))
- **effect:** type todo mutation failures ([7abcef32](https://github.com/craft-ts/craft-ts/commit/7abcef32))

### ❤️ Thank You

- Claude Opus 5
- Romain

## 0.7.0-beta.19 (2026-08-28)

This was a version bump only, there were no code changes.

## 0.7.0-beta.18 (2026-08-27)

### 🩹 Fixes

- infer generator query params correctly ([5e064392](https://github.com/craft-ts/craft-ts/commit/5e064392))
- allow demo cache reset reload ([3a32ddab](https://github.com/craft-ts/craft-ts/commit/3a32ddab))
- make demo architecture release-safe ([ad8f063f](https://github.com/craft-ts/craft-ts/commit/ad8f063f))

### ❤️ Thank You

- Romain

## 0.7.0-beta.17 (2026-08-26)

### 🩹 Fixes

- sync standalone demo style dependencies ([7ed98948](https://github.com/craft-ts/craft-ts/commit/7ed98948))

### ❤️ Thank You

- Romain

## 0.7.0-beta.16 (2026-08-26)

This was a version bump only, there were no code changes.

## 0.7.0-beta.15 (2026-08-26)

### 🚀 Features

- render Craft nodes through a native DOM adapter ([316c7390](https://github.com/craft-ts/craft-ts/commit/316c7390))
- run craftHttpClient on fetch ([97cc30f6](https://github.com/craft-ts/craft-ts/commit/97cc30f6))
- run craft reactivity on alien-signals ([77d2023c](https://github.com/craft-ts/craft-ts/commit/77d2023c))
- replace Angular EnvironmentInjector with CraftInjector ([57ababc6](https://github.com/craft-ts/craft-ts/commit/57ababc6))
- replace Angular Router with a Craft history matcher ([de4b1b85](https://github.com/craft-ts/craft-ts/commit/de4b1b85))
- list reloading page clients so agents can see ghosts ([c1864131](https://github.com/craft-ts/craft-ts/commit/c1864131))
- drop Angular peers from core and ship @craft-ng/angular ([e508a56a](https://github.com/craft-ts/craft-ts/commit/e508a56a))
- delete the Angular island and run the core suite without Angular ([2820439c](https://github.com/craft-ts/craft-ts/commit/2820439c))
- boot, build and serve the demo without Angular ([de1808c8](https://github.com/craft-ts/craft-ts/commit/de1808c8))
- add Effect server function architecture demo ([ef34067e](https://github.com/craft-ts/craft-ts/commit/ef34067e))
- enforce Effect v4 diagnostics ([d4147d7d](https://github.com/craft-ts/craft-ts/commit/d4147d7d))
- detect server functions defined outside \*.fn-serveur.ts files ([454e6ef0](https://github.com/craft-ts/craft-ts/commit/454e6ef0))
- add SSR and hydration runtime ([803b66a0](https://github.com/craft-ts/craft-ts/commit/803b66a0))
- pass npm OTP during release ([10b7c4c6](https://github.com/craft-ts/craft-ts/commit/10b7c4c6))
- make craftMiddleware yieldable ([59c24215](https://github.com/craft-ts/craft-ts/commit/59c24215))
- seal level 2 and record the matrix of the design system ([e80bcffc](https://github.com/craft-ts/craft-ts/commit/e80bcffc))
- context obligations that stop the build — wave 3, tasks 23 to 26 ([721d90c0](https://github.com/craft-ts/craft-ts/commit/721d90c0))
- style queries from the CLI and from MCP — wave 4, task 29 ([9d98b496](https://github.com/craft-ts/craft-ts/commit/9d98b496))
- **component:** propagate contract channels through every node ([b489b88b](https://github.com/craft-ts/craft-ts/commit/b489b88b))
- **component:** add scheduled each rendering ([2d7833b5](https://github.com/craft-ts/craft-ts/commit/2d7833b5))
- **core:** carry opaque contract channels through the vnode ([1460885c](https://github.com/craft-ts/craft-ts/commit/1460885c))
- **core:** craftStateMachine ([d6b5a6f5](https://github.com/craft-ts/craft-ts/commit/d6b5a6f5))
- **core:** accept bare transitions without transitionSetup ([04410fcd](https://github.com/craft-ts/craft-ts/commit/04410fcd))
- **core:** addressable primitive registry ([cc4cab6f](https://github.com/craft-ts/craft-ts/commit/cc4cab6f))
- **core:** machine history and back navigation ([da6c755c](https://github.com/craft-ts/craft-ts/commit/da6c755c))
- **core:** persist a machine history across a reload ([58ade6b3](https://github.com/craft-ts/craft-ts/commit/58ade6b3))
- **core:** mark replay writes, and stop poisoning unsettled resources ([2ec0e604](https://github.com/craft-ts/craft-ts/commit/2ec0e604))
- **core:** freeze a resource's params while its value is being restored ([fdaf15f7](https://github.com/craft-ts/craft-ts/commit/fdaf15f7))
- **core:** restore a resource without detaching it from its loader ([6f326bc9](https://github.com/craft-ts/craft-ts/commit/6f326bc9))
- **core:** tell apart hosts that can exist several times ([cace8434](https://github.com/craft-ts/craft-ts/commit/cace8434))
- **core:** do not record a moment identical to the current one ([4b37a5fd](https://github.com/craft-ts/craft-ts/commit/4b37a5fd))
- **demo:** add the yield\* Effect example, with a live pump trace ([347aa2df](https://github.com/craft-ts/craft-ts/commit/347aa2df))
- **demo:** profile editor state machine example ([273333c9](https://github.com/craft-ts/craft-ts/commit/273333c9))
- **demo:** history and back navigation on the profile editor ([84e3af6d](https://github.com/craft-ts/craft-ts/commit/84e3af6d))
- **demo:** one state machine per row ([94f743ed](https://github.com/craft-ts/craft-ts/commit/94f743ed))
- **demo:** a mini design system built on @craft-ts/style ([a649c205](https://github.com/craft-ts/craft-ts/commit/a649c205))
- **demo-effect:** route the sync/async members example and unblock syncEffect ([8f134944](https://github.com/craft-ts/craft-ts/commit/8f134944))
- **dev-tools:** prevent colocated craft services and components ([f6ee5d32](https://github.com/craft-ts/craft-ts/commit/f6ee5d32))
- **dev-tools:** extend architecture graph backends ([cd59da6e](https://github.com/craft-ts/craft-ts/commit/cd59da6e))
- **dev-tools:** make craftStateMachine a host in the dependency graph ([8f62caae](https://github.com/craft-ts/craft-ts/commit/8f62caae))
- **dev-tools:** style nodes in the graph, and the predicates over them ([f1d99ed6](https://github.com/craft-ts/craft-ts/commit/f1d99ed6))
- **effect:** wave-0 throwaway prototype — yield\* Effect in the craft pump ([cfdbaa49](https://github.com/craft-ts/craft-ts/commit/cfdbaa49))
- **effect:** wave 2 — the @craft-ts/effect bridge, on Effect v4 ([d2697034](https://github.com/craft-ts/craft-ts/commit/d2697034))
- **effect:** wave 3, and close the 2.6 scope leak ([39a4e715](https://github.com/craft-ts/craft-ts/commit/39a4e715))
- **effect:** close finding 0.1-b — Effect errors checked at compile time ([407eb146](https://github.com/craft-ts/craft-ts/commit/407eb146))
- **effect:** task 3.3 — fine dependency-graph edges, completing wave 3 ([0b088eb9](https://github.com/craft-ts/craft-ts/commit/0b088eb9))
- ⚠️ **effect:** task 1.4 — service scope becomes providedIn ([f5b19d14](https://github.com/craft-ts/craft-ts/commit/f5b19d14))
- ⚠️ **effect:** land wave 1 — \_tag discriminant and providedIn scope ([d81618e4](https://github.com/craft-ts/craft-ts/commit/d81618e4))
- **effect:** add Effect-aware Craft adapters ([3a037252](https://github.com/craft-ts/craft-ts/commit/3a037252))
- **effect:** add Effect quickstart and adapter boundaries ([395b2880](https://github.com/craft-ts/craft-ts/commit/395b2880))
- **effect:** restrict Effect usage to loaders ([f5fe9d05](https://github.com/craft-ts/craft-ts/commit/f5fe9d05))
- **effect:** computedEffect becomes the Effect counterpart of craftComputed ([0aded2d3](https://github.com/craft-ts/craft-ts/commit/0aded2d3))
- **mcp:** treat architecture tests as the agent graph contract ([e48effa3](https://github.com/craft-ts/craft-ts/commit/e48effa3))
- **server-functions:** client boundary V2 — client middleware, client context, craftHandshake ([ec044d1a](https://github.com/craft-ts/craft-ts/commit/ec044d1a))
- **server-functions:** craftHandshakeMiddleware remplace requireClientDI ([83e1ddd9](https://github.com/craft-ts/craft-ts/commit/83e1ddd9))
- **style:** sketch the design system so the API problems surface now ([ae7e5901](https://github.com/craft-ts/craft-ts/commit/ae7e5901))
- **style:** turn the sketch into the package — wave 1 of the plan ([bf23cdae](https://github.com/craft-ts/craft-ts/commit/bf23cdae))
- **style:** seal level 1 with lint rules and migrate the witness component ([d5a422bd](https://github.com/craft-ts/craft-ts/commit/d5a422bd))
- **style:** the axis vocabulary — wave 2, tasks 12 to 14 ([cc1cb6bc](https://github.com/craft-ts/craft-ts/commit/cc1cb6bc))
- **style:** the axis budget and the branch sum — wave 2 complete ([fd112467](https://github.com/craft-ts/craft-ts/commit/fd112467))
- **style-testing:** the visual matrix — wave 2, tasks 17 to 20 ([92f23fc6](https://github.com/craft-ts/craft-ts/commit/92f23fc6))

### 🩹 Fixes

- stop leaking Angular types from craft public indexes ([1fcc0de6](https://github.com/craft-ts/craft-ts/commit/1fcc0de6))
- keep SignalSource yieldable and HostSignal readonly ([4568fc9a](https://github.com/craft-ts/craft-ts/commit/4568fc9a))
- keep defer interaction listening on non-element parents ([4009ed18](https://github.com/craft-ts/craft-ts/commit/4009ed18))
- preserve HTTP error status and repeated query params ([029955af](https://github.com/craft-ts/craft-ts/commit/029955af))
- connect Craft and Angular reactive graphs ([57a6dead](https://github.com/craft-ts/craft-ts/commit/57a6dead))
- preserve Angular signal consumers during Craft swap ([970da148](https://github.com/craft-ts/craft-ts/commit/970da148))
- retrace mixed Angular and Craft effect graphs ([b3e81262](https://github.com/craft-ts/craft-ts/commit/b3e81262))
- lazy Craft-to-Angular computed invalidation ([032b0a78](https://github.com/craft-ts/craft-ts/commit/032b0a78))
- evaluate craftComputed once per invalidation ([754254a3](https://github.com/craft-ts/craft-ts/commit/754254a3))
- recover thrown craftComputed and restore craftWatch options ([b88138a2](https://github.com/craft-ts/craft-ts/commit/b88138a2))
- restore Angular injection context in host injector run ([c34846c4](https://github.com/craft-ts/craft-ts/commit/c34846c4))
- keep interpreter queries and derived readers live ([7e3ca19c](https://github.com/craft-ts/craft-ts/commit/7e3ca19c))
- destroy linked Craft watches and finish TestBed migration ([d6566282](https://github.com/craft-ts/craft-ts/commit/d6566282))
- destroy linked Craft watches on resource and form eviction ([0e922b43](https://github.com/craft-ts/craft-ts/commit/0e922b43))
- destroy parallel form field state on eviction ([1e6d676f](https://github.com/craft-ts/craft-ts/commit/1e6d676f))
- bind parallel form item injectors to form DestroyRef ([e0cd77c8](https://github.com/craft-ts/craft-ts/commit/e0cd77c8))
- drop the page MCP client card on goodbye, not on every socket close ([8f204b85](https://github.com/craft-ts/craft-ts/commit/8f204b85))
- target the single ready page tab even when a reloading card remains ([c5c34c8b](https://github.com/craft-ts/craft-ts/commit/c5c34c8b))
- assign a new page clientId instead of evicting an already-open tab ([a432f387](https://github.com/craft-ts/craft-ts/commit/a432f387))
- treat a silent page WebSocket as reloading via protocol ping ([e5256f19](https://github.com/craft-ts/craft-ts/commit/e5256f19))
- load lazy route components and keep param signals live ([05d0672d](https://github.com/craft-ts/craft-ts/commit/05d0672d))
- wait for hello/ok, goodbye on tab close, and back off page MCP reconnects ([71ce4d27](https://github.com/craft-ts/craft-ts/commit/71ce4d27))
- resolve loadChildren and flush view transitions synchronously ([afed71f5](https://github.com/craft-ts/craft-ts/commit/afed71f5))
- keep page MCP navigate optional and destroy the badge on stop ([29947f59](https://github.com/craft-ts/craft-ts/commit/29947f59))
- stop stay loops and query remounts on Craft matches ([f64463a6](https://github.com/craft-ts/craft-ts/commit/f64463a6))
- say page targets one ready tab and wire demo navigate for goto ([5827e913](https://github.com/craft-ts/craft-ts/commit/5827e913))
- slice Craft matches per nested outlet depth ([61d43048](https://github.com/craft-ts/craft-ts/commit/61d43048))
- reuse parent outlets and honor Craft redirects ([52a4584b](https://github.com/craft-ts/craft-ts/commit/52a4584b))
- keep in-flight loadComponent across match reuse ([5c6eba9d](https://github.com/craft-ts/craft-ts/commit/5c6eba9d))
- close Craft router seam without Angular Router ([450f979c](https://github.com/craft-ts/craft-ts/commit/450f979c))
- isolate view-transition state and skipLocationChange url ([6ecb805c](https://github.com/craft-ts/craft-ts/commit/6ecb805c))
- clear view-transition state on skip and recover without Angular Router ([2caa38f7](https://github.com/craft-ts/craft-ts/commit/2caa38f7))
- subscribe Craft router trace to CRAFT_ROUTER events ([43726581](https://github.com/craft-ts/craft-ts/commit/43726581))
- move remaining Angular islands and restore TestBed tests ([b10e83e3](https://github.com/craft-ts/craft-ts/commit/b10e83e3))
- close Angular island cut without runtime require ([73df561d](https://github.com/craft-ts/craft-ts/commit/73df561d))
- restore DestroyRef on the Angular island ([d98612f9](https://github.com/craft-ts/craft-ts/commit/d98612f9))
- restore lib typecheck, CI coverage, and router contracts ([11b78e6e](https://github.com/craft-ts/craft-ts/commit/11b78e6e))
- keep TestBed remainder off CI until ngc is green ([8b581470](https://github.com/craft-ts/craft-ts/commit/8b581470))
- import CraftPendingComponentHost from @craft-ng/angular ([7fd880ee](https://github.com/craft-ts/craft-ts/commit/7fd880ee))
- treat Angular injection context as in-context for craftEffect ([c0fe4242](https://github.com/craft-ts/craft-ts/commit/c0fe4242))
- survive a destroyed Angular host injector and load templates as text ([7dba1804](https://github.com/craft-ts/craft-ts/commit/7dba1804))
- break the core<->angular build cycle and restore the interpreter suite ([56390ed6](https://github.com/craft-ts/craft-ts/commit/56390ed6))
- build both packages without Angular in the output ([c0fd44c7](https://github.com/craft-ts/craft-ts/commit/c0fd44c7))
- typecheck the demo cleanly ([820abcab](https://github.com/craft-ts/craft-ts/commit/820abcab))
- make a bound <select> show the value it is bound to ([ad110b12](https://github.com/craft-ts/craft-ts/commit/ad110b12))
- keep server function demo dependency free ([3e1b1b8b](https://github.com/craft-ts/craft-ts/commit/3e1b1b8b))
- support first publication after package rename ([aa8e9782](https://github.com/craft-ts/craft-ts/commit/aa8e9782))
- make demo release sync idempotent ([edcd82be](https://github.com/craft-ts/craft-ts/commit/edcd82be))
- push release commits before publishing ([a391b5ee](https://github.com/craft-ts/craft-ts/commit/a391b5ee))
- stabilize release validation ([caac4c93](https://github.com/craft-ts/craft-ts/commit/caac4c93))
- resume partial package releases ([72cf096b](https://github.com/craft-ts/craft-ts/commit/72cf096b))
- **component:** let a pendingBlock survive a synchronous suspension ([428603f0](https://github.com/craft-ts/craft-ts/commit/428603f0))
- **core:** keep the persister independent of effect timing ([aae62441](https://github.com/craft-ts/craft-ts/commit/aae62441))
- **core:** keep sibling dependency maps when a primitive has none ([7f30357c](https://github.com/craft-ts/craft-ts/commit/7f30357c))
- **correlation-id:** stop every binding from depending on the correlation id ([eda8dceb](https://github.com/craft-ts/craft-ts/commit/eda8dceb))
- **demo:** give the pagination demos the boundary they were missing ([d16e4d9c](https://github.com/craft-ts/craft-ts/commit/d16e4d9c))
- **demo:** restore the btn class on the pagination buttons ([b287029b](https://github.com/craft-ts/craft-ts/commit/b287029b))
- **demo:** pass direct yieldable callback lint ([b7784800](https://github.com/craft-ts/craft-ts/commit/b7784800))
- **effect:** route httpDeps were silently empty after the scope rename ([b8adf791](https://github.com/craft-ts/craft-ts/commit/b8adf791))
- **effect:** six more silently-broken type positions, found by sweeping ([1149e617](https://github.com/craft-ts/craft-ts/commit/1149e617))
- **effect:** merge main, and purge the old API the compiler could not see ([b1076de2](https://github.com/craft-ts/craft-ts/commit/b1076de2))
- **mutation:** run the loader once per call, on the right params ([e4f1075a](https://github.com/craft-ts/craft-ts/commit/e4f1075a))
- **pagination:** keep the previous rows while the next page loads ([d4b416c5](https://github.com/craft-ts/craft-ts/commit/d4b416c5))
- **pagination:** make `state` agree with the rows on screen ([7e26f84e](https://github.com/craft-ts/craft-ts/commit/7e26f84e))
- **router:** keep the route component alive across a param change ([6d993304](https://github.com/craft-ts/craft-ts/commit/6d993304))
- **signals:** stop alien-signals from overruling craft's own semantics ([5c95e956](https://github.com/craft-ts/craft-ts/commit/5c95e956))
- **signals:** let a self-referential read stay undefined, not throw ([d11dbe6a](https://github.com/craft-ts/craft-ts/commit/d11dbe6a))
- **style:** give the plugin's imports real specifiers ([f9e0d929](https://github.com/craft-ts/craft-ts/commit/f9e0d929))

### 🔥 Performance

- **insert-select:** stop a selected item from depending on the whole collection ([21471f16](https://github.com/craft-ts/craft-ts/commit/21471f16))

### ⚠️ Breaking Changes

- **effect:** land wave 1 — \_tag discriminant and providedIn scope ([d81618e4](https://github.com/craft-ts/craft-ts/commit/d81618e4))
  two public API renames.
  craftException({ code }) -> craftException({ \_tag })
  craftService({ scope }) -> craftService({ providedIn })
  Everything the Effect dossier needed is now on one branch: waves 0 through 3,
  finding 0.1-b closed, and the 2.6 scope leak fixed.
  Measured before merging (tools/effect-typecost/bench-wave1.mjs):
  type-check published build -0.00% instantiations; component specs -0.03%;
  effect specs -0.04% (marginally CHEAPER, because
  EffectExceptionOf collapsed from a transposition to the
  identity once craft adopted \_tag). Core specs read +0.89%, but
  that program carries 32 diagnostics more than its baseline and
  TypeScript explores further in error recovery — the figure is
  confounded, not a cost.
  runtime identical. Discrimination is 6.8 ns/op on both sides; the
  apparent +7.5% on isCraftException sits inside the reference
  branch's own noise band (11.9-13.3 ns over three runs).
  MIGRATION HAZARD, and it is not visible in those numbers. `scope ->
providedIn` fails loudly: the field is required, so every call site errors.
  `code -> _tag` can fail SILENTLY: exception plumbing written as
  `X extends { code: infer C }` or `Extract<X, { readonly code: string }>`
  resolves to `never` instead of erroring. That is how route exhaustiveness
  stayed switched off across several commits here while every library test
  passed. Anyone with generic types over craft exceptions should grep for those
  two shapes before trusting a green build.
  tools/craft-migrate-errors/ ships the codemod that did ~90% of this.
- **effect:** task 1.4 — service scope becomes providedIn ([f5b19d14](https://github.com/craft-ts/craft-ts/commit/f5b19d14))

### ❤️ Thank You

- Claude Opus 5
- Claude Sonnet 5
- Cursor @cursoragent
- Romain

## 0.7.0-beta.14 (2026-08-26)

### 🚀 Features

- render Craft nodes through a native DOM adapter ([316c7390](https://github.com/craft-ts/craft-ts/commit/316c7390))
- run craftHttpClient on fetch ([97cc30f6](https://github.com/craft-ts/craft-ts/commit/97cc30f6))
- run craft reactivity on alien-signals ([77d2023c](https://github.com/craft-ts/craft-ts/commit/77d2023c))
- replace Angular EnvironmentInjector with CraftInjector ([57ababc6](https://github.com/craft-ts/craft-ts/commit/57ababc6))
- replace Angular Router with a Craft history matcher ([de4b1b85](https://github.com/craft-ts/craft-ts/commit/de4b1b85))
- list reloading page clients so agents can see ghosts ([c1864131](https://github.com/craft-ts/craft-ts/commit/c1864131))
- drop Angular peers from core and ship @craft-ng/angular ([e508a56a](https://github.com/craft-ts/craft-ts/commit/e508a56a))
- delete the Angular island and run the core suite without Angular ([2820439c](https://github.com/craft-ts/craft-ts/commit/2820439c))
- boot, build and serve the demo without Angular ([de1808c8](https://github.com/craft-ts/craft-ts/commit/de1808c8))
- add Effect server function architecture demo ([ef34067e](https://github.com/craft-ts/craft-ts/commit/ef34067e))
- enforce Effect v4 diagnostics ([d4147d7d](https://github.com/craft-ts/craft-ts/commit/d4147d7d))
- detect server functions defined outside \*.fn-serveur.ts files ([454e6ef0](https://github.com/craft-ts/craft-ts/commit/454e6ef0))
- add SSR and hydration runtime ([803b66a0](https://github.com/craft-ts/craft-ts/commit/803b66a0))
- pass npm OTP during release ([10b7c4c6](https://github.com/craft-ts/craft-ts/commit/10b7c4c6))
- make craftMiddleware yieldable ([59c24215](https://github.com/craft-ts/craft-ts/commit/59c24215))
- seal level 2 and record the matrix of the design system ([e80bcffc](https://github.com/craft-ts/craft-ts/commit/e80bcffc))
- context obligations that stop the build — wave 3, tasks 23 to 26 ([721d90c0](https://github.com/craft-ts/craft-ts/commit/721d90c0))
- style queries from the CLI and from MCP — wave 4, task 29 ([9d98b496](https://github.com/craft-ts/craft-ts/commit/9d98b496))
- **component:** propagate contract channels through every node ([b489b88b](https://github.com/craft-ts/craft-ts/commit/b489b88b))
- **component:** add scheduled each rendering ([2d7833b5](https://github.com/craft-ts/craft-ts/commit/2d7833b5))
- **core:** carry opaque contract channels through the vnode ([1460885c](https://github.com/craft-ts/craft-ts/commit/1460885c))
- **core:** craftStateMachine ([d6b5a6f5](https://github.com/craft-ts/craft-ts/commit/d6b5a6f5))
- **core:** accept bare transitions without transitionSetup ([04410fcd](https://github.com/craft-ts/craft-ts/commit/04410fcd))
- **core:** addressable primitive registry ([cc4cab6f](https://github.com/craft-ts/craft-ts/commit/cc4cab6f))
- **core:** machine history and back navigation ([da6c755c](https://github.com/craft-ts/craft-ts/commit/da6c755c))
- **core:** persist a machine history across a reload ([58ade6b3](https://github.com/craft-ts/craft-ts/commit/58ade6b3))
- **core:** mark replay writes, and stop poisoning unsettled resources ([2ec0e604](https://github.com/craft-ts/craft-ts/commit/2ec0e604))
- **core:** freeze a resource's params while its value is being restored ([fdaf15f7](https://github.com/craft-ts/craft-ts/commit/fdaf15f7))
- **core:** restore a resource without detaching it from its loader ([6f326bc9](https://github.com/craft-ts/craft-ts/commit/6f326bc9))
- **core:** tell apart hosts that can exist several times ([cace8434](https://github.com/craft-ts/craft-ts/commit/cace8434))
- **core:** do not record a moment identical to the current one ([4b37a5fd](https://github.com/craft-ts/craft-ts/commit/4b37a5fd))
- **demo:** add the yield\* Effect example, with a live pump trace ([347aa2df](https://github.com/craft-ts/craft-ts/commit/347aa2df))
- **demo:** profile editor state machine example ([273333c9](https://github.com/craft-ts/craft-ts/commit/273333c9))
- **demo:** history and back navigation on the profile editor ([84e3af6d](https://github.com/craft-ts/craft-ts/commit/84e3af6d))
- **demo:** one state machine per row ([94f743ed](https://github.com/craft-ts/craft-ts/commit/94f743ed))
- **demo:** a mini design system built on @craft-ts/style ([a649c205](https://github.com/craft-ts/craft-ts/commit/a649c205))
- **demo-effect:** route the sync/async members example and unblock syncEffect ([8f134944](https://github.com/craft-ts/craft-ts/commit/8f134944))
- **dev-tools:** prevent colocated craft services and components ([f6ee5d32](https://github.com/craft-ts/craft-ts/commit/f6ee5d32))
- **dev-tools:** extend architecture graph backends ([cd59da6e](https://github.com/craft-ts/craft-ts/commit/cd59da6e))
- **dev-tools:** make craftStateMachine a host in the dependency graph ([8f62caae](https://github.com/craft-ts/craft-ts/commit/8f62caae))
- **dev-tools:** style nodes in the graph, and the predicates over them ([f1d99ed6](https://github.com/craft-ts/craft-ts/commit/f1d99ed6))
- **effect:** wave-0 throwaway prototype — yield\* Effect in the craft pump ([cfdbaa49](https://github.com/craft-ts/craft-ts/commit/cfdbaa49))
- **effect:** wave 2 — the @craft-ts/effect bridge, on Effect v4 ([d2697034](https://github.com/craft-ts/craft-ts/commit/d2697034))
- **effect:** wave 3, and close the 2.6 scope leak ([39a4e715](https://github.com/craft-ts/craft-ts/commit/39a4e715))
- **effect:** close finding 0.1-b — Effect errors checked at compile time ([407eb146](https://github.com/craft-ts/craft-ts/commit/407eb146))
- **effect:** task 3.3 — fine dependency-graph edges, completing wave 3 ([0b088eb9](https://github.com/craft-ts/craft-ts/commit/0b088eb9))
- ⚠️ **effect:** task 1.4 — service scope becomes providedIn ([f5b19d14](https://github.com/craft-ts/craft-ts/commit/f5b19d14))
- ⚠️ **effect:** land wave 1 — \_tag discriminant and providedIn scope ([d81618e4](https://github.com/craft-ts/craft-ts/commit/d81618e4))
- **effect:** add Effect-aware Craft adapters ([3a037252](https://github.com/craft-ts/craft-ts/commit/3a037252))
- **effect:** add Effect quickstart and adapter boundaries ([395b2880](https://github.com/craft-ts/craft-ts/commit/395b2880))
- **effect:** restrict Effect usage to loaders ([f5fe9d05](https://github.com/craft-ts/craft-ts/commit/f5fe9d05))
- **effect:** computedEffect becomes the Effect counterpart of craftComputed ([0aded2d3](https://github.com/craft-ts/craft-ts/commit/0aded2d3))
- **mcp:** treat architecture tests as the agent graph contract ([e48effa3](https://github.com/craft-ts/craft-ts/commit/e48effa3))
- **server-functions:** client boundary V2 — client middleware, client context, craftHandshake ([ec044d1a](https://github.com/craft-ts/craft-ts/commit/ec044d1a))
- **server-functions:** craftHandshakeMiddleware remplace requireClientDI ([83e1ddd9](https://github.com/craft-ts/craft-ts/commit/83e1ddd9))
- **style:** sketch the design system so the API problems surface now ([ae7e5901](https://github.com/craft-ts/craft-ts/commit/ae7e5901))
- **style:** turn the sketch into the package — wave 1 of the plan ([bf23cdae](https://github.com/craft-ts/craft-ts/commit/bf23cdae))
- **style:** seal level 1 with lint rules and migrate the witness component ([d5a422bd](https://github.com/craft-ts/craft-ts/commit/d5a422bd))
- **style:** the axis vocabulary — wave 2, tasks 12 to 14 ([cc1cb6bc](https://github.com/craft-ts/craft-ts/commit/cc1cb6bc))
- **style:** the axis budget and the branch sum — wave 2 complete ([fd112467](https://github.com/craft-ts/craft-ts/commit/fd112467))
- **style-testing:** the visual matrix — wave 2, tasks 17 to 20 ([92f23fc6](https://github.com/craft-ts/craft-ts/commit/92f23fc6))

### 🩹 Fixes

- stop leaking Angular types from craft public indexes ([1fcc0de6](https://github.com/craft-ts/craft-ts/commit/1fcc0de6))
- keep SignalSource yieldable and HostSignal readonly ([4568fc9a](https://github.com/craft-ts/craft-ts/commit/4568fc9a))
- keep defer interaction listening on non-element parents ([4009ed18](https://github.com/craft-ts/craft-ts/commit/4009ed18))
- preserve HTTP error status and repeated query params ([029955af](https://github.com/craft-ts/craft-ts/commit/029955af))
- connect Craft and Angular reactive graphs ([57a6dead](https://github.com/craft-ts/craft-ts/commit/57a6dead))
- preserve Angular signal consumers during Craft swap ([970da148](https://github.com/craft-ts/craft-ts/commit/970da148))
- retrace mixed Angular and Craft effect graphs ([b3e81262](https://github.com/craft-ts/craft-ts/commit/b3e81262))
- lazy Craft-to-Angular computed invalidation ([032b0a78](https://github.com/craft-ts/craft-ts/commit/032b0a78))
- evaluate craftComputed once per invalidation ([754254a3](https://github.com/craft-ts/craft-ts/commit/754254a3))
- recover thrown craftComputed and restore craftWatch options ([b88138a2](https://github.com/craft-ts/craft-ts/commit/b88138a2))
- restore Angular injection context in host injector run ([c34846c4](https://github.com/craft-ts/craft-ts/commit/c34846c4))
- keep interpreter queries and derived readers live ([7e3ca19c](https://github.com/craft-ts/craft-ts/commit/7e3ca19c))
- destroy linked Craft watches and finish TestBed migration ([d6566282](https://github.com/craft-ts/craft-ts/commit/d6566282))
- destroy linked Craft watches on resource and form eviction ([0e922b43](https://github.com/craft-ts/craft-ts/commit/0e922b43))
- destroy parallel form field state on eviction ([1e6d676f](https://github.com/craft-ts/craft-ts/commit/1e6d676f))
- bind parallel form item injectors to form DestroyRef ([e0cd77c8](https://github.com/craft-ts/craft-ts/commit/e0cd77c8))
- drop the page MCP client card on goodbye, not on every socket close ([8f204b85](https://github.com/craft-ts/craft-ts/commit/8f204b85))
- target the single ready page tab even when a reloading card remains ([c5c34c8b](https://github.com/craft-ts/craft-ts/commit/c5c34c8b))
- assign a new page clientId instead of evicting an already-open tab ([a432f387](https://github.com/craft-ts/craft-ts/commit/a432f387))
- treat a silent page WebSocket as reloading via protocol ping ([e5256f19](https://github.com/craft-ts/craft-ts/commit/e5256f19))
- load lazy route components and keep param signals live ([05d0672d](https://github.com/craft-ts/craft-ts/commit/05d0672d))
- wait for hello/ok, goodbye on tab close, and back off page MCP reconnects ([71ce4d27](https://github.com/craft-ts/craft-ts/commit/71ce4d27))
- resolve loadChildren and flush view transitions synchronously ([afed71f5](https://github.com/craft-ts/craft-ts/commit/afed71f5))
- keep page MCP navigate optional and destroy the badge on stop ([29947f59](https://github.com/craft-ts/craft-ts/commit/29947f59))
- stop stay loops and query remounts on Craft matches ([f64463a6](https://github.com/craft-ts/craft-ts/commit/f64463a6))
- say page targets one ready tab and wire demo navigate for goto ([5827e913](https://github.com/craft-ts/craft-ts/commit/5827e913))
- slice Craft matches per nested outlet depth ([61d43048](https://github.com/craft-ts/craft-ts/commit/61d43048))
- reuse parent outlets and honor Craft redirects ([52a4584b](https://github.com/craft-ts/craft-ts/commit/52a4584b))
- keep in-flight loadComponent across match reuse ([5c6eba9d](https://github.com/craft-ts/craft-ts/commit/5c6eba9d))
- close Craft router seam without Angular Router ([450f979c](https://github.com/craft-ts/craft-ts/commit/450f979c))
- isolate view-transition state and skipLocationChange url ([6ecb805c](https://github.com/craft-ts/craft-ts/commit/6ecb805c))
- clear view-transition state on skip and recover without Angular Router ([2caa38f7](https://github.com/craft-ts/craft-ts/commit/2caa38f7))
- subscribe Craft router trace to CRAFT_ROUTER events ([43726581](https://github.com/craft-ts/craft-ts/commit/43726581))
- move remaining Angular islands and restore TestBed tests ([b10e83e3](https://github.com/craft-ts/craft-ts/commit/b10e83e3))
- close Angular island cut without runtime require ([73df561d](https://github.com/craft-ts/craft-ts/commit/73df561d))
- restore DestroyRef on the Angular island ([d98612f9](https://github.com/craft-ts/craft-ts/commit/d98612f9))
- restore lib typecheck, CI coverage, and router contracts ([11b78e6e](https://github.com/craft-ts/craft-ts/commit/11b78e6e))
- keep TestBed remainder off CI until ngc is green ([8b581470](https://github.com/craft-ts/craft-ts/commit/8b581470))
- import CraftPendingComponentHost from @craft-ng/angular ([7fd880ee](https://github.com/craft-ts/craft-ts/commit/7fd880ee))
- treat Angular injection context as in-context for craftEffect ([c0fe4242](https://github.com/craft-ts/craft-ts/commit/c0fe4242))
- survive a destroyed Angular host injector and load templates as text ([7dba1804](https://github.com/craft-ts/craft-ts/commit/7dba1804))
- break the core<->angular build cycle and restore the interpreter suite ([56390ed6](https://github.com/craft-ts/craft-ts/commit/56390ed6))
- build both packages without Angular in the output ([c0fd44c7](https://github.com/craft-ts/craft-ts/commit/c0fd44c7))
- typecheck the demo cleanly ([820abcab](https://github.com/craft-ts/craft-ts/commit/820abcab))
- make a bound <select> show the value it is bound to ([ad110b12](https://github.com/craft-ts/craft-ts/commit/ad110b12))
- keep server function demo dependency free ([3e1b1b8b](https://github.com/craft-ts/craft-ts/commit/3e1b1b8b))
- support first publication after package rename ([aa8e9782](https://github.com/craft-ts/craft-ts/commit/aa8e9782))
- make demo release sync idempotent ([edcd82be](https://github.com/craft-ts/craft-ts/commit/edcd82be))
- push release commits before publishing ([a391b5ee](https://github.com/craft-ts/craft-ts/commit/a391b5ee))
- stabilize release validation ([caac4c93](https://github.com/craft-ts/craft-ts/commit/caac4c93))
- resume partial package releases ([72cf096b](https://github.com/craft-ts/craft-ts/commit/72cf096b))
- **component:** let a pendingBlock survive a synchronous suspension ([428603f0](https://github.com/craft-ts/craft-ts/commit/428603f0))
- **core:** keep the persister independent of effect timing ([aae62441](https://github.com/craft-ts/craft-ts/commit/aae62441))
- **core:** keep sibling dependency maps when a primitive has none ([7f30357c](https://github.com/craft-ts/craft-ts/commit/7f30357c))
- **correlation-id:** stop every binding from depending on the correlation id ([eda8dceb](https://github.com/craft-ts/craft-ts/commit/eda8dceb))
- **demo:** give the pagination demos the boundary they were missing ([d16e4d9c](https://github.com/craft-ts/craft-ts/commit/d16e4d9c))
- **demo:** restore the btn class on the pagination buttons ([b287029b](https://github.com/craft-ts/craft-ts/commit/b287029b))
- **effect:** route httpDeps were silently empty after the scope rename ([b8adf791](https://github.com/craft-ts/craft-ts/commit/b8adf791))
- **effect:** six more silently-broken type positions, found by sweeping ([1149e617](https://github.com/craft-ts/craft-ts/commit/1149e617))
- **effect:** merge main, and purge the old API the compiler could not see ([b1076de2](https://github.com/craft-ts/craft-ts/commit/b1076de2))
- **mutation:** run the loader once per call, on the right params ([e4f1075a](https://github.com/craft-ts/craft-ts/commit/e4f1075a))
- **pagination:** keep the previous rows while the next page loads ([d4b416c5](https://github.com/craft-ts/craft-ts/commit/d4b416c5))
- **pagination:** make `state` agree with the rows on screen ([7e26f84e](https://github.com/craft-ts/craft-ts/commit/7e26f84e))
- **router:** keep the route component alive across a param change ([6d993304](https://github.com/craft-ts/craft-ts/commit/6d993304))
- **signals:** stop alien-signals from overruling craft's own semantics ([5c95e956](https://github.com/craft-ts/craft-ts/commit/5c95e956))
- **signals:** let a self-referential read stay undefined, not throw ([d11dbe6a](https://github.com/craft-ts/craft-ts/commit/d11dbe6a))
- **style:** give the plugin's imports real specifiers ([f9e0d929](https://github.com/craft-ts/craft-ts/commit/f9e0d929))

### 🔥 Performance

- **insert-select:** stop a selected item from depending on the whole collection ([21471f16](https://github.com/craft-ts/craft-ts/commit/21471f16))

### ⚠️ Breaking Changes

- **effect:** land wave 1 — \_tag discriminant and providedIn scope ([d81618e4](https://github.com/craft-ts/craft-ts/commit/d81618e4))
  two public API renames.
  craftException({ code }) -> craftException({ \_tag })
  craftService({ scope }) -> craftService({ providedIn })
  Everything the Effect dossier needed is now on one branch: waves 0 through 3,
  finding 0.1-b closed, and the 2.6 scope leak fixed.
  Measured before merging (tools/effect-typecost/bench-wave1.mjs):
  type-check published build -0.00% instantiations; component specs -0.03%;
  effect specs -0.04% (marginally CHEAPER, because
  EffectExceptionOf collapsed from a transposition to the
  identity once craft adopted \_tag). Core specs read +0.89%, but
  that program carries 32 diagnostics more than its baseline and
  TypeScript explores further in error recovery — the figure is
  confounded, not a cost.
  runtime identical. Discrimination is 6.8 ns/op on both sides; the
  apparent +7.5% on isCraftException sits inside the reference
  branch's own noise band (11.9-13.3 ns over three runs).
  MIGRATION HAZARD, and it is not visible in those numbers. `scope ->
providedIn` fails loudly: the field is required, so every call site errors.
  `code -> _tag` can fail SILENTLY: exception plumbing written as
  `X extends { code: infer C }` or `Extract<X, { readonly code: string }>`
  resolves to `never` instead of erroring. That is how route exhaustiveness
  stayed switched off across several commits here while every library test
  passed. Anyone with generic types over craft exceptions should grep for those
  two shapes before trusting a green build.
  tools/craft-migrate-errors/ ships the codemod that did ~90% of this.
- **effect:** task 1.4 — service scope becomes providedIn ([f5b19d14](https://github.com/craft-ts/craft-ts/commit/f5b19d14))

### ❤️ Thank You

- Claude Opus 5
- Claude Sonnet 5
- Cursor @cursoragent
- Romain

## 0.7.0-beta.13 (2026-08-21)

### 🚀 Features

- render Craft nodes through a native DOM adapter ([316c7390](https://github.com/craft-ts/craft-ts/commit/316c7390))
- run craftHttpClient on fetch ([97cc30f6](https://github.com/craft-ts/craft-ts/commit/97cc30f6))
- run craft reactivity on alien-signals ([77d2023c](https://github.com/craft-ts/craft-ts/commit/77d2023c))
- replace Angular EnvironmentInjector with CraftInjector ([57ababc6](https://github.com/craft-ts/craft-ts/commit/57ababc6))
- replace Angular Router with a Craft history matcher ([de4b1b85](https://github.com/craft-ts/craft-ts/commit/de4b1b85))
- list reloading page clients so agents can see ghosts ([c1864131](https://github.com/craft-ts/craft-ts/commit/c1864131))
- drop Angular peers from core and ship @craft-ng/angular ([e508a56a](https://github.com/craft-ts/craft-ts/commit/e508a56a))
- delete the Angular island and run the core suite without Angular ([2820439c](https://github.com/craft-ts/craft-ts/commit/2820439c))
- boot, build and serve the demo without Angular ([de1808c8](https://github.com/craft-ts/craft-ts/commit/de1808c8))
- add Effect server function architecture demo ([ef34067e](https://github.com/craft-ts/craft-ts/commit/ef34067e))
- enforce Effect v4 diagnostics ([d4147d7d](https://github.com/craft-ts/craft-ts/commit/d4147d7d))
- detect server functions defined outside \*.fn-serveur.ts files ([454e6ef0](https://github.com/craft-ts/craft-ts/commit/454e6ef0))
- add SSR and hydration runtime ([803b66a0](https://github.com/craft-ts/craft-ts/commit/803b66a0))
- pass npm OTP during release ([10b7c4c6](https://github.com/craft-ts/craft-ts/commit/10b7c4c6))
- **component:** add scheduled each rendering ([2d7833b5](https://github.com/craft-ts/craft-ts/commit/2d7833b5))
- **core:** craftStateMachine ([d6b5a6f5](https://github.com/craft-ts/craft-ts/commit/d6b5a6f5))
- **core:** accept bare transitions without transitionSetup ([04410fcd](https://github.com/craft-ts/craft-ts/commit/04410fcd))
- **core:** addressable primitive registry ([cc4cab6f](https://github.com/craft-ts/craft-ts/commit/cc4cab6f))
- **core:** machine history and back navigation ([da6c755c](https://github.com/craft-ts/craft-ts/commit/da6c755c))
- **core:** persist a machine history across a reload ([58ade6b3](https://github.com/craft-ts/craft-ts/commit/58ade6b3))
- **core:** mark replay writes, and stop poisoning unsettled resources ([2ec0e604](https://github.com/craft-ts/craft-ts/commit/2ec0e604))
- **core:** freeze a resource's params while its value is being restored ([fdaf15f7](https://github.com/craft-ts/craft-ts/commit/fdaf15f7))
- **core:** restore a resource without detaching it from its loader ([6f326bc9](https://github.com/craft-ts/craft-ts/commit/6f326bc9))
- **core:** tell apart hosts that can exist several times ([cace8434](https://github.com/craft-ts/craft-ts/commit/cace8434))
- **core:** do not record a moment identical to the current one ([4b37a5fd](https://github.com/craft-ts/craft-ts/commit/4b37a5fd))
- **demo:** add the yield\* Effect example, with a live pump trace ([347aa2df](https://github.com/craft-ts/craft-ts/commit/347aa2df))
- **demo:** profile editor state machine example ([273333c9](https://github.com/craft-ts/craft-ts/commit/273333c9))
- **demo:** history and back navigation on the profile editor ([84e3af6d](https://github.com/craft-ts/craft-ts/commit/84e3af6d))
- **demo:** one state machine per row ([94f743ed](https://github.com/craft-ts/craft-ts/commit/94f743ed))
- **dev-tools:** extend architecture graph backends ([cd59da6e](https://github.com/craft-ts/craft-ts/commit/cd59da6e))
- **dev-tools:** make craftStateMachine a host in the dependency graph ([8f62caae](https://github.com/craft-ts/craft-ts/commit/8f62caae))
- **effect:** wave-0 throwaway prototype — yield\* Effect in the craft pump ([cfdbaa49](https://github.com/craft-ts/craft-ts/commit/cfdbaa49))
- **effect:** wave 2 — the @craft-ts/effect bridge, on Effect v4 ([d2697034](https://github.com/craft-ts/craft-ts/commit/d2697034))
- **effect:** wave 3, and close the 2.6 scope leak ([39a4e715](https://github.com/craft-ts/craft-ts/commit/39a4e715))
- **effect:** close finding 0.1-b — Effect errors checked at compile time ([407eb146](https://github.com/craft-ts/craft-ts/commit/407eb146))
- **effect:** task 3.3 — fine dependency-graph edges, completing wave 3 ([0b088eb9](https://github.com/craft-ts/craft-ts/commit/0b088eb9))
- ⚠️ **effect:** task 1.4 — service scope becomes providedIn ([f5b19d14](https://github.com/craft-ts/craft-ts/commit/f5b19d14))
- ⚠️ **effect:** land wave 1 — \_tag discriminant and providedIn scope ([d81618e4](https://github.com/craft-ts/craft-ts/commit/d81618e4))
- **effect:** add Effect-aware Craft adapters ([3a037252](https://github.com/craft-ts/craft-ts/commit/3a037252))
- **effect:** add Effect quickstart and adapter boundaries ([395b2880](https://github.com/craft-ts/craft-ts/commit/395b2880))
- **effect:** restrict Effect usage to loaders ([f5fe9d05](https://github.com/craft-ts/craft-ts/commit/f5fe9d05))
- **mcp:** treat architecture tests as the agent graph contract ([e48effa3](https://github.com/craft-ts/craft-ts/commit/e48effa3))
- **server-functions:** client boundary V2 — client middleware, client context, craftHandshake ([ec044d1a](https://github.com/craft-ts/craft-ts/commit/ec044d1a))
- **server-functions:** craftHandshakeMiddleware remplace requireClientDI ([83e1ddd9](https://github.com/craft-ts/craft-ts/commit/83e1ddd9))

### 🩹 Fixes

- stop leaking Angular types from craft public indexes ([1fcc0de6](https://github.com/craft-ts/craft-ts/commit/1fcc0de6))
- keep SignalSource yieldable and HostSignal readonly ([4568fc9a](https://github.com/craft-ts/craft-ts/commit/4568fc9a))
- keep defer interaction listening on non-element parents ([4009ed18](https://github.com/craft-ts/craft-ts/commit/4009ed18))
- preserve HTTP error status and repeated query params ([029955af](https://github.com/craft-ts/craft-ts/commit/029955af))
- connect Craft and Angular reactive graphs ([57a6dead](https://github.com/craft-ts/craft-ts/commit/57a6dead))
- preserve Angular signal consumers during Craft swap ([970da148](https://github.com/craft-ts/craft-ts/commit/970da148))
- retrace mixed Angular and Craft effect graphs ([b3e81262](https://github.com/craft-ts/craft-ts/commit/b3e81262))
- lazy Craft-to-Angular computed invalidation ([032b0a78](https://github.com/craft-ts/craft-ts/commit/032b0a78))
- evaluate craftComputed once per invalidation ([754254a3](https://github.com/craft-ts/craft-ts/commit/754254a3))
- recover thrown craftComputed and restore craftWatch options ([b88138a2](https://github.com/craft-ts/craft-ts/commit/b88138a2))
- restore Angular injection context in host injector run ([c34846c4](https://github.com/craft-ts/craft-ts/commit/c34846c4))
- keep interpreter queries and derived readers live ([7e3ca19c](https://github.com/craft-ts/craft-ts/commit/7e3ca19c))
- destroy linked Craft watches and finish TestBed migration ([d6566282](https://github.com/craft-ts/craft-ts/commit/d6566282))
- destroy linked Craft watches on resource and form eviction ([0e922b43](https://github.com/craft-ts/craft-ts/commit/0e922b43))
- destroy parallel form field state on eviction ([1e6d676f](https://github.com/craft-ts/craft-ts/commit/1e6d676f))
- bind parallel form item injectors to form DestroyRef ([e0cd77c8](https://github.com/craft-ts/craft-ts/commit/e0cd77c8))
- drop the page MCP client card on goodbye, not on every socket close ([8f204b85](https://github.com/craft-ts/craft-ts/commit/8f204b85))
- target the single ready page tab even when a reloading card remains ([c5c34c8b](https://github.com/craft-ts/craft-ts/commit/c5c34c8b))
- assign a new page clientId instead of evicting an already-open tab ([a432f387](https://github.com/craft-ts/craft-ts/commit/a432f387))
- treat a silent page WebSocket as reloading via protocol ping ([e5256f19](https://github.com/craft-ts/craft-ts/commit/e5256f19))
- load lazy route components and keep param signals live ([05d0672d](https://github.com/craft-ts/craft-ts/commit/05d0672d))
- wait for hello/ok, goodbye on tab close, and back off page MCP reconnects ([71ce4d27](https://github.com/craft-ts/craft-ts/commit/71ce4d27))
- resolve loadChildren and flush view transitions synchronously ([afed71f5](https://github.com/craft-ts/craft-ts/commit/afed71f5))
- keep page MCP navigate optional and destroy the badge on stop ([29947f59](https://github.com/craft-ts/craft-ts/commit/29947f59))
- stop stay loops and query remounts on Craft matches ([f64463a6](https://github.com/craft-ts/craft-ts/commit/f64463a6))
- say page targets one ready tab and wire demo navigate for goto ([5827e913](https://github.com/craft-ts/craft-ts/commit/5827e913))
- slice Craft matches per nested outlet depth ([61d43048](https://github.com/craft-ts/craft-ts/commit/61d43048))
- reuse parent outlets and honor Craft redirects ([52a4584b](https://github.com/craft-ts/craft-ts/commit/52a4584b))
- keep in-flight loadComponent across match reuse ([5c6eba9d](https://github.com/craft-ts/craft-ts/commit/5c6eba9d))
- close Craft router seam without Angular Router ([450f979c](https://github.com/craft-ts/craft-ts/commit/450f979c))
- isolate view-transition state and skipLocationChange url ([6ecb805c](https://github.com/craft-ts/craft-ts/commit/6ecb805c))
- clear view-transition state on skip and recover without Angular Router ([2caa38f7](https://github.com/craft-ts/craft-ts/commit/2caa38f7))
- subscribe Craft router trace to CRAFT_ROUTER events ([43726581](https://github.com/craft-ts/craft-ts/commit/43726581))
- move remaining Angular islands and restore TestBed tests ([b10e83e3](https://github.com/craft-ts/craft-ts/commit/b10e83e3))
- close Angular island cut without runtime require ([73df561d](https://github.com/craft-ts/craft-ts/commit/73df561d))
- restore DestroyRef on the Angular island ([d98612f9](https://github.com/craft-ts/craft-ts/commit/d98612f9))
- restore lib typecheck, CI coverage, and router contracts ([11b78e6e](https://github.com/craft-ts/craft-ts/commit/11b78e6e))
- keep TestBed remainder off CI until ngc is green ([8b581470](https://github.com/craft-ts/craft-ts/commit/8b581470))
- import CraftPendingComponentHost from @craft-ng/angular ([7fd880ee](https://github.com/craft-ts/craft-ts/commit/7fd880ee))
- treat Angular injection context as in-context for craftEffect ([c0fe4242](https://github.com/craft-ts/craft-ts/commit/c0fe4242))
- survive a destroyed Angular host injector and load templates as text ([7dba1804](https://github.com/craft-ts/craft-ts/commit/7dba1804))
- break the core<->angular build cycle and restore the interpreter suite ([56390ed6](https://github.com/craft-ts/craft-ts/commit/56390ed6))
- build both packages without Angular in the output ([c0fd44c7](https://github.com/craft-ts/craft-ts/commit/c0fd44c7))
- typecheck the demo cleanly ([820abcab](https://github.com/craft-ts/craft-ts/commit/820abcab))
- make a bound <select> show the value it is bound to ([ad110b12](https://github.com/craft-ts/craft-ts/commit/ad110b12))
- keep server function demo dependency free ([3e1b1b8b](https://github.com/craft-ts/craft-ts/commit/3e1b1b8b))
- support first publication after package rename ([aa8e9782](https://github.com/craft-ts/craft-ts/commit/aa8e9782))
- make demo release sync idempotent ([edcd82be](https://github.com/craft-ts/craft-ts/commit/edcd82be))
- push release commits before publishing ([a391b5ee](https://github.com/craft-ts/craft-ts/commit/a391b5ee))
- **component:** let a pendingNode survive a synchronous suspension ([428603f0](https://github.com/craft-ts/craft-ts/commit/428603f0))
- **core:** keep the persister independent of effect timing ([aae62441](https://github.com/craft-ts/craft-ts/commit/aae62441))
- **core:** keep sibling dependency maps when a primitive has none ([7f30357c](https://github.com/craft-ts/craft-ts/commit/7f30357c))
- **correlation-id:** stop every binding from depending on the correlation id ([eda8dceb](https://github.com/craft-ts/craft-ts/commit/eda8dceb))
- **demo:** give the pagination demos the boundary they were missing ([d16e4d9c](https://github.com/craft-ts/craft-ts/commit/d16e4d9c))
- **demo:** restore the btn class on the pagination buttons ([b287029b](https://github.com/craft-ts/craft-ts/commit/b287029b))
- **effect:** route httpDeps were silently empty after the scope rename ([b8adf791](https://github.com/craft-ts/craft-ts/commit/b8adf791))
- **effect:** six more silently-broken type positions, found by sweeping ([1149e617](https://github.com/craft-ts/craft-ts/commit/1149e617))
- **effect:** merge main, and purge the old API the compiler could not see ([b1076de2](https://github.com/craft-ts/craft-ts/commit/b1076de2))
- **mutation:** run the loader once per call, on the right params ([e4f1075a](https://github.com/craft-ts/craft-ts/commit/e4f1075a))
- **pagination:** keep the previous rows while the next page loads ([d4b416c5](https://github.com/craft-ts/craft-ts/commit/d4b416c5))
- **pagination:** make `state` agree with the rows on screen ([7e26f84e](https://github.com/craft-ts/craft-ts/commit/7e26f84e))
- **router:** keep the route component alive across a param change ([6d993304](https://github.com/craft-ts/craft-ts/commit/6d993304))
- **signals:** stop alien-signals from overruling craft's own semantics ([5c95e956](https://github.com/craft-ts/craft-ts/commit/5c95e956))
- **signals:** let a self-referential read stay undefined, not throw ([d11dbe6a](https://github.com/craft-ts/craft-ts/commit/d11dbe6a))

### 🔥 Performance

- **insert-select:** stop a selected item from depending on the whole collection ([21471f16](https://github.com/craft-ts/craft-ts/commit/21471f16))

### ⚠️ Breaking Changes

- **effect:** land wave 1 — \_tag discriminant and providedIn scope ([d81618e4](https://github.com/craft-ts/craft-ts/commit/d81618e4))
  two public API renames.
  craftException({ code }) -> craftException({ \_tag })
  craftService({ scope }) -> craftService({ providedIn })
  Everything the Effect dossier needed is now on one branch: waves 0 through 3,
  finding 0.1-b closed, and the 2.6 scope leak fixed.
  Measured before merging (tools/effect-typecost/bench-wave1.mjs):
  type-check published build -0.00% instantiations; component specs -0.03%;
  effect specs -0.04% (marginally CHEAPER, because
  EffectExceptionOf collapsed from a transposition to the
  identity once craft adopted \_tag). Core specs read +0.89%, but
  that program carries 32 diagnostics more than its baseline and
  TypeScript explores further in error recovery — the figure is
  confounded, not a cost.
  runtime identical. Discrimination is 6.8 ns/op on both sides; the
  apparent +7.5% on isCraftException sits inside the reference
  branch's own noise band (11.9-13.3 ns over three runs).
  MIGRATION HAZARD, and it is not visible in those numbers. `scope ->
providedIn` fails loudly: the field is required, so every call site errors.
  `code -> _tag` can fail SILENTLY: exception plumbing written as
  `X extends { code: infer C }` or `Extract<X, { readonly code: string }>`
  resolves to `never` instead of erroring. That is how route exhaustiveness
  stayed switched off across several commits here while every library test
  passed. Anyone with generic types over craft exceptions should grep for those
  two shapes before trusting a green build.
  tools/craft-migrate-errors/ ships the codemod that did ~90% of this.
- **effect:** task 1.4 — service scope becomes providedIn ([f5b19d14](https://github.com/craft-ts/craft-ts/commit/f5b19d14))

### ❤️ Thank You

- Claude Opus 5
- Claude Sonnet 5
- Cursor @cursoragent
- Romain

## 0.7.0-beta.12 (2026-08-21)

### 🚀 Features

- render Craft nodes through a native DOM adapter ([316c7390](https://github.com/craft-ts/craft-ts/commit/316c7390))
- run craftHttpClient on fetch ([97cc30f6](https://github.com/craft-ts/craft-ts/commit/97cc30f6))
- run craft reactivity on alien-signals ([77d2023c](https://github.com/craft-ts/craft-ts/commit/77d2023c))
- replace Angular EnvironmentInjector with CraftInjector ([57ababc6](https://github.com/craft-ts/craft-ts/commit/57ababc6))
- replace Angular Router with a Craft history matcher ([de4b1b85](https://github.com/craft-ts/craft-ts/commit/de4b1b85))
- list reloading page clients so agents can see ghosts ([c1864131](https://github.com/craft-ts/craft-ts/commit/c1864131))
- drop Angular peers from core and ship @craft-ng/angular ([e508a56a](https://github.com/craft-ts/craft-ts/commit/e508a56a))
- delete the Angular island and run the core suite without Angular ([2820439c](https://github.com/craft-ts/craft-ts/commit/2820439c))
- boot, build and serve the demo without Angular ([de1808c8](https://github.com/craft-ts/craft-ts/commit/de1808c8))
- add Effect server function architecture demo ([ef34067e](https://github.com/craft-ts/craft-ts/commit/ef34067e))
- enforce Effect v4 diagnostics ([d4147d7d](https://github.com/craft-ts/craft-ts/commit/d4147d7d))
- detect server functions defined outside \*.fn-serveur.ts files ([454e6ef0](https://github.com/craft-ts/craft-ts/commit/454e6ef0))
- add SSR and hydration runtime ([803b66a0](https://github.com/craft-ts/craft-ts/commit/803b66a0))
- pass npm OTP during release ([10b7c4c6](https://github.com/craft-ts/craft-ts/commit/10b7c4c6))
- **component:** add scheduled each rendering ([2d7833b5](https://github.com/craft-ts/craft-ts/commit/2d7833b5))
- **core:** craftStateMachine ([d6b5a6f5](https://github.com/craft-ts/craft-ts/commit/d6b5a6f5))
- **core:** accept bare transitions without transitionSetup ([04410fcd](https://github.com/craft-ts/craft-ts/commit/04410fcd))
- **core:** addressable primitive registry ([cc4cab6f](https://github.com/craft-ts/craft-ts/commit/cc4cab6f))
- **core:** machine history and back navigation ([da6c755c](https://github.com/craft-ts/craft-ts/commit/da6c755c))
- **core:** persist a machine history across a reload ([58ade6b3](https://github.com/craft-ts/craft-ts/commit/58ade6b3))
- **core:** mark replay writes, and stop poisoning unsettled resources ([2ec0e604](https://github.com/craft-ts/craft-ts/commit/2ec0e604))
- **core:** freeze a resource's params while its value is being restored ([fdaf15f7](https://github.com/craft-ts/craft-ts/commit/fdaf15f7))
- **core:** restore a resource without detaching it from its loader ([6f326bc9](https://github.com/craft-ts/craft-ts/commit/6f326bc9))
- **core:** tell apart hosts that can exist several times ([cace8434](https://github.com/craft-ts/craft-ts/commit/cace8434))
- **core:** do not record a moment identical to the current one ([4b37a5fd](https://github.com/craft-ts/craft-ts/commit/4b37a5fd))
- **demo:** add the yield\* Effect example, with a live pump trace ([347aa2df](https://github.com/craft-ts/craft-ts/commit/347aa2df))
- **demo:** profile editor state machine example ([273333c9](https://github.com/craft-ts/craft-ts/commit/273333c9))
- **demo:** history and back navigation on the profile editor ([84e3af6d](https://github.com/craft-ts/craft-ts/commit/84e3af6d))
- **demo:** one state machine per row ([94f743ed](https://github.com/craft-ts/craft-ts/commit/94f743ed))
- **dev-tools:** extend architecture graph backends ([cd59da6e](https://github.com/craft-ts/craft-ts/commit/cd59da6e))
- **dev-tools:** make craftStateMachine a host in the dependency graph ([8f62caae](https://github.com/craft-ts/craft-ts/commit/8f62caae))
- **effect:** wave-0 throwaway prototype — yield\* Effect in the craft pump ([cfdbaa49](https://github.com/craft-ts/craft-ts/commit/cfdbaa49))
- **effect:** wave 2 — the @craft-ts/effect bridge, on Effect v4 ([d2697034](https://github.com/craft-ts/craft-ts/commit/d2697034))
- **effect:** wave 3, and close the 2.6 scope leak ([39a4e715](https://github.com/craft-ts/craft-ts/commit/39a4e715))
- **effect:** close finding 0.1-b — Effect errors checked at compile time ([407eb146](https://github.com/craft-ts/craft-ts/commit/407eb146))
- **effect:** task 3.3 — fine dependency-graph edges, completing wave 3 ([0b088eb9](https://github.com/craft-ts/craft-ts/commit/0b088eb9))
- ⚠️ **effect:** task 1.4 — service scope becomes providedIn ([f5b19d14](https://github.com/craft-ts/craft-ts/commit/f5b19d14))
- ⚠️ **effect:** land wave 1 — \_tag discriminant and providedIn scope ([d81618e4](https://github.com/craft-ts/craft-ts/commit/d81618e4))
- **effect:** add Effect-aware Craft adapters ([3a037252](https://github.com/craft-ts/craft-ts/commit/3a037252))
- **effect:** add Effect quickstart and adapter boundaries ([395b2880](https://github.com/craft-ts/craft-ts/commit/395b2880))
- **effect:** restrict Effect usage to loaders ([f5fe9d05](https://github.com/craft-ts/craft-ts/commit/f5fe9d05))
- **mcp:** treat architecture tests as the agent graph contract ([e48effa3](https://github.com/craft-ts/craft-ts/commit/e48effa3))
- **server-functions:** client boundary V2 — client middleware, client context, craftHandshake ([ec044d1a](https://github.com/craft-ts/craft-ts/commit/ec044d1a))
- **server-functions:** craftHandshakeMiddleware remplace requireClientDI ([83e1ddd9](https://github.com/craft-ts/craft-ts/commit/83e1ddd9))

### 🩹 Fixes

- stop leaking Angular types from craft public indexes ([1fcc0de6](https://github.com/craft-ts/craft-ts/commit/1fcc0de6))
- keep SignalSource yieldable and HostSignal readonly ([4568fc9a](https://github.com/craft-ts/craft-ts/commit/4568fc9a))
- keep defer interaction listening on non-element parents ([4009ed18](https://github.com/craft-ts/craft-ts/commit/4009ed18))
- preserve HTTP error status and repeated query params ([029955af](https://github.com/craft-ts/craft-ts/commit/029955af))
- connect Craft and Angular reactive graphs ([57a6dead](https://github.com/craft-ts/craft-ts/commit/57a6dead))
- preserve Angular signal consumers during Craft swap ([970da148](https://github.com/craft-ts/craft-ts/commit/970da148))
- retrace mixed Angular and Craft effect graphs ([b3e81262](https://github.com/craft-ts/craft-ts/commit/b3e81262))
- lazy Craft-to-Angular computed invalidation ([032b0a78](https://github.com/craft-ts/craft-ts/commit/032b0a78))
- evaluate craftComputed once per invalidation ([754254a3](https://github.com/craft-ts/craft-ts/commit/754254a3))
- recover thrown craftComputed and restore craftWatch options ([b88138a2](https://github.com/craft-ts/craft-ts/commit/b88138a2))
- restore Angular injection context in host injector run ([c34846c4](https://github.com/craft-ts/craft-ts/commit/c34846c4))
- keep interpreter queries and derived readers live ([7e3ca19c](https://github.com/craft-ts/craft-ts/commit/7e3ca19c))
- destroy linked Craft watches and finish TestBed migration ([d6566282](https://github.com/craft-ts/craft-ts/commit/d6566282))
- destroy linked Craft watches on resource and form eviction ([0e922b43](https://github.com/craft-ts/craft-ts/commit/0e922b43))
- destroy parallel form field state on eviction ([1e6d676f](https://github.com/craft-ts/craft-ts/commit/1e6d676f))
- bind parallel form item injectors to form DestroyRef ([e0cd77c8](https://github.com/craft-ts/craft-ts/commit/e0cd77c8))
- drop the page MCP client card on goodbye, not on every socket close ([8f204b85](https://github.com/craft-ts/craft-ts/commit/8f204b85))
- target the single ready page tab even when a reloading card remains ([c5c34c8b](https://github.com/craft-ts/craft-ts/commit/c5c34c8b))
- assign a new page clientId instead of evicting an already-open tab ([a432f387](https://github.com/craft-ts/craft-ts/commit/a432f387))
- treat a silent page WebSocket as reloading via protocol ping ([e5256f19](https://github.com/craft-ts/craft-ts/commit/e5256f19))
- load lazy route components and keep param signals live ([05d0672d](https://github.com/craft-ts/craft-ts/commit/05d0672d))
- wait for hello/ok, goodbye on tab close, and back off page MCP reconnects ([71ce4d27](https://github.com/craft-ts/craft-ts/commit/71ce4d27))
- resolve loadChildren and flush view transitions synchronously ([afed71f5](https://github.com/craft-ts/craft-ts/commit/afed71f5))
- keep page MCP navigate optional and destroy the badge on stop ([29947f59](https://github.com/craft-ts/craft-ts/commit/29947f59))
- stop stay loops and query remounts on Craft matches ([f64463a6](https://github.com/craft-ts/craft-ts/commit/f64463a6))
- say page targets one ready tab and wire demo navigate for goto ([5827e913](https://github.com/craft-ts/craft-ts/commit/5827e913))
- slice Craft matches per nested outlet depth ([61d43048](https://github.com/craft-ts/craft-ts/commit/61d43048))
- reuse parent outlets and honor Craft redirects ([52a4584b](https://github.com/craft-ts/craft-ts/commit/52a4584b))
- keep in-flight loadComponent across match reuse ([5c6eba9d](https://github.com/craft-ts/craft-ts/commit/5c6eba9d))
- close Craft router seam without Angular Router ([450f979c](https://github.com/craft-ts/craft-ts/commit/450f979c))
- isolate view-transition state and skipLocationChange url ([6ecb805c](https://github.com/craft-ts/craft-ts/commit/6ecb805c))
- clear view-transition state on skip and recover without Angular Router ([2caa38f7](https://github.com/craft-ts/craft-ts/commit/2caa38f7))
- subscribe Craft router trace to CRAFT_ROUTER events ([43726581](https://github.com/craft-ts/craft-ts/commit/43726581))
- move remaining Angular islands and restore TestBed tests ([b10e83e3](https://github.com/craft-ts/craft-ts/commit/b10e83e3))
- close Angular island cut without runtime require ([73df561d](https://github.com/craft-ts/craft-ts/commit/73df561d))
- restore DestroyRef on the Angular island ([d98612f9](https://github.com/craft-ts/craft-ts/commit/d98612f9))
- restore lib typecheck, CI coverage, and router contracts ([11b78e6e](https://github.com/craft-ts/craft-ts/commit/11b78e6e))
- keep TestBed remainder off CI until ngc is green ([8b581470](https://github.com/craft-ts/craft-ts/commit/8b581470))
- import CraftPendingComponentHost from @craft-ng/angular ([7fd880ee](https://github.com/craft-ts/craft-ts/commit/7fd880ee))
- treat Angular injection context as in-context for craftEffect ([c0fe4242](https://github.com/craft-ts/craft-ts/commit/c0fe4242))
- survive a destroyed Angular host injector and load templates as text ([7dba1804](https://github.com/craft-ts/craft-ts/commit/7dba1804))
- break the core<->angular build cycle and restore the interpreter suite ([56390ed6](https://github.com/craft-ts/craft-ts/commit/56390ed6))
- build both packages without Angular in the output ([c0fd44c7](https://github.com/craft-ts/craft-ts/commit/c0fd44c7))
- typecheck the demo cleanly ([820abcab](https://github.com/craft-ts/craft-ts/commit/820abcab))
- make a bound <select> show the value it is bound to ([ad110b12](https://github.com/craft-ts/craft-ts/commit/ad110b12))
- keep server function demo dependency free ([3e1b1b8b](https://github.com/craft-ts/craft-ts/commit/3e1b1b8b))
- support first publication after package rename ([aa8e9782](https://github.com/craft-ts/craft-ts/commit/aa8e9782))
- make demo release sync idempotent ([edcd82be](https://github.com/craft-ts/craft-ts/commit/edcd82be))
- **component:** let a pendingNode survive a synchronous suspension ([428603f0](https://github.com/craft-ts/craft-ts/commit/428603f0))
- **core:** keep the persister independent of effect timing ([aae62441](https://github.com/craft-ts/craft-ts/commit/aae62441))
- **core:** keep sibling dependency maps when a primitive has none ([7f30357c](https://github.com/craft-ts/craft-ts/commit/7f30357c))
- **correlation-id:** stop every binding from depending on the correlation id ([eda8dceb](https://github.com/craft-ts/craft-ts/commit/eda8dceb))
- **demo:** give the pagination demos the boundary they were missing ([d16e4d9c](https://github.com/craft-ts/craft-ts/commit/d16e4d9c))
- **demo:** restore the btn class on the pagination buttons ([b287029b](https://github.com/craft-ts/craft-ts/commit/b287029b))
- **effect:** route httpDeps were silently empty after the scope rename ([b8adf791](https://github.com/craft-ts/craft-ts/commit/b8adf791))
- **effect:** six more silently-broken type positions, found by sweeping ([1149e617](https://github.com/craft-ts/craft-ts/commit/1149e617))
- **effect:** merge main, and purge the old API the compiler could not see ([b1076de2](https://github.com/craft-ts/craft-ts/commit/b1076de2))
- **mutation:** run the loader once per call, on the right params ([e4f1075a](https://github.com/craft-ts/craft-ts/commit/e4f1075a))
- **pagination:** keep the previous rows while the next page loads ([d4b416c5](https://github.com/craft-ts/craft-ts/commit/d4b416c5))
- **pagination:** make `state` agree with the rows on screen ([7e26f84e](https://github.com/craft-ts/craft-ts/commit/7e26f84e))
- **router:** keep the route component alive across a param change ([6d993304](https://github.com/craft-ts/craft-ts/commit/6d993304))
- **signals:** stop alien-signals from overruling craft's own semantics ([5c95e956](https://github.com/craft-ts/craft-ts/commit/5c95e956))
- **signals:** let a self-referential read stay undefined, not throw ([d11dbe6a](https://github.com/craft-ts/craft-ts/commit/d11dbe6a))

### 🔥 Performance

- **insert-select:** stop a selected item from depending on the whole collection ([21471f16](https://github.com/craft-ts/craft-ts/commit/21471f16))

### ⚠️ Breaking Changes

- **effect:** land wave 1 — \_tag discriminant and providedIn scope ([d81618e4](https://github.com/craft-ts/craft-ts/commit/d81618e4))
  two public API renames.
  craftException({ code }) -> craftException({ \_tag })
  craftService({ scope }) -> craftService({ providedIn })
  Everything the Effect dossier needed is now on one branch: waves 0 through 3,
  finding 0.1-b closed, and the 2.6 scope leak fixed.
  Measured before merging (tools/effect-typecost/bench-wave1.mjs):
  type-check published build -0.00% instantiations; component specs -0.03%;
  effect specs -0.04% (marginally CHEAPER, because
  EffectExceptionOf collapsed from a transposition to the
  identity once craft adopted \_tag). Core specs read +0.89%, but
  that program carries 32 diagnostics more than its baseline and
  TypeScript explores further in error recovery — the figure is
  confounded, not a cost.
  runtime identical. Discrimination is 6.8 ns/op on both sides; the
  apparent +7.5% on isCraftException sits inside the reference
  branch's own noise band (11.9-13.3 ns over three runs).
  MIGRATION HAZARD, and it is not visible in those numbers. `scope ->
providedIn` fails loudly: the field is required, so every call site errors.
  `code -> _tag` can fail SILENTLY: exception plumbing written as
  `X extends { code: infer C }` or `Extract<X, { readonly code: string }>`
  resolves to `never` instead of erroring. That is how route exhaustiveness
  stayed switched off across several commits here while every library test
  passed. Anyone with generic types over craft exceptions should grep for those
  two shapes before trusting a green build.
  tools/craft-migrate-errors/ ships the codemod that did ~90% of this.
- **effect:** task 1.4 — service scope becomes providedIn ([f5b19d14](https://github.com/craft-ts/craft-ts/commit/f5b19d14))

### ❤️ Thank You

- Claude Opus 5
- Claude Sonnet 5
- Cursor @cursoragent
- Romain

## 0.7.0-beta.11 (2026-08-15)

### 🚀 Features

- **mcp:** ship a consumer MCP server, Agent Skills, and llms.txt ([690579d](https://github.com/craft-ts/craft-ts/commit/690579d))

### 🩹 Fixes

- **release:** version @craft-ts/mcp from its package.json ([f56c276](https://github.com/craft-ts/craft-ts/commit/f56c276))
- **release:** allow package-lock.json in the version bump ([bde68e9](https://github.com/craft-ts/craft-ts/commit/bde68e9))
- **release:** pack @craft-ts/mcp from an absolute path ([f112973](https://github.com/craft-ts/craft-ts/commit/f112973))

### ❤️ Thank You

- Cursor @cursoragent
- Romain

## 0.7.0-beta.10 (2026-08-15)

### 🩹 Fixes

- **component:** keep DOM listeners across patches and inherit parent route props ([51d1ae7](https://github.com/craft-ts/craft-ts/commit/51d1ae7))

### ❤️ Thank You

- Cursor @cursoragent
- Romain

## 0.7.0-beta.9 (2026-08-15)

### 🚀 Features

- **component:** add fieldControl a11y prop bundles ([0b24c02](https://github.com/craft-ts/craft-ts/commit/0b24c02))
- **component:** add disclosureControl ARIA linking ([c775e33](https://github.com/craft-ts/craft-ts/commit/c775e33))
- **component:** add buttonControl with opt-in keepFocusable ([27f80e6](https://github.com/craft-ts/craft-ts/commit/27f80e6))
- **component:** keep liveRegion mounted as an optional landmark ([db7403e](https://github.com/craft-ts/craft-ts/commit/db7403e))
- **component:** add getByRole and getByLabel template queries ([d0aacf4](https://github.com/craft-ts/craft-ts/commit/d0aacf4))
- **component:** add clickFocus for gesture-sync focusing ([410cf00](https://github.com/craft-ts/craft-ts/commit/410cf00))
- **core:** sync document lang and dir through BrowserDocument ([b65847b](https://github.com/craft-ts/craft-ts/commit/b65847b))

### 🩹 Fixes

- **component:** serialize htmlFor and boolean aria attributes ([2ddc6c2](https://github.com/craft-ts/craft-ts/commit/2ddc6c2))
- **component:** serialize boolean false on aria attributes ([594fc43](https://github.com/craft-ts/craft-ts/commit/594fc43))
- **component:** treat an explicit empty liveRegion label as provided ([1b6d4c1](https://github.com/craft-ts/craft-ts/commit/1b6d4c1))
- **component:** tighten getByRole errors and accessible names ([450eb2d](https://github.com/craft-ts/craft-ts/commit/450eb2d))
- **component:** restore RegExp lastIndex after getByRole name match ([85df08f](https://github.com/craft-ts/craft-ts/commit/85df08f))
- **component:** hide closed disclosure panels and clear label htmlFor ([5f04420](https://github.com/craft-ts/craft-ts/commit/5f04420))
- **core:** yield insertion state reads and writes ([83c9a18](https://github.com/craft-ts/craft-ts/commit/83c9a18))
- **core:** attach runtime meta to abstract inject helpers ([aeb0dc2](https://github.com/craft-ts/craft-ts/commit/aeb0dc2))

### ❤️ Thank You

- Cursor @cursoragent
- Romain

## 0.7.0-beta.8 (2026-08-13)

This was a version bump only, there were no code changes.

## 0.7.0-beta.7 (2026-08-13)

### 🚀 Features

- **component:** CSS variables contract for craft components ([dc6d2e8](https://github.com/craft-ts/craft-ts/commit/dc6d2e8))
- **component:** settledValue + pendingNode, type-safe suspension ([15a77ab](https://github.com/craft-ts/craft-ts/commit/15a77ab))
- **component:** pendingNode reloading slot, and reliable boundary recovery ([7dbf767](https://github.com/craft-ts/craft-ts/commit/7dbf767))

### ❤️ Thank You

- Claude Opus 5
- Romain

## 0.7.0-beta.6 (2026-08-12)

### 🚀 Features

- **forms:** support composed field insertions ([9dff8d8](https://github.com/craft-ts/craft-ts/commit/9dff8d8))
- **forms:** enforce grouped exception handling ([d807b88](https://github.com/craft-ts/craft-ts/commit/d807b88))

### ❤️ Thank You

- Romain

## 0.7.0-beta.5 (2026-08-11)

This was a version bump only, there were no code changes.

## 0.7.0-beta.4 (2026-08-11)

### 🩹 Fixes

- **release:** disable target log forwarding ([d34036b](https://github.com/craft-ts/craft-ts/commit/d34036b))

### ❤️ Thank You

- Romain

## 0.7.0-beta.3 (2026-08-11)

### 🩹 Fixes

- **release:** keep correlation tracking disabled in target ([72c35d8](https://github.com/craft-ts/craft-ts/commit/72c35d8))

### ❤️ Thank You

- Romain

## 0.7.0-beta.2 (2026-08-11)

### 🚀 Features

- add yieldable template contracts ([da8ebf1](https://github.com/craft-ts/craft-ts/commit/da8ebf1))
- add fine-grained component reactivity ([31c1a78](https://github.com/craft-ts/craft-ts/commit/31c1a78))
- **component:** merge component host properties ([099883b](https://github.com/craft-ts/craft-ts/commit/099883b))
- **component:** infer Angular directive inputs from node props ([50546af](https://github.com/craft-ts/craft-ts/commit/50546af))
- **component:** support configured Angular directive pipes ([e1076eb](https://github.com/craft-ts/craft-ts/commit/e1076eb))
- **component:** add scoped style registry and customization docs ([55f6432](https://github.com/craft-ts/craft-ts/commit/55f6432))
- **core:** add craftLazy for lazy service imports; rename untilSettled → craftUntilSettled ([c23c616](https://github.com/craft-ts/craft-ts/commit/c23c616))
- **core:** add craftMatch for exhaustive literal-union pattern matching ([1b2197c](https://github.com/craft-ts/craft-ts/commit/1b2197c))
- **core:** add Craft runtime registry ([02181ea](https://github.com/craft-ts/craft-ts/commit/02181ea))
- **core:** add Standard Schema validation primitives ([dfe47a4](https://github.com/craft-ts/craft-ts/commit/dfe47a4))
- **core:** add typed insertion pipes ([79d0ec9](https://github.com/craft-ts/craft-ts/commit/79d0ec9))
- **dev-tools:** add template migration tooling ([5e2ae2e](https://github.com/craft-ts/craft-ts/commit/5e2ae2e))
- **dev-tools:** enforce Craft HTTP transports ([a75157c](https://github.com/craft-ts/craft-ts/commit/a75157c))
- **dev-tools:** forbid Angular input output APIs ([4a37fd9](https://github.com/craft-ts/craft-ts/commit/4a37fd9))
- **dev-tools:** enforce yielded resource triggers ([2c240a8](https://github.com/craft-ts/craft-ts/commit/2c240a8))
- **graph:** polish dependency graph visualization ([fa25d06](https://github.com/craft-ts/craft-ts/commit/fa25d06))
- **release:** actionable git sync errors with fix commands ([e5892e6](https://github.com/craft-ts/craft-ts/commit/e5892e6))
- **routes:** make guarded data yieldable ([dddcd43](https://github.com/craft-ts/craft-ts/commit/dddcd43))
- **tooling:** add local log server and logs MCP server ([70849b6](https://github.com/craft-ts/craft-ts/commit/70849b6))

### 🩹 Fixes

- preserve demo template input state ([29efc15](https://github.com/craft-ts/craft-ts/commit/29efc15))
- **component:** accept literal element nodes ([28c7520](https://github.com/craft-ts/craft-ts/commit/28c7520))
- **demo:** use craft query status type ([c79a51d](https://github.com/craft-ts/craft-ts/commit/c79a51d))
- **demo:** keep app start callback synchronous ([c2939da](https://github.com/craft-ts/craft-ts/commit/c2939da))
- **release:** sync internal dependencies and demo tooling ([812fd0e](https://github.com/craft-ts/craft-ts/commit/812fd0e))

### ❤️ Thank You

- Claude
- Claude Opus 4.8
- Romain

## 0.7.0-beta.1 (2026-08-11)

### 🚀 Features

- add yieldable template contracts ([da8ebf1](https://github.com/craft-ts/craft-ts/commit/da8ebf1))
- add fine-grained component reactivity ([31c1a78](https://github.com/craft-ts/craft-ts/commit/31c1a78))
- **component:** merge component host properties ([099883b](https://github.com/craft-ts/craft-ts/commit/099883b))
- **component:** infer Angular directive inputs from node props ([50546af](https://github.com/craft-ts/craft-ts/commit/50546af))
- **component:** support configured Angular directive pipes ([e1076eb](https://github.com/craft-ts/craft-ts/commit/e1076eb))
- **component:** add scoped style registry and customization docs ([55f6432](https://github.com/craft-ts/craft-ts/commit/55f6432))
- **core:** add craftLazy for lazy service imports; rename untilSettled → craftUntilSettled ([c23c616](https://github.com/craft-ts/craft-ts/commit/c23c616))
- **core:** add craftMatch for exhaustive literal-union pattern matching ([1b2197c](https://github.com/craft-ts/craft-ts/commit/1b2197c))
- **core:** add Craft runtime registry ([02181ea](https://github.com/craft-ts/craft-ts/commit/02181ea))
- **core:** add Standard Schema validation primitives ([dfe47a4](https://github.com/craft-ts/craft-ts/commit/dfe47a4))
- **core:** add typed insertion pipes ([79d0ec9](https://github.com/craft-ts/craft-ts/commit/79d0ec9))
- **dev-tools:** add template migration tooling ([5e2ae2e](https://github.com/craft-ts/craft-ts/commit/5e2ae2e))
- **dev-tools:** enforce Craft HTTP transports ([a75157c](https://github.com/craft-ts/craft-ts/commit/a75157c))
- **dev-tools:** forbid Angular input output APIs ([4a37fd9](https://github.com/craft-ts/craft-ts/commit/4a37fd9))
- **dev-tools:** enforce yielded resource triggers ([2c240a8](https://github.com/craft-ts/craft-ts/commit/2c240a8))
- **graph:** polish dependency graph visualization ([fa25d06](https://github.com/craft-ts/craft-ts/commit/fa25d06))
- **release:** actionable git sync errors with fix commands ([e5892e6](https://github.com/craft-ts/craft-ts/commit/e5892e6))
- **routes:** make guarded data yieldable ([dddcd43](https://github.com/craft-ts/craft-ts/commit/dddcd43))
- **tooling:** add local log server and logs MCP server ([70849b6](https://github.com/craft-ts/craft-ts/commit/70849b6))

### 🩹 Fixes

- preserve demo template input state ([29efc15](https://github.com/craft-ts/craft-ts/commit/29efc15))
- **component:** accept literal element nodes ([28c7520](https://github.com/craft-ts/craft-ts/commit/28c7520))
- **demo:** use craft query status type ([c79a51d](https://github.com/craft-ts/craft-ts/commit/c79a51d))
- **release:** sync internal dependencies and demo tooling ([812fd0e](https://github.com/craft-ts/craft-ts/commit/812fd0e))

### ❤️ Thank You

- Claude
- Claude Opus 4.8
- Romain

## 0.6.0-beta.5 (2026-07-27)

### 🚀 Features

- add yieldable template contracts ([da8ebf1](https://github.com/craft-ts/craft-ts/commit/da8ebf1))
- **component:** merge component host properties ([099883b](https://github.com/craft-ts/craft-ts/commit/099883b))
- **component:** infer Angular directive inputs from node props ([50546af](https://github.com/craft-ts/craft-ts/commit/50546af))
- **component:** support configured Angular directive pipes ([e1076eb](https://github.com/craft-ts/craft-ts/commit/e1076eb))
- **component:** add scoped style registry and customization docs ([55f6432](https://github.com/craft-ts/craft-ts/commit/55f6432))
- **core:** add craftLazy for lazy service imports; rename untilSettled → craftUntilSettled ([c23c616](https://github.com/craft-ts/craft-ts/commit/c23c616))
- **core:** add craftMatch for exhaustive literal-union pattern matching ([1b2197c](https://github.com/craft-ts/craft-ts/commit/1b2197c))
- **release:** actionable git sync errors with fix commands ([e5892e6](https://github.com/craft-ts/craft-ts/commit/e5892e6))
- **tooling:** add local log server and logs MCP server ([70849b6](https://github.com/craft-ts/craft-ts/commit/70849b6))

### 🩹 Fixes

- **component:** accept literal element nodes ([28c7520](https://github.com/craft-ts/craft-ts/commit/28c7520))

### ❤️ Thank You

- Claude
- Claude Opus 4.8
- Romain

## 0.6.0-beta.4 (2026-07-23)

### 🚀 Features

- **core:** add craftLazy for lazy service imports; rename untilSettled → craftUntilSettled ([c23c616](https://github.com/craft-ts/craft-ts/commit/c23c616))
- **release:** actionable git sync errors with fix commands ([e5892e6](https://github.com/craft-ts/craft-ts/commit/e5892e6))

### ❤️ Thank You

- Claude Opus 4.8
- Romain

## 0.6.0-beta.2 (2026-07-20)

This was a version bump only, there were no code changes.

## 0.6.0-beta.1 (2026-07-20)

### 🚀 Features

- Enhance craft-service with provided input handling and branded service providers ([e3507f8](https://github.com/craft-ts/craft-ts/commit/e3507f8))
- add demo component for sending context to AI ([296c10e](https://github.com/craft-ts/craft-ts/commit/296c10e))
- add track functionality for dependency management in craftService ([56009ea](https://github.com/craft-ts/craft-ts/commit/56009ea))
- enhance route and service handling with typed providers and yield support ([c36489c](https://github.com/craft-ts/craft-ts/commit/c36489c))
- add route providers documentation and enhance abstract service functionality ([8c3a4db](https://github.com/craft-ts/craft-ts/commit/8c3a4db))
- implement generator-based redirectTo for type-safe dependency tracking in routes ([8223b4e](https://github.com/craft-ts/craft-ts/commit/8223b4e))
- introduce craftGen for reusable generator factories and enhance routing guards ([45e8f39](https://github.com/craft-ts/craft-ts/commit/45e8f39))
- enhance routing guards to support observables and async results ([6b2a770](https://github.com/craft-ts/craft-ts/commit/6b2a770))
- update version to 0.5.1-beta.0 in package.json ([5b2cace](https://github.com/craft-ts/craft-ts/commit/5b2cace))
- add per-file DI checks and ESLint workflow documentation ([f097662](https://github.com/craft-ts/craft-ts/commit/f097662))
- **core:** infrastructure CraftPrimitiveGen + craftUse ([03e2fc6](https://github.com/craft-ts/craft-ts/commit/03e2fc6))
- ⚠️ **core:** state/query/mutation/asyncProcess/queryParam retournent un générateur ([847ae73](https://github.com/craft-ts/craft-ts/commit/847ae73))
- ⚠️ **core:** suppression de track() ([f8780ce](https://github.com/craft-ts/craft-ts/commit/f8780ce))
- **core:** re-run loader on every imperative method call ([d72118d](https://github.com/craft-ts/craft-ts/commit/d72118d))
- **dev-tools:** codemod migrate-primitive-generators ([25c08b7](https://github.com/craft-ts/craft-ts/commit/25c08b7))
- **dev-tools:** règle require-primitive-generator-unwrap + maj des codemods ([3655a7e](https://github.com/craft-ts/craft-ts/commit/3655a7e))
- **forms:** type submit exception rules ([608753c](https://github.com/craft-ts/craft-ts/commit/608753c))
- **release:** add local multi-repo release command ([1ba0436](https://github.com/craft-ts/craft-ts/commit/1ba0436))
- **routes:** implement exhaustive route exception handling and child route mounting checks ([9bb55e5](https://github.com/craft-ts/craft-ts/commit/9bb55e5))

### 🩹 Fixes

- using afterRecomputation with readonly source ([ae220a7](https://github.com/craft-ts/craft-ts/commit/ae220a7))
- improve documentation clarity and correct typos across multiple files ([52859fb](https://github.com/craft-ts/craft-ts/commit/52859fb))
- **release:** install dependencies before local builds ([cd65e34](https://github.com/craft-ts/craft-ts/commit/cd65e34))

### ⚠️ Breaking Changes

- **core:** suppression de track() ([f8780ce](https://github.com/craft-ts/craft-ts/commit/f8780ce))
- **core:** state/query/mutation/asyncProcess/queryParam retournent un générateur ([847ae73](https://github.com/craft-ts/craft-ts/commit/847ae73))

### ❤️ Thank You

- Claude Fable 5
- Claude Opus 4.8
- Romain

## 0.1.0 (2026-03-29)

### 🚀 Features

- **core:** extract insert select changes ([6dcca39](https://github.com/craft-ts/craft-ts/commit/6dcca39))
- **exceptions:** add exceptions component and routing ([c3f12df](https://github.com/craft-ts/craft-ts/commit/c3f12df))

### 🩹 Fixes

- **core:** add missing insert-select implementation ([ae8dc4a](https://github.com/craft-ts/craft-ts/commit/ae8dc4a))

### ❤️ Thank You

- Romain

## 0.0.2 (2026-02-13)

### 🚀 Features

- enhance craft state management with detailed documentation and examples ([3125de5](https://github.com/craft-ts/craft-ts/commit/3125de5))
- enhance async methods tests and add detailed documentation for craft store functionality ([63bafe8](https://github.com/craft-ts/craft-ts/commit/63bafe8))
- add entities utilities and backlog documentation ([aff8650](https://github.com/craft-ts/craft-ts/commit/aff8650))
- enhance pagination placeholder data and add utility functions for entity management ([b589378](https://github.com/craft-ts/craft-ts/commit/b589378))
- enhance resource tracking and management in resourceById implementation ([6760d2a](https://github.com/craft-ts/craft-ts/commit/6760d2a))
- add comprehensive planning for 40 LinkedIn posts promoting craft-ts ([f3f0877](https://github.com/craft-ts/craft-ts/commit/f3f0877))

### 🩹 Fixes

- enable scoped store provider in test setup ([b1ecd7b](https://github.com/craft-ts/craft-ts/commit/b1ecd7b))

### ❤️ Thank You

- Romain
