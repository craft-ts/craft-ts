import { mkdtemp, readFile, rm } from 'node:fs/promises';
import {
  createServer,
  request as httpRequest,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import ts from 'typescript';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createCraftProject } from './create-project';

// The generated `node-http.ts`, run as it is written, against a real Node
// server; only the application behind it is replaced.
type Application = { handle: (request: Request) => Promise<Response> };
type Adapter = (
  request: IncomingMessage,
  response: ServerResponse,
) => Promise<void>;

let root: string;
let source: string;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'craft-ts-adapter-'));
  const { directory } = await createCraftProject({
    directory: 'starter',
    rootDir: root,
    agents: ['codex'],
    backendRuntime: 'promise',
  });
  source = await readFile(join(directory, 'src/server/node-http.ts'), 'utf8');
}, 60_000);

afterAll(() => rm(root, { recursive: true, force: true }));

function adapterFor(application: Application): Adapter {
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  });
  const exports: { handleRequest?: Adapter } = {};
  new Function('require', 'exports', outputText)(
    () => ({ application }),
    exports,
  );
  return exports.handleRequest!;
}

async function serve(
  application: Application,
  run: (port: number, received: () => number) => Promise<void>,
): Promise<void> {
  const handleRequest = adapterFor(application);
  let socketBytes = () => 0;
  const server = createServer((request, response) => {
    const { socket } = request;
    socketBytes = () => socket.bytesRead;
    void handleRequest(request, response).catch(() => response.destroy());
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  try {
    await run((server.address() as AddressInfo).port, () => socketBytes());
  } finally {
    server.closeAllConnections();
    await new Promise((done) => server.close(done));
  }
}

const MEGABYTE = 1024 * 1024;

/** Sends a large body and reports the answer, if one arrives. */
function upload(port: number, size: number) {
  const chunk = Buffer.alloc(64 * 1024, 1);
  const request = httpRequest({
    port,
    host: '127.0.0.1',
    method: 'POST',
    headers: { 'content-length': String(size) },
  });
  const answer = new Promise<number>((done, fail) => {
    request.once('response', (response) => {
      response.resume();
      done(response.statusCode ?? 0);
    });
    request.on('error', fail);
  });
  let sent = 0;
  const write = () => {
    while (sent < size) {
      sent += chunk.length;
      if (!request.write(chunk)) return void request.once('drain', write);
    }
    request.end();
  };
  write();
  return { answer, abort: () => request.destroy() };
}

const pause = (milliseconds: number) =>
  new Promise((done) => setTimeout(done, milliseconds));

describe('generated starter Node adapter', () => {
  it('receives a body no faster than the application reads it', async () => {
    let release!: () => void;
    const released = new Promise<void>((done) => (release = done));
    let total = 0;
    await serve(
      {
        async handle(request) {
          const reader = request.body!.getReader();
          total += (await reader.read()).value!.byteLength;
          await released;
          for (;;) {
            const { done, value } = await reader.read();
            if (done) return new Response(String(total));
            total += value.byteLength;
          }
        },
      },
      async (port, received) => {
        const sending = upload(port, 32 * MEGABYTE);
        await pause(500);
        expect(received()).toBeLessThan(4 * MEGABYTE);
        release();
        await expect(sending.answer).resolves.toBe(200);
        expect(total).toBe(32 * MEGABYTE);
      },
    );
  }, 30_000);

  it('stops receiving a refused body and still delivers the refusal', async () => {
    await serve(
      {
        async handle(request) {
          const reader = request.body!.getReader();
          await reader.read();
          await reader.cancel();
          return new Response('too large', { status: 413 });
        },
      },
      async (port, received) => {
        const sending = upload(port, 32 * MEGABYTE);
        await expect(sending.answer).resolves.toBe(413);
        await pause(200);
        expect(received()).toBeLessThan(4 * MEGABYTE);
        sending.abort();
      },
    );
  }, 30_000);

  it('keeps every Set-Cookie header', async () => {
    await serve(
      {
        async handle() {
          const headers = new Headers();
          headers.append('set-cookie', 'session=a; Path=/; HttpOnly');
          headers.append('set-cookie', 'theme=dark; Path=/');
          return new Response('ok', { headers });
        },
      },
      async (port) => {
        const response = await fetch(`http://127.0.0.1:${port}/`);
        expect(response.headers.getSetCookie()).toEqual([
          'session=a; Path=/; HttpOnly',
          'theme=dark; Path=/',
        ]);
      },
    );
  });
});
