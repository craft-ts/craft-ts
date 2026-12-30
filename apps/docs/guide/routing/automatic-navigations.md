# Automatic navigations

A payment succeeds, a draft receives its address: the application moves on, and
nobody clicked. `navigateWhen` writes these reasons in the route of the page
they leave. Each one reads the services of the route and returns **where to go**,
or `undefined` while there is no reason to go.

**Use it when** the state of a service, once settled, makes the page over. A click
that leads somewhere is a [named navigation](/guide/routing/named-navigations).
An address the visitor may not see is a [guard](/guide/routing/guards).

## Leave after a mutation

The service pays, and says which order is paid. It knows no address, and neither
does its page:

<<< @/tests/snippets/guide/routing/automatic-navigations/checkout.ts#service

The route decides what follows:

<<< @/tests/snippets/guide/routing/automatic-navigations/automatic-navigations.spec.ts#route

`orderPaid` is a name you choose. It says why the page is left, in the router
trace and in the architecture graph. The path and its parameters are checked
against `CraftRouterRoutesRegistry`, like those of a link.

The page is on screen before its reactions run, so provide the service they read
in the route, not in the component. A service nobody provides is refused where
the application starts, with the path of the route.

## Follow an autosave

A new draft gets its identifier from the first save. The page then moves to the
address of the note:

<<< @/tests/snippets/guide/routing/automatic-navigations/checkout.ts#autosave

<<< @/tests/snippets/guide/routing/automatic-navigations/automatic-navigations.spec.ts#autosave-route

## When it fires

A reaction fires when it goes **from nothing to a destination while its page is on
screen**, once. It fires again only after it has returned to nothing.

| Situation                                                 | What happens                                                      |
| --------------------------------------------------------- | ----------------------------------------------------------------- |
| The reason is already there on arrival, or on Back        | Nothing: the visitor asked for this page                          |
| The same page shows other route parameters                | A new arrival: what is already true does not count                |
| `settledValue()` of a source still loading                | Neither a reason to go nor a reason to stay: the reaction waits   |
| `settledValue()` of a mutation nobody called              | Nothing yet                                                       |
| A call ends after the route parameters changed            | `value()` leaves the page now shown: compare identifiers          |
| The page is left                                          | Its reactions stop                                                |
| The page is a parent of the one shown                     | Its reactions run whichever child is shown                        |
| One change makes several reactions ready                  | One departure: the first wins, the others are dropped             |
| A live guard refuses the page in the same change          | The guard decides                                                 |
| A [blocker](/guide/routing/navigation-behaviour) holds it | The visitor decides; if they stay, it is not tried again          |
| The address is already the current one                    | No navigation                                                     |
| Pages send to each other without end                      | Stopped after 20 in a row, with an error that names the reactions |
| Server rendering                                          | Not run. The browser follows them once it has taken over the page |

The first reaction is the one of the outermost route, then the first one written
in the table. The others do not wait for their turn, even when the page around
them stays on screen: each fires again once it has returned to nothing. When a
reason matters more than another, write it first.

::: warning A query that loads on arrival
`value()` is `undefined` while a query loads, which reads as "nothing". When the
answer arrives, the reaction fires, even if it was true all along. Read
`settledValue()` when the page loads that query itself.
:::

::: warning A call that ends after the parameters changed
The visitor adds `p1` to the basket and shows `p2` before the call ends: same
route, same service. While it loads, `value()` is `undefined`, so nothing is
true yet on `p2`. Then the answer about `p1` takes them away from `p2`.
`hasValue()` does the same.

Compare what was handled with the parameter of the route:

<<< @/tests/snippets/guide/routing/automatic-navigations/basket.ts#basket

<<< @/tests/snippets/guide/routing/automatic-navigations/automatic-navigations.spec.ts#product-route

`settledValue()` also stays on `p2`, and still leaves from `p1` when the visitor
waits there. But it then keeps holding the answer about `p1`, which never returns
to nothing: an `add` made on `p2` no longer leaves the page. Keep it for a call
made once for all parameters.
:::

To turn a visitor away from an address they should not see, such as the payment
of an order already paid, use `canActivate` or `redirectTo`. Those two run before
the page; `navigateWhen` runs after.

## Back

The page left is **replaced** in the history: nobody asked to leave it, and a Back
to a payment already made would be a dead end. Add `replaceUrl: false` to the
destination to keep it. Back then shows the page again, and it stays.

## What a reaction may do

It reads, and returns. It runs again each time something it reads changes, so the
compiler reads every form it may return, each side of a condition included, and
refuses:

| In a reaction               | Do instead                                           |
| --------------------------- | ---------------------------------------------------- |
| `navigate('name')`          | Return the destination                               |
| `craftAwait`, `craftSleep`  | Load it in a query of a service, and read that query |
| An exception left unhandled | Read `value()`, or handle it with `catchTag`         |

It can only check what it sees. A reaction annotated with
`CraftNavigateWhenReaction` hides what it reads, and is refused: write it without
the annotation, or with `satisfies CraftNavigateWhenReaction`.

The table follows the
[rule of named navigations](/guide/routing/named-navigations): each reaction is
written with its name, in a single table. A dictionary (`Record<string, …>`), one
table or another (`ok ? tableA : tableB`) and an empty table are refused. Choose
inside the reaction: `leave: () => ok ? … : undefined`.

Keep what a page must do before it is left, such as emptying the cart, in the
mutation: a reaction only says where to go.

::: tip Keep the path literal
Written inside `craftRoutes([...others, craftRoute(…)])`, **after** a spread, a
route loses the exact text of `to`, and the path is refused as a `string`. Put the
route before the spread, or in a constant of its own.
:::

## See Also

- [Named navigations](/guide/routing/named-navigations)
- [Route guards](/guide/routing/guards)
- [Leaving a page, scroll and search params](/guide/routing/navigation-behaviour)
- [Mutations](/guide/state/mutations)
