import { access, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  executeGeneratorCompatibleFactoryAsync,
  isCraftException,
} from '@craft-ts/core';
import { CraftTestBed } from '@craft-ts/core/testing';
import {
  adminOverview,
  catalog,
  categoryDelete,
  categorySave,
  createCart,
  addCartLine,
  getCart,
  currentUser,
  placeOrder,
  productDelete,
  productSave,
  reset,
  searchCatalog,
  signIn,
} from '../client/api';
import { createDemoApplication } from './server';
import { initialStore } from '../shared/model';
import type { CartLine, Product } from '../shared/model';

const directories: string[] = [];
let directory: string;

beforeEach(async () => {
  CraftTestBed.resetTestingModule();
  directory = await mkdtemp(join(tmpdir(), 'craft-ecommerce-http-'));
  directories.push(directory);
  const application = createDemoApplication(join(directory, 'store.json'));
  // The client calls the routes by their relative URL: answer them in memory.
  vi.stubGlobal('fetch', (input: string, init?: RequestInit) =>
    application.handle(
      new Request(new URL(input, 'http://ecommerce.test'), init),
    ),
  );
});

afterEach(async () => {
  vi.unstubAllGlobals();
  CraftTestBed.resetTestingModule();
  await Promise.all(
    directories
      .splice(0)
      .map((item) => rm(item, { recursive: true, force: true })),
  );
});

async function invoke<Input, Output>(
  client: (input: Input) => Generator<unknown, Output, unknown>,
  input: Input,
): Promise<Output> {
  const invocation = CraftTestBed.runInCraftContext(() => client(input));
  const result = await executeGeneratorCompatibleFactoryAsync({
    factory: () => invocation,
    thisArg: undefined,
    getInjector: () => CraftTestBed.rootInjector,
    args: [],
    invalidYieldErrorMessage: 'invalid e-commerce client yield',
  });
  if (result.kind !== 'done')
    throw new Error(`e-commerce client call did not settle: ${result.kind}`);
  return result.value as Output;
}

async function adminToken(): Promise<string> {
  const session = await invoke(signIn, {
    email: 'camille@atelier.demo',
    password: 'atelier-admin',
  });
  if (isCraftException(session)) throw new Error('demo admin sign-in failed');
  return session.token;
}

describe('e-commerce authentication', () => {
  it('revalidates persisted sessions through GET /api/auth/me', async () => {
    const session = await invoke(signIn, {
      email: 'ines@atelier.demo',
      password: 'atelier-produit',
    });
    if (isCraftException(session))
      throw new Error('demo product manager sign-in failed');
    expect(await invoke(currentUser, { token: session.token })).toEqual(
      session,
    );
    expect(
      await invoke(currentUser, { token: 'expired-or-forged' }),
    ).toMatchObject({
      payload: { code: 'AUTH_REQUIRED' },
    });
  });

  it('signs in the demo accounts and rejects a wrong password', async () => {
    const admin = await invoke(signIn, {
      email: 'Camille@atelier.demo ',
      password: 'atelier-admin',
    });
    expect(admin).toMatchObject({ user: { id: 'camille', role: 'admin' } });
    expect(
      await invoke(signIn, { email: 'camille@atelier.demo', password: 'nope' }),
    ).toMatchObject({ _tag: 'AuthError', payload: { code: 'AUTH_REQUIRED' } });
    expect(
      await invoke(signIn, {
        email: 'personne@atelier.demo',
        password: 'atelier-admin',
      }),
    ).toMatchObject({ _tag: 'AuthError' });
  });

  it('refuses admin routes without an admin session, whatever the browser claims', async () => {
    const client = await invoke(signIn, {
      email: 'leo@atelier.demo',
      password: 'atelier-client',
    });
    if (isCraftException(client)) throw new Error('demo client sign-in failed');
    const product = {
      kind: 'simple',
      id: 'intrus',
      name: 'Intrus',
      description: '',
      categoryId: 'coffee',
      price: 1,
      stock: 1,
    } satisfies Product;
    expect(
      await invoke(productSave, { token: 'forged', product }),
    ).toMatchObject({ payload: { code: 'AUTH_REQUIRED' } });
    expect(
      await invoke(productSave, { token: client.token, product }),
    ).toMatchObject({ payload: { code: 'FORBIDDEN' } });
    expect(await invoke(adminOverview, { token: client.token })).toMatchObject({
      payload: { code: 'FORBIDDEN' },
    });
    expect(
      (await invoke(catalog, {})).products.some((row) => row.id === 'intrus'),
    ).toBe(false);
  });

  it('lets a product manager open the administration but not modify a product', async () => {
    const manager = await invoke(signIn, {
      email: 'ines@atelier.demo',
      password: 'atelier-produit',
    });
    if (isCraftException(manager))
      throw new Error('demo product manager sign-in failed');
    expect(manager.user.role).toBe('product-manager');
    const overview = await invoke(adminOverview, { token: manager.token });
    expect(isCraftException(overview)).toBe(false);
    const croissant = overview.products.find(
      (product) => product.id === 'croissant',
    );
    if (croissant?.kind !== 'simple') throw new Error('seed croissant missing');
    expect(
      await invoke(productSave, {
        token: manager.token,
        product: { ...croissant, price: 9 },
      }),
    ).toMatchObject({ payload: { code: 'FORBIDDEN' } });
    expect(
      await invoke(productDelete, { token: manager.token, id: 'croissant' }),
    ).toMatchObject({ payload: { code: 'FORBIDDEN' } });
    expect(
      (await invoke(catalog, {})).products.find(
        (product) => product.id === 'croissant',
      )?.price,
    ).toBe(3);
  });

  it('sends the week’s promotion with the catalogue, and charges its price at checkout', async () => {
    const { promotion } = await invoke(catalog, {});
    expect(promotion).toMatchObject({ categoryId: 'pastries', percentOff: 20 });
    // Ends on a Sunday at 23:59:59, within the coming week.
    const end = new Date(promotion!.endsAt);
    expect([
      end.getDay(),
      end.getHours(),
      end.getMinutes(),
      end.getSeconds(),
    ]).toEqual([0, 23, 59, 59]);
    expect(end.getTime() - Date.now()).toBeLessThanOrEqual(
      7 * 24 * 60 * 60 * 1000,
    );
    // A croissant (3 €) at −20 %, three times: 7.20 €, to the cent; the espresso at its price.
    const order = await invoke(placeOrder, {
      lines: [
        { productId: 'croissant', quantity: 3 },
        { productId: 'espresso', quantity: 1 },
      ],
    });
    expect(order.total).toBe(10.7);
  });

  it('keeps orders out of the public catalogue', async () => {
    await invoke(placeOrder, {
      lines: [{ productId: 'croissant', quantity: 1 }],
    });
    expect(await invoke(catalog, {})).not.toHaveProperty('orders');
    expect(
      (await invoke(adminOverview, { token: await adminToken() })).orders,
    ).toHaveLength(1);
  });
});

describe('e-commerce HTTP routes', () => {
  it('keeps catalogue reads read-only when the store file does not exist', async () => {
    await invoke(catalog, {});
    await expect(access(join(directory, 'store.json'))).rejects.toMatchObject({
      code: 'ENOENT',
    });
  });

  it('creates a server cart, adds lines, and returns it by its new reference', async () => {
    const cart = await invoke(createCart, {});
    expect(cart).toMatchObject({ id: expect.any(String), lines: [] });
    const updated = await invoke(addCartLine, {
      cartId: cart.id,
      line: { productId: 'croissant', quantity: 2 },
    });
    expect(await invoke(getCart, { cartId: cart.id })).toEqual(updated);
    expect(updated.lines).toEqual([{ productId: 'croissant', quantity: 2 }]);
    const decremented = await invoke(addCartLine, {
      cartId: cart.id,
      line: { productId: 'croissant', quantity: -1 },
    });
    expect(decremented.lines).toEqual([
      { productId: 'croissant', quantity: 1 },
    ]);
    const removed = await invoke(addCartLine, {
      cartId: cart.id,
      line: { productId: 'croissant', quantity: -1 },
    });
    expect(removed.lines).toEqual([]);
    expect(
      await invoke(addCartLine, {
        cartId: cart.id,
        line: { productId: 'croissant', quantity: -1 },
      }),
    ).toMatchObject({ _tag: 'StoreError' });
    expect(await invoke(getCart, { cartId: 'missing' })).toMatchObject({
      _tag: 'StoreError',
    });
  });

  it('searches the live catalog through the HTTP route', async () => {
    const all = { category: 'all', page: 1 };
    expect(
      await invoke(searchCatalog, { ...all, query: 'croiss' }),
    ).toMatchObject({
      items: [{ id: 'croissant', name: 'Croissant pur beurre' }],
      page: 1,
      pageCount: 1,
      total: 1,
    });
    expect(
      await invoke(searchCatalog, { ...all, query: 'not-present' }),
    ).toEqual({ items: [], page: 1, pageCount: 1, total: 0 });
  });

  it('pages the filtered catalog, clamping a page out of range', async () => {
    const ids = async (input: { category: string; page: number }) => {
      const found = await invoke(searchCatalog, { ...input, query: '' });
      if (isCraftException(found)) throw new Error(found._tag);
      return { ...found, items: found.items.map(({ id }) => id) };
    };
    const first = await ids({ category: 'all', page: 1 });
    const second = await ids({ category: 'all', page: 2 });
    expect(first).toMatchObject({ page: 1, pageCount: 2, total: 6 });
    expect(second).toMatchObject({ page: 2, pageCount: 2, total: 6 });
    expect([...first.items, ...second.items].sort()).toEqual(
      initialStore.products.map(({ id }) => id).sort(),
    );
    expect(await ids({ category: 'all', page: 99 })).toEqual(second);
    expect(await ids({ category: 'all', page: 0 })).toEqual(first);
    expect(await ids({ category: 'nowhere', page: 1 })).toEqual(first);
    expect(await ids({ category: 'pastries', page: 1 })).toMatchObject({
      items: ['croissant', 'cookie'],
      pageCount: 1,
    });
  });

  it('supports typed category and product CRUD with persistence and category protection', async () => {
    const token = await adminToken();
    await invoke(categorySave, {
      token,
      category: {
        id: 'seasonal',
        name: 'Saison',
        description: 'Édition limitée',
      },
    });
    const muffin = {
      kind: 'simple',
      id: 'muffin',
      name: 'Muffin',
      description: 'Myrtille',
      categoryId: 'seasonal',
      price: 4,
      stock: 7,
    } satisfies Product;
    await invoke(productSave, { token, product: muffin });
    const saved = await invoke(catalog, {});
    expect(
      saved.categories.some((category) => category.id === 'seasonal'),
    ).toBe(true);
    expect(saved.products.find((product) => product.id === 'muffin')).toEqual(
      muffin,
    );

    const updated = { ...muffin, name: 'Muffin maison', price: 4.5, stock: 6 };
    await invoke(productSave, { token, product: updated });
    expect(
      (await invoke(catalog, {})).products.find(
        (product) => product.id === 'muffin',
      ),
    ).toEqual(updated);
    expect(
      isCraftException(await invoke(categoryDelete, { token, id: 'seasonal' })),
    ).toBe(true);

    await invoke(productDelete, { token, id: 'muffin' });
    await invoke(categoryDelete, { token, id: 'seasonal' });
    const reloaded = await invoke(catalog, {});
    expect(
      reloaded.categories.some((category) => category.id === 'seasonal'),
    ).toBe(false);
    expect(reloaded.products.some((product) => product.id === 'muffin')).toBe(
      false,
    );
  });

  it('persists checkout, component stock changes and reset through the HTTP routes', async () => {
    const initial = await invoke(catalog, {});
    const order = await invoke(placeOrder, {
      lines: [
        {
          productId: 'pause-cafe',
          quantity: 2,
          selections: [
            { groupId: 'pause-pastry', productIds: ['croissant'] },
            { groupId: 'pause-drink', productIds: ['iced-tea'] },
          ],
        },
      ] satisfies readonly CartLine[],
    });
    expect(order.total).toBe(16);
    const token = await adminToken();
    const reloaded = await invoke(adminOverview, { token });
    expect(reloaded.orders).toHaveLength(1);
    const croissant = reloaded.products.find(
      (product) => product.id === 'croissant',
    );
    const icedTea = reloaded.products.find(
      (product) => product.id === 'iced-tea',
    );
    expect(croissant?.kind === 'simple' ? croissant.stock : undefined).toBe(10);
    expect(icedTea?.kind === 'simple' ? icedTea.stock : undefined).toBe(13);
    expect(await invoke(reset, { token })).toMatchObject({
      products: initial.products,
      orders: [],
    });
  });

  it('returns a typed failure and leaves the order list unchanged when stock is too low', async () => {
    const result = await invoke(placeOrder, {
      lines: [{ productId: 'croissant', quantity: 999 }],
    });
    expect(isCraftException(result)).toBe(true);
    expect(result).toMatchObject({ _tag: 'StoreError' });
    expect(
      (await invoke(adminOverview, { token: await adminToken() })).orders,
    ).toHaveLength(0);
  });
});
