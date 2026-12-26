import { createServer as createNodeServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  craftSignal,
  craftUnique,
  craftUse,
  createServerFunctionClient,
  createServerFunctionFetchTransport,
  mutation,
  provideServerFunctionTransport,
  query,
} from '../index';
import { CraftTestBed } from '../testing';
import { createHttpServer, createServer, serverFunction } from '../server';
import type { StandardSchemaV1 } from './standard-schema';

const numberSchema: StandardSchemaV1<number, number> = {
  '~standard': {
    version: 1,
    vendor: 'test',
    validate: (value) => ({ value: value as number }),
  },
};

/** What the server program of each call went through. */
const trace: string[] = [];
const releases = new Map<number, () => void>();

const slow = serverFunction('cancel.slow', numberSchema, {
  exposure: 'client',
})
  .handler(async ({ input, signal }) => {
    trace.push(`started:${input}`);
    const interrupt = () => releases.get(input)?.();
    signal.addEventListener('abort', interrupt, { once: true });
    try {
      await new Promise<void>((resolve) => releases.set(input, resolve));
      return input;
    } finally {
      signal.removeEventListener('abort', interrupt);
      trace.push(`${signal.aborted ? 'interrupted' : 'completed'}:${input}`);
    }
  })
  .exposeErrors({});

const application = createHttpServer({
  // A client that leaves is logged as a failed request.
  loggerSink: () => undefined,
  handler: (request) => createServer({ functions: [slow] }).handle(request),
});

let nodeServer: Server;
let endpoint: string;

beforeAll(async () => {
  nodeServer = createNodeServer((incoming, outgoing) => {
    // A request fully received only reports a client that left on the response.
    const disconnected = new AbortController();
    outgoing.once('close', () => {
      if (!outgoing.writableEnded) disconnected.abort();
    });
    const chunks: Buffer[] = [];
    incoming.on('data', (chunk: Buffer) => chunks.push(chunk));
    incoming.on('end', async () => {
      const response = await application.handle(
        new Request(`http://127.0.0.1${incoming.url}`, {
          method: incoming.method,
          headers: incoming.headers as Record<string, string>,
          body: Buffer.concat(chunks),
          signal: disconnected.signal,
        }),
      );
      outgoing.writeHead(response.status).end(await response.text());
    });
  });
  await new Promise<void>((done) => nodeServer.listen(0, '127.0.0.1', done));
  const { port } = nodeServer.address() as AddressInfo;
  endpoint = `http://127.0.0.1:${port}/__server-functions`;
});

afterAll(() => {
  CraftTestBed.resetTestingModule();
  nodeServer.closeAllConnections();
  nodeServer.close();
});

const reached = (entry: string) =>
  vi.waitFor(() => expect(trace).toContain(entry));

const setup = () => {
  CraftTestBed.resetTestingModule();
  trace.length = 0;
  CraftTestBed.configureTestingModule({
    providers: [
      provideServerFunctionTransport(
        createServerFunctionFetchTransport({ endpoint }),
      ),
    ],
  });
  return createServerFunctionClient<typeof slow>(craftUnique('cancel.slow'));
};

describe('cancellation over real HTTP', () => {
  it('stops the server program of a superseded query', async () => {
    const client = setup();
    const id = craftSignal(1);
    const ref = CraftTestBed.runInCraftContext(() =>
      craftUse(
        query('slowQuery', {
          params: id,
          loader: function* ({ params }) {
            return yield* client(params);
          },
        }),
      ),
    );
    await reached('started:1');
    id.set(2);
    await reached('interrupted:1');
    await reached('started:2');
    releases.get(2)?.();
    await vi.waitFor(() => expect(craftUse(ref.value())).toBe(2));
    expect(craftUse(ref.hasException())).toBe(false);
  });

  it('lets the server program of a mutation finish', async () => {
    const client = setup();
    const save = CraftTestBed.runInCraftContext(() =>
      craftUse(
        mutation('slowMutation', {
          method: (id: number) => id,
          loader: function* ({ params }) {
            return yield* client(params);
          },
        }),
      ),
    );
    craftUse(save.mutate(3));
    await reached('started:3');
    craftUse(save.mutate(4));
    await reached('started:4');
    CraftTestBed.resetTestingModule();
    // Time for a disconnection to reach the server, had there been one.
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(trace).toEqual(['started:3', 'started:4']);
    releases.get(3)?.();
    releases.get(4)?.();
    await reached('completed:3');
    await reached('completed:4');
  });
});
