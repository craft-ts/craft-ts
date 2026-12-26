# Public and protected server functions

`serverFunction` is a transport contract. Authentication and authorization are
middleware concerns: do not add an `access: 'admin'` option or a parallel
`protectedServerFunction` helper.

## The canonical path

```text
client middleware
  → handshake / client context
  → existing server middleware
  → verified session and role
  → server-function handler
  → server dependency resolver
```

The browser may announce an identifier through `clientContext`, but that value
is untrusted. The server must load the session again and compare the claim with
the verified identity. A missing, expired or revoked session must stop the
middleware chain before the handler runs.

## Imports

The server side — `serverFunction`, `portableServerFunction`, middlewares,
`craftRequestContext`, `serverLayer`, `createServer` and the HTTP, Lambda
and Worker adapters — is imported from `@craft-ts/core/server`:

```ts
import { serverFunction } from '@craft-ts/core/server';
```

The client side — `createServerFunctionClient`, the contracts and the client
middlewares — stays in `@craft-ts/core`.

## Transport failures

Every client-side server-function transport failure is returned as a typed
`HttpError`, including a lost connection, an aborted request, an unavailable
`fetch` implementation or an unreadable response. Network failures use
`status: 0` and `statusText: 'Unknown Error'`, following the same convention as
`CraftHttpClient`; the original failure is available in the error payload's
`body` field.

This means callers can handle connection loss through the normal Craft
exception path instead of adding a raw Promise rejection handler:

```ts
const result = yield* getAnimals({});
if (isCraftException(result) && result._tag === 'HttpError') {
  // show a retry action or an offline state
}
```

The same normalization is applied to custom transports registered with
`provideServerFunctionTransport(...)`. Business failures returned by the
server keep their own typed tags and are not converted to `HttpError`.

## Cancellation

A server function called from a `query` loader is aborted with the load, with no
option and nothing to write. From a `mutation` or an `asyncProcess` it is not.
[Cancelling a load](/guide/state/server-state#cancelling-a-load) says when a
load is aborted.

A server function that writes is called from a `mutation`, since a `query`
aborts its request when its load is abandoned.

`createHttpServer` logs a client that left as `http.request.aborted`, at the
`info` level. `http.request.failed` stays for errors and for its own `timeoutMs`.

A custom transport receives the signal as its second argument, and has to pass it
on:

```ts
const send = createServerFunctionFetchTransport({ endpoint: '/functions' });

provideServerFunctionTransport((request, signal) => {
  trace(request.id);
  return send(request, signal);
});
```

On the server, a client that leaves aborts the handler's `signal`, provided the
HTTP adapter aborts the `Request` it builds when the response closes before
being written. Aborting does not stop code by itself: the handler has to pass
`signal` to what it calls. What it has already written stays written.

## What HTTP serves

A function is `exposure: 'server'` unless it says otherwise. `createServer`
serves every entry of `functions` over HTTP, so each of them must declare
`exposure: 'client'`. Otherwise creating the registry throws, and the message
names every offending function. TypeScript refuses it too.

A function that only this process calls (server-side rendering, a job, a test)
goes in `internalFunctions`:

```ts
import { createServer } from '@craft-ts/core/server';

const functions = createServer({
  functions: [listPublicAnimals], // handle() and invoke()
  internalFunctions: [rebuildIndex], // invoke() only
});

await functions.invoke('animals.rebuild-index', {});
```

Over HTTP, an internal function gets the same answer as an id that does not
exist. `invoke` runs both lists, with the same input validation and permission
checks, so never hand it an id that came from a request.

## Public function

```ts
export const listPublicAnimals = serverFunction(
  'animals.public-list',
  inputSchema,
  { exposure: 'client', output: outputSchema },
).handler(({ input, resolve }) => {
  const repository = resolve(AnimalRepository);
  return repository.list(input.filter);
});
```

## Protected function

Reuse the same middleware mechanism for the protected path:

```ts
export const listAdminAnimals = serverFunction(
  'animals.admin-list',
  inputSchema,
  { exposure: 'client', output: outputSchema },
)
  .use(requireAdminSession)
  .handler(({ input, resolve }) => {
    const repository = resolve(AnimalRepository);
    return repository.listForAdmin(input.filter);
  });
```

`requireAdminSession` is a `craftMiddleware(...).server(...)` value. It should
return an explicit authentication/authorization failure when there is no valid
session or the role is insufficient. The handler is then only responsible for
the business operation.

For middleware shared by many functions, the optional
`createServerFunctionFactory([middleware])` factory applies those existing
`.use(...)` calls in order; it does not introduce a new security policy API.

## HTTP entry guards

When mounting application routes with `createHttpServer`, entry guards run
before the `user` and `services` resolvers and before application middleware:

- `maxBodyBytes` limits the actual body bytes, including chunked uploads and
  bodies without `Content-Length`. An oversized body returns `413` before the
  handler runs. The accepted body is buffered during this check and remains
  readable by downstream middleware and handlers. The limit counts encoded
  bytes, not string characters; the default is 1 MiB.
- `csrf: 'strict'` is the default for mutation methods. It rejects foreign
  origins unless they appear in `allowedOrigins`. Without `Origin`, a request
  carrying cookies needs `Sec-Fetch-Site: same-origin` or `none`; a client
  without cookies or foreign fetch metadata can omit `Origin`. Requests marked
  `cross-site` or `same-site` need an explicitly allowed origin. Route-level
  `csrf: true` and `createCsrfMiddleware` use the same decision; pass the same
  `allowedOrigins` when installing that middleware explicitly.
- `csrf: 'off'` opts out of the default CSRF guard. A route with `csrf: true`
  still performs its own check. Authentication and authorization remain the
  responsibility of the configured identity resolver and application policy.
- `timeoutMs` includes reading the request body. Timed-out uploads are
  cancelled before identity resolution. A handler receives cancellation through
  `context.signal` and should pass it to external work.
- `maxConcurrentRequests` counts unfinished middleware/handler work. A timeout
  returns `504`, but work ignoring cancellation keeps its slot until it settles;
  further requests at capacity receive `503` with `Retry-After`. The streamed
  body of a returned `Response` is outside this concurrency budget.

The server-function protocol created by `createServer` also bounds its actual
request body and requires JSON under its default security policy. Its protocol
options are separate from the HTTP router options above. A single route or
function can accept more, see [Large request bodies](#large-request-bodies).

## Large request bodies

One limit applies to every function: `runtimeOptions.maxBodyBytes`, 1 MiB by
default. Raise it for the functions that need it, by identifier, instead of
raising it for all of them:

```ts
import { createHttpServer, createServer } from '@craft-ts/core/server';

const functions = createServer({
  functions: [saveNote, importReport],
  bodyLimits: { 'reports.import': 10 * 1_048_576 },
  uploads: { maxConcurrent: 4, timeoutMs: 60_000 },
});

const app = createHttpServer({
  routes: [
    {
      method: 'POST',
      path: '/__server-functions',
      maxBodyBytes: (request) => functions.bodyLimit(request),
      handler: (request) => functions.handle(request),
    },
  ],
});
```

A function named in `bodyLimits` must be one of `functions`, the ones served
over HTTP; anything else is refused at start-up.

A larger limit applies only to a call that names its function before the body
is read: with the `x-craft-function-id` header, which the Craft client already
sends, or with `?craft-function=<id>` in the URL. For such a call:

- the origin and the permissions are checked before the first byte is read;
- the body must name the same function, or the call is refused (`400`);
- at most `uploads.maxConcurrent` of them run at once (4 by default), the next
  one receiving `503` with `Retry-After`;
- reading and running it must fit in `uploads.timeoutMs` (60 s by default).

::: warning
A function with a raised limit and no permission lets four slow anonymous
clients hold every upload slot (4 by default) for up to 60 s, during which the
other large calls receive `503`. Give such a function a permission that your
`checkPermission` refuses to anonymous callers, or limit the simultaneous
connections per client in front of the server. A rate limit is not enough: it
counts requests, not the uploads still open.
:::

A call that names nothing keeps the global limit. A limit lower than the global
one applies to every call of that function.

`createHttpServer` has its own limit, which refuses the body before the registry
sees it: give the route `maxBodyBytes`, a number or a function of the request.
A route raised above the server limit does not let the guard read the body:
identity and services receive the headers only, `auth: 'required'` and the
route `csrf` check run first, and `uploads` of `createHttpServer` bounds how
many run at once and for how long. A custom `handler` for the whole server
keeps reading bodies as before.

`multipart/form-data` is accepted only by a function that declares `files`, and
refused (`415`) for any other, whatever the security mode. The limit of such a
call comes from the declaration, and `bodyLimits` wins over it: see
[File uploads](/guide/app/file-uploads). In HTTP traces and recordings, a file or
binary value is reduced to its size and declared type, and its name is masked.

## Find the pieces

Useful search terms are `auth`, `authentication`, `authorization`, `session`,
`role`, `access policy` and `middleware`.
