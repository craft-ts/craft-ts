import { createServer } from '@craft-ts/core/server';
import { createServer as createHttpServer } from 'node:http';
import { createStoreRepository, StoreRepository } from './database';
import {
  getCatalog,
  searchCatalog,
  createCart,
  addCartLine,
  getCart,
  login,
  getCurrentUser,
  logout,
  getAdminOverview,
  saveProduct,
  deleteProduct,
  saveCategory,
  deleteCategory,
  checkout,
  resetStore,
} from './functions';

export function createDemoApplication(path?: string) {
  const repository = createStoreRepository(path);
  return createServer({
    functions: [
      getCatalog,
      searchCatalog,
      createCart,
      addCartLine,
      getCart,
      login,
      getCurrentUser,
      logout,
      getAdminOverview,
      saveProduct,
      deleteProduct,
      saveCategory,
      deleteCategory,
      checkout,
      resetStore,
    ],
    runtime: {
      resolve: <Value>(dependency: object) => {
        if (dependency !== StoreRepository)
          throw new Error(`Unknown server dependency: ${String(dependency)}`);
        return repository as Value;
      },
    },
    runtimeOptions: {
      maxBodyBytes: 1_048_576,
      maxOutputBytes: 1_048_576,
      timeoutMs: 15_000,
    },
  });
}

/** Le magasin vient de `CRAFT_DEMO_ECOMMERCE_STORE` quand il est défini (e2e). */
export async function handleDemoRequest(request: Request): Promise<Response> {
  return createDemoApplication().handle(request);
}

export function createDemoNodeServer() {
  const registry = createDemoApplication();
  return createHttpServer((request, response) => {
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
    void registry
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
