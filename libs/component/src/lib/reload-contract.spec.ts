// @vitest-environment jsdom
import { describe, it, expect, vi, expectTypeOf } from 'vitest';
import {
  asyncProcess,
  craftComputed,
  craftMethod,
  craftService,
  insertReactOnMutation,
  insertReloadOnFocus,
  mutation,
  query,
  settled,
  state,
  type CraftSettledReloadSourcesOf,
  withProviders,
} from '@craft-ts/core';
import {
  asyncStateNode,
  button,
  craftComponent,
  div,
  ifNode,
  p,
  pendingNode,
  portalNode,
  span,
} from '../index';
import { renderCraftComponent } from './testing';
import { slotted } from './async-slot.fixture';

const { ReloadContract, provideReloadContract } = craftService(
  { name: 'reloadContract', providedIn: 'toProvide' },
  function* () {
    const save = yield* mutation('save', {
      method: (id: number) => id,
      loader: async ({ params }) => ({ id: params }),
    });
    let revision = 0;
    const users = yield* query(
      'users',
      {
        params: () => true as const,
        loader: async () => {
          await new Promise((resolve) => setTimeout(resolve, 100));
          return { label: `revision ${++revision}` };
        },
      },
      insertReactOnMutation(save, { reload: { onMutationResolved: true } }),
    );
    yield* craftComputed('label', function* () {
      return (yield* settled(users)).label;
    });
  },
);

const skeleton = () => p('loading');

const usersAnswer = { loading: skeleton, reloading: () => span('refresh') };

describe('reload obligations', () => {
  it('tracks changing parameters from reactive reads', () => {
    craftComponent('reactiveRefresh', function* () {
      const page = yield* state('page', 1);
      const result = yield* query('pageResult', {
        params: function* () {
          return yield* page();
        },
        loader: async ({ params }) => ({ page: params }),
      });
      expectTypeOf<
        CraftSettledReloadSourcesOf<typeof result.settledValue>
      >().toEqualTypeOf<'pageResult'>();
      return div([
        slotted(
          asyncStateNode(result, {
            loading: skeleton,
            reloading: () => span('refresh'),
          }),
        ),
        span(function* () {
          return (yield* settled(result)).page;
        }),
      ]);
    });
  });

  it('requires a reloading answer through a computed and service', () => {
    craftComponent(
      'missingRefresh',
      // @ts-expect-error a loading answer does not cover the users refresh
      function* () {
        const { label, save, users } = yield* ReloadContract();
        return div([
          slotted(asyncStateNode(save, { loading: () => span('saving') })),
          slotted(asyncStateNode(users, { loading: skeleton })),
          span(label),
        ]);
      },
    );
    expectTypeOf<
      CraftSettledReloadSourcesOf<typeof ReloadContract.label>
    >().toEqualTypeOf<'users'>();
  });

  it('requires a loading answer for the first read', () => {
    craftComponent(
      'missingInitial',
      // @ts-expect-error reloading does not cover the first load
      function* () {
        const { label, save, users } = yield* ReloadContract();
        return div([
          slotted(asyncStateNode(save, { loading: () => span('saving') })),
          slotted(asyncStateNode(users, { reloading: () => span('refresh') })),
          span(label),
        ]);
      },
    );
    craftComponent(
      'emptyBoundary',
      // @ts-expect-error a boundary answers nothing, so the first load is unanswered
      function* () {
        const { label, save } = yield* ReloadContract();
        return div([
          slotted(asyncStateNode(save, { loading: () => span('saving') })),
          span(label),
        ]).pipe(pendingNode());
      },
    );
  });

  it('distinguishes reloadable sources within a shared subtree', () => {
    craftComponent(
      'wrongSlot',
      // @ts-expect-error a reloading answer for orders cannot cover users
      function* () {
        const { label, save, users } = yield* ReloadContract();
        const orders = yield* query('orders', {
          params: () => true as const,
          loader: async () => ({ total: 0 }),
        });
        const total = yield* craftComputed('total', function* () {
          return (yield* settled(orders)).total;
        });
        return div([
          slotted(asyncStateNode(save, { loading: () => span('saving') })),
          slotted(asyncStateNode(users, { loading: skeleton })),
          slotted(
            asyncStateNode(orders, { loading: skeleton, reloading: skeleton }),
          ),
          span(label),
          span(total),
        ]);
      },
    );
    craftComponent(
      'focusMissingRefresh',
      // @ts-expect-error refetching on focus also requires a reloading answer
      function* () {
        const orders = yield* query(
          'orders',
          { params: () => true as const, loader: async () => ({ total: 0 }) },
          insertReloadOnFocus,
        );
        const total = yield* craftComputed('total', function* () {
          return (yield* orders.settledValue()).total;
        });
        expectTypeOf<
          CraftSettledReloadSourcesOf<typeof orders.settledValue>
        >().toEqualTypeOf<'orders'>();
        expectTypeOf<
          CraftSettledReloadSourcesOf<typeof total>
        >().toEqualTypeOf<'orders'>();
        return div([
          slotted(asyncStateNode(orders, { loading: skeleton })),
          span(total),
        ]);
      },
    );
  });

  it('keeps the reloading obligation through a second computed and an ifNode condition', () => {
    craftComponent(
      'conditionMissingRefresh',
      // @ts-expect-error the condition, not the branch, depends on users
      function* () {
        const { label, users, save } = yield* ReloadContract();
        const visible = yield* craftComputed('visible', function* () {
          return (yield* label()).length > 0;
        });
        return div([
          slotted(asyncStateNode(save, { loading: () => span('saving') })),
          slotted(asyncStateNode(users, { loading: skeleton })),
          ifNode(visible, () => p('shown')),
        ]);
      },
    );
  });

  it('requires a reloading answer for a published manual reload even under a different name', () => {
    craftComponent(
      'manualMissingRefresh',
      // @ts-expect-error the async process publishes its own reload write
      function* () {
        const compute = yield* asyncProcess(
          'compute',
          { method: (id: number) => id, loader: async () => ({ total: 0 }) },
          function* ({ reload }) {
            yield* craftMethod('again', () => reload());
          },
        );
        const total = yield* craftComputed('total', function* () {
          return (yield* settled(compute)).total;
        });
        return div([
          slotted(asyncStateNode(compute, { loading: skeleton })),
          span(total),
        ]);
      },
    );
  });

  it('lets ordinary sources answer only their first load next to a reloadable one', () => {
    craftComponent('perSourceReload', function* () {
      const { label, save, users } = yield* ReloadContract();
      const orders = yield* query('orders', {
        params: () => true as const,
        loader: async () => ({ total: 0 }),
      });
      const total = yield* craftComputed('total', function* () {
        return (yield* settled(orders)).total;
      });
      return div([
        slotted(asyncStateNode(save, { loading: () => span('saving') })),
        slotted(asyncStateNode(users, usersAnswer)),
        slotted(asyncStateNode(orders, { loading: skeleton })),
        span(label),
        span(total),
      ]);
    });
  });

  it('shares one indicator across two queries and retains their DOM on refresh', async () => {
    vi.useFakeTimers();
    try {
      const root = craftComponent('sharedQueryIndicator', function* () {
        const { label, save, users } = yield* ReloadContract();
        const orders = yield* query('orders', {
          params: () => true as const,
          loader: async () => {
            await new Promise((resolve) => setTimeout(resolve, 200));
            return { total: 7 };
          },
        });
        const total = yield* craftComputed('total', function* () {
          return (yield* settled(orders)).total;
        });
        return div([
          slotted(asyncStateNode(save, { loading: () => span('saving') })),
          button(
            {
              click: function* () {
                yield* save.mutate(1);
              },
            },
            'save',
          ),
          div([span(label), p(total)]).pipe(pendingNode()),
          slotted(
            asyncStateNode([users, orders], {
              loading: () => span('busy'),
              reloading: () => span('busy'),
            }),
          ),
        ]);
      }).pipe(withProviders(() => [provideReloadContract()]));
      const { nativeElement, flush, destroy } =
        await renderCraftComponent(root);
      try {
        expect(nativeElement.textContent).toBe('savebusy');
        await vi.advanceTimersByTimeAsync(110);
        await flush();
        expect(nativeElement.textContent).toBe('savebusy');
        await vi.runAllTimersAsync();
        await flush();
        expect(nativeElement.textContent).toBe('saverevision 17');
        const row = nativeElement.querySelector('p');
        nativeElement.querySelector('button')!.click();
        await vi.advanceTimersByTimeAsync(1);
        await flush();
        expect(nativeElement.textContent).toBe('saverevision 17busy');
        expect(nativeElement.querySelector('p')).toBe(row);
        await vi.runAllTimersAsync();
        await flush();
        expect(nativeElement.textContent).toBe('saverevision 27');
      } finally {
        destroy();
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it('renders a reloading indicator in a sibling area through a portal', async () => {
    vi.useFakeTimers();
    const toolbar = document.createElement('header');
    document.body.append(toolbar);
    try {
      const root = craftComponent('portalRefreshIndicator', function* () {
        const { label, save, users } = yield* ReloadContract();
        return div([
          slotted(asyncStateNode(save, { loading: () => span('saving') })),
          slotted(
            asyncStateNode(users, {
              loading: skeleton,
              reloading: () => portalNode(toolbar, span('refreshing users')),
            }),
          ),
          button(
            {
              click: function* () {
                yield* save.mutate(1);
              },
            },
            'save',
          ),
          div([span({ class: 'label' }, label)]).pipe(pendingNode()),
        ]);
      }).pipe(withProviders(() => [provideReloadContract()]));
      const { nativeElement, flush, destroy } =
        await renderCraftComponent(root);
      try {
        expect(nativeElement.textContent).toBe('loadingsave');
        await vi.runAllTimersAsync();
        await flush();
        expect(nativeElement.textContent).toBe('saverevision 1');
        const label = nativeElement.querySelector('.label');
        expect(label?.textContent).toBe('revision 1');
        nativeElement.querySelector('button')!.click();
        await vi.advanceTimersByTimeAsync(1);
        await flush();
        expect(toolbar.textContent).toBe('refreshing users');
        expect(nativeElement.textContent).toBe('saverevision 1');
        expect(nativeElement.querySelector('.label')).toBe(label);
        await vi.runAllTimersAsync();
        await flush();
        expect(toolbar.textContent).toBe('');
        expect(nativeElement.textContent).toBe('saverevision 2');
      } finally {
        destroy();
      }
    } finally {
      toolbar.remove();
      vi.useRealTimers();
    }
  });

  it('answers each of several sources in one block, in its own node', async () => {
    function* usersAndOrders() {
      const { label, save, users } = yield* ReloadContract();
      const orders = yield* query(
        'orders',
        {
          params: () => true as const,
          loader: async () => {
            await new Promise((resolve) => setTimeout(resolve, 200));
            return { total: 7 };
          },
        },
        insertReactOnMutation(save, { reload: { onMutationResolved: true } }),
      );
      const total = yield* craftComputed('total', function* () {
        return `total ${(yield* settled(orders)).total}`;
      });
      return { label, total, save, users, orders };
    }
    const root = craftComponent('severalSources', function* () {
      const { label, total, save, users, orders } = yield* usersAndOrders();
      return div([
        slotted(asyncStateNode(save, { loading: () => span('saving') })),
        button(
          {
            click: function* () {
              yield* save.mutate(1);
            },
          },
          'save',
        ),
        slotted(
          asyncStateNode(users, {
            loading: () => p('users…'),
            reloading: () => p('u↻'),
          }),
        ),
        slotted(
          asyncStateNode(orders, {
            loading: () => p('orders…'),
            reloading: () => p('o↻'),
          }),
        ),
        div([span(label), span(total)]).pipe(pendingNode()),
      ]);
    }).pipe(withProviders(() => [provideReloadContract()]));

    vi.useFakeTimers();
    const { nativeElement, flush, destroy } = await renderCraftComponent(root);
    const seen: string[] = [];
    const at = async (ms: number) => {
      await vi.advanceTimersByTimeAsync(ms);
      await flush();
      seen.push(nativeElement.textContent ?? '');
    };
    try {
      await at(0);
      await at(150);
      await at(100);
      nativeElement.querySelector('button')!.click();
      await at(1);
      await at(150);
      await at(100);
      expect(seen).toEqual([
        'saveusers…orders…',
        'saveorders…',
        'saverevision 1total 7',
        'saveu↻o↻revision 1total 7',
        'saveo↻revision 2total 7',
        'saverevision 2total 7',
      ]);
    } finally {
      destroy();
      vi.useRealTimers();
    }
  });

  it('does not let an indicator read a source nobody answers', () => {
    craftComponent(
      'indicatorReadsUsers',
      // @ts-expect-error the indicator reads users, which nothing answers
      function* () {
        const { label, save } = yield* ReloadContract();
        return div([
          slotted(asyncStateNode(save, { loading: () => span(label) })),
        ]);
      },
    );
  });
});
