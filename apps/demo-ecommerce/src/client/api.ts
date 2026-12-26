import {
  CraftHttpClient,
  craftAwait,
  craftException,
  isCraftException,
  isCraftGenShortCircuit,
  type AnyCraftException,
  type CraftHttpClientExceptionRule,
} from '@craft-ts/core';
import type { AccountSession } from '../shared/accounts';
import type { CatalogPageRequest } from '../shared/catalog-page';
import type {
  Catalog,
  CatalogPage,
  CartLine,
  Category,
  Order,
  Product,
  ServerCart,
  StoreData,
} from '../shared/model';
import {
  ecommerceCodecs,
  type JsonTextCodec,
} from '../shared/scenario-catalog';

type Failure = { readonly code: string; readonly message: string };

/** `{ code: 'STORE_ERROR', message }` answered with a 400 by the store routes. */
const storeFailure: CraftHttpClientExceptionRule = function* ({ code, body }) {
  if ((yield* code('STORE_ERROR')) === undefined) return;
  return craftException(
    { _tag: 'StoreError', scope: 'EcommerceApi' },
    yield* body<Failure>(),
  );
};

/** `AUTH_REQUIRED` (401) and `FORBIDDEN` (403), answered by the session checks. */
const authFailure: CraftHttpClientExceptionRule = function* ({ code, body }) {
  const reason = yield* code();
  if (reason !== 'AUTH_REQUIRED' && reason !== 'FORBIDDEN') return;
  return craftException(
    { _tag: 'AuthError', scope: 'EcommerceApi' },
    yield* body<Failure>(),
  );
};

/**
 * Awaits a request and hands back its outcome as a value: the business value
 * decoded by its codec, or the typed exception (`StoreError`, `AuthError`,
 * `HttpError`), which the callers narrow with `isCraftException`.
 *
 * Two workarounds for defects of craftHttpClient, to lift with the chantier
 * that fixes them in libs/core (neither is a choice of this demo):
 * - the resume barrier answers a `recorded` decision with its response as is,
 *   without passing it through the request's `response(decoder)`
 *   (libs/core/src/lib/craft-http-trace.ts:87-88): a live body arrives parsed,
 *   a recorded or mocked one as the codec's JSON text, so the codec reads both
 *   here instead of in the request;
 * - `craftAwait` is a `craftGen`, which throws a returned exception as a
 *   short-circuit (libs/core/src/lib/craft-gen.ts:257-258), while the pages
 *   read the failure as a value. Proposed form: an option on `craftAwait`,
 *   `craftAwait(request, { exceptions: 'value' })`, so that no caller catches
 *   `isCraftGenShortCircuit` itself.
 */
function* outcome<Value>(
  request: PromiseLike<unknown>,
  codec: JsonTextCodec<Value>,
): Generator<unknown, Value, unknown> {
  try {
    const result = yield* craftAwait(request);
    return isCraftException(result)
      ? (result as Value)
      : codec.decode(
          typeof result === 'string' ? result : JSON.stringify(result),
        );
  } catch (error) {
    if (isCraftGenShortCircuit(error)) return error.exception as Value;
    throw error;
  }
}

const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
const path = (segment: string) => encodeURIComponent(segment);
type Authenticated<Input> = Input & { readonly token: string };

export function* catalog(): Generator<unknown, Catalog, unknown> {
  return yield* outcome(
    yield* CraftHttpClient.get(({ response }) => ({
      url: '/api/catalog',
      success: response<unknown>(),
      exceptions: [storeFailure],
    })),
    ecommerceCodecs.catalog,
  );
}
export function* searchCatalog(
  input: CatalogPageRequest,
): Generator<unknown, CatalogPage, unknown> {
  return yield* outcome(
    yield* CraftHttpClient.get(({ response }) => ({
      url: '/api/catalog/search',
      params: {
        query: input.query,
        category: input.category,
        page: input.page,
      },
      success: response<unknown>(),
      exceptions: [storeFailure],
    })),
    ecommerceCodecs.catalogPage,
  );
}
export function* createCart(): Generator<unknown, ServerCart, unknown> {
  return yield* outcome(
    yield* CraftHttpClient.post(({ response }) => ({
      url: '/api/carts',
      payload: null,
      success: response<unknown>(),
      exceptions: [storeFailure],
    })),
    ecommerceCodecs.cart,
  );
}
export function* addCartLine(input: {
  readonly cartId: string;
  readonly line: CartLine;
}): Generator<unknown, ServerCart, unknown> {
  return yield* outcome(
    yield* CraftHttpClient.post(({ response }) => ({
      url: `/api/carts/${path(input.cartId)}/lines`,
      payload: { line: input.line },
      success: response<unknown>(),
      exceptions: [storeFailure],
    })),
    ecommerceCodecs.cart,
  );
}
export function* getCart(input: {
  readonly cartId: string;
}): Generator<unknown, ServerCart, unknown> {
  return yield* outcome(
    yield* CraftHttpClient.get(({ response }) => ({
      url: `/api/carts/${path(input.cartId)}`,
      success: response<unknown>(),
      exceptions: [storeFailure],
    })),
    ecommerceCodecs.cart,
  );
}
export function* signIn(input: {
  readonly email: string;
  readonly password: string;
}): Generator<unknown, AccountSession, unknown> {
  return yield* outcome(
    yield* CraftHttpClient.post(({ response }) => ({
      url: '/api/auth/login',
      payload: input,
      success: response<unknown>(),
      exceptions: [authFailure],
    })),
    ecommerceCodecs.accountSession,
  );
}
export function* currentUser(input: {
  readonly token: string;
}): Generator<unknown, AccountSession, unknown> {
  return yield* outcome(
    yield* CraftHttpClient.get(({ response }) => ({
      url: '/api/auth/me',
      headers: bearer(input.token),
      success: response<unknown>(),
      exceptions: [authFailure],
    })),
    ecommerceCodecs.accountSession,
  );
}
export function* signOut(input: {
  readonly token: string;
}): Generator<unknown, { readonly ok: boolean }, unknown> {
  return yield* outcome(
    yield* CraftHttpClient.post(({ response }) => ({
      url: '/api/auth/logout',
      headers: bearer(input.token),
      payload: null,
      success: response<unknown>(),
    })),
    ecommerceCodecs.okResult,
  );
}
export function* adminOverview(
  input: Authenticated<Record<never, never>>,
): Generator<unknown, StoreData, unknown> {
  return yield* outcome(
    yield* CraftHttpClient.get(({ response }) => ({
      url: '/api/admin/overview',
      headers: bearer(input.token),
      success: response<unknown>(),
      exceptions: [authFailure, storeFailure],
    })),
    ecommerceCodecs.store,
  );
}
export function* productSave(
  input: Authenticated<{ readonly product: Product }>,
): Generator<unknown, StoreData, unknown> {
  return yield* outcome(
    yield* CraftHttpClient.put(({ response }) => ({
      url: `/api/products/${path(input.product.id)}`,
      headers: bearer(input.token),
      payload: { product: input.product },
      success: response<unknown>(),
      exceptions: [authFailure, storeFailure],
    })),
    ecommerceCodecs.store,
  );
}
export function* productDelete(
  input: Authenticated<{ readonly id: string }>,
): Generator<unknown, StoreData, unknown> {
  return yield* outcome(
    yield* CraftHttpClient.delete(({ response }) => ({
      url: `/api/products/${path(input.id)}`,
      headers: bearer(input.token),
      success: response<unknown>(),
      exceptions: [authFailure, storeFailure],
    })),
    ecommerceCodecs.store,
  );
}
export function* categorySave(
  input: Authenticated<{ readonly category: Category }>,
): Generator<unknown, StoreData, unknown> {
  return yield* outcome(
    yield* CraftHttpClient.put(({ response }) => ({
      url: `/api/categories/${path(input.category.id)}`,
      headers: bearer(input.token),
      payload: { category: input.category },
      success: response<unknown>(),
      exceptions: [authFailure, storeFailure],
    })),
    ecommerceCodecs.store,
  );
}
export function* categoryDelete(
  input: Authenticated<{ readonly id: string }>,
): Generator<unknown, StoreData, unknown> {
  return yield* outcome(
    yield* CraftHttpClient.delete(({ response }) => ({
      url: `/api/categories/${path(input.id)}`,
      headers: bearer(input.token),
      success: response<unknown>(),
      exceptions: [authFailure, storeFailure],
    })),
    ecommerceCodecs.store,
  );
}
export function* placeOrder(input: {
  readonly lines: readonly CartLine[];
}): Generator<unknown, Order | AnyCraftException, unknown> {
  return yield* outcome(
    yield* CraftHttpClient.post(({ response }) => ({
      url: '/api/orders',
      payload: input,
      success: response<unknown>(),
      exceptions: [storeFailure],
    })),
    ecommerceCodecs.order,
  );
}
export function* reset(
  input: Authenticated<Record<never, never>>,
): Generator<unknown, StoreData, unknown> {
  return yield* outcome(
    yield* CraftHttpClient.post(({ response }) => ({
      url: '/api/admin/reset',
      headers: bearer(input.token),
      payload: null,
      success: response<unknown>(),
      exceptions: [authFailure, storeFailure],
    })),
    ecommerceCodecs.store,
  );
}
