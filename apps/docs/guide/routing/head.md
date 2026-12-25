# Head per route

A route says what its document is called, what describes it and which address
is the canonical one. The server writes it into `<head>`, and the browser keeps
it up to date as the visitor navigates.

```ts
craftRoute('animals', {
  component: AnimalsPage,
  head: function* () {
    return { title: 'Our animals', canonical: '/animals' };
  },
});
```

## The fields

| Field         | What it writes                                                     |
| ------------- | ------------------------------------------------------------------ |
| `title`       | `<title>`                                                          |
| `description` | `<meta name="description">`                                        |
| `canonical`   | `<link rel="canonical">`, from a path or an absolute `http(s)` URL |
| `alternates`  | one `<link rel="alternate" hreflang="…">` per language             |
| `jsonLd`      | one `<script type="application/ld+json">` per object               |
| `openGraph`   | one `<meta property="og:…">` per field                             |

`head` is a generator without parameters, like `holdUntil`: the services it
yields are dependencies of the route, checked like the others. It is reactive as
long as its route is on screen.

## Open Graph

A page gets `og:*` tags when one of its routes declares `openGraph`, even as `{}`.

```ts
head: function* () {
  return {
    title: 'Rex',
    canonical: '/animals/42',
    openGraph: { type: 'article', image: '/photos/rex.jpg' },
  };
},
```

| Field         | Property         | When it is missing       |
| ------------- | ---------------- | ------------------------ |
| `type`        | `og:type`        | no tag                   |
| `title`       | `og:title`       | the `title` of the page  |
| `description` | `og:description` | its `description`        |
| `url`         | `og:url`         | its `canonical`          |
| `image`       | `og:image`       | no tag                   |
| `imageAlt`    | `og:image:alt`   | no tag; needs an `image` |
| `siteName`    | `og:site_name`   | no tag                   |

Nested routes merge field by field, the deepest wins: a root route can declare
`siteName` and `type` once. `url` and `image` follow the rules of
[the public origin](#the-public-origin). No Twitter (`twitter:*`) tag is written.

## From the data of the page

`head` reads the queries the route already holds. There is no second loader.

<<< @/tests/snippets/guide/routing/head/head.spec.ts#route

A query that is not named by `holdUntil` may still be loading when the page
appears. `head` then publishes nothing until the value is there, and the head of
the parent route applies meanwhile (in development, a warning says so). Hold the
query when the server has to write it.

## The server render

`renderCraft` returns `headHtml` next to `html`. It is evaluated once the data
is ready, escaped, and counted in `maxHtmlBytes`. Hydration reuses these tags.
Pass the security policy of the application: without one, no data is transferred
to the browser.

<<< @/tests/snippets/guide/routing/head/head.spec.ts#server

Do not write your own `<title>`, description or canonical next to `headHtml`:
the document would hold two. Craft marks its tags with `data-craft-head` and
never changes or removes a tag without it.

## The public origin

A path such as `/animals/42` is completed with the origin given to
`provideCraftPublicOrigin('https://example.com')`. The `Host` header of the
request is never used. Without an origin, the tag is left out and a warning says
so in development. Any other URL (`javascript:`, `data:`, `//host`) is refused.

## Languages

`alternatesFor`, from `@craft-ts/i18n`, takes exactly the languages the runtime
declares: a missing or an unknown one does not compile.

<<< @/tests/snippets/guide/routing/head/head.spec.ts#alternates

## Which head applies

| Situation                                              | Head of the document                                            |
| ------------------------------------------------------ | --------------------------------------------------------------- |
| Nested routes                                          | the deepest wins field by field; `jsonLd` adds up               |
| Guards and `holdUntil` still running                   | the one of the page still on screen                             |
| `redirectTo`                                           | only the one of the target                                      |
| `renderComponent`, `globalError()`, a failed lazy load | the parents', plus the static `title` of the route refused      |
| `stay()`                                               | unchanged                                                       |
| `noop()` on a query in error                           | the page is shown; its `head` is interrupted, the parents apply |
| `head` fails                                           | the parents apply; the page never fails because of `head`       |
| Navigation replaced by another                         | its result is discarded                                         |
| Route left                                             | its tags are removed                                            |

When no route on screen gives a title, the original title of the document comes
back. After a server render the browser does not know it: give a `title` to a
root or parent route.

## `title`

A static `title` behaves as before while no route on screen declares a `head`.
A function `title` is evaluated like `head`, and `head.title` wins over it.

The title of a route with a function `title` is written when its page appears,
no longer when the address changes: while guards and `holdUntil` run, the
document keeps the title of the page still on screen.
