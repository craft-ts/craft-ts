import { Schema } from 'effect';
import type {
  CartLine,
  Catalog,
  CatalogPage,
  Category,
  Order,
  Product,
  ServerCart,
  StoreData,
} from './model.ts';
import type { AccountSession } from './accounts.ts';
import type { Promotion } from './promotion.ts';
import { initialStore } from './model.ts';
import { catalogPageOf } from './catalog-page.ts';

/** A bidirectional contract between a business value and the JSON text this
 * demo's HTTP routes answer. A recorded or mocked response replaces the live
 * body as that text, so mocks must use `encode`, not a raw object. */
export type JsonTextCodec<Value> = Readonly<{
  encode(value: Value): string;
  decode(transport: string): Value;
}>;

function jsonTextCodec<Value>(
  schema: Schema.Schema<Value>,
): JsonTextCodec<Value> {
  const encode = Schema.encodeSync(schema as never) as unknown as (
    value: Value,
  ) => unknown;
  const decode = Schema.decodeUnknownSync(schema as never) as unknown as (
    value: unknown,
  ) => Value;
  return {
    encode: (value) => JSON.stringify(encode(value)),
    decode: (value) => decode(JSON.parse(value) as unknown),
  };
}

const category = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  description: Schema.String,
}) satisfies Schema.Schema<Category>;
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
}) satisfies Schema.Schema<Extract<Product, { kind: 'simple' }>>;
const formulaProduct = Schema.Struct({
  kind: Schema.Literal('formule'),
  id: Schema.String,
  name: Schema.String,
  description: Schema.String,
  categoryId: Schema.String,
  price: Schema.Number,
  groups: Schema.Array(choiceGroup),
  emoji: Schema.optional(Schema.String),
}) satisfies Schema.Schema<Extract<Product, { kind: 'formule' }>>;
const product = Schema.Union([simpleProduct, formulaProduct]);
const selection = Schema.Struct({
  groupId: Schema.String,
  productIds: Schema.Array(Schema.String),
});
const cartLine = Schema.Struct({
  productId: Schema.String,
  quantity: Schema.Number,
  selections: Schema.optional(Schema.Array(selection)),
}) satisfies Schema.Schema<CartLine>;
const order = Schema.Struct({
  id: Schema.String,
  createdAt: Schema.String,
  lines: Schema.Array(cartLine),
  total: Schema.Number,
}) satisfies Schema.Schema<Order>;
const serverCart = Schema.Struct({
  id: Schema.String,
  lines: Schema.Array(cartLine),
}) satisfies Schema.Schema<ServerCart>;
const storeData = Schema.Struct({
  categories: Schema.Array(category),
  products: Schema.Array(product),
  orders: Schema.Array(order),
  carts: Schema.optional(Schema.Array(serverCart)),
}) satisfies Schema.Schema<StoreData>;
const promotion = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  categoryId: Schema.String,
  percentOff: Schema.Number,
  endsAt: Schema.String,
}) satisfies Schema.Schema<Promotion>;
const catalog = Schema.Struct({
  categories: Schema.Array(category),
  products: Schema.Array(product),
  promotion: Schema.optional(promotion),
}) satisfies Schema.Schema<Catalog>;
const catalogPage = Schema.Struct({
  items: Schema.Array(product),
  page: Schema.Number,
  pageCount: Schema.Number,
  total: Schema.Number,
}) satisfies Schema.Schema<CatalogPage>;
const accountSession = Schema.Struct({
  token: Schema.String,
  user: Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    email: Schema.String,
    role: Schema.Literals(['admin', 'product-manager', 'client']),
  }),
}) satisfies Schema.Schema<AccountSession>;
const okResult = Schema.Struct({ ok: Schema.Boolean });

/** What the HTTP routes accept in a request body, validated at the boundary. */
export const ecommerceInputSchemas = { category, product, cartLine } as const;

export const ecommerceCodecs = {
  catalog: jsonTextCodec(catalog),
  catalogPage: jsonTextCodec(catalogPage),
  cart: jsonTextCodec(serverCart),
  accountSession: jsonTextCodec(accountSession),
  okResult: jsonTextCodec(okResult),
  order: jsonTextCodec(order),
  store: jsonTextCodec(storeData),
} as const;

/** Routes of `client/app.routes.ts`, as the browser shows them. A route with a
 * parameter keeps its pattern (`/produit/:productId`); the search matches any
 * concrete path such as `/produit/croissant`. */
const shopRoutes = [
  '/',
  '/catalogue',
  '/produit/:productId',
  '/formule/:productId',
  '/panier',
  '/paiement',
] as const;
const allRoutes = [
  ...shopRoutes,
  '/merci/:orderId',
  '/panier-logs',
  '/connexion',
  '/admin',
] as const;
const accountRoutes = ['/connexion', '/admin'] as const;

type EcommerceOperation = Readonly<{
  operationId: string;
  /** The HTTP route that serves the operation: `METHOD /path`, as declared in
   * `server/routes.ts` (`:name` marks a path parameter). */
  endpoint: string;
  title: string;
  route: string;
  routes: readonly string[];
  codec: keyof typeof ecommerceCodecs;
  mutates: boolean;
  exposedErrors: readonly string[];
}>;

/** Complete boundary inventory for the e-commerce pilot: one entry per HTTP
 * route of `server/routes.ts`, whose `endpoint` is the call recipes match.
 * `route` is the page that owns the operation; `routes` lists every page that
 * may call it (the primary route included), so a page-scoped mock profile
 * knows every call it must answer. */
export const ecommerceOperations = [
  {
    operationId: 'ecommerce.catalog',
    endpoint: 'GET /api/catalog',
    title: 'Lire le catalogue public',
    route: '/',
    routes: shopRoutes,
    codec: 'catalog',
    mutates: false,
    exposedErrors: ['StoreError'],
  },
  {
    operationId: 'ecommerce.catalog.search',
    endpoint: 'GET /api/catalog/search',
    title: 'Parcourir le catalogue page par page',
    route: '/catalogue',
    routes: ['/catalogue'],
    codec: 'catalogPage',
    mutates: false,
    exposedErrors: ['StoreError'],
  },
  {
    operationId: 'ecommerce.cart.create',
    endpoint: 'POST /api/carts',
    title: 'Créer un panier serveur',
    route: '/panier',
    routes: shopRoutes,
    codec: 'cart',
    mutates: true,
    exposedErrors: [],
  },
  {
    operationId: 'ecommerce.cart.addLine',
    endpoint: 'POST /api/carts/:id/lines',
    title: 'Modifier une ligne du panier',
    route: '/panier',
    routes: shopRoutes,
    codec: 'cart',
    mutates: true,
    exposedErrors: ['StoreError'],
  },
  {
    operationId: 'ecommerce.cart.get',
    endpoint: 'GET /api/carts/:id',
    title: 'Lire un panier serveur',
    route: '/panier',
    routes: shopRoutes,
    codec: 'cart',
    mutates: false,
    exposedErrors: ['StoreError'],
  },
  {
    operationId: 'ecommerce.auth.login',
    endpoint: 'POST /api/auth/login',
    title: 'Ouvrir une session',
    route: '/connexion',
    routes: accountRoutes,
    codec: 'accountSession',
    mutates: true,
    exposedErrors: ['AuthError'],
  },
  // The app shell reads the current session on every page.
  {
    operationId: 'ecommerce.auth.me',
    endpoint: 'GET /api/auth/me',
    title: 'Lire la session courante',
    route: '/connexion',
    routes: allRoutes,
    codec: 'accountSession',
    mutates: false,
    exposedErrors: ['AuthError'],
  },
  {
    operationId: 'ecommerce.auth.logout',
    endpoint: 'POST /api/auth/logout',
    title: 'Fermer une session',
    route: '/connexion',
    routes: accountRoutes,
    codec: 'okResult',
    mutates: true,
    exposedErrors: [],
  },
  {
    operationId: 'ecommerce.admin.overview',
    endpoint: 'GET /api/admin/overview',
    title: 'Lire l’administration',
    route: '/admin',
    routes: ['/admin'],
    codec: 'store',
    mutates: false,
    exposedErrors: ['AuthError', 'StoreError'],
  },
  {
    operationId: 'ecommerce.product.save',
    endpoint: 'PUT /api/products/:id',
    title: 'Enregistrer un produit',
    route: '/admin',
    routes: ['/admin'],
    codec: 'store',
    mutates: true,
    exposedErrors: ['AuthError', 'StoreError'],
  },
  {
    operationId: 'ecommerce.product.delete',
    endpoint: 'DELETE /api/products/:id',
    title: 'Supprimer un produit',
    route: '/admin',
    routes: ['/admin'],
    codec: 'store',
    mutates: true,
    exposedErrors: ['AuthError', 'StoreError'],
  },
  {
    operationId: 'ecommerce.category.save',
    endpoint: 'PUT /api/categories/:id',
    title: 'Enregistrer une catégorie',
    route: '/admin',
    routes: ['/admin'],
    codec: 'store',
    mutates: true,
    exposedErrors: ['AuthError', 'StoreError'],
  },
  {
    operationId: 'ecommerce.category.delete',
    endpoint: 'DELETE /api/categories/:id',
    title: 'Supprimer une catégorie',
    route: '/admin',
    routes: ['/admin'],
    codec: 'store',
    mutates: true,
    exposedErrors: ['AuthError', 'StoreError'],
  },
  {
    operationId: 'ecommerce.checkout',
    endpoint: 'POST /api/orders',
    title: 'Valider une commande fictive',
    route: '/paiement',
    routes: ['/paiement'],
    codec: 'order',
    mutates: true,
    exposedErrors: ['StoreError'],
  },
  {
    operationId: 'ecommerce.reset',
    endpoint: 'POST /api/admin/reset',
    title: 'Réinitialiser le magasin de démo',
    route: '/admin',
    routes: ['/admin'],
    codec: 'store',
    mutates: true,
    exposedErrors: ['AuthError', 'StoreError'],
  },
] as const satisfies readonly EcommerceOperation[];

export type ScenarioCategory =
  | 'success'
  | 'business-error'
  | 'craft-exception'
  | 'transport-failure';

export type EcommerceScenario<Value = unknown> = Readonly<{
  operationId: string;
  scenarioId: string;
  title: string;
  intent: string;
  category: ScenarioCategory;
  codec: keyof typeof ecommerceCodecs;
  build: () => Value;
  failure?: Readonly<{ tag?: string; code?: string; message: string }>;
}>;

const catalogData: Catalog = {
  categories: initialStore.categories,
  products: initialStore.products,
};
const staffOverview: StoreData = structuredClone(initialStore);
const cart: ServerCart = {
  id: 'recipe-cart-atelier',
  lines: [{ productId: 'croissant', quantity: 2 }],
};
/** The checkout story: two croissants and a coffee break composed of a cookie,
 * a chocolatine and an iced tea, as a customer builds it in the live app. */
const coffeeBreakCart: ServerCart = {
  id: 'recipe-cart-pause-cafe',
  lines: [
    { productId: 'croissant', quantity: 2 },
    {
      productId: 'pause-cafe',
      quantity: 1,
      selections: [
        { groupId: 'pause-pastry', productIds: ['cookie', 'chocolatine'] },
        { groupId: 'pause-drink', productIds: ['iced-tea'] },
      ],
    },
  ],
};
/** The live catalogue during the pastries week: the demo products plus the
 * chocolatine of the live store, and a promotion that stays active until
 * 2099. A fixed end keeps every build identical, hence a stable
 * `catalogVersion`; the client still applies the discount through its own
 * clock (`promoNow`), so the price is 2,40 € for any date before that end. */
const pastriesWeekCatalog: Catalog = {
  categories: initialStore.categories,
  products: [
    ...initialStore.products,
    {
      kind: 'simple',
      id: 'chocolatine',
      name: 'Chocolatine',
      description: 'Feuilletage pur beurre, deux barres de chocolat.',
      categoryId: 'pastries',
      price: 2,
      stock: 11,
      emoji: '🍫',
    },
  ],
  promotion: {
    id: 'semaine-patisseries-recette',
    title: 'La semaine des pâtisseries',
    categoryId: 'pastries',
    percentOff: 20,
    endsAt: '2099-12-31T22:59:59.000Z',
  },
};
const staffSession: AccountSession = {
  token: 'synthetic-recipe-token-staff',
  user: {
    id: 'recipe-staff',
    name: 'Mina Démo',
    email: 'staff@example.test',
    role: 'product-manager',
  },
};

/** Application-owned scenario catalogue. Builders return business values;
 * the codec selected by each entry produces the exact transport response. */
export const ecommerceScenarios = [
  {
    operationId: 'ecommerce.catalog',
    scenarioId: 'catalog-with-seasonal-products',
    title: 'Vitrine avec son catalogue de démonstration',
    intent: 'Le visiteur voit les catégories et les six produits synthétiques.',
    category: 'success',
    codec: 'catalog',
    build: () => structuredClone(catalogData),
  },
  {
    operationId: 'ecommerce.catalog',
    scenarioId: 'catalog-with-pastries-promotion',
    title: 'Vitrine pendant la semaine des pâtisseries',
    intent:
      'La remise de 20 % sur les pâtisseries est active : le croissant coûte 2,40 € au lieu de 3,00 €, comme dans l’application réelle.',
    category: 'success',
    codec: 'catalog',
    build: () => structuredClone(pastriesWeekCatalog),
  },
  {
    operationId: 'ecommerce.catalog.search',
    scenarioId: 'search-espresso',
    title: 'Recherche espresso',
    intent: 'La recherche « espresso » retourne le double espresso du jour.',
    category: 'success',
    codec: 'catalogPage',
    build: () =>
      catalogPageOf(catalogData, {
        query: 'espresso',
        category: 'all',
        page: 1,
      }),
  },
  {
    operationId: 'ecommerce.catalog.search',
    scenarioId: 'search-no-result',
    title: 'Recherche sans résultat',
    intent: 'Une recherche sans correspondance affiche un état vide.',
    category: 'success',
    codec: 'catalogPage',
    build: () => ({ items: [], page: 1, pageCount: 1, total: 0 }),
  },
  {
    operationId: 'ecommerce.cart.get',
    scenarioId: 'cart-with-croissants',
    title: 'Panier avec deux croissants',
    intent:
      'Le panier serveur contient deux croissants liés au même identifiant.',
    category: 'success',
    codec: 'cart',
    build: () => structuredClone(cart),
  },
  {
    operationId: 'ecommerce.cart.get',
    scenarioId: 'cart-with-croissants-and-coffee-break',
    title: 'Panier avec deux croissants et une pause café',
    intent:
      'Le panier serveur contient deux croissants et « La pause café » composée d’un cookie, d’une chocolatine et d’un thé glacé.',
    category: 'success',
    codec: 'cart',
    build: () => structuredClone(coffeeBreakCart),
  },
  {
    operationId: 'ecommerce.cart.create',
    scenarioId: 'new-empty-cart',
    title: 'Nouveau panier vide',
    intent: 'La vitrine reçoit un panier serveur synthétique sans ligne.',
    category: 'success',
    codec: 'cart',
    build: () => ({ id: 'recipe-cart-empty', lines: [] }),
  },
  {
    operationId: 'ecommerce.cart.addLine',
    scenarioId: 'cart-line-added',
    title: 'Croissants ajoutés au panier',
    intent: 'La ligne serveur est mise à jour avec deux croissants.',
    category: 'success',
    codec: 'cart',
    build: () => structuredClone(cart),
  },
  {
    operationId: 'ecommerce.cart.addLine',
    scenarioId: 'cart-with-croissants-and-coffee-break',
    title: 'Pause café ajoutée aux croissants',
    intent:
      'Après l’ajout, le panier serveur contient deux croissants et « La pause café » (cookie, chocolatine, thé glacé).',
    category: 'success',
    codec: 'cart',
    build: () => structuredClone(coffeeBreakCart),
  },
  {
    operationId: 'ecommerce.auth.login',
    scenarioId: 'staff-signed-in',
    title: 'Session product manager de démonstration',
    intent:
      'Une identité synthétique peut consulter les commandes, sans pouvoir modifier le catalogue.',
    category: 'success',
    codec: 'accountSession',
    build: () => structuredClone(staffSession),
  },
  {
    operationId: 'ecommerce.auth.me',
    scenarioId: 'current-staff-session',
    title: 'Session product manager active',
    intent: 'La session synthétique reste authentifiée comme product manager.',
    category: 'success',
    codec: 'accountSession',
    build: () => structuredClone(staffSession),
  },
  {
    operationId: 'ecommerce.auth.logout',
    scenarioId: 'session-closed',
    title: 'Session fermée',
    intent:
      'La déconnexion confirme la fermeture sans exposer de donnée de compte.',
    category: 'success',
    codec: 'okResult',
    build: () => ({ ok: true }),
  },
  {
    operationId: 'ecommerce.admin.overview',
    scenarioId: 'staff-reads-store',
    title: 'Product manager consulte le magasin',
    intent: 'Le rôle product manager lit le catalogue et les commandes.',
    category: 'success',
    codec: 'store',
    build: () => structuredClone(staffOverview),
  },
  {
    operationId: 'ecommerce.product.save',
    scenarioId: 'staff-cannot-save-product',
    title: 'Modification refusée au product manager',
    intent:
      'Le product manager peut lire les produits, mais seule la gérante peut les enregistrer.',
    category: 'craft-exception',
    codec: 'store',
    build: () => structuredClone(staffOverview),
    failure: {
      tag: 'AuthError',
      code: 'FORBIDDEN',
      message: 'Modification réservée à la gérante.',
    },
  },
  {
    operationId: 'ecommerce.product.save',
    scenarioId: 'admin-saves-espresso-price',
    title: 'Gérante modifie le prix de l’espresso',
    intent:
      'Une gérante autorisée enregistre le prix de 3,75 € et reçoit le magasin actualisé.',
    category: 'success',
    codec: 'store',
    build: () => {
      const data = structuredClone(initialStore);
      return {
        ...data,
        products: data.products.map((item) =>
          item.id === 'espresso' ? { ...item, price: 3.75 } : item,
        ),
      };
    },
  },
  {
    operationId: 'ecommerce.product.delete',
    scenarioId: 'admin-deletes-croissant',
    title: 'Gérante supprime le croissant',
    intent:
      'Une gérante autorisée supprime le croissant et la vitrine reçoit le catalogue mis à jour.',
    category: 'success',
    codec: 'store',
    build: () => {
      const data = structuredClone(initialStore);
      return {
        ...data,
        products: data.products.filter((item) => item.id !== 'croissant'),
      };
    },
  },
  {
    operationId: 'ecommerce.category.save',
    scenarioId: 'admin-adds-seasonal-category',
    title: 'Gérante ajoute une catégorie saisonnière',
    intent:
      'La nouvelle catégorie vide apparaît dans le magasin retourné après enregistrement.',
    category: 'success',
    codec: 'store',
    build: () => ({
      ...structuredClone(initialStore),
      categories: [
        ...initialStore.categories,
        { id: 'seasonal', name: 'Saison', description: 'Sélection de saison' },
      ],
    }),
  },
  {
    operationId: 'ecommerce.category.delete',
    scenarioId: 'admin-removes-empty-category',
    title: 'Gérante supprime une catégorie vide',
    intent:
      'La gérante peut supprimer la catégorie saisonnière lorsqu’aucun produit ne la référence.',
    category: 'success',
    codec: 'store',
    build: () => ({
      ...structuredClone(initialStore),
      categories: [
        ...initialStore.categories,
        { id: 'seasonal', name: 'Saison', description: 'Sélection de saison' },
      ].filter((item) => item.id !== 'seasonal'),
    }),
  },
  {
    operationId: 'ecommerce.category.delete',
    scenarioId: 'category-delete-blocked-by-products',
    title: 'Suppression refusée tant que la catégorie contient des produits',
    intent:
      'La catégorie Pâtisseries ne peut pas être supprimée tant que des produits y sont rattachés.',
    category: 'business-error',
    codec: 'store',
    build: () => structuredClone(initialStore),
    failure: {
      tag: 'StoreError',
      code: 'STORE_ERROR',
      message: 'La catégorie contient encore des produits.',
    },
  },
  {
    operationId: 'ecommerce.checkout',
    scenarioId: 'croissant-order-placed',
    title: 'Commande de croissants validée',
    intent: 'La commande fictive contient deux croissants et un total de 6 €.',
    category: 'success',
    codec: 'order',
    build: () => ({
      id: 'recipe-order-1',
      createdAt: '2026-10-30T09:00:00.000Z',
      lines: [{ productId: 'croissant', quantity: 2 }],
      total: 6,
    }),
  },
  {
    operationId: 'ecommerce.reset',
    scenarioId: 'store-reset-to-demo',
    title: 'Magasin réinitialisé',
    intent: 'Le magasin revient à son catalogue synthétique initial.',
    category: 'success',
    codec: 'store',
    build: () => structuredClone(initialStore),
  },
  {
    operationId: 'ecommerce.checkout',
    scenarioId: 'checkout-business-rejection',
    title: 'Commande refusée pour une formule incomplète',
    intent:
      'Une sélection qui ne respecte pas les groupes requis est refusée par le métier.',
    category: 'business-error',
    codec: 'order',
    build: () => ({
      id: 'unused',
      createdAt: '2000-01-01T00:00:00.000Z',
      lines: [],
      total: 0,
    }),
    failure: {
      tag: 'StoreError',
      code: 'STORE_ERROR',
      message: 'La sélection de la formule ne respecte pas les groupes requis.',
    },
  },
  {
    operationId: 'ecommerce.checkout',
    scenarioId: 'checkout-out-of-stock',
    title: 'Commande refusée : rupture de stock',
    intent:
      'Le croissant n’est plus en stock au moment de payer : le métier refuse la commande et le panier reste intact.',
    category: 'business-error',
    codec: 'order',
    build: () => ({
      id: 'unused',
      createdAt: '2000-01-01T00:00:00.000Z',
      lines: [],
      total: 0,
    }),
    failure: {
      tag: 'StoreError',
      code: 'STORE_ERROR',
      message: 'Stock insuffisant : Croissant pur beurre.',
    },
  },
  {
    operationId: 'ecommerce.catalog',
    scenarioId: 'catalog-transport-unavailable',
    title: 'Catalogue indisponible',
    intent:
      'Le transport échoue et la vitrine présente son erreur de chargement.',
    category: 'transport-failure',
    codec: 'catalog',
    build: () => structuredClone(catalogData),
    failure: {
      message: 'Le service catalogue est momentanément indisponible.',
    },
  },
] as const satisfies readonly EcommerceScenario[];

export function findEcommerceScenarios(
  query: {
    route?: string;
    operationId?: string;
    text?: string;
  } = {},
) {
  const needle = query.text?.trim().toLocaleLowerCase('fr-FR');
  return ecommerceScenarios
    .filter(
      (scenario) =>
        !query.operationId || scenario.operationId === query.operationId,
    )
    .filter(
      (scenario) =>
        !needle ||
        `${scenario.title} ${scenario.intent} ${scenario.operationId}`
          .toLocaleLowerCase('fr-FR')
          .includes(needle),
    )
    .filter(
      (scenario) =>
        !query.route || operationServesRoute(scenario.operationId, query.route),
    )
    .map(({ operationId, scenarioId, title, intent, category, codec }) => ({
      operationId,
      scenarioId,
      title,
      intent,
      category,
      codec,
    }));
}

export function findEcommerceOperations(
  query: {
    route?: string;
    operationId?: string;
    text?: string;
  } = {},
) {
  const needle = query.text?.trim().toLocaleLowerCase('fr-FR');
  return ecommerceOperations
    .filter(
      (operation) =>
        !query.operationId || operation.operationId === query.operationId,
    )
    .filter(
      (operation) =>
        !query.route ||
        operationServesRoute(operation.operationId, query.route),
    )
    .filter(
      (operation) =>
        !needle ||
        `${operation.title} ${operation.operationId}`
          .toLocaleLowerCase('fr-FR')
          .includes(needle),
    );
}

export function getEcommerceScenario(operationId: string, scenarioId: string) {
  return ecommerceScenarios.find(
    (scenario) =>
      scenario.operationId === operationId &&
      scenario.scenarioId === scenarioId,
  );
}

export function encodeEcommerceScenario(
  operationId: string,
  scenarioId: string,
) {
  const scenario = getEcommerceScenario(operationId, scenarioId);
  if (!scenario)
    throw new Error(`Scénario inconnu : ${operationId}/${scenarioId}.`);
  return {
    catalogVersion: ECOMMERCE_CATALOG_VERSION,
    operationId,
    scenarioId,
    category: scenario.category,
    ...(scenario.category === 'success'
      ? {
          response: ecommerceCodecs[scenario.codec].encode(
            scenario.build() as never,
          ),
        }
      : { failure: scenario.failure }),
  };
}

const catalogFingerprintInput = JSON.stringify({
  operations: ecommerceOperations,
  scenarios: ecommerceScenarios.map((scenario) => ({
    operationId: scenario.operationId,
    scenarioId: scenario.scenarioId,
    title: scenario.title,
    intent: scenario.intent,
    category: scenario.category,
    codec: scenario.codec,
    ...(scenario.category === 'success'
      ? {
          response: ecommerceCodecs[scenario.codec].encode(
            scenario.build() as never,
          ),
        }
      : { failure: scenario.failure }),
  })),
});
export const ECOMMERCE_CATALOG_VERSION = `ecommerce-${stableFingerprint(catalogFingerprintInput)}`;

function operationServesRoute(operationId: string, route: string): boolean {
  const operation = ecommerceOperations.find(
    (item) => item.operationId === operationId,
  );
  return (
    operation?.routes.some((declared) => routeMatches(route, declared)) ?? false
  );
}

/** `/produit/croissant?x=1` matches `/produit/:productId`; query, hash and a
 * trailing slash are ignored. */
function routeMatches(requested: string, declared: string): boolean {
  const segments = (path: string) =>
    (path.split(/[?#]/)[0] ?? '').split('/').filter(Boolean);
  const actual = segments(requested);
  const pattern = segments(declared);
  return (
    actual.length === pattern.length &&
    pattern.every(
      (segment, index) => segment.startsWith(':') || segment === actual[index],
    )
  );
}

function stableFingerprint(value: string): string {
  let hash = 0xcbf29ce484222325n;
  for (let index = 0; index < value.length; index++) {
    hash ^= BigInt(value.charCodeAt(index));
    hash = (hash * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return hash.toString(16).padStart(16, '0');
}
