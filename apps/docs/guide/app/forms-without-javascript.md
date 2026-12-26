# Forms without JavaScript

A form of a server-rendered page can reach its server function before the
application hydrates, or with JavaScript turned off. The browser posts it, the
server checks it, runs the function and redirects. With JavaScript, nothing
changes: `insertFormSubmit` and the mutation call the function as usual.

It needs a server render: a prerendered page cannot hold the token of a request.

## The function

The first level of its input may only hold texts, lists of texts and files.
Convert anything else in the schema.

<<< @/tests/snippets/guide/app/forms-without-javascript/forms.spec.ts#function

## Declare the form

Only a declared function can be reached by a form.

<<< @/tests/snippets/guide/app/forms-without-javascript/forms.spec.ts#forms

A field is `'text'`, `'password'` or `'list'`. A field that is not declared is
refused. The value of a `'password'` field is never written back into a page.

| Option            | Meaning                                                         |
| ----------------- | --------------------------------------------------------------- |
| `server`          | What `createServer` returned. Its limits and permissions apply. |
| `forms`           | The `serverForm` declarations.                                  |
| `secret`          | At least 32 bytes. Without it, the process does not start.      |
| `previousSecrets` | Still accepted to verify, never to sign.                        |
| `sessionId`       | Required: the signed-in session of a request, or `'none'`.      |
| `allowedOrigins`  | Added to `security.allowedOrigins`.                             |
| `tokenTtlMs`      | Life of a token. One hour by default.                           |

Generate a secret with `openssl rand -base64 48`. To rotate it, move the current
value to `previousSecrets` and set a new `secret`; drop the old one once its
tokens have expired.

With a function, a token is bound to the session it returns: it stops working
when the visitor signs in, out or as someone else. With `'none'` nothing is bound
to a session, so a token taken before signing in still works afterwards: send
[`forms.rotate()`](#the-token) when the session changes.

A message of your schema or of an exposed error that holds the submitted
password, whatever its case or spaces, is replaced with `Invalid value.`. That
comparison cannot see a hashed, truncated or otherwise transformed password:
never quote a password in a message.

## The form

`formProps` gives the `action`, `method` and `enctype` of the form. `formResult`
gives what the server refused, only on the page that answers such a post.

<<< @/tests/snippets/guide/app/forms-without-javascript/forms.spec.ts#component

- `{ files: true }` is required, by the types, when the input holds a file.
- Every control that is sent needs a `name` equal to its key. Give the submit
  button none: it would be an unknown field.
- To keep the typed texts after hydration, start the form state from
  `refused?.values`.
- `renderCraft` adds the hidden token to the form, and writes the `value` of a
  `textarea` and of a `select` where HTML expects them.

`formProps` takes a client made by `createServerFunctionClient` without client
middleware: a posted form runs none. A function whose middleware needs a client
context is refused at start-up.

## Serve the page and the post

Render the page with the forms of its request, then send its headers:

<<< @/tests/snippets/guide/app/forms-without-javascript/forms.spec.ts#page

`page.headers` adds `Cache-Control: private, no-store` to a page that holds a
token, and the cookie of a new visitor. Never put such a page in a cache. Call it
**after** the render, as above: once the headers were read no token can be signed,
and the render fails with `CRAFT_FORM_HEADERS_READ`.
Without `form`, rendering a page that uses `formProps` fails with
`CRAFT_FORM_CONTEXT_MISSING`, which covers prerendering.

Mount the post on `forms.path` (`/__server-forms`):

<<< @/tests/snippets/guide/app/forms-without-javascript/forms.spec.ts#post

| `outcome.type` | What happened              | Answer                         |
| -------------- | -------------------------- | ------------------------------ |
| `redirect`     | The function ran.          | `303` to the signed path.      |
| `invalid`      | The input was refused.     | Render `outcome.path` again.   |
| `refused`      | Nothing ran, or it failed. | A short text, with its status. |

A refused input renders the page that held the form again (`outcome.path`), and a
success is redirected to it. To go elsewhere after a success, or to add a marker
the page reads, give `returnPath` to `forms.page`: it must be a local path. Both
paths are signed in the token; `Referer` and posted values never choose them.
Leading slashes of the request's own path are collapsed into one.

`refuseBeforeBody` answers what the URL and the headers already refuse (form,
content type, origin, missing cookie, announced size) before `createHttpServer`
reads the body or gives the post an upload slot. `forms.handle` makes the same
checks again, and on its own too.

The `422` answer has the address of the endpoint. `hydrateCraft` puts the
address of the page back before the application starts.

## The token

The cookie is `__Host-craft-form`: 32 random bytes, `HttpOnly`, `Secure`,
`SameSite=Lax`. The token is an HMAC-SHA-256 of the version, that cookie, the
session identifier, the function identifier, the return path, the page path and
the expiry. It
is checked before the function runs, in constant time. It adds to the origin
check, and `security: { mode: 'off' }` does not remove it.

Send `forms.rotate()` as `Set-Cookie` with the response that signs someone in or
out: the tokens of the previous cookie stop working.

## Refusals

| Status | Cause                                                             |
| ------ | ----------------------------------------------------------------- |
| 400    | Unknown form, unknown or repeated field, unreadable body.         |
| 403    | Foreign or missing origin, invalid or expired token, permissions. |
| 405    | Not a `POST`.                                                     |
| 413    | Body above the limit of the function.                             |
| 415    | Another content type, or multipart for a function without files.  |
| 422    | Refused by the schema, the files or the handler (page rendered).  |
| 503    | No upload slot left.                                              |

An exposed business error keeps its own status. An unexpected error answers
`500` and says nothing to the sender; `craft.form.failed`, with the function and
the name of the error, is written to the logger of `createHttpServer`, or to the
console without it.

## Behind a proxy, or on Lambda

The origin of a browser is compared with the URL of the request. When TLS ends
before your process, or the host is rewritten, give the public origin:

```ts
createServerForms({
  server: functions,
  forms: [serverForm(addAnimal, { name: 'text' })],
  secret: process.env.FORM_SECRET,
  sessionId: 'none',
  allowedOrigins: ['https://app.example.com'],
});
```

Give the same list to `createHttpServer` (`allowedOrigins`), which checks the
origin first, and keep `trustedHosts` set. On AWS Lambda, give the adapter
`trustedHosts`; Lambda also caps the request payload (about 6 MB).

## Local development

Browsers treat `http://localhost` as a secure context, and Chromium accepts the
`__Host-` cookie there; this is covered by the browser tests of the demo. Other
browsers may not: use HTTPS locally if the post answers `403`. A plain HTTP
address other than `localhost` never receives the cookie.

## Limits

- Anyone can send a well-formed cookie, and a visitor with one can upload
  slowly and hold the upload slots: limit the duration and the number of
  concurrent requests per client at your proxy.
- A list in a multipart form holds about 64 values: above 64 parts beyond one per
  declared field and file, the post answers `400`.
- A token is not single-use, so a form sent twice runs the function twice: make
  the function idempotent.
- When a visitor without a cookie opens two tabs at the same time, the second
  cookie invalidates the token of the first.
- A `Referrer-Policy: no-referrer` added by your application makes browsers send
  `Origin: null`, and the post can answer `403`.
- A token lasts an hour by default. A form left open longer answers `403`, and
  what was typed is lost unless the browser's back button restores it.
- Refusals other than `422` are plain texts, not pages.
- Reloading a `422` page posts the form again, after the browser's warning.
- After hydration, `formResult` keeps returning the refused input until the next
  full page load.

A complete example, with its browser tests, is in `apps/demo-ssr` under
`src/app/animal`.
