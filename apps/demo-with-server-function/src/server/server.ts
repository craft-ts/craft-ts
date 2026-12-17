import {
  createCsrfMiddleware,
  createHttpServer as createHttpApplication,
  createSecurityMiddleware,
  createServer,
  type Server,
} from '@craft-ts/core/server';
import { Effect, Layer } from 'effect';
import {
  createServer as createHttpServer,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import {
  demoAuthenticatedUser,
  CurrentSession,
  type AuthenticatedUser,
} from './authentication';
import { getAuthenticatedUsers } from '../users/authenticated-list.fn-serveur';
import { listUsers } from '../users/list.fn-serveur';
import { portableListUsers } from '../users/portable-list.fn-serveur';
import { listPublicProducts } from '../products/public-products.fn-serveur';
import { createDemoDatabase, UserRepository } from './database';

export function createDemoApplication(
  authenticatedUser: AuthenticatedUser | null = demoAuthenticatedUser,
) {
  const database = createDemoDatabase();
  const runtimeLayer = Layer.mergeAll(
    database.layer,
    Layer.succeed(CurrentSession)(authenticatedUser),
  );
  return {
    application: createApplication(runtimeLayer),
    close: database.close,
  };
}

/**
 * Builds the server-function registry from a request-scoped runtime layer.
 *
 * Keeping this separate from the demo database makes the same registry usable
 * by the HTTP adapter and by SSR's in-memory transport. The layer must be
 * created for each request when it contains request data such as CurrentSession.
 */
export function createApplication(
  runtimeLayer: Layer.Layer<CurrentSession | UserRepository, unknown, never>,
): Server {
  return createServer({
    functions: [
      listPublicProducts,
      listUsers,
      getAuthenticatedUsers,
      portableListUsers,
    ],
    // This demo exercises the core server-middleware engine
    // (`craftMiddleware(...).server(...)`), whose programs are Effects, next to
    // a portable function whose program is a Promise. The registry needs one
    // function to run them: the body of `executeEffect` from the former
    // `@craft-ts/effect` (libs/effect/src/lib/server-function-middleware.ts),
    // which is all that adapter brought here.
    execute: (program) => {
      if (!Effect.isEffect(program)) return program;
      return Effect.runPromise(
        Effect.provide(program, runtimeLayer) as Effect.Effect<
          unknown,
          unknown,
          never
        >,
      );
    },
    runtimeOptions: {
      maxBodyBytes: 1_048_576,
      maxOutputBytes: 1_048_576,
      timeoutMs: 15_000,
    },
  });
}

/**
 * Keeps the server-function registry on the Web Request/Response boundary.
 * Platform adapters only translate the request at the edge.
 */
/**
 * Hôtes servis par la démo. Vide en local : l'URL d'écoute est éphémère.
 * En déploiement, la liste ferme la porte à un `Host` forgé.
 */
const trustedHosts = (process.env.TRUSTED_HOSTS ?? '')
  .split(',')
  .map((host) => host.trim())
  .filter(Boolean);

export function createDemoWebHandler(
  authenticatedUser: AuthenticatedUser | null = demoAuthenticatedUser,
) {
  const demo = createDemoApplication(authenticatedUser);
  const application = createHttpApplication({
    middleware: [createCsrfMiddleware(), createSecurityMiddleware()],
    maxBodyBytes: 1_048_576,
    timeoutMs: 15_000,
    ...(trustedHosts.length > 0 ? { trustedHosts } : {}),
    handler: (request) => demo.application.handle(request),
  });

  return {
    application,
    close: demo.close,
  };
}

export async function handleDemoNodeRequest(
  request: IncomingMessage,
  response: ServerResponse,
  authenticatedUser: AuthenticatedUser | null = demoAuthenticatedUser,
): Promise<void> {
  const demo = createDemoWebHandler(authenticatedUser);
  try {
    const webResponse = await demo.application.handle(toWebRequest(request));
    await writeWebResponse(webResponse, response, request.method === 'HEAD');
  } finally {
    demo.close();
  }
}

export async function listenDemoServer(
  authenticatedUser: AuthenticatedUser | null = demoAuthenticatedUser,
): Promise<{
  readonly url: string;
  readonly close: () => Promise<void>;
}> {
  const demo = createDemoWebHandler(authenticatedUser);
  const http = createHttpServer((request, response) => {
    void demo.application
      .handle(toWebRequest(request))
      .then((webResponse) =>
        writeWebResponse(webResponse, response, request.method === 'HEAD'),
      )
      .catch((error: unknown) => {
        if (!response.headersSent) response.statusCode = 500;
        response.end('Internal Server Error');
        console.error(error);
      });
  });
  await new Promise<void>((resolve) => {
    http.listen(0, '127.0.0.1', resolve);
  });
  const address = http.address();
  if (!address || typeof address === 'string') {
    demo.close();
    http.close();
    throw new Error('Demo server did not expose a TCP address.');
  }
  return {
    url: `http://127.0.0.1:${address.port}`,
    close: async () => {
      demo.close();
      await new Promise<void>((resolve, reject) => {
        http.close((error) => (error ? reject(error) : resolve()));
      });
    },
  };
}

function toWebRequest(request: IncomingMessage): Request {
  const headers = new Headers();
  for (const [name, value] of Object.entries(request.headers)) {
    if (value !== undefined) {
      headers.set(name, Array.isArray(value) ? value.join(', ') : value);
    }
  }
  const method = request.method ?? 'GET';
  const hasBody = method !== 'GET' && method !== 'HEAD';
  return new Request(
    `http://${request.headers.host ?? 'localhost'}${request.url ?? '/'}`,
    {
      method,
      headers,
      ...(hasBody
        ? {
            body: request as unknown as BodyInit,
            duplex: 'half',
          }
        : {}),
    } as RequestInit,
  );
}

async function writeWebResponse(
  webResponse: Response,
  response: ServerResponse,
  head: boolean,
): Promise<void> {
  response.statusCode = webResponse.status;
  for (const [name, value] of webResponse.headers) {
    response.setHeader(name, value);
  }
  if (head || webResponse.body === null) {
    response.end();
    return;
  }
  response.end(Buffer.from(await webResponse.arrayBuffer()));
}
