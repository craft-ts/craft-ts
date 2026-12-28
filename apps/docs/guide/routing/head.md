# Head per route

A route says what its document is called, what describes it, which address is
the canonical one and in which language it is. The server renders it, and the
browser keeps it up to date as the visitor navigates.

```ts
craftRoute('animals', {
  component: AnimalsPage,
  head: craftRouteHead(function* () {
    return { title: 'Our animals', canonical: '/animals' };
  }),
});
```

## The fields

| Field         | What it writes                                                     |
| ------------- | ------------------------------------------------------------------ |
| `title`       | `<title>`                                                          |
| `lang`        | `<html lang="…">`                                                  |
| `description` | `<meta name="description">`                                        |
| `canonical`   | `<link rel="canonical">`, from a path or an absolute `http(s)` URL |
| `alternates`  | one `<link rel="alternate" hreflang="…">` per language             |
| `jsonLd`      | one `<script type="application/ld+json">` per object               |
| `openGraph`   | one `<meta property="og:…">` per field                             |

`craftRouteHead` takes a generator without parameters, like `holdUntil`: the
services it yields are dependencies of the route, checked like the others. It is
reactive as long as its route is on screen.

The wrapper is required: a bare generator does not compile, and is refused when
the routes are declared. It also brings the code that writes the head, so an
application with no `head` does not ship it.

## The language of the page

The deepest route that gives a `lang` wins, and an empty string counts as none.
When no route on screen gives one, the `lang` the document had before comes back.
After a server render that is the one the server wrote: give a `lang` to a root
route. While no route gives a `lang`, `<html lang>` is never touched.

`lang` is not linked to `@craft-ts/i18n`: give it the active language yourself,
from the state that holds it (see
[Reactive translation](/guide/i18n/runtime#reactive-translation)). The document
follows it.

<<< @/tests/snippets/guide/routing/head/head.spec.ts#lang

The browser writes the attribute. On the server, your application writes
`<html>`: see [The server render](#the-server-render). No `dir` is written.

## Open Graph

A page gets `og:*` tags when one of its routes declares `openGraph`, even as `{}`.

```ts
head: craftRouteHead(function* () {
  return {
    title: 'Rex',
    canonical: '/animals/42',
    openGraph: { type: 'article', image: '/photos/rex.jpg' },
  };
}),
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
The browser writes its own head only once hydration is over, even when your
server left `headHtml` out.

It also returns `htmlLang`, `undefined` when no route gives a `lang`. Craft
does not change your document, and this value is **not escaped**: escape it as
any attribute value. Craft exports no function for that. A language tag holds
only letters, digits and hyphens, so refusing anything else is enough.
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

`title` is a string. A title computed from data is `head.title`, which wins over
the static `title` of the same route. A function `title` does not compile, and is
refused when the routes are declared.

While no route on screen declares a `head`, a static `title` behaves as before.

## Titles in the server document

`headHtml` is empty when no route of the rendered page declares `head`, static
`title` included. When one does, the static titles of the other routes of the
page are merged with it. To have every static title written by the server, give
the root route a `head`, even an empty one:

```ts
head: craftRouteHead(function* () {
  return {};
}),
```
