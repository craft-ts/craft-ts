import { HttpRequestError, type ServerRoute } from '@craft-ts/core/server';
import { Schema } from 'effect';
import {
  AuthError,
  getCurrentSession,
  requireAdmin,
  requireStaff,
  signIn,
  signOut,
} from './auth';
import { StoreError, type StoreRepositoryService } from './database';
import {
  ecommerceCodecs,
  ecommerceInputSchemas,
  type JsonTextCodec,
} from '../shared/scenario-catalog';
import { promotedPrice, weeklyPromotion } from '../shared/promotion';

const { category, product, cartLine } = ecommerceInputSchemas;

const credentialsBody = Schema.decodeUnknownSync(
  Schema.Struct({ email: Schema.String, password: Schema.String }),
);
const cartLineBody = Schema.decodeUnknownSync(
  Schema.Struct({ line: cartLine }),
);
const productBody = Schema.decodeUnknownSync(Schema.Struct({ product }));
const categoryBody = Schema.decodeUnknownSync(Schema.Struct({ category }));
const linesBody = Schema.decodeUnknownSync(
  Schema.Struct({ lines: Schema.Array(cartLine) }),
);

/** The session token travels in `Authorization: Bearer <token>`, never in a body. */
function tokenOf(request: Request): string {
  return (
    /^Bearer (.+)$/.exec(request.headers.get('authorization') ?? '')?.[1] ?? ''
  );
}

async function bodyOf<Body>(
  request: Request,
  decode: (input: unknown) => Body,
): Promise<Body> {
  try {
    return decode(await request.json());
  } catch {
    throw new HttpRequestError(
      'INVALID_REQUEST',
      400,
      'Le corps de la requête est invalide.',
    );
  }
}

/** A response carrying the business value as the codec's JSON text. */
function answer<Value>(
  codec: JsonTextCodec<Value>,
  value: Value,
  status = 200,
): Response {
  return new Response(codec.encode(value), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}

/** A business failure: a stable `code` the client maps to a typed exception. */
function failure(status: number, code: string, message: string): Response {
  return Response.json({ code, message }, { status });
}

/**
 * The HTTP projection of the typed errors the repository and the auth service
 * throw. `server.spec.ts` proves each code and status over HTTP; nothing at
 * compile time tells a thrown error from an unprojected one.
 */
function projected(handler: ServerRoute['handler']): ServerRoute['handler'] {
  return async (request, context) => {
    try {
      return await handler(request, context);
    } catch (error) {
      if (error instanceof AuthError)
        return failure(
          error.status,
          error.status === 401 ? 'AUTH_REQUIRED' : 'FORBIDDEN',
          error.message,
        );
      if (error instanceof StoreError)
        return failure(400, 'STORE_ERROR', error.message);
      throw error;
    }
  };
}

/** The resource routes of the demo, over a repository passed as a plain value. */
export function createDemoRoutes(
  repository: StoreRepositoryService,
): readonly ServerRoute[] {
  const routes: readonly ServerRoute[] = [
    {
      method: 'GET',
      path: '/api/catalog',
      handler: async () => {
        const { categories, products } = await repository.read();
        // La promotion de la semaine, à l'heure du serveur : la vitrine
        // décompte le temps qu'il reste jusqu'à `endsAt`.
        return answer(ecommerceCodecs.catalog, {
          categories,
          products,
          promotion: weeklyPromotion(Date.now()),
        });
      },
    },
    {
      method: 'GET',
      path: '/api/catalog/search',
      handler: async (request) => {
        const { products } = await repository.read();
        const query = (new URL(request.url).searchParams.get('query') ?? '')
          .trim()
          .toLocaleLowerCase('fr-FR');
        return answer(
          ecommerceCodecs.products,
          products.filter((row) =>
            `${row.name} ${row.description}`
              .toLocaleLowerCase('fr-FR')
              .includes(query),
          ),
        );
      },
    },
    {
      method: 'POST',
      path: '/api/carts',
      handler: async () =>
        answer(ecommerceCodecs.cart, await repository.createCart(), 201),
    },
    {
      method: 'POST',
      path: '/api/carts/:id/lines',
      handler: async (request, { params }) => {
        const { line } = await bodyOf(request, cartLineBody);
        return answer(
          ecommerceCodecs.cart,
          await repository.addCartLine(params['id'] ?? '', line),
        );
      },
    },
    {
      method: 'GET',
      path: '/api/carts/:id',
      handler: async (_request, { params }) =>
        answer(
          ecommerceCodecs.cart,
          await repository.getCart(params['id'] ?? ''),
        ),
    },
    {
      method: 'POST',
      path: '/api/auth/login',
      handler: async (request) => {
        const { email, password } = await bodyOf(request, credentialsBody);
        return answer(ecommerceCodecs.accountSession, signIn(email, password));
      },
    },
    {
      method: 'GET',
      path: '/api/auth/me',
      handler: (request) =>
        answer(
          ecommerceCodecs.accountSession,
          getCurrentSession(tokenOf(request)),
        ),
    },
    {
      method: 'POST',
      path: '/api/auth/logout',
      handler: (request) => {
        signOut(tokenOf(request));
        return answer(ecommerceCodecs.okResult, { ok: true });
      },
    },
    // Toutes les routes d'administration commencent par vérifier la session :
    // le rôle affiché dans le navigateur n'est qu'un confort d'interface.
    {
      method: 'GET',
      path: '/api/admin/overview',
      handler: async (request) => {
        requireStaff(tokenOf(request));
        return answer(ecommerceCodecs.store, await repository.read());
      },
    },
    // Seuls les admins ont le droit de modifier un produit : les product
    // managers voient le catalogue dans l'administration, mais
    // l'enregistrement leur est refusé.
    {
      method: 'PUT',
      path: '/api/products/:id',
      handler: async (request, { params }) => {
        requireAdmin(tokenOf(request));
        const body = await bodyOf(request, productBody);
        if (body.product.id !== params['id'])
          throw new HttpRequestError(
            'INVALID_REQUEST',
            400,
            'L’identifiant du produit ne correspond pas à la route.',
          );
        return answer(
          ecommerceCodecs.store,
          await repository.saveProduct(body.product),
        );
      },
    },
    // Même règle pour la suppression : réservée aux admins.
    {
      method: 'DELETE',
      path: '/api/products/:id',
      handler: async (request, { params }) => {
        requireAdmin(tokenOf(request));
        return answer(
          ecommerceCodecs.store,
          await repository.deleteProduct(params['id'] ?? ''),
        );
      },
    },
    {
      method: 'PUT',
      path: '/api/categories/:id',
      handler: async (request, { params }) => {
        requireAdmin(tokenOf(request));
        const body = await bodyOf(request, categoryBody);
        if (body.category.id !== params['id'])
          throw new HttpRequestError(
            'INVALID_REQUEST',
            400,
            'L’identifiant de la catégorie ne correspond pas à la route.',
          );
        return answer(
          ecommerceCodecs.store,
          await repository.saveCategory(body.category),
        );
      },
    },
    {
      method: 'DELETE',
      path: '/api/categories/:id',
      handler: async (request, { params }) => {
        requireAdmin(tokenOf(request));
        return answer(
          ecommerceCodecs.store,
          await repository.deleteCategory(params['id'] ?? ''),
        );
      },
    },
    {
      method: 'POST',
      path: '/api/orders',
      handler: async (request) => {
        const { lines } = await bodyOf(request, linesBody);
        // Le prix payé est celui du serveur, à son heure : une promotion finie
        // côté serveur ne s'applique plus, quoi qu'affiche la vitrine.
        const now = Date.now();
        const promotion = weeklyPromotion(now);
        return answer(
          ecommerceCodecs.order,
          await repository.checkout(lines, (row) =>
            promotedPrice(row, promotion, now),
          ),
          201,
        );
      },
    },
    {
      method: 'POST',
      path: '/api/admin/reset',
      handler: async (request) => {
        requireAdmin(tokenOf(request));
        return answer(ecommerceCodecs.store, await repository.reset());
      },
    },
  ];
  return routes.map((route) => ({
    ...route,
    handler: projected(route.handler),
  }));
}
