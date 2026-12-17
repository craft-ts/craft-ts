import { portableServerFunction, serverLayer } from '@craft-ts/core/server';
import { Schema } from 'effect';
import {
  getCurrentSession,
  requireAdmin,
  requireStaff,
  signIn,
  signOut,
} from './auth';
import { StoreRepository } from './database';
import { ecommerceCodecs } from '../shared/scenario-catalog';
import { promotedPrice, weeklyPromotion } from '../shared/promotion';

const category = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  description: Schema.String,
});
const choiceGroup = Schema.Struct({
  id: Schema.String,
  categoryId: Schema.String,
  min: Schema.Number,
  max: Schema.Number,
});
const simpleProduct = Schema.Struct({
  kind: Schema.Literal('simple'),
  id: Schema.String,
  name: Schema.String,
  description: Schema.String,
  categoryId: Schema.String,
  price: Schema.Number,
  stock: Schema.Number,
  emoji: Schema.optional(Schema.String),
});
const formulaProduct = Schema.Struct({
  kind: Schema.Literal('formule'),
  id: Schema.String,
  name: Schema.String,
  description: Schema.String,
  categoryId: Schema.String,
  price: Schema.Number,
  groups: Schema.Array(choiceGroup),
  emoji: Schema.optional(Schema.String),
});
const product = Schema.Union([simpleProduct, formulaProduct]);
const cartLine = Schema.Struct({
  productId: Schema.String,
  quantity: Schema.Number,
  selections: Schema.optional(
    Schema.Array(
      Schema.Struct({
        groupId: Schema.String,
        productIds: Schema.Array(Schema.String),
      }),
    ),
  ),
});
const output = Schema.toStandardSchemaV1(Schema.String);

/**
 * Publishes the repository the server runtime holds, typed, to the handlers
 * that read it. Same form as `serverLayer` in
 * libs/core/src/lib/server-layer.ts (`resolve(CurrentUser)` example) and
 * `portableAudit` in apps/demo-with-server-function.
 */
const withStore = serverLayer('ecommerce.store', ({ next, resolve }) =>
  next({ context: { repository: resolve(StoreRepository) } }),
);
// What the compiler no longer checks: with an Effect handler, `.exposeErrors`
// required one entry per tagged error in the Effect's error channel. A Promise
// carries no error channel in its type, so `.exposeErrors` is typed `{}` for
// all 15 functions here and these two tables are passed as plain variables.
// Nothing at compile time tells a thrown `StoreError` or `AuthError` from a
// missing entry; `server.spec.ts` proves the codes over HTTP instead.
const storeErrors = {
  StoreError: (error: { readonly message: string }) => ({
    code: 'STORE_ERROR',
    status: 400,
    message: error.message,
  }),
};
const authErrors = {
  AuthError: (error: {
    readonly message: string;
    readonly status: 401 | 403;
  }) => ({
    code: error.status === 401 ? 'AUTH_REQUIRED' : 'FORBIDDEN',
    status: error.status,
    message: error.message,
  }),
};
const adminErrors = { ...storeErrors, ...authErrors };

export const getCatalog = portableServerFunction(
  'ecommerce.catalog',
  Schema.toStandardSchemaV1(Schema.Struct({})),
  { exposure: 'client', output },
)
  .pipe(withStore)
  .handler(async ({ context }) => {
    const { categories, products } = await context.repository.read();
    // La promotion de la semaine, à l'heure du serveur : la vitrine décompte
    // le temps qu'il reste jusqu'à `endsAt`.
    return ecommerceCodecs.catalog.encode({
      categories,
      products,
      promotion: weeklyPromotion(Date.now()),
    });
  })
  .exposeErrors(storeErrors);

export const searchCatalog = portableServerFunction(
  'ecommerce.catalog.search',
  Schema.toStandardSchemaV1(Schema.Struct({ query: Schema.String })),
  { exposure: 'client', output },
)
  .pipe(withStore)
  .handler(async ({ input, context }) => {
    const { products } = await context.repository.read();
    const query = input.query.trim().toLocaleLowerCase('fr-FR');
    return ecommerceCodecs.products.encode(
      products.filter((product) =>
        `${product.name} ${product.description}`
          .toLocaleLowerCase('fr-FR')
          .includes(query),
      ),
    );
  })
  .exposeErrors(storeErrors);

export const createCart = portableServerFunction(
  'ecommerce.cart.create',
  Schema.toStandardSchemaV1(Schema.Struct({})),
  { exposure: 'client', output },
)
  .pipe(withStore)
  .handler(async ({ context }) => {
    return ecommerceCodecs.cart.encode(await context.repository.createCart());
  })
  .exposeErrors(storeErrors);

export const addCartLine = portableServerFunction(
  'ecommerce.cart.addLine',
  Schema.toStandardSchemaV1(
    Schema.Struct({ cartId: Schema.String, line: cartLine }),
  ),
  { exposure: 'client', output },
)
  .pipe(withStore)
  .handler(async ({ input, context }) => {
    return ecommerceCodecs.cart.encode(
      await context.repository.addCartLine(input.cartId, input.line),
    );
  })
  .exposeErrors(storeErrors);

export const getCart = portableServerFunction(
  'ecommerce.cart.get',
  Schema.toStandardSchemaV1(Schema.Struct({ cartId: Schema.String })),
  { exposure: 'client', output },
)
  .pipe(withStore)
  .handler(async ({ input, context }) => {
    return ecommerceCodecs.cart.encode(
      await context.repository.getCart(input.cartId),
    );
  })
  .exposeErrors(storeErrors);

export const login = portableServerFunction(
  'ecommerce.auth.login',
  Schema.toStandardSchemaV1(
    Schema.Struct({ email: Schema.String, password: Schema.String }),
  ),
  { exposure: 'client', output },
)
  .handler(({ input }) =>
    ecommerceCodecs.accountSession.encode(signIn(input.email, input.password)),
  )
  .exposeErrors(authErrors);

export const getCurrentUser = portableServerFunction(
  'ecommerce.auth.me',
  Schema.toStandardSchemaV1(Schema.Struct({ token: Schema.String })),
  { exposure: 'client', output },
)
  .handler(({ input }) =>
    ecommerceCodecs.accountSession.encode(getCurrentSession(input.token)),
  )
  .exposeErrors(authErrors);

export const logout = portableServerFunction(
  'ecommerce.auth.logout',
  Schema.toStandardSchemaV1(Schema.Struct({ token: Schema.String })),
  { exposure: 'client', output },
)
  .handler(({ input }) => {
    signOut(input.token);
    return ecommerceCodecs.okResult.encode({ ok: true });
  })
  .exposeErrors({});

// Toutes les fonctions d'administration commencent par vérifier la session :
// le rôle affiché dans le navigateur n'est qu'un confort d'interface.
export const getAdminOverview = portableServerFunction(
  'ecommerce.admin.overview',
  Schema.toStandardSchemaV1(Schema.Struct({ token: Schema.String })),
  { exposure: 'client', output },
)
  .pipe(withStore)
  .handler(async ({ input, context }) => {
    requireStaff(input.token);
    return ecommerceCodecs.store.encode(await context.repository.read());
  })
  .exposeErrors(adminErrors);

// Seuls les admins ont le droit de modifier un produit : les product managers
// voient le catalogue dans l'administration, mais l'enregistrement leur est refusé.
export const saveProduct = portableServerFunction(
  'ecommerce.product.save',
  Schema.toStandardSchemaV1(Schema.Struct({ token: Schema.String, product })),
  { exposure: 'client', output },
)
  .pipe(withStore)
  .handler(async ({ input, context }) => {
    requireAdmin(input.token);
    return ecommerceCodecs.store.encode(
      await context.repository.saveProduct(input.product),
    );
  })
  .exposeErrors(adminErrors);

// Même règle pour la suppression : réservée aux admins.
export const deleteProduct = portableServerFunction(
  'ecommerce.product.delete',
  Schema.toStandardSchemaV1(
    Schema.Struct({ token: Schema.String, id: Schema.String }),
  ),
  { exposure: 'client', output },
)
  .pipe(withStore)
  .handler(async ({ input, context }) => {
    requireAdmin(input.token);
    return ecommerceCodecs.store.encode(
      await context.repository.deleteProduct(input.id),
    );
  })
  .exposeErrors(adminErrors);

export const saveCategory = portableServerFunction(
  'ecommerce.category.save',
  Schema.toStandardSchemaV1(Schema.Struct({ token: Schema.String, category })),
  { exposure: 'client', output },
)
  .pipe(withStore)
  .handler(async ({ input, context }) => {
    requireAdmin(input.token);
    return ecommerceCodecs.store.encode(
      await context.repository.saveCategory(input.category),
    );
  })
  .exposeErrors(adminErrors);

export const deleteCategory = portableServerFunction(
  'ecommerce.category.delete',
  Schema.toStandardSchemaV1(
    Schema.Struct({ token: Schema.String, id: Schema.String }),
  ),
  { exposure: 'client', output },
)
  .pipe(withStore)
  .handler(async ({ input, context }) => {
    requireAdmin(input.token);
    return ecommerceCodecs.store.encode(
      await context.repository.deleteCategory(input.id),
    );
  })
  .exposeErrors(adminErrors);

export const checkout = portableServerFunction(
  'ecommerce.checkout',
  Schema.toStandardSchemaV1(Schema.Struct({ lines: Schema.Array(cartLine) })),
  { exposure: 'client', output },
)
  .pipe(withStore)
  .handler(async ({ input, context }) => {
    // Le prix payé est celui du serveur, à son heure : une promotion finie
    // côté serveur ne s'applique plus, quoi qu'affiche la vitrine.
    const now = Date.now();
    const promotion = weeklyPromotion(now);
    return ecommerceCodecs.order.encode(
      await context.repository.checkout(input.lines, (product) =>
        promotedPrice(product, promotion, now),
      ),
    );
  })
  .exposeErrors(storeErrors);

export const resetStore = portableServerFunction(
  'ecommerce.reset',
  Schema.toStandardSchemaV1(Schema.Struct({ token: Schema.String })),
  { exposure: 'client', output },
)
  .pipe(withStore)
  .handler(async ({ input, context }) => {
    requireAdmin(input.token);
    return ecommerceCodecs.store.encode(await context.repository.reset());
  })
  .exposeErrors(adminErrors);
