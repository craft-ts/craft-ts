// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createServer } from './server';
import { serverFunction } from './server-function';
import { serverFunctionContract } from './server-function-contract';
import { portableServerFunction } from './portable-server-function';
import { createServerFunctionFetchTransport } from './server-function-client';
import { fileField } from './server-function-files';
import type { StandardSchemaV1 } from './standard-schema';

const anySchema: StandardSchemaV1<{ name: string }, { name: string }> = {
  '~standard': {
    version: 1,
    vendor: 'client-files-test',
    types: undefined,
    validate: (value) => ({ value: value as { name: string } }),
  },
};

const registry = createServer({
  functions: [
    serverFunction('animals.add', anySchema, {
      exposure: 'client',
      files: {
        photo: fileField({ maxBytes: 100 }),
        extras: fileField({
          maxBytes: 100,
          multiple: true,
          maxFiles: 2,
          optional: true,
        }),
      },
    })
      .handler(({ input, files }) => ({
        input,
        photo: [files.photo.declaredName, files.photo.size],
        extras: files.extras.map((file) => file.declaredName),
      }))
      .exposeErrors({}),
  ],
});

function transport(headers: Record<string, string> = {}) {
  const sent: RequestInit[] = [];
  const call = createServerFunctionFetchTransport({
    endpoint: 'https://craft.test/__server-functions',
    headers: { origin: 'https://craft.test', ...headers },
    fetch: (url, init) => {
      sent.push(init ?? {});
      return registry.handle(new Request(url, init));
    },
  });
  return { call, sent };
}

const file = (name: string, size = 3) =>
  new File([new Uint8Array(size)], name, { type: 'image/png' });

describe('server function client: files', () => {
  it('sends the files as multipart parts, next to the JSON part', async () => {
    // A JSON content type set for the other calls must not survive.
    const { call, sent } = transport({ 'Content-Type': 'application/json' });
    const result = await call({
      id: 'animals.add',
      input: {
        name: 'Ada',
        photo: file('cat.png'),
        extras: [file('a.png'), file('b.png')],
      },
    });
    expect(result).toEqual({
      input: { name: 'Ada' },
      photo: ['cat.png', 3],
      extras: ['a.png', 'b.png'],
    });
    const body = sent[0]?.body;
    expect(body).toBeInstanceOf(FormData);
    expect((body as FormData).get('craft-request')).toBe(
      JSON.stringify({ id: 'animals.add', input: { name: 'Ada' } }),
    );
    expect(new Headers(sent[0]?.headers).has('content-type')).toBe(false);
  });

  it('leaves out an absent optional file', async () => {
    const { call } = transport();
    expect(
      await call({
        id: 'animals.add',
        input: { name: 'Ada', photo: file('cat.png'), extras: undefined },
      }),
    ).toMatchObject({ extras: [] });
  });

  it('takes an empty list of files next to another file', async () => {
    const { call } = transport();
    expect(
      await call({
        id: 'animals.add',
        input: { name: 'Ada', photo: file('cat.png'), extras: [] },
      }),
    ).toEqual({
      input: { name: 'Ada' },
      photo: ['cat.png', 3],
      extras: [],
    });
  });

  it('keeps an empty array of the business input', async () => {
    const { call } = transport();
    expect(
      await call({
        id: 'animals.add',
        input: { name: 'Ada', tags: [], photo: file('cat.png'), extras: [] },
      }),
    ).toMatchObject({ input: { name: 'Ada', tags: [] }, extras: [] });
  });

  it('keeps sending JSON when no file is in the input', async () => {
    const { call, sent } = transport();
    await call({ id: 'animals.add', input: { name: 'Ada' } });
    expect(typeof sent[0]?.body).toBe('string');
    expect(new Headers(sent[0]?.headers).get('content-type')).toBe(
      'application/json',
    );
  });

  it('gives the caller the refusal of the server', async () => {
    const { call } = transport();
    const result = await call({
      id: 'animals.add',
      input: { name: 'Ada', photo: file('cat.png', 101) },
    });
    expect(result).toMatchObject({
      _tag: 'HttpError',
      payload: {
        status: 413,
        body: {
          error: {
            code: 'CRAFT_SERVER_FUNCTION_FILE_TOO_LARGE',
            field: 'photo',
          },
        },
      },
    });
  });
});

describe('portable server function: files', () => {
  const contract = serverFunctionContract({
    id: 'animals.portable',
    input: anySchema,
    exposure: 'client',
    files: { photo: fileField({ maxBytes: 100 }) },
  });

  it('gives the handler the files of its shared contract', async () => {
    const portable = portableServerFunction(contract)
      .handler(({ input, files }) => ({
        input,
        photo: [files.photo.declaredName, files.photo.size],
      }))
      .exposeErrors({});
    const server = createServer({ functions: [portable] });
    const call = createServerFunctionFetchTransport({
      endpoint: 'https://craft.test/__server-functions',
      headers: { origin: 'https://craft.test' },
      fetch: (url, init) => server.handle(new Request(url, init)),
    });
    expect(
      await call({
        id: 'animals.portable',
        input: { name: 'Ada', photo: file('cat.png') },
      }),
    ).toEqual({ input: { name: 'Ada' }, photo: ['cat.png', 3] });
  });
});
