// @vitest-environment jsdom
import {
  craftComputed,
  craftException,
  craftExceptionHandler,
  craftMethod,
  craftRoute,
  craftRoutes,
  craftService,
  mutation,
  provideCraftRouter,
  provideCraftRouterTrace,
  query,
  state,
  type CraftCompiledRoute,
  CraftRouter,
} from '@craft-ts/core';
import { ɵinjectCraftRouterRuntime } from '@craft-ts/core/internal';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadCraftComponent } from './bridge';
import { craftComponent } from './component';
import { CraftRouterOutlet } from './craft-router-outlet';
import { runInCraftContext } from './host-runtime';
import { button, div, main, p } from './hyperscript';
import { renderCraftComponent } from './testing';

declare module '@craft-ts/core' {
  interface CraftRouterRoutesRegistry {
    NavigateWhenRuntime: readonly (
      | { path: 'nw/cart' }
      | { path: 'nw/pay' }
      | { path: 'nw/thanks/:orderId' }
      | { path: 'nw/other' }
      | { path: 'nw/notes/new' }
      | { path: 'nw/notes/:noteId' }
      | { path: 'nw/order/:orderId' }
      | { path: 'nw/product/:productId' }
      | { path: 'nw/area/one' }
      | { path: 'nw/area/two' }
      | { path: 'nw/ping' }
      | { path: 'nw/pong' }
    )[];
  }
}

/** What the server answers, once the test lets it. */
let answer: (orderId: string) => void = () => undefined;

const { Checkout, provideCheckout } = craftService(
  { name: 'Checkout', providedIn: 'toProvide' },
  function* () {
    const pay = yield* mutation('pay', {
      method: (amount: number) => amount,
      loader: async () => ({
        orderId: await new Promise<string>((resolve) => (answer = resolve)),
      }),
    });
    yield* craftComputed('paidOrderId', function* () {
      return (yield* pay.value())?.orderId;
    });
  },
);

/** Outlives the pages: what was paid stays paid. */
const { Order } = craftService(
  { name: 'Order', providedIn: 'global' },
  function* () {
    yield* state('paid', undefined as string | undefined, function* ({ set }) {
      yield* craftMethod('markPaid', (orderId: string | undefined) =>
        set(orderId),
      );
    });
    yield* state('isClosed', false, function* ({ set }) {
      yield* craftMethod('close', (closed: boolean) => set(closed));
    });
  },
);

const page = (name: string) => craftComponent(name, () => main(name));
const Pay = craftComponent('NwPay', () =>
  main([
    'NwPay',
    button({ class: 'pay', click: () => Checkout.pay.mutate(10) }, 'Payer'),
    button({ class: 'mark', click: () => Order.paid.markPaid('o1') }, 'Payé'),
    button(
      { class: 'unmark', click: () => Order.paid.markPaid(undefined) },
      'Impayé',
    ),
    button({ class: 'close', click: () => Order.isClosed.close(true) }, 'X'),
    button(
      {
        class: 'both',
        *click() {
          yield* Order.isClosed.close(true);
          yield* Order.paid.markPaid('o1');
        },
      },
      'Deux',
    ),
  ]),
);

const thanksOnce = function* () {
  const orderId = yield* Order.paid();
  return orderId
    ? ({ to: 'nw/thanks/:orderId', params: { orderId } } as const)
    : undefined;
};
const others = [
  craftRoute('nw/cart', { ...loadCraftComponent(async () => page('NwCart')) }),
  craftRoute('nw/thanks/:orderId', {
    ...loadCraftComponent(async () => page('NwThanks')),
  }),
  craftRoute('nw/other', {
    ...loadCraftComponent(async () => page('NwOther')),
  }),
] as const;

const destroys: Array<() => void> = [];
const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
/** The reactions the router trace shows, with the address each one leads to. */
let traced: string[] = [];

async function open(routes: readonly CraftCompiledRoute[], url: string) {
  window.history.replaceState(null, '', url);
  const view = await renderCraftComponent(CraftRouterOutlet as never, {
    providers: [
      provideCraftRouter(routes),
      provideCraftRouterTrace((context, next) => {
        if (context.stage === 'navigateWhen') {
          traced.push(`${context.reaction} → ${context.url}`);
        }
        return next();
      }),
    ] as never,
  });
  destroys.push(() => view.destroy());
  const router = runInCraftContext(
    view.injector,
    () => ɵinjectCraftRouterRuntime()!,
  );
  return {
    router,
    text: () => view.element.textContent,
    click: (selector: string) =>
      view.element.querySelector<HTMLElement>(selector)!.click(),
  };
}
const path = () => window.location.pathname;
/** Long enough for a navigation that must not happen. */
const quiet = () => new Promise((resolve) => setTimeout(resolve, 30));

/** The page of `nw/pay` with these reactions, reached from the cart. */
async function openPay(routes: readonly CraftCompiledRoute[], shown = 'NwPay') {
  const view = await open(routes, '/nw/cart');
  await expect.poll(view.text).toContain('NwCart');
  await view.router.navigateByUrl('/nw/pay');
  await expect.poll(view.text).toContain(shown);
  return view;
}

afterEach(() => {
  destroys.splice(0).forEach((destroy) => destroy());
  traced = [];
  errors.mockClear();
});

const payOnce = () =>
  craftRoutes('nwPay', [
    craftRoute('nw/pay', {
      ...loadCraftComponent(async () => Pay),
      navigateWhen: { orderPaid: thanksOnce },
    }),
    ...others,
  ]).nwPayRoutes.toRoutes();

describe('navigateWhen', () => {
  it('leaves the page once a mutation has succeeded, without a word in the page', async () => {
    const { nwMutationRoutes } = craftRoutes('nwMutation', [
      craftRoute('nw/pay', {
        ...loadCraftComponent(async () => Pay),
        navigateWhen: {
          orderPaid: function* () {
            const orderId = yield* Checkout.paidOrderId();
            return orderId
              ? { to: 'nw/thanks/:orderId', params: { orderId } }
              : undefined;
          },
        },
      }).withProviders(() => [provideCheckout()]),
      ...others,
    ]);
    const view = await openPay(nwMutationRoutes.toRoutes());
    view.click('.pay');
    await quiet();
    expect(path()).toBe('/nw/pay');
    answer('o7');
    await expect.poll(path).toBe('/nw/thanks/o7');
    await expect.poll(view.text).toContain('NwThanks');
    expect(traced).toEqual(['orderPaid → /nw/thanks/o7']);
  });

  it('skips a reaction whose name is there without a reaction', async () => {
    const promo: { promoOver?: typeof thanksOnce } = { promoOver: undefined };
    const { nwOptionalRoutes } = craftRoutes('nwOptional', [
      craftRoute('nw/pay', {
        ...loadCraftComponent(async () => Pay),
        navigateWhen: { ...promo, orderPaid: thanksOnce },
      }),
      ...others,
    ]);
    const view = await openPay(nwOptionalRoutes.toRoutes());
    view.click('.mark');
    await expect.poll(path).toBe('/nw/thanks/o1');
    expect(traced).toEqual(['orderPaid → /nw/thanks/o1']);
    expect(errors).not.toHaveBeenCalled();
  });

  it('reads a settled value: nothing before the first call, then waits for it', async () => {
    const { nwSettledRoutes } = craftRoutes('nwSettled', [
      craftRoute('nw/pay', {
        ...loadCraftComponent(async () => Pay),
        navigateWhen: {
          orderPaid: function* () {
            const { orderId } = yield* Checkout.pay.settledValue();
            return { to: 'nw/thanks/:orderId', params: { orderId } };
          },
        },
      }).withProviders(() => [provideCheckout()]),
      ...others,
    ]);
    const view = await openPay(nwSettledRoutes.toRoutes());
    view.click('.pay');
    await quiet();
    expect(path()).toBe('/nw/pay');
    answer('o8');
    await expect.poll(path).toBe('/nw/thanks/o8');
    expect(errors).not.toHaveBeenCalled();
  });

  it('replaces the page left, so that Back does not lead to it', async () => {
    const view = await openPay(payOnce());
    const length = window.history.length;
    view.click('.mark');
    await expect.poll(view.text).toContain('NwThanks');
    expect(window.history.length).toBe(length);
    window.history.back();
    await expect.poll(view.text).toContain('NwCart');
  });

  it('keeps the page left when the reaction asks for it, and Back stays there', async () => {
    const { nwPushRoutes } = craftRoutes('nwPush', [
      craftRoute('nw/pay', {
        ...loadCraftComponent(async () => Pay),
        navigateWhen: {
          orderPaid: function* () {
            const orderId = yield* Order.paid();
            return orderId
              ? {
                  to: 'nw/thanks/:orderId',
                  params: { orderId },
                  replaceUrl: false,
                }
              : undefined;
          },
        },
      }),
      ...others,
    ]);
    const view = await openPay(nwPushRoutes.toRoutes());
    view.click('.mark');
    await expect.poll(view.text).toContain('NwThanks');
    window.history.back();
    await expect.poll(view.text).toContain('NwPay');
    await quiet();
    // Still paid: that was already so on arrival.
    expect(path()).toBe('/nw/pay');
    // Nothing, then something again: a new reason.
    view.click('.unmark');
    await quiet();
    view.click('.mark');
    await expect.poll(path).toBe('/nw/thanks/o1');
  });

  /** A page whose status is asked for on arrival, and the answer to give it. */
  const openStatus = async (read: 'settled' | 'value') => {
    let load: (paid: boolean) => void = () => undefined;
    const { Status, provideStatus } = craftService(
      { name: 'Status', providedIn: 'toProvide' },
      function* () {
        const status = yield* query('status', {
          params: () => true,
          loader: async () => ({
            paid: await new Promise<boolean>((resolve) => (load = resolve)),
          }),
        });
        yield* craftComputed('paidSoFar', function* () {
          return (yield* status.value())?.paid;
        });
      },
    );
    const routes = craftRoutes('nwQuery', [
      craftRoute('nw/pay', {
        ...loadCraftComponent(async () => Pay),
        navigateWhen: {
          alreadyPaid: function* () {
            const paid =
              read === 'settled'
                ? (yield* Status.status.settledValue()).paid
                : yield* Status.paidSoFar();
            return paid ? { to: 'nw/other' } : undefined;
          },
        },
      }).withProviders(() => [provideStatus()]),
      ...others,
    ]);
    await openPay(routes.nwQueryRoutes.toRoutes());
    await quiet();
    load(true);
    await quiet();
  };

  it('does not react to what a query finds already true on arrival', async () => {
    await openStatus('settled');
    expect(path()).toBe('/nw/pay');
  });

  it('takes the missing value() of a loading query for nothing: settledValue() is for that', async () => {
    await openStatus('value');
    expect(path()).toBe('/nw/other');
  });

  it('starts afresh when the same page shows something else', async () => {
    const { nwOrderRoutes } = craftRoutes('nwOrder', [
      craftRoute('nw/order/:orderId', {
        ...loadCraftComponent(async () => Pay),
        navigateWhen: {
          paid: function* () {
            return (yield* Order.paid()) === path().split('/').at(-1)
              ? { to: 'nw/other' }
              : undefined;
          },
        },
      }),
      ...others,
    ]);
    const view = await open(nwOrderRoutes.toRoutes(), '/nw/order/o9');
    await expect.poll(view.text).toContain('NwPay');
    view.click('.mark');
    await quiet();
    // The order shown was not the paid one; the paid one is shown now.
    await view.router.navigateByUrl('/nw/order/o1');
    await quiet();
    expect(path()).toBe('/nw/order/o1');
  });

  describe('a call that ends after the parameters changed', () => {
    /** `p1`, with an `add` under way that the test ends when it wants. */
    const openProduct = async (read: 'settled' | 'value') => {
      let end: () => void = () => undefined;
      const { Basket, provideBasket } = craftService(
        { name: 'Basket', providedIn: 'toProvide' },
        function* () {
          const add = yield* mutation('add', {
            method: (productId: string) => productId,
            loader: async ({ params: productId }) => {
              await new Promise<void>((resolve) => (end = resolve));
              return { productId };
            },
          });
          yield* craftComputed('addedSoFar', function* () {
            return (yield* add.value())?.productId;
          });
        },
      );
      const Product = craftComponent('NwProduct', () =>
        main([
          'NwProduct',
          button(
            {
              class: 'add',
              click: () => Basket.add.mutate(path().split('/').at(-1)!),
            },
            'A',
          ),
        ]),
      );
      const { nwProductRoutes } = craftRoutes('nwProduct', [
        craftRoute('nw/product/:productId', {
          ...loadCraftComponent(async () => Product),
          navigateWhen: {
            added: function* () {
              const productId =
                read === 'settled'
                  ? (yield* Basket.add.settledValue()).productId
                  : yield* Basket.addedSoFar();
              return productId ? { to: 'nw/other' } : undefined;
            },
          },
        }).withProviders(() => [provideBasket()]),
        ...others,
      ]);
      const view = await open(nwProductRoutes.toRoutes(), '/nw/product/p1');
      await expect.poll(view.text).toContain('NwProduct');
      /** Starts an `add`, and ends it once `meanwhile` is done. */
      const add = async (meanwhile?: () => Promise<unknown>) => {
        view.click('.add');
        await quiet();
        await meanwhile?.();
        await quiet();
        end();
        await quiet();
      };
      const showP2 = () => view.router.navigateByUrl('/nw/product/p2');
      return { add, showP2 };
    };

    it('settledValue() leaves the page that made the call', async () => {
      const { add } = await openProduct('settled');
      await add();
      expect(path()).toBe('/nw/other');
    });

    it('settledValue() stays on the page shown meanwhile, also after its own call', async () => {
      const { add, showP2 } = await openProduct('settled');
      await add(showP2);
      expect(path()).toBe('/nw/product/p2');
      // The reason never returned to nothing: documented, compare identifiers.
      await add();
      expect(path()).toBe('/nw/product/p2');
    });

    // Documented in guide/routing/automatic-navigations.md, not a goal.
    it('value() takes the visitor from the page shown meanwhile', async () => {
      const { add, showP2 } = await openProduct('value');
      await add(showP2);
      expect(path()).toBe('/nw/other');
    });
  });

  it('follows an autosave that gives the draft its address', async () => {
    let saved: (noteId: string) => void = () => undefined;
    const { Draft, provideDraft } = craftService(
      { name: 'Draft', providedIn: 'toProvide' },
      function* () {
        const text = yield* state('text', '', function* ({ set }) {
          yield* craftMethod('write', (next: string) => set(next));
        });
        const save = yield* query('save', {
          params: function* () {
            return (yield* text()) || undefined;
          },
          loader: async () => ({
            noteId: await new Promise<string>((resolve) => (saved = resolve)),
          }),
        });
        yield* craftComputed('savedId', function* () {
          return (yield* save.value())?.noteId;
        });
      },
    );
    const Note = craftComponent('NwNote', () =>
      main([
        'NwNote',
        button({ class: 'type', click: () => Draft.text.write('Bon') }, 'T'),
      ]),
    );
    const { nwNoteRoutes } = craftRoutes('nwNote', [
      craftRoute('nw/notes/new', {
        ...loadCraftComponent(async () => Note),
        navigateWhen: {
          draftSaved: function* () {
            const noteId = yield* Draft.savedId();
            return noteId
              ? { to: 'nw/notes/:noteId', params: { noteId } }
              : undefined;
          },
        },
      }).withProviders(() => [provideDraft()]),
      craftRoute('nw/notes/:noteId', {
        ...loadCraftComponent(async () => page('NwSavedNote')),
      }),
    ]);
    const view = await open(nwNoteRoutes.toRoutes(), '/nw/notes/new');
    await expect.poll(view.text).toContain('NwNote');
    view.click('.type');
    await quiet();
    expect(path()).toBe('/nw/notes/new');
    saved('n4');
    await expect.poll(path).toBe('/nw/notes/n4');
  });

  it('takes the first reaction written when two are ready together', async () => {
    const { nwBothRoutes } = craftRoutes('nwBoth', [
      craftRoute('nw/pay', {
        ...loadCraftComponent(async () => Pay),
        navigateWhen: {
          orderPaid: thanksOnce,
          shopClosed: function* () {
            return (yield* Order.isClosed()) ? { to: 'nw/other' } : undefined;
          },
        },
      }),
      ...others,
    ]);
    const view = await openPay(nwBothRoutes.toRoutes());
    view.click('.both');
    await expect.poll(path).toBe('/nw/thanks/o1');
    await quiet();
    expect(traced).toEqual(['orderPaid → /nw/thanks/o1']);
  });

  it('stops with the page: what changes later moves nobody', async () => {
    const Later = craftComponent('NwLater', () =>
      main([
        'NwLater',
        button({ class: 'mark', click: () => Order.paid.markPaid('o1') }, 'P'),
      ]),
    );
    const { nwLeftRoutes } = craftRoutes('nwLeft', [
      craftRoute('nw/cart', {
        ...loadCraftComponent(async () => page('NwCart')),
      }),
      craftRoute('nw/thanks/:orderId', {
        ...loadCraftComponent(async () => page('NwThanks')),
      }),
      craftRoute('nw/other', { ...loadCraftComponent(async () => Later) }),
      craftRoute('nw/pay', {
        ...loadCraftComponent(async () => Pay),
        navigateWhen: { orderPaid: thanksOnce },
      }),
    ]);
    const view = await openPay(nwLeftRoutes.toRoutes());
    await view.router.navigateByUrl('/nw/other');
    await expect.poll(view.text).toContain('NwLater');
    view.click('.mark');
    await quiet();
    expect(path()).toBe('/nw/other');
    expect(traced).toEqual([]);
  });

  it('is followed for a parent route whichever child is shown, and goes first', async () => {
    const Area = craftComponent('NwArea', () =>
      div([
        p('NwArea'),
        button({ class: 'mark', click: () => Order.paid.markPaid('o1') }, 'P'),
        CraftRouterOutlet(),
      ]),
    );
    const { nwAreaChildRoutes } = craftRoutes('nwAreaChild', [
      craftRoute('one', {
        ...loadCraftComponent(async () => page('NwOne')),
        navigateWhen: {
          child: function* () {
            return (yield* Order.paid()) ? { to: 'nw/other' } : undefined;
          },
        },
      }),
      craftRoute('two', { ...loadCraftComponent(async () => page('NwTwo')) }),
    ]);
    const { nwAreaRoutes } = craftRoutes('nwArea', [
      craftRoute('nw/area', {
        ...loadCraftComponent(async () => Area),
        children: nwAreaChildRoutes.toRoutes(),
        navigateWhen: { parent: thanksOnce },
      }),
      ...others,
    ]);
    const first = await open(nwAreaRoutes.toRoutes(), '/nw/area/one');
    await expect.poll(first.text).toContain('NwOne');
    first.click('.mark');
    await expect.poll(path).toBe('/nw/thanks/o1');
    await quiet();
    expect(traced).toEqual(['parent → /nw/thanks/o1']);
    destroys.splice(0).forEach((destroy) => destroy());
    traced = [];

    const second = await open(nwAreaRoutes.toRoutes(), '/nw/area/one');
    await expect.poll(second.text).toContain('NwOne');
    await second.router.navigateByUrl('/nw/area/two');
    await expect.poll(second.text).toContain('NwTwo');
    second.click('.mark');
    await expect.poll(path).toBe('/nw/thanks/o1');
  });

  describe('one change, one departure', () => {
    const Area = craftComponent('NwOneArea', () =>
      div([
        p('NwOneArea'),
        button({ class: 'mark', click: () => Order.paid.markPaid('o1') }, 'P'),
        button(
          { class: 'unmark', click: () => Order.paid.markPaid(undefined) },
          'I',
        ),
        CraftRouterOutlet(),
      ]),
    );
    // The page around stays on screen: its other reactions could go second.
    const toSecondChild = function* () {
      return (yield* Order.paid())
        ? ({ to: 'nw/area/two' } as const)
        : undefined;
    };
    const toOther = function* () {
      return (yield* Order.paid()) ? ({ to: 'nw/other' } as const) : undefined;
    };
    const { nwOneChildRoutes } = craftRoutes('nwOneChild', [
      craftRoute('one', {
        ...loadCraftComponent(async () => page('NwOne')),
        navigateWhen: { child: toOther },
      }),
      craftRoute('two', { ...loadCraftComponent(async () => page('NwTwo')) }),
    ]);
    const { nwQuietChildRoutes } = craftRoutes('nwQuietChild', [
      craftRoute('one', { ...loadCraftComponent(async () => page('NwOne')) }),
      craftRoute('two', { ...loadCraftComponent(async () => page('NwTwo')) }),
    ]);
    const area = { ...loadCraftComponent(async () => Area) };
    const cases = [
      {
        of: 'two reactions of the parent',
        routes: craftRoutes('nwOneTwo', [
          craftRoute('nw/area', {
            ...area,
            children: nwQuietChildRoutes.toRoutes(),
            navigateWhen: { first: toSecondChild, second: toOther },
          }),
          ...others,
        ]).nwOneTwoRoutes.toRoutes(),
      },
      {
        of: 'three reactions of the parent',
        routes: craftRoutes('nwOneThree', [
          craftRoute('nw/area', {
            ...area,
            children: nwQuietChildRoutes.toRoutes(),
            navigateWhen: {
              first: toSecondChild,
              second: toOther,
              third: thanksOnce,
            },
          }),
          ...others,
        ]).nwOneThreeRoutes.toRoutes(),
      },
      {
        of: 'the parent and its child',
        routes: craftRoutes('nwOneBoth', [
          craftRoute('nw/area', {
            ...area,
            children: nwOneChildRoutes.toRoutes(),
            navigateWhen: { first: toSecondChild },
          }),
          ...others,
        ]).nwOneBothRoutes.toRoutes(),
      },
    ];

    it.each(cases)('$of: the first wins', async ({ routes }) => {
      const view = await open(routes, '/nw/area/one');
      await expect.poll(view.text).toContain('NwOne');
      const starts: string[] = [];
      view.router.events?.subscribe((event) => {
        if (event.type === 'NavigationStart') starts.push(event.url);
      });
      view.click('.mark');
      await expect.poll(view.text).toContain('NwTwo');
      await quiet();
      expect(path()).toBe('/nw/area/two');
      expect(starts).toEqual(['/nw/area/two']);
      expect(traced).toEqual(['first → /nw/area/two']);
    });

    it('a reaction that lost goes on the next change', async () => {
      const { nwOneNextRoutes } = craftRoutes('nwOneNext', [
        craftRoute('nw/area', {
          ...area,
          children: nwQuietChildRoutes.toRoutes(),
          navigateWhen: {
            first: function* () {
              return (yield* Order.paid()) && path() === '/nw/area/one'
                ? { to: 'nw/area/two' }
                : undefined;
            },
            second: toOther,
          },
        }),
        ...others,
      ]);
      const view = await open(nwOneNextRoutes.toRoutes(), '/nw/area/one');
      await expect.poll(view.text).toContain('NwOne');
      view.click('.mark');
      await expect.poll(view.text).toContain('NwTwo');
      await quiet();
      view.click('.unmark');
      await quiet();
      expect(path()).toBe('/nw/area/two');
      view.click('.mark');
      await expect.poll(path).toBe('/nw/other');
      expect(traced).toEqual(['first → /nw/area/two', 'second → /nw/other']);
    });
  });

  it('stops two pages that send to each other, and says which', async () => {
    const { Beat, provideBeat } = craftService(
      { name: 'Beat', providedIn: 'toProvide' },
      function* () {
        yield* state('ready', false, function* ({ set }) {
          yield* craftMethod('beat', () => set(true));
        });
      },
    );
    // Each page has a reason to leave just after it is shown.
    const beating = (name: string) =>
      craftComponent(name, function* () {
        const { ready } = yield* Beat();
        setTimeout(() => ready.beat());
        return main(name);
      });
    const { nwLoopRoutes } = craftRoutes('nwLoop', [
      craftRoute('nw/ping', {
        ...loadCraftComponent(async () => beating('NwPing')),
        navigateWhen: {
          toPong: function* () {
            return (yield* Beat.ready()) ? { to: 'nw/pong' } : undefined;
          },
        },
      }).withProviders(() => [provideBeat()]),
      craftRoute('nw/pong', {
        ...loadCraftComponent(async () => beating('NwPong')),
        navigateWhen: {
          toPing: function* () {
            return (yield* Beat.ready()) ? { to: 'nw/ping' } : undefined;
          },
        },
      }).withProviders(() => [provideBeat()]),
    ]);
    await open(nwLoopRoutes.toRoutes(), '/nw/ping');
    await expect.poll(() => errors.mock.calls.length).toBe(1);
    expect(String(errors.mock.calls[0]![0])).toContain(
      'Stopped after 20 automatic navigations in a row',
    );
    await quiet();
    expect(traced).toHaveLength(20);
  });

  it('waits behind a navigation blocker, and the user decides', async () => {
    const Unsaved = craftComponent('NwUnsaved', function* () {
      const router = yield* CraftRouter();
      const leaving = router.block({ when: () => true });
      return main([
        'NwUnsaved',
        button(
          {
            class: 'both',
            *click() {
              yield* Order.paid.markPaid('o1');
              yield* Order.isClosed.close(true);
            },
          },
          'Deux',
        ),
        button({ class: 'stay', click: () => leaving.reset() }, 'Rester'),
        button(
          { class: 'leave', click: () => void leaving.proceed() },
          'Partir',
        ),
      ]);
    });
    const open = () =>
      openPay(
        craftRoutes('nwHeld', [
          craftRoute('nw/pay', {
            ...loadCraftComponent(async () => Unsaved),
            navigateWhen: {
              orderPaid: thanksOnce,
              shopClosed: function* () {
                return (yield* Order.isClosed())
                  ? { to: 'nw/other' }
                  : undefined;
              },
            },
          }),
          ...others,
        ]).nwHeldRoutes.toRoutes(),
        'NwUnsaved',
      );
    const stays = await open();
    stays.click('.both');
    await quiet();
    stays.click('.stay');
    await quiet();
    // Nothing takes the place of what the user refused.
    expect(path()).toBe('/nw/pay');
    destroys.splice(0).forEach((destroy) => destroy());

    const leaves = await open();
    leaves.click('.both');
    await quiet();
    expect(path()).toBe('/nw/pay');
    leaves.click('.leave');
    await expect.poll(path).toBe('/nw/thanks/o1');
  });

  it('adds nothing to a navigation that already goes to the same place', async () => {
    // A replayed session drives the navigations it recorded.
    const view = await openPay(payOnce());
    const starts: string[] = [];
    view.router.events?.subscribe((event) => {
      if (event.type === 'NavigationStart') starts.push(event.url);
    });
    view.click('.mark');
    void view.router.navigateByUrl('/nw/thanks/o1');
    await expect.poll(view.text).toContain('NwThanks');
    await quiet();
    expect(starts).toEqual(['/nw/thanks/o1']);
  });

  it('is not asked of a page its guard refuses', async () => {
    const { nwGuardRoutes } = craftRoutes('nwGuard', [
      craftRoute(
        'nw/pay',
        {
          ...loadCraftComponent(async () => Pay),
          canActivate: function* () {
            return (yield* Order.isClosed())
              ? craftException({ _tag: 'NW_CLOSED' }, {})
              : (true as const);
          },
          navigateWhen: { orderPaid: thanksOnce },
        },
        {
          NW_CLOSED: craftExceptionHandler(function* ({ redirectUrl }) {
            return redirectUrl('/nw/cart');
          }),
        },
      ),
      ...others,
    ]);
    const view = await openPay(nwGuardRoutes.toRoutes());
    // The live guard refuses the page in the same change.
    view.click('.both');
    await expect.poll(path).toBe('/nw/cart');
    await quiet();
    expect(path()).toBe('/nw/cart');
    expect(traced).toEqual([]);
  });
});
