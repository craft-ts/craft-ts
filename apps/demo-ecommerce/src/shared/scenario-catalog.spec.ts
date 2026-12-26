import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createStoreRepository } from '../server/database';
import { createDemoRoutes } from '../server/routes';
import {
  ecommerceCodecs,
  ECOMMERCE_CATALOG_VERSION,
  ecommerceOperations,
  ecommerceScenarios,
  encodeEcommerceScenario,
  findEcommerceOperations,
  findEcommerceScenarios,
  getEcommerceScenario,
} from './scenario-catalog';
import { isPromotionActive, promotedPrice } from './promotion';
import type { Catalog, ServerCart } from './model';

/** Les chemins réellement déclarés par `app.routes.ts`, préfixés par `/`. */
function declaredAppRoutes(): string[] {
  const source = readFileSync(
    new URL('../client/app.routes.ts', import.meta.url),
    'utf8',
  );
  const union = /type EcommerceRoutePath =\s*([^;]+);/.exec(source)?.[1] ?? '';
  return [...union.matchAll(/'([^']*)'/g)].map(([, path]) => `/${path}`);
}

describe('e-commerce operation codecs and scenario catalog', () => {
  it('round-trips business data through the HTTP routes’ JSON text format', () => {
    const scenario = getEcommerceScenario(
      'ecommerce.catalog',
      'catalog-with-seasonal-products',
    );
    expect(scenario).toBeDefined();
    const businessValue = scenario!.build();
    const transport = ecommerceCodecs.catalog.encode(businessValue as never);

    expect(typeof transport).toBe('string');
    expect(transport).toContain('categories');
    expect(ecommerceCodecs.catalog.decode(transport)).toEqual(businessValue);
    expect(JSON.parse(transport)).toHaveProperty('products');
  });

  it('declares each operation once and links scenarios to known operations', () => {
    const operationIds = ecommerceOperations.map(
      ({ operationId }) => operationId,
    );
    expect(new Set(operationIds).size).toBe(operationIds.length);
    expect(operationIds).toHaveLength(15);
    expect(
      ecommerceScenarios.every((scenario) =>
        operationIds.includes(scenario.operationId as never),
      ),
    ).toBe(true);
  });

  it('keeps the inventory in sync with every HTTP route the server declares', () => {
    const declared = createDemoRoutes(createStoreRepository())
      .map(({ method, path }) => `${method} ${path}`)
      .sort();
    const inventoried = ecommerceOperations
      .map(({ endpoint }) => endpoint)
      .sort();
    expect(inventoried).toEqual(declared);
  });

  it('attaches every scenario to one operation and its codec, once, and every operation to a scenario', () => {
    const codecNames = Object.keys(ecommerceCodecs);
    const keys = ecommerceScenarios.map(
      ({ operationId, scenarioId }) => `${operationId}#${scenarioId}`,
    );
    expect(new Set(keys).size).toBe(keys.length);
    for (const operation of ecommerceOperations)
      expect(codecNames).toContain(operation.codec);
    for (const scenario of ecommerceScenarios) {
      const operation = ecommerceOperations.find(
        ({ operationId }) => operationId === scenario.operationId,
      );
      expect(operation?.codec).toBe(scenario.codec);
    }
    for (const { operationId } of ecommerceOperations)
      expect(
        ecommerceScenarios.some(
          (scenario) => scenario.operationId === operationId,
        ),
      ).toBe(true);
  });

  it('returns transport-ready payloads for success references and metadata for failures', () => {
    const success = encodeEcommerceScenario(
      'ecommerce.catalog.search',
      'search-no-result',
    );
    expect(success.catalogVersion).toBe(ECOMMERCE_CATALOG_VERSION);
    expect(success.category).toBe('success');
    expect('response' in success ? success.response : undefined).toBe(
      '{"items":[],"page":1,"pageCount":1,"total":0}',
    );

    const denied = encodeEcommerceScenario(
      'ecommerce.product.save',
      'staff-cannot-save-product',
    );
    expect(denied.category).toBe('craft-exception');
    expect('failure' in denied ? denied.failure : undefined).toMatchObject({
      code: 'FORBIDDEN',
    });
    expect(denied).not.toHaveProperty('response');
  });

  it('validates every success builder against the codec it declares', () => {
    for (const scenario of ecommerceScenarios.filter(
      (item) => item.category === 'success',
    )) {
      const businessValue = scenario.build();
      const codec = ecommerceCodecs[scenario.codec];
      const transport = codec.encode(businessValue as never);
      expect(codec.decode(transport)).toEqual(businessValue);
    }
  });

  it('declares only routes the application really serves, with the primary route among them', () => {
    const appRoutes = declaredAppRoutes();
    expect(appRoutes).toContain('/paiement');
    for (const operation of ecommerceOperations) {
      expect(operation.routes).toContain(operation.route);
      for (const route of operation.routes) expect(appRoutes).toContain(route);
    }
  });

  it('finds the operations and scenarios of a French route, path parameters included', () => {
    const ids = (route: string) =>
      findEcommerceScenarios({ route }).map(
        ({ operationId, scenarioId }) => `${operationId}/${scenarioId}`,
      );
    expect(ids('/paiement')).toEqual(
      expect.arrayContaining([
        'ecommerce.checkout/croissant-order-placed',
        'ecommerce.checkout/checkout-out-of-stock',
      ]),
    );
    expect(ids('/panier')).toEqual(
      expect.arrayContaining([
        'ecommerce.cart.get/cart-with-croissants-and-coffee-break',
      ]),
    );
    expect(ids('/connexion')).toEqual(
      expect.arrayContaining(['ecommerce.auth.login/staff-signed-in']),
    );
    expect(ids('/produit/croissant?from=home')).toEqual(
      expect.arrayContaining([
        'ecommerce.catalog/catalog-with-pastries-promotion',
        'ecommerce.cart.addLine/cart-line-added',
      ]),
    );
    expect(ids('/admin')).not.toContain(
      'ecommerce.checkout/croissant-order-placed',
    );
    expect(ids('/checkout')).toEqual([]);
    expect(
      findEcommerceOperations({ route: '/paiement' }).map(
        ({ operationId }) => operationId,
      ),
    ).toContain('ecommerce.checkout');
    expect(
      findEcommerceOperations({ route: '/catalogue/' }).map(
        ({ operationId }) => operationId,
      ),
    ).toContain('ecommerce.catalog.search');
    expect(findEcommerceOperations({ route: '/checkout' })).toEqual([]);
  });

  it('describes the out-of-stock checkout refusal exactly as the server exposes StoreError', () => {
    const refused = encodeEcommerceScenario(
      'ecommerce.checkout',
      'checkout-out-of-stock',
    );
    expect(refused.category).toBe('business-error');
    expect('failure' in refused ? refused.failure : undefined).toEqual({
      tag: 'StoreError',
      code: 'STORE_ERROR',
      message: 'Stock insuffisant : Croissant pur beurre.',
    });
    expect(refused).not.toHaveProperty('response');
  });

  it('serves the checkout story cart for both cart.get and cart.addLine', () => {
    const expectedLines = [
      { productId: 'croissant', quantity: 2 },
      {
        productId: 'pause-cafe',
        quantity: 1,
        selections: [
          { groupId: 'pause-pastry', productIds: ['cookie', 'chocolatine'] },
          { groupId: 'pause-drink', productIds: ['iced-tea'] },
        ],
      },
    ];
    for (const operationId of [
      'ecommerce.cart.get',
      'ecommerce.cart.addLine',
    ]) {
      const encoded = encodeEcommerceScenario(
        operationId,
        'cart-with-croissants-and-coffee-break',
      );
      const cart: ServerCart = ecommerceCodecs.cart.decode(
        'response' in encoded ? encoded.response : '',
      );
      expect(cart.lines).toEqual(expectedLines);
    }
  });

  it('simulates the live pastries promotion: the croissant costs 2,40 € instead of 3,00 €', () => {
    const encoded = encodeEcommerceScenario(
      'ecommerce.catalog',
      'catalog-with-pastries-promotion',
    );
    const catalog: Catalog = ecommerceCodecs.catalog.decode(
      'response' in encoded ? encoded.response : '',
    );
    const croissant = catalog.products.find((item) => item.id === 'croissant')!;
    const pause = catalog.products.find((item) => item.id === 'pause-cafe')!;
    expect(catalog.promotion).toMatchObject({
      categoryId: 'pastries',
      percentOff: 20,
    });
    for (const now of [Date.now(), Date.parse('2090-06-01T12:00:00.000Z')]) {
      expect(isPromotionActive(catalog.promotion, now)).toBe(true);
      expect(promotedPrice(croissant, catalog.promotion, now)).toBe(2.4);
      expect(promotedPrice(pause, catalog.promotion, now)).toBe(8);
    }
    // The cart story's formula picks must resolve to products of this catalogue.
    expect(catalog.products.map(({ id }) => id)).toEqual(
      expect.arrayContaining(['cookie', 'chocolatine', 'iced-tea']),
    );
  });

  it('keeps catalogVersion a deterministic content hash', () => {
    expect(ECOMMERCE_CATALOG_VERSION).toMatch(/^ecommerce-[0-9a-f]{16}$/);
    const first = encodeEcommerceScenario(
      'ecommerce.catalog',
      'catalog-with-pastries-promotion',
    );
    const second = encodeEcommerceScenario(
      'ecommerce.catalog',
      'catalog-with-pastries-promotion',
    );
    expect(second).toEqual(first);
  });
});
