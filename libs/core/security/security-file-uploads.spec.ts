// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { createServer } from '../src/lib/server';
import { serverFunction } from '../src/lib/server-function';
import { fileField } from '../src/lib/server-function-files';
import { createHttpServer } from '../src/lib/http-server';
import type { StandardSchemaV1 } from '../src/lib/standard-schema';

const nameSchema: StandardSchemaV1<{ name: string }, { name: string }> = {
  '~standard': {
    version: 1,
    vendor: 'security-test',
    types: undefined,
    validate: (value) => ({ value: value as { name: string } }),
  },
};

const endpoint = 'https://craft.test/__server-functions';
const handled = vi.fn();

const addPhoto = serverFunction('animals.add', nameSchema, {
  exposure: 'client',
  files: {
    photo: fileField({ maxBytes: 1_000, accept: ['image/png', 'image/jpeg'] }),
    extras: fileField({
      maxBytes: 100,
      multiple: true,
      maxFiles: 2,
      optional: true,
    }),
  },
})
  .handler(async ({ input, files }) => {
    handled(input, files);
    return {
      name: input.name,
      size: files.photo.size,
      type: files.photo.declaredType,
      declaredName: files.photo.declaredName,
      bytes: [...new Uint8Array(await files.photo.arrayBuffer())],
      extras: files.extras.map((file) => file.size),
    };
  })
  .exposeErrors({});

const plain = serverFunction('animals.list', nameSchema, { exposure: 'client' })
  .handler(() => 'ok')
  .exposeErrors({});

function registry(
  options: Partial<Parameters<typeof createServer>[0]> = {},
): ReturnType<typeof createServer> {
  return createServer({ functions: [addPhoto, plain], ...options });
}

const png = (size: number, name = 'cat.png', type = 'image/png') =>
  new File([new Uint8Array(size).fill(7)], name, { type });

const requestPart = (input: unknown, id = 'animals.add') =>
  JSON.stringify({ id, input });

function form(parts: readonly (readonly [string, string | File])[]): FormData {
  const data = new FormData();
  for (const [name, value] of parts) data.append(name, value);
  return data;
}

const valid = (...extra: (readonly [string, string | File])[]) =>
  form([
    ['craft-request', requestPart({ name: 'Ada' })],
    ['photo', png(10)],
    ...extra,
  ]);

function upload(
  body: BodyInit,
  headers: Record<string, string> = { origin: 'https://craft.test' },
  id = 'animals.add',
): Request {
  // As a server receives it: a byte stream. Undici raises an unhandled
  // rejection when the body of a `FormData`-backed request is cancelled.
  const source =
    body instanceof ReadableStream ? undefined : new Response(body);
  const contentType = source?.headers.get('content-type');
  return new Request(endpoint, {
    method: 'POST',
    headers: {
      'x-craft-function-id': id,
      ...(contentType ? { 'content-type': contentType } : {}),
      ...headers,
    },
    body: source
      ? new ReadableStream<Uint8Array>(
          {
            async pull(controller) {
              controller.enqueue(new Uint8Array(await source.arrayBuffer()));
              controller.close();
            },
          },
          // Nothing is produced for a request refused before it is read.
          { highWaterMark: 0 },
        )
      : body,
    duplex: 'half',
  } as RequestInit);
}

/** Raw multipart, for what `FormData` cannot express. */
function raw(
  text: string,
  contentType = 'multipart/form-data; boundary=zz',
  headers: Record<string, string> = {},
): Request {
  return upload(text, {
    origin: 'https://craft.test',
    'content-type': contentType,
    ...headers,
  });
}

const part = (name: string, content: string, filename?: string) =>
  `--zz\r\ncontent-disposition: form-data; name="${name}"${
    filename === undefined
      ? ''
      : `; filename="${filename}"\r\ncontent-type: image/png`
  }\r\n\r\n${content}\r\n`;

async function code(response: Response): Promise<string> {
  const body = (await response.json()) as { error: { code: string } };
  return body.error.code;
}

async function expectRefusal(
  response: Response,
  status: number,
  expected: string,
) {
  expect([response.status, await code(response)]).toEqual([status, expected]);
}

describe('server functions: file uploads', () => {
  it('gives the handler the input and the declared files', async () => {
    const response = await registry().handle(
      upload(valid(['extras', png(3)], ['extras', png(4)])),
    );
    expect(await response.json()).toEqual({
      name: 'Ada',
      size: 10,
      type: 'image/png',
      declaredName: 'cat.png',
      bytes: Array(10).fill(7),
      extras: [3, 4],
    });
  });

  it.each(['../../x', 'a\r\nset-cookie: b', 'C:\\x'])(
    'keeps the name %j as a declaration only',
    async (name) => {
      const response = await registry().handle(
        upload(
          form([
            ['craft-request', requestPart({ name: 'Ada' })],
            ['photo', png(1, name)],
          ]),
        ),
      );
      expect(response.status).toBe(200);
      expect([...response.headers.values()].join()).not.toContain('set-cookie');
    },
  );

  it.each([
    [
      'an unknown field',
      () => valid(['secret', png(1)]),
      400,
      'CRAFT_SERVER_FUNCTION_FILE_FIELD_UNKNOWN',
    ],
    [
      'an extra text part',
      () => valid(['note', 'hello']),
      400,
      'CRAFT_SERVER_FUNCTION_FILE_FIELD_UNKNOWN',
    ],
    [
      'a second file for a single field',
      () => valid(['photo', png(1)]),
      400,
      'CRAFT_SERVER_FUNCTION_TOO_MANY_FILES',
    ],
    [
      'more files than maxFiles',
      () => valid(['extras', png(1)], ['extras', png(1)], ['extras', png(1)]),
      400,
      'CRAFT_SERVER_FUNCTION_TOO_MANY_FILES',
    ],
    [
      'a file one byte too large',
      () =>
        form([
          ['craft-request', requestPart({ name: 'Ada' })],
          ['photo', png(1_001)],
        ]),
      413,
      'CRAFT_SERVER_FUNCTION_FILE_TOO_LARGE',
    ],
    [
      'a type that is not accepted',
      () =>
        form([
          ['craft-request', requestPart({ name: 'Ada' })],
          ['photo', png(1, 'cat.png', 'text/html')],
        ]),
      415,
      'CRAFT_SERVER_FUNCTION_FILE_TYPE_NOT_ACCEPTED',
    ],
    [
      'a missing file',
      () => form([['craft-request', requestPart({ name: 'Ada' })]]),
      400,
      'CRAFT_SERVER_FUNCTION_FILE_MISSING',
    ],
    [
      'text where a file is expected',
      () =>
        form([
          ['craft-request', requestPart({ name: 'Ada' })],
          ['photo', 'not a file'],
        ]),
      400,
      'CRAFT_SERVER_FUNCTION_FILE_EXPECTED',
    ],
    [
      'no JSON part',
      () => form([['photo', png(1)]]),
      400,
      'CRAFT_SERVER_FUNCTION_MULTIPART_INVALID',
    ],
    [
      'two JSON parts',
      () => valid(['craft-request', requestPart({ name: 'Eve' })]),
      400,
      'CRAFT_SERVER_FUNCTION_MULTIPART_INVALID',
    ],
    [
      'a file as the JSON part',
      () => form([['craft-request', png(1)]]),
      400,
      'CRAFT_SERVER_FUNCTION_MULTIPART_INVALID',
    ],
    [
      'a file key smuggled in the JSON part',
      () =>
        form([
          ['craft-request', requestPart({ name: 'Ada', photo: 'x' })],
          ['photo', png(1)],
        ]),
      400,
      'CRAFT_SERVER_FUNCTION_MULTIPART_INVALID',
    ],
    [
      'another function in the JSON part',
      () =>
        form([
          ['craft-request', requestPart({ name: 'Ada' }, 'animals.list')],
          ['photo', png(1)],
        ]),
      400,
      'CRAFT_SERVER_FUNCTION_REQUEST_INVALID',
    ],
    [
      'thousands of parts',
      () =>
        valid(
          ...Array.from(
            { length: 2_000 },
            (_, index) => [`f${index}`, ''] as const,
          ),
        ),
      413,
      'CRAFT_SERVER_FUNCTION_BODY_TOO_LARGE',
    ],
  ])('refuses %s', async (_label, body, status, expected) => {
    handled.mockClear();
    await expectRefusal(
      await registry().handle(upload(body())),
      status,
      expected,
    );
    expect(handled).not.toHaveBeenCalled();
  });

  it.each([
    ['no boundary', 'multipart/form-data', part('photo', 'x', 'a.png')],
    ['no delimiter', 'multipart/form-data; boundary=zz', 'just text'],
    [
      'no closing delimiter',
      'multipart/form-data; boundary=zz',
      part('craft-request', requestPart({ name: 'Ada' })),
    ],
  ])('refuses a body with %s', async (_label, contentType, text) => {
    await expectRefusal(
      await registry().handle(raw(text, contentType)),
      400,
      'CRAFT_SERVER_FUNCTION_MULTIPART_INVALID',
    );
  });

  it.each([
    ['an empty list for a single field', 'photo', []],
    ['a list that is not empty', 'extras', ['x']],
  ])('refuses %s written in the JSON part', async (_label, key, value) => {
    await expectRefusal(
      await registry().handle(
        upload(
          form([
            ['craft-request', requestPart({ name: 'Ada', [key]: value })],
            ['extras', png(1)],
          ]),
        ),
      ),
      400,
      'CRAFT_SERVER_FUNCTION_MULTIPART_INVALID',
    );
  });

  it('reads an empty list in the JSON part as no file', async () => {
    const album = serverFunction('animals.album', nameSchema, {
      exposure: 'client',
      files: {
        cover: fileField({ maxBytes: 10, optional: true }),
        photos: fileField({ maxBytes: 10, multiple: true, maxFiles: 2 }),
      },
    })
      .handler(() => 'ok')
      .exposeErrors({});
    const request = form([
      [
        'craft-request',
        requestPart({ name: 'Ada', photos: [] }, 'animals.album'),
      ],
      ['cover', png(1)],
    ]);
    // Required and empty: missing, not an invalid body.
    await expectRefusal(
      await createServer({ functions: [album] }).handle(
        upload(request, { origin: 'https://craft.test' }, 'animals.album'),
      ),
      400,
      'CRAFT_SERVER_FUNCTION_FILE_MISSING',
    );
  });

  it('refuses a JSON call that names a file as text', async () => {
    await expectRefusal(
      await registry().handle(
        upload(requestPart({ name: 'Ada', photo: 'x' }), {
          origin: 'https://craft.test',
          'content-type': 'application/json',
        }),
      ),
      400,
      'CRAFT_SERVER_FUNCTION_FILE_EXPECTED',
    );
  });

  it('never echoes a client name or content in an error', async () => {
    const response = await registry().handle(
      upload(valid(['SECRETFIELD', png(1, 'SECRETNAME.png')])),
    );
    expect(await response.text()).not.toContain('SECRET');
  });
});

describe('server functions: file uploads are limited while read (P2)', () => {
  /** An endless body that counts what was pulled from it. */
  function endless() {
    const chunk = new Uint8Array(1_024);
    const state = { pulled: 0, cancel: vi.fn() };
    const head = new TextEncoder().encode(
      '--zz\r\ncontent-disposition: form-data; name="photo"; filename="a"\r\n\r\n',
    );
    const stream = new ReadableStream<Uint8Array>(
      {
        start: (controller) => controller.enqueue(head),
        pull(controller) {
          state.pulled += chunk.byteLength;
          controller.enqueue(chunk);
        },
        cancel: state.cancel,
      },
      { highWaterMark: 0 },
    );
    return { stream, state };
  }

  // photo 1 000 + extras 200, the JSON allowance and 4 KiB per file.
  const derived = 1_200 + 65_536 + 3 * 4_096;

  it('derives the limit from the declaration, whatever the announced length', async () => {
    for (const contentLength of [undefined, '1']) {
      const { stream, state } = endless();
      const response = await registry().handle(
        upload(stream, {
          origin: 'https://craft.test',
          'content-type': 'multipart/form-data; boundary=zz',
          ...(contentLength ? { 'content-length': contentLength } : {}),
        }),
      );
      await expectRefusal(
        response,
        413,
        'CRAFT_SERVER_FUNCTION_BODY_TOO_LARGE',
      );
      expect(state.pulled).toBeLessThanOrEqual(derived + 2_048);
      expect(state.cancel).toHaveBeenCalled();
    }
  });

  it('tells the HTTP server the derived limit', () => {
    const server = registry();
    expect(server.bodyLimit(upload(valid()))).toBe(derived);
    expect(
      server.bodyLimit(upload('{}', { 'content-type': 'application/json' })),
    ).toBe(1_000_000);
  });

  it('lets bodyLimits win over the derived limit', async () => {
    const server = registry({ bodyLimits: { 'animals.add': 200 } });
    expect(server.bodyLimit(upload(valid()))).toBe(200);
    await expectRefusal(
      await server.handle(upload(valid())),
      413,
      'CRAFT_SERVER_FUNCTION_BODY_TOO_LARGE',
    );
  });

  it('keeps the input limit for the JSON part', async () => {
    const server = registry({ runtimeOptions: { maxBodyBytes: 100 } });
    await expectRefusal(
      await server.handle(
        upload(
          form([
            ['craft-request', requestPart({ name: 'x'.repeat(200) })],
            ['photo', png(1)],
          ]),
        ),
      ),
      413,
      'CRAFT_SERVER_FUNCTION_BODY_TOO_LARGE',
    );
  });
});

describe('server functions: parts are counted before parsing', () => {
  const MULTIPART_INVALID = 'CRAFT_SERVER_FUNCTION_MULTIPART_INVALID';
  // Large enough for the byte limit to stay out of the way.
  const roomy = () => registry({ bodyLimits: { 'animals.add': 1_000_000 } });
  const jsonPart = part('craft-request', requestPart({ name: 'Ada' }));
  const photoPart = part('photo', 'x', 'a.png');
  const close = '--zz--\r\n';

  /** The bytes of `text`, in chunks of `size`; counts what was asked for. */
  function chunked(text: string, size: number) {
    const bytes = new TextEncoder().encode(text);
    const pulled = { bytes: 0, total: bytes.length };
    const body = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          if (pulled.bytes >= bytes.length) return controller.close();
          const chunk = bytes.slice(pulled.bytes, pulled.bytes + size);
          pulled.bytes += chunk.length;
          controller.enqueue(chunk);
        },
      },
      { highWaterMark: 0 },
    );
    return { body, pulled };
  }

  const multipartRequest = (
    body: ReadableStream<Uint8Array>,
    contentType = 'multipart/form-data; boundary=zz',
  ) =>
    upload(body, {
      origin: 'https://craft.test',
      'content-type': contentType,
    });

  it('refuses many small parts without reading the rest of the body', async () => {
    const { body, pulled } = chunked(
      jsonPart + part('a', 'x').repeat(5_000) + close,
      1_024,
    );
    await expectRefusal(
      await roomy().handle(multipartRequest(body)),
      400,
      MULTIPART_INVALID,
    );
    expect(pulled.bytes).toBeLessThan(pulled.total / 10);
  });

  it.each([1, 3, 7])(
    'counts a delimiter cut across chunks of %i bytes',
    async (size) => {
      const { body } = chunked(
        jsonPart + photoPart + part('a', 'x').repeat(20) + close,
        size,
      );
      await expectRefusal(
        await roomy().handle(multipartRequest(body)),
        400,
        MULTIPART_INVALID,
      );
    },
  );

  it.each([1, 3, 7])(
    'accepts a valid body cut in chunks of %i bytes',
    async (size) => {
      const { body } = chunked(jsonPart + photoPart + close, size);
      expect((await roomy().handle(multipartRequest(body))).status).toBe(200);
    },
  );

  it('counts with a quoted boundary', async () => {
    const quoted = 'multipart/form-data; boundary="zz"';
    const valid = chunked(jsonPart + photoPart + close, 64);
    expect(
      (await roomy().handle(multipartRequest(valid.body, quoted))).status,
    ).toBe(200);
    const many = chunked(jsonPart + part('a', 'x').repeat(20) + close, 64);
    await expectRefusal(
      await roomy().handle(multipartRequest(many.body, quoted)),
      400,
      MULTIPART_INVALID,
    );
  });

  it('refuses a boundary it cannot count', async () => {
    const boundary = 'z'.repeat(71);
    const text = `${jsonPart}${photoPart}${close}`.replaceAll('zz', boundary);
    await expectRefusal(
      await roomy().handle(
        raw(text, `multipart/form-data; boundary=${boundary}`),
      ),
      400,
      MULTIPART_INVALID,
    );
  });

  it('accepts a call with every file the declaration allows', async () => {
    const response = await registry().handle(
      upload(valid(['extras', png(100)], ['extras', png(100)])),
    );
    expect(response.status).toBe(200);
  });

  it('accepts a file holding bytes close to the delimiter', async () => {
    const boundary = '----craft-4f2a9c1e';
    const near = `\r\n--${boundary.slice(0, -1)}\r\n-${boundary.slice(0, -1)}\r\n--`;
    const text = (
      jsonPart +
      part('photo', near.repeat(10), 'a.png') +
      close
    ).replaceAll('--zz', `--${boundary}`);
    const { body } = chunked(text, 5);
    const contentType = `multipart/form-data; boundary=${boundary}`;
    expect(
      (await roomy().handle(multipartRequest(body, contentType))).status,
    ).toBe(200);
  });

  it('counts with the boundary the parser is given', async () => {
    // A second parameter cannot make the counter and the parser disagree.
    const { body } = chunked(jsonPart + part('a', 'x').repeat(20) + close, 64);
    await expectRefusal(
      await roomy().handle(
        multipartRequest(
          body,
          'multipart/form-data; note="; boundary=yy"; boundary=zz',
        ),
      ),
      400,
      MULTIPART_INVALID,
    );
  });
  describe('the headers of a part are bounded', () => {
    const disposition =
      'content-disposition: form-data; name="photo"; filename="a.png"\r\n';
    const type = 'content-type: image/png\r\n';
    const withHeaders = (headers: string, content = 'x') =>
      `${jsonPart}--zz\r\n${headers}\r\n${content}\r\n${close}`;
    /** A part whose delimiter and blank line are `length` bytes apart. */
    const headersOf = (length: number) => {
      // The CRLF after the delimiter, `x: ` and its CRLF, the blank line.
      const filler = length - 2 - disposition.length - type.length - 5 - 2;
      return `${disposition}${type}x: ${'a'.repeat(filler)}\r\n`;
    };
    const send = (text: string, size = 1_024) => {
      const { body, pulled } = chunked(text, size);
      return { response: roomy().handle(multipartRequest(body)), pulled };
    };

    it.each([
      ['CRLF lines', 'a: b\r\n'],
      ['bare LF lines', 'a: b\n'],
    ])(
      'refuses endless %s without reading the rest of the body',
      async (_label, line) => {
        const { response, pulled } = send(
          withHeaders(disposition + line.repeat(20_000)),
        );
        await expectRefusal(await response, 400, MULTIPART_INVALID);
        expect(pulled.bytes).toBeLessThan(pulled.total / 10);
      },
    );

    it.each([1, 3, 7])(
      'refuses headers too long cut in chunks of %i bytes',
      async (size) => {
        const { response } = send(withHeaders(headersOf(5_000)), size);
        await expectRefusal(await response, 400, MULTIPART_INVALID);
      },
    );

    it('allows 4096 bytes from the delimiter to the blank line', async () => {
      expect((await send(withHeaders(headersOf(4_096))).response).status).toBe(
        200,
      );
      await expectRefusal(
        await send(withHeaders(headersOf(4_097))).response,
        400,
        MULTIPART_INVALID,
      );
    });

    it.each([1, 2, 3])(
      'finds a blank line cut after %i of its bytes',
      async (cut) => {
        const text = withHeaders(headersOf(4_000), 'y'.repeat(8_000));
        const at = text.indexOf('\r\n\r\ny') + cut;
        // The first chunk stops inside the blank line of the file part.
        const { response } = send(text, at);
        expect((await response).status).toBe(413);
      },
    );

    it('is not restarted by a delimiter written inside the headers', async () => {
      const line = `x: ${'a'.repeat(3_000)} --zz\r\n`;
      const { response } = send(withHeaders(disposition + line.repeat(3)));
      await expectRefusal(await response, 400, MULTIPART_INVALID);
    });

    it('does not count the content of a file', async () => {
      const content = `${'a\r\n'.repeat(100)}\r\n\r\n${'b'.repeat(500)}`;
      const { response } = send(withHeaders(disposition + type, content), 3);
      expect((await response).status).toBe(200);
    });

    it('does not count what surrounds the body', async () => {
      // Neither is parsed: the parser skips to the first delimiter and stops
      // at the closing one.
      const junk = 'a'.repeat(10_000);
      const text = `${junk}\r\n${withHeaders(disposition + type)}${junk}`;
      expect((await send(text).response).status).toBe(200);
    });

    it.each([
      ['as browsers write it', `filename="${'é'.repeat(255)}.png"`],
      [
        'percent encoded and decomposed',
        `filename="a.png"; filename*=utf-8''${encodeURIComponent('é'.normalize('NFD').repeat(255))}`,
      ],
    ])('accepts a long file name %s', async (_label, filename) => {
      const headers = `content-disposition: form-data; name="photo"; ${filename}\r\n${type}`;
      expect((await send(withHeaders(headers), 7).response).status).toBe(200);
    });
  });
});

describe('server functions: file uploads are checked before reading (P1, P4)', () => {
  function watched() {
    const read = vi.fn();
    const stream = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          read();
          controller.close();
        },
      },
      { highWaterMark: 0 },
    );
    return { stream, read };
  }
  const multipart = 'multipart/form-data; boundary=zz';

  it.each([
    ['without Origin nor Sec-Fetch-Site', {}],
    ['from a null origin', { origin: 'null' }],
    ['from a foreign origin', { origin: 'https://evil.test' }],
    ['from another site', { 'sec-fetch-site': 'cross-site' }],
  ])('refuses a call %s', async (_label, headers) => {
    const { stream, read } = watched();
    const response = await registry().handle(
      upload(stream, { 'content-type': multipart, ...headers }),
    );
    await expectRefusal(response, 403, 'CRAFT_SERVER_FUNCTION_ORIGIN_REJECTED');
    expect(read).not.toHaveBeenCalled();
  });

  it('accepts same-origin metadata without Origin', async () => {
    const response = await registry().handle(
      upload(valid(), { 'sec-fetch-site': 'same-origin' }),
    );
    expect(response.status).toBe(200);
  });

  it.each([
    ['a function without files', 'animals.list'],
    ['an unknown function', 'animals.none'],
  ])('refuses multipart for %s', async (_label, id) => {
    const { stream, read } = watched();
    const response = await registry().handle(
      upload(
        stream,
        { origin: 'https://craft.test', 'content-type': multipart },
        id,
      ),
    );
    expect(response.status).toBe(415);
    expect(read).not.toHaveBeenCalled();
  });

  it('refuses multipart that does not name its function first', async () => {
    const response = await registry().handle(
      upload(valid(), { origin: 'https://craft.test' }, ''),
    );
    expect(response.status).toBe(415);
  });

  it('checks permissions before reading', async () => {
    const guarded = serverFunction('animals.guarded', nameSchema, {
      exposure: 'client',
      files: { photo: fileField({ maxBytes: 10 }) },
    })
      .pipe({ kind: 'server-permission', permission: 'admin' } as never)
      .handler(() => 'ok')
      .exposeErrors({});
    const server = createServer({
      functions: [guarded],
      checkPermission: () => false,
    });
    const { stream, read } = watched();
    const response = await server.handle(
      upload(
        stream,
        { origin: 'https://craft.test', 'content-type': multipart },
        'animals.guarded',
      ),
    );
    expect(response.status).toBe(403);
    expect(read).not.toHaveBeenCalled();
  });

  it('bounds simultaneous uploads and gives a slow one a time of its own', async () => {
    const server = registry({ uploads: { maxConcurrent: 1, timeoutMs: 30 } });
    const headers = {
      origin: 'https://craft.test',
      'content-type': multipart,
    };
    const cancel = vi.fn();
    const slow = server.handle(upload(new ReadableStream({ cancel }), headers));
    const refused = await server.handle(upload(valid()));
    expect(refused.status).toBe(503);
    await expectRefusal(await slow, 408, 'CRAFT_SERVER_FUNCTION_BODY_TIMEOUT');
    expect(cancel).toHaveBeenCalled();
    expect((await server.handle(upload(valid()))).status).toBe(200);
  });

  it('passes through the HTTP server with the derived limit, and logs nothing personal', async () => {
    const functions = registry();
    const logged: unknown[] = [];
    const app = createHttpServer({
      loggerSink: (entry) => logged.push(entry),
      maxBodyBytes: 100,
      routes: [
        {
          method: 'POST',
          path: '/__server-functions',
          maxBodyBytes: (request) => functions.bodyLimit(request),
          handler: (request) => functions.handle(request),
        },
      ],
    });
    const accepted = await app.handle(
      upload(
        form([
          ['craft-request', requestPart({ name: 'Ada' })],
          ['photo', png(10, 'SECRETNAME.png')],
        ]),
      ),
    );
    expect(accepted.status).toBe(200);
    const refused = await app.handle(
      upload(valid(['SECRETFIELD', png(1, 'SECRETNAME.png')])),
    );
    expect(refused.status).toBe(400);
    expect(JSON.stringify(logged)).not.toContain('SECRET');
  });
});

describe('server functions: files of an in-process call', () => {
  it('applies the same checks', async () => {
    const server = registry();
    await expect(
      server.invoke('animals.add', { name: 'Ada', photo: png(1_001) }),
    ).rejects.toMatchObject({
      code: 'CRAFT_SERVER_FUNCTION_FILE_TOO_LARGE',
      field: 'photo',
    });
    await expect(
      server.invoke('animals.add', { name: 'Ada', photo: png(2) }),
    ).resolves.toMatchObject({ name: 'Ada', size: 2 });
  });
});

describe('server functions: file declarations', () => {
  it.each([
    [{}],
    [{ 'bad name': { maxBytes: 1 } }],
    [{ photo: { maxBytes: 0 } }],
    [{ photo: { maxBytes: 1, multiple: true } }],
    [{ photo: { maxBytes: 1, accept: ['.png'] } }],
  ])('refuses %j at declaration', (files) => {
    expect(() =>
      serverFunction('animals.bad', nameSchema, {
        exposure: 'client',
        files: files as never,
      }),
    ).toThrow('animals.bad');
  });
});
