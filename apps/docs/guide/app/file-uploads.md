# File uploads

A server function takes files when it declares them in `files`, next to its
input schema. Nothing else changes: the client runs an ordinary mutation, and
only these functions accept `multipart/form-data`.

## Declare the files

```ts
import { fileField, serverFunction } from '@craft-ts/core/server';

export const addAnimal = serverFunction('animals.add', animalInput, {
  exposure: 'client',
  files: {
    photo: fileField({ maxBytes: 2_000_000, accept: ['image/png', 'image/jpeg'] }),
  },
})
  .use(requireAdminSession)
  .handler(async ({ input, files }) => saveAnimal(input.name, files.photo))
  .exposeErrors({});
```

The files stay outside the schema: a Standard Schema can validate a value, but
it cannot say which of its fields are files, nor how large they may be, before
the body is read.

| Option     | Meaning                                                     |
| ---------- | ----------------------------------------------------------- |
| `maxBytes` | Largest size of one file. Required.                         |
| `accept`   | Types the field takes, such as `image/png` or `image/*`.    |
| `optional` | The call may send no file for this field.                   |
| `multiple` | The field takes several files. `maxFiles` is then required. |

A required `multiple` field needs at least one file. An empty list counts as no
file. An optional one hands the
handler an empty list when nothing was sent.

A contract shared with the client can carry them: declare `files` in
`serverFunctionContract`, then give the contract to `serverFunction(contract)`
or `portableServerFunction(contract)`. Both handlers receive `files`.

## Call it

The caller passes the files with the input, as `File` values:

```ts
const add = yield* mutation('addAnimal', {
  method: (animal: { name: string; photo: File }) => animal,
  loader: ({ params }) => addAnimalClient(params),
});
```

A missing file, a string where a file is expected, and a key declared both in
the input and in `files` are type errors. `insertFormSubmit` passes the form
value to the mutation as it does today, so the form can hold the `File`.

The client sends one JSON part, `craft-request`, followed by one part per file.
`signal` cancels an upload like any other call.

`CraftFieldDirective` does not bind `<input type="file">`. Write the chosen file
into the form when the input changes:

```ts
yield* craftMethod('choosePhoto', (event: Event) =>
  animalForm.form.photo.set(eventFile(event)),
);
// eventFile returns event.target.files.item(0) of the HTMLInputElement
```

A persisted form is saved as JSON, which does not keep a `File`: the user picks
it again after a reload.

## Preview a chosen image {#preview}

The renderer refuses `blob:` and `data:` image URLs. Open them for `<img src>`
with `allowLocalImages`:

<<< @/tests/snippets/guide/app/file-uploads/photo-preview.spec.ts#preview

`safeUrl` and `safeResourceUrl` still refuse a `blob:` URL, so the example turns
`craft-ts/no-raw-user-url` off for that line. Do it only for a URL your own code
created.

On the server, give the same option to the security middleware, so that the
Content Security Policy lets `blob:` images load:

```ts
import { createSecurityMiddleware } from '@craft-ts/core/server';

createSecurityMiddleware({ allowLocalImages: true });
```

Only `<img src>` changes. It takes a `blob:` URL, or a base64 `data:` URL of a
PNG, JPEG, GIF, WebP or AVIF image. A `data:` SVG is still refused.

::: warning
Craft cannot check what a `blob:` URL holds. Create one only for a file whose
type you accept, never for an SVG, and release it with `URL.revokeObjectURL`.
:::

## Read it on the server

The handler receives, under `files`:

```ts
type ServerFunctionFile = {
  declaredName: string;
  declaredType: string;
  size: number;
  stream: () => ReadableStream<Uint8Array>;
  arrayBuffer: () => Promise<ArrayBuffer>;
};
```

`declaredName` and `declaredType` are what the sender claims. Craft never builds
a path or a header from them, and never takes a security decision on them. Do
the same: choose the stored name yourself.

::: warning
`accept` is only a first filter. It compares the type the sender declares, which
anyone can set to anything. Read the content before trusting it.
:::

```ts
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const handler = async ({ files }) => {
  const head = new Uint8Array(await files.photo.arrayBuffer()).subarray(0, 8);
  if (!PNG.every((byte, index) => head[index] === byte)) {
    return craftException({ _tag: 'NotAnImage', scope: 'ServerFunction' }, undefined);
  }
  return store(`${crypto.randomUUID()}.png`, files.photo.stream());
};
```

The first bytes identify a format; they do not prove that the rest of the file is
harmless.

## Size limit

The limit of an upload comes from the declaration:

- the sum of `maxBytes` of every field, times `maxFiles` for a `multiple` one;
- plus room for the JSON part: `runtimeOptions.maxBodyBytes`, 64 KiB at most;
- plus 4 KiB per possible file, for the delimiters and part headers.

`bodyLimits[id]` of `createServer` wins over this derived limit, whether it is
higher or lower, and then applies to every call of the function. The global
`maxBodyBytes` does not limit the files; it still limits the JSON part, unless
`bodyLimits` names the function.

With `createHttpServer`, the route must let the body through: give it
`maxBodyBytes: (request) => functions.bodyLimit(request)`, as in
[Large request bodies](/guide/app/server-functions#large-request-bodies).

## Number of parts

A small body can hold a very large number of parts, and parsing them blocks the
server far more than their size suggests. The declaration gives the most parts a
call may carry: every file it allows, plus the JSON part. The server counts the
delimiters as the bytes arrive and stops before the parser sees anything once
there are more than 8 parts beyond that. The margin lets a file or two too many
be refused by name (`CRAFT_SERVER_FUNCTION_TOO_MANY_FILES`); above it, the body
is refused as invalid. `bodyLimits` does not change this bound.

The headers of a part are bounded the same way: more than 4,096 bytes from a
delimiter to the blank line that ends them, which a long file name stays well
under, and the body is refused as invalid. `bodyLimits` does not change it.

The boundary must be 1 to 70 characters among letters, digits and `'()+_,./:=?-`,
which is what browsers and Node send.

## What is checked, and when

An upload is a large call: the client names the function before the body, and it
takes one of the `uploads.maxConcurrent` slots for at most `uploads.timeoutMs`.
Before the first byte is read, the server checks that the function declares
`files`, that the request comes from an allowed origin, that the permissions
pass and that a slot is free. A multipart request carrying neither `Origin` nor
`Sec-Fetch-Site` is refused. Bytes are then counted as they arrive, and reading
stops at the limit.

`security: { mode: 'off' }` removes the origin check. It removes neither the
limits nor the slots.

| Refusal                                        | Status | Code                                             |
| ---------------------------------------------- | ------ | ------------------------------------------------ |
| Function without `files`, or not `form-data`   | 415    | `CRAFT_SERVER_FUNCTION_CONTENT_TYPE_UNSUPPORTED` |
| Foreign or missing origin                      | 403    | `CRAFT_SERVER_FUNCTION_ORIGIN_REJECTED`          |
| No slot left                                   | 503    | `CRAFT_SERVER_FUNCTION_OVERLOADED`               |
| Body above the limit                           | 413    | `CRAFT_SERVER_FUNCTION_BODY_TOO_LARGE`           |
| Boundary, JSON part or number of parts invalid | 400    | `CRAFT_SERVER_FUNCTION_MULTIPART_INVALID`        |
| Part the function does not declare             | 400    | `CRAFT_SERVER_FUNCTION_FILE_FIELD_UNKNOWN`       |
| Text where a file is expected                  | 400    | `CRAFT_SERVER_FUNCTION_FILE_EXPECTED`            |
| Required file missing                          | 400    | `CRAFT_SERVER_FUNCTION_FILE_MISSING`             |
| Too many files for a field                     | 400    | `CRAFT_SERVER_FUNCTION_TOO_MANY_FILES`           |
| File above `maxBytes`                          | 413    | `CRAFT_SERVER_FUNCTION_FILE_TOO_LARGE`           |
| Declared type outside `accept`                 | 415    | `CRAFT_SERVER_FUNCTION_FILE_TYPE_NOT_ACCEPTED`   |

`createHttpServer` refuses a body above the limit of its route first, with
`HTTP_BODY_TOO_LARGE`. A file refusal names the declared field, never a file
name or a content. HTTP traces and recordings keep the size and the declared
type of a file, and mask its name.

`invoke` applies the same file checks to in-process calls.

## Memory

An upload is held in memory while the function runs; it is not written to disk.
Measured on a Node server with a 20 MB limit:

- an accepted 20 MB file raised memory by about 77 MB at its peak, and four at
  once by about 150 MB;
- a refused 500 MB body was cut after about the limit, with a peak of about
  40 MB, and repeated refusals retained nothing.

Plan for three to four times the accepted size per simultaneous upload, and keep
`maxBytes` and `uploads.maxConcurrent` as small as the application allows.

## Deployment

- **Node**: the generated adapter streams the body and stops at the refusal.
- **Workers**: the request is handed over as it is.
- **AWS Lambda**: give the adapter `trustedHosts`, so that the origin of a
  browser can be compared. Lambda caps the request payload (about 6 MB, binary
  bodies being base64-encoded), whatever `maxBytes` says.

To post the same function from a form without JavaScript, see
[Forms without JavaScript](/guide/app/forms-without-javascript).

A complete example, with its browser test, is in `apps/demo-ssr` under
`src/app/upload`.
