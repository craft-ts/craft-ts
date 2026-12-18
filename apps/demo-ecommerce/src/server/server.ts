import { createHttpServer } from '@craft-ts/core/server';
import { createServer } from 'node:http';
import { createStoreRepository } from './database';
import { createDemoRoutes } from './routes';

export function createDemoApplication(path?: string) {
  return createHttpServer({
    routes: createDemoRoutes(createStoreRepository(path)),
    maxBodyBytes: 1_048_576,
    timeoutMs: 15_000,
  });
}

/** Le magasin vient de `CRAFT_DEMO_ECOMMERCE_STORE` quand il est défini (e2e). */
export async function handleDemoRequest(request: Request): Promise<Response> {
  return createDemoApplication().handle(request);
}

export function createDemoNodeServer() {
  const application = createDemoApplication();
  return createServer((request, response) => {
    const headers = new Headers();
    for (const [key, value] of Object.entries(request.headers))
      if (value !== undefined)
        headers.set(key, Array.isArray(value) ? value.join(', ') : value);
    const method = request.method ?? 'GET';
    const hasBody = method !== 'GET' && method !== 'HEAD';
    const webRequest = new Request(
      `http://${request.headers.host ?? 'localhost'}${request.url ?? '/'}`,
      {
        method,
        headers,
        ...(hasBody
          ? { body: request as unknown as BodyInit, duplex: 'half' }
          : {}),
      } as RequestInit,
    );
    void application
      .handle(webRequest)
      .then(async (webResponse) => {
        response.statusCode = webResponse.status;
        webResponse.headers.forEach((value, key) =>
          response.setHeader(key, value),
        );
        response.end(
          method === 'HEAD' || !webResponse.body
            ? undefined
            : Buffer.from(await webResponse.arrayBuffer()),
        );
      })
      .catch((error: unknown) => {
        console.error(error);
        if (!response.headersSent) response.statusCode = 500;
        response.end('Internal Server Error');
      });
  });
}
