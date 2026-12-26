// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createHttpServer } from './http-server';
import { createCraftLambdaFetch } from './lambda-adapter';
import { createServer } from './server';
import { serverFunction } from './server-function';
import { fileField } from './server-function-files';
import { createCraftWorkerFetch } from './worker-adapter';
import type { StandardSchemaV1 } from './standard-schema';

const anySchema: StandardSchemaV1<object, object> = {
  '~standard': {
    version: 1,
    vendor: 'adapter-files-test',
    types: undefined,
    validate: (value) => ({ value: value as object }),
  },
};

const functions = createServer({
  functions: [
    serverFunction('files.bytes', anySchema, {
      exposure: 'client',
      files: { upload: fileField({ maxBytes: 1_000 }) },
    })
      .handler(async ({ files }) => [
        ...new Uint8Array(await files.upload.arrayBuffer()),
      ])
      .exposeErrors({}),
  ],
});

const application = createHttpServer({
  loggerSink: () => undefined,
  routes: [
    {
      method: 'POST',
      path: '/__server-functions',
      maxBodyBytes: (request) => functions.bodyLimit(request),
      handler: (request) => functions.handle(request),
    },
  ],
});

// Bytes that are not valid UTF-8: a text round-trip would corrupt them.
const BYTES = [0, 255, 254, 13, 10, 45, 45, 128];

async function multipart() {
  const form = new FormData();
  form.append(
    'craft-request',
    JSON.stringify({ id: 'files.bytes', input: {} }),
  );
  form.append('upload', new File([new Uint8Array(BYTES)], 'a.bin'));
  const encoded = new Response(form);
  return {
    contentType: encoded.headers.get('content-type') ?? '',
    bytes: new Uint8Array(await encoded.arrayBuffer()),
  };
}

const event = async (headers: Record<string, string> = {}) => {
  const { contentType, bytes } = await multipart();
  return {
    rawPath: '/__server-functions',
    requestContext: { http: { method: 'POST' } },
    headers: {
      host: 'api.craft.test',
      origin: 'https://api.craft.test',
      'content-type': contentType,
      'x-craft-function-id': 'files.bytes',
      ...headers,
    },
    body: Buffer.from(bytes).toString('base64'),
    isBase64Encoded: true,
  };
};

describe('server function files through the platform adapters', () => {
  it('reads the bytes of a base64 Lambda event of a trusted host', async () => {
    const lambda = createCraftLambdaFetch(application, {
      trustedHosts: ['api.craft.test'],
    });
    const response = await lambda(await event());
    expect(response.statusCode).toBe(200);
    expect(JSON.parse(response.body)).toEqual(BYTES);
  });

  it('refuses the browser origin on Lambda without trusted hosts', async () => {
    const response = await createCraftLambdaFetch(application)(await event());
    expect(response.statusCode).toBe(403);
  });

  it('reads the bytes of a Worker request', async () => {
    const { contentType, bytes } = await multipart();
    const response = await createCraftWorkerFetch(application)(
      new Request('https://api.craft.test/__server-functions', {
        method: 'POST',
        headers: {
          origin: 'https://api.craft.test',
          'content-type': contentType,
          'x-craft-function-id': 'files.bytes',
        },
        body: bytes,
      }),
      {},
      {},
    );
    expect(await response.json()).toEqual(BYTES);
  });
});
