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

An `href` that may be `undefined` does not remove the navigation: the route still
answers for the case without one.

## The data comes from a service

`data` names the field of a service. The service computes what the route needs;
the component only passes it on, and its exact type reaches the answer.

<<< @/tests/snippets/guide/routing/named-navigations/product.ts#service

- In a list, the service prepares the data of each row, beside the item.
- While the field is `undefined` or `null`, or still loading, the link has no
  `href`: it leads nowhere until there is something to open.
- A link without `data` gives `{}`.
- `data: undefined` written as is is refused: no service would ever fill it.

## Answer in the route

<<< @/tests/snippets/guide/routing/named-navigations/named-navigations.spec.ts#routes

The names and the data are completed by the editor. A name left out, a name no
link has, a field the link does not give, an unknown path or a missing parameter
does not compile. The answer needs neither a type nor `as const`.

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

### Read a service

An answer may be a generator and read any service available to its route: a
global one, or one provided by this route or by a route above it.

<<< @/tests/snippets/guide/routing/named-navigations/named-navigations.spec.ts#service-answer

The address follows the service: when the session closes, the link changes. A
service nobody provides is refused where the application starts, with the path of
the route.

A link needs its address at once, and nobody stands behind an answer to show a
loader or an error. What cannot answer now is refused by the compiler:

| In an answer                                  | Do instead                                           |
| --------------------------------------------- | ---------------------------------------------------- |
| `settledValue()`, or a computed that reads it | Read `value()` and answer for `undefined`            |
| An exception left unhandled                   | Handle it there with `catchTag`, or read `value()`   |
| `craftAwait`, `craftSleep`                    | Load it in a query of a service, and read that query |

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
- The Back button of the browser marks only the links to the address it reaches.

The mark goes away once the page is shown, or when the navigation is cancelled,
replaced or refused. See
[Non-blocking navigation](/guide/routing/pending-ui#the-link-that-was-followed-data-status-pending).

## Limits

- **Do not annotate what a component returns** as `CraftNode` or
  `CraftNodeChild`. The annotation hides the navigations inside, as it hides the
  services: nothing asks for an answer, and the link fails when it is rendered.
- The route sees the links of a page loaded with `loadCraftComponent`, and those
  of child routes given by `children`, or by `loadChildren` returning a collection
  or its `toRoutes()`. A bare `loadComponent` or a plain array of children is
  refused, with what to write.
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
