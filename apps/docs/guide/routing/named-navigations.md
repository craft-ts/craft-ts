# Named navigations

A link says **what it does**; the route says **where that goes**. A page names
its navigations, `back` or `openProduct`, and knows no address of the
application. Its route answers each of them, with the data of the link already
typed.

**Use it when** a page or a component should not know the paths around it: a
product card shown on three pages, a panel reused elsewhere, a flow whose next
step depends on the session. [`CraftRouterLink`](/guide/routing/setup) stays
available for a link that names its address itself.

## Name the link

<<< @/tests/snippets/guide/routing/named-navigations/product.ts#page

There is nothing to declare, import or provide for a name. `a` reads it this way:

| Written                                   | Meaning                                                |
| ----------------------------------------- | ------------------------------------------------------ |
| `a('back', {}, 'Back')`                   | A navigation named `back`, answered above the link     |
| `a('help', { href: '#help' }, 'Help')`    | An ordinary link; `help` is only its name              |
| `a({ href: 'https://…' }, 'Docs')`        | An ordinary link without a name                        |
| `a({}, 'Tasks').pipe(CraftRouterLink(…))` | A link that gives its own address; no route answers it |
| `a({}, 'Tasks')`                          | Refused: neither a name nor an address                 |

What counts is the value of `href`. When the key is missing or its value is
`undefined`, the link has no address: the name is a navigation, and the route
answers it. An `href` that may be `undefined` therefore still needs an answer. An
`href` given as a function is an address, whatever it returns.

The address of a link goes in `href`, not in `attrs`, where the types would not
see it. Move it up, and leave the other attributes where they are:

```ts
// Before
a({ attrs: { href: '/terms', 'data-key': 'terms' } }, 'Terms');
// After
a({ href: '/terms', attrs: { 'data-key': 'terms' } }, 'Terms');
```

The type error of a link without an address may point at the element around it.
The lint rule `craft-ts/anchor-has-href` points at the link and says what to
write.

## The data comes from a service

`data` names the field of a service. The service computes what the route needs;
the component only passes it on, and its exact type reaches the answer.

<<< @/tests/snippets/guide/routing/named-navigations/product.ts#service

- In a list, the service prepares the data of each row, beside the item.
- While the field is `undefined` or `null`, or still loading, the link has no
  `href`: it leads nowhere until there is something to open.
- A link without `data` gives `{}`.
- `data: undefined` written as is is refused: no service would ever fill it.
- The link calls the reader without argument. A function that requires one is
  refused: write `data: () => read(row)`.

## Answer in the route

<<< @/tests/snippets/guide/routing/named-navigations/named-navigations.spec.ts#routes

The names and the data are completed by the editor. A name left out, a name no
link has, a field the link does not give, an unknown path or a missing parameter
does not compile. The answer needs neither a type nor `as const`.

Write the table with its names, and choose inside the answer. Two kinds of table
cannot be read by the types, and are refused:

| Refused                                      | Write instead                     |
| -------------------------------------------- | --------------------------------- |
| A dictionary: `Record<string, …>`            | The table, with each of its names |
| One table or another: `ok ? tableA : tableB` | One table: `go: () => ok ? … : …` |

The rule is the same for `handleNavigations`, on a route or in a component, and
for `renameNavigations`. A table imported from another file, checked with
`satisfies` or built by a generic function is accepted. A key that may be missing
answers nothing: its answer is checked, and the navigation goes on rising. An
empty table is refused where a link asks for an answer: remove it.

`to` is checked against `CraftRouterRoutesRegistry`. Write that list out with
[`CraftRouteRegistry`](/guide/routing/exception-handling), as for
`CraftRouterLink`: inferred from the routes that hold the answers, it is circular
(`TS7022`).

The pending screen, the error screen and the screens given to `renderComponent`
have links too: the table of the route answers them with those of the page.

### Go back

`historyBack({ fallback })` goes to the previous page of the application. The
link carries the address of `fallback`, for a middle click or a crawler, and goes
there when the page was opened directly.

- **One page at a time.** Until the browser has moved, a second click or call
  goes no further. The link also ignores a click the system counts as the second
  of a double click, even once the page has changed. A second click on another
  link of the page reached is followed. The Back button of the browser is not
  concerned: pressed twice, it goes back two entries.
- **Anchors are crossed.** After following `#anchor` links on a page, it returns
  to the page before, not to the same page at another anchor. This needs the
  Navigation API: without it, a link with an anchor followed on the page sends
  to `fallback`. So does, in Firefox, the same anchor followed twice. A fragment
  opened by the router (`navigate`, a `craftLink`) counts as a page of its own.

### Read a service

An answer may be a generator and read any service available to its route: a
global one, or one provided by this route or by a route above it.

<<< @/tests/snippets/guide/routing/named-navigations/named-navigations.spec.ts#service-answer

The address follows the service: when the session closes, the link changes. A
service nobody provides is refused where the application starts, with the path of
the route.

A link needs its address at once, and nobody stands behind an answer to show a
loader or an error. The compiler reads every form the answer may return, each
side of a condition included, and refuses what cannot answer now:

| In an answer                                  | Do instead                                           |
| --------------------------------------------- | ---------------------------------------------------- |
| `settledValue()`, or a computed that reads it | Read `value()` and answer for `undefined`            |
| An exception left unhandled                   | Handle it there with `catchTag`, or read `value()`   |
| `craftAwait`, `craftSleep`                    | Load it in a query of a service, and read that query |

It can only check what it sees. An answer annotated with `CraftNavigationHandler`
hides what it reads, and is refused: remove the annotation, or write
`satisfies CraftNavigationHandler<…>` after the function.

## Navigate without a link

`navigate('name', data)` asks the same table, from an event or a method of a
service:

<<< @/tests/snippets/guide/routing/named-navigations/named-navigations.spec.ts#navigate

A service that navigates must live where the answer can be seen: provided by the
route, or by a component below the one that answers. In a global service, or one
provided at the root, `navigate` is refused.

To leave a page because a service has changed, with nobody asking, use
[`navigateWhen`](/guide/routing/automatic-navigations).

## Who answers

The closest one above the link: a component, then the route, then the routes
above it.

A component answers with `handleNavigations`. The names it leaves out go on
rising:

<<< @/tests/snippets/guide/routing/named-navigations/named-navigations.spec.ts#layout

A child route leaves a name to the route above it with `parentRoute`. The parent
then answers once for all its children:

<<< @/tests/snippets/guide/routing/named-navigations/named-navigations.spec.ts#parent

When no route above answers, the application does not start:

```text
Navigation "openHelp" is not answered in path: "area/menu". Fix: list "openHelp" in handleNavigations of this route, or of a route above it
```

## Several links with the same name

Links may share a name, in one page or across its components. The answer runs for
each link, with the data of that link. When their data differ, the answer receives
one **or** the other: reading a field that only one of them has is refused.

Rename them only when they must go to different places. `renameNavigations` gives
another name to what rises from a node, with the same data:

<<< @/tests/snippets/guide/routing/named-navigations/named-navigations.spec.ts#rename

The pipe goes on what a component returns, `Panel().pipe(...)`, on an element, a
list or a condition. Above it, the old name no longer exists. The new name is
written in full letters, or is a union of names, each then answered; a `string`
is refused, since the route could not tell which name arrives.

A service provided above the rename asks for the old name from up there: the
rename does not reach it. Renaming that name is refused. Provide the service
below the rename, or answer the name above the service.

## Show that the page is on its way

While a page is waited for, its links carry `data-status="pending"`:

```css
a[data-status='pending'] {
  animation: link-pending 900ms ease-in-out 200ms infinite alternate;
}

@keyframes link-pending {
  to {
    opacity: 0.45;
  }
}

@media (prefers-reduced-motion: reduce) {
  a[data-status='pending'] {
    animation: none;
    text-decoration-style: dotted;
  }
}
```

The mark follows the **address** of the link, not its name:

- Two links to the same address are both marked, then both cleared, whatever
  their names and whichever was clicked.
- Two links of the same name with different data are two addresses: in a list,
  only the awaited row is marked.
- It does not depend on who navigates: a `navigate` from a service marks the
  links to that address too. A link whose address changes during the wait gains or
  loses the mark accordingly.
- Clicking a `historyBack` link marks **every** history-back link on screen, in
  the page and in its components, and the links to the page it returns to. The
  links to its `fallback` are not marked. Without a previous page, it goes to
  `fallback` and is marked like any other link.
- The Back button of the browser marks only the links to the address it reaches,
  even after a `historyBack` link whose move was refused, by
  [a blocker](/guide/routing/navigation-behaviour) for example.

The mark goes away once the page is shown, or when the navigation is cancelled,
replaced or refused. See
[Non-blocking navigation](/guide/routing/pending-ui#the-link-that-was-followed-data-status-pending).

## Limits

- **Do not annotate what a component returns** as `CraftNode` or
  `CraftNodeChild`. The annotation hides the navigations inside, as it hides the
  services: nothing asks for an answer, and the link fails when it is rendered.
- The route sees the links of a page loaded with `loadCraftComponent`, and those
  of child routes given by `children`, or by `loadChildren` returning a collection
  or its `toRoutes()`. When a page with navigations comes from a bare
  `loadComponent`, or children from a plain array, the application does not start:
  the message says to use `loadCraftComponent`, or a collection, first.
- TypeScript sometimes drops what makes a table unreadable before the check runs:
  `{ ...dictionary, go }` keeps only `go`, and `ok ? { go } : { go, more }`, between
  two constants with the same answer for `go`, keeps only the first table.
- `renameNavigations` applies to a rendered node, not to the definition of a
  component. A `matchNode` or a `headingSection` has no `.pipe`: wrap it in an
  element.
- The error screen of `provideRouteLoadErrorComponent` is not part of the table of
  the route. Answer its links inside the screen, with `handleNavigations`.
- A service provided by a route above does not see the answers of a child route.
  When it calls `navigate` with a name that only the child answers, the types
  accept it and the click fails with `Navigation "…" is not answered`. Answer the
  name in the route that provides the service.
- A mistyped name is a new navigation: the error is on the route, not on the link.

## See Also

- [Setup](/guide/routing/setup)
- [Leaving a page, scroll and search params](/guide/routing/navigation-behaviour)
- [Route providers](/guide/routing/route-providers)
- [Composition boundaries](/guide/components/composition-boundaries)
