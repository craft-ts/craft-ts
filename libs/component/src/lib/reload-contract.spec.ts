// @vitest-environment jsdom
import { describe, it, expect, vi, expectTypeOf } from 'vitest';
import {
  asyncProcess,
  craftComputed,
  craftMethod,
  craftPrivate,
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

const { ReloadContract, provideReloadContract } = craftService(
  { name: 'reloadContract', providedIn: 'toProvide' },
  function* () {
    const save = yield* mutation('save', {
      method: (id: number) => id,
      loader: async ({ params }) => ({ id: params }),
    });
    let revision = 0;
    const users = yield* craftPrivate(
      query(
        'users',
        {
          params: () => true,
          loader: async () => {
            await new Promise((resolve) => setTimeout(resolve, 100));
            return { label: `revision ${++revision}` };
          },
        },
        insertReactOnMutation(save, { reload: { onMutationResolved: true } }),
      ),
    );
    yield* craftComputed('label', function* () {
      return (yield* settled(users)).label;
    });
  },
);

const skeleton = () => p('loading');
const refresh = () => span('refresh');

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
      return span(function* () {
        return (yield* settled(result)).page;
      }).pipe(pendingNode.shared(refresh));
    });
  });

  it('requires an explicit refresh slot through a computed and service', () => {
    craftComponent(
      'missingRefresh',
      // @ts-expect-error a skeleton does not cover the users refresh
      function* () {
        const { label, save } = yield* ReloadContract();
        return div([
          asyncStateNode(save, { loading: () => span('saving') }),
          span(label),
        ]).pipe(pendingNode.exhaustive({ users: skeleton }));
      },
    );
    expectTypeOf<
      CraftSettledReloadSourcesOf<typeof ReloadContract.label>
    >().toEqualTypeOf<'users'>();
  });

  it('requires a real pending slot for the initial read', () => {
    craftComponent(
      'missingInitial',
      // @ts-expect-error reloading does not cover the first load
      function* () {
        const { label, save } = yield* ReloadContract();
        return div([
          asyncStateNode(save, { loading: () => span('saving') }),
          span(label),
        ]).pipe(pendingNode({ reloading: refresh }));
      },
    );
    craftComponent(
      'emptyBoundary',
      // @ts-expect-error an empty boundary cannot show the first load
      function* () {
        const { label, save } = yield* ReloadContract();
        return div([
          asyncStateNode(save, { loading: () => span('saving') }),
          span(label),
        ]).pipe(pendingNode());
      },
    );
  });

  it('distinguishes reloadable sources within a shared subtree', () => {
    craftComponent(
      'wrongSlot',
      // @ts-expect-error a refresh handler for orders cannot cover users
      function* () {
        const { label, save } = yield* ReloadContract();
        const orders = yield* query('orders', {
          params: () => true,
          loader: async () => ({ total: 0 }),
        });
        const total = yield* craftComputed('total', function* () {
          return (yield* settled(orders)).total;
        });
        return div([
          asyncStateNode(save, { loading: () => span('saving') }),
          span(label),
          span(total),
        ]).pipe(
          pendingNode.exhaustive({
            users: skeleton,
            orders: { pending: skeleton, reloading: refresh },
          }),
        );
      },
    );
    craftComponent(
      'focusMissingRefresh',
      // @ts-expect-error refetching on focus also requires refresh UI
      function* () {
        const orders = yield* query(
          'orders',
          { params: () => true, loader: async () => ({ total: 0 }) },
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
        return div([span(total)]).pipe(pendingNode({ fallback: skeleton }));
      },
    );
  });

  it('keeps the refresh obligation through a second computed and an ifNode condition', () => {
    craftComponent(
      'conditionMissingRefresh',
      // @ts-expect-error the condition, not the branch, depends on users
      function* () {
        const { label, save } = yield* ReloadContract();
        const visible = yield* craftComputed('visible', function* () {
          return (yield* label()).length > 0;
        });
        return div([ifNode(visible, () => p('shown'))]).pipe(
          pendingNode({ fallback: skeleton }),
        );
      },
    );
  });

  it('requires refresh UI for a published manual reload even under a different name', () => {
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
        return div([span(total)]).pipe(pendingNode({ fallback: skeleton }));
      },
    );
  });

  it('allows ordinary sources to use only an initial skeleton alongside a reloadable one', () => {
    craftComponent('perSourceReload', function* () {
      const { label, save } = yield* ReloadContract();
      const orders = yield* query('orders', {
        params: () => true,
        loader: async () => ({ total: 0 }),
      });
      const total = yield* craftComputed('total', function* () {
        return (yield* settled(orders)).total;
      });
      return div([
        asyncStateNode(save, { loading: () => span('saving') }),
        span(label),
        span(total),
      ]).pipe(
        pendingNode.exhaustive({
          users: { pending: skeleton, reloading: refresh },
          orders: skeleton,
        }),
      );
    });
  });

  it('shares one indicator across two queries and retains their DOM on refresh', async () => {
    vi.useFakeTimers();
    try {
      const root = craftComponent('sharedQueryIndicator', function* () {
        const { label, save } = yield* ReloadContract();
        const orders = yield* query('orders', {
          params: () => true,
          loader: async () => {
            await new Promise((resolve) => setTimeout(resolve, 200));
            return { total: 7 };
          },
        });
        const total = yield* craftComputed('total', function* () {
          return (yield* settled(orders)).total;
        });
        return div([
          asyncStateNode(save, { loading: () => span('saving') }),
          button(
            {
              click: function* () {
                yield* save.mutate(1);
              },
            },
            'save',
          ),
          div([span(label), p(total)]).pipe(
            pendingNode.shared(() => span('busy'), { position: 'after' }),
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

  it('renders an ancestor refresh indicator in a sibling area through a portal', async () => {
    vi.useFakeTimers();
    const toolbar = document.createElement('header');
    document.body.append(toolbar);
    try {
      const root = craftComponent('portalRefreshIndicator', function* () {
        const { label, save } = yield* ReloadContract();
        return div([
          asyncStateNode(save, { loading: () => span('saving') }),
          button(
            {
              click: function* () {
                yield* save.mutate(1);
              },
            },
            'save',
          ),
          div([span({ class: 'label' }, label)]).pipe(
            pendingNode({ fallback: skeleton }),
          ),
        ]).pipe(
          pendingNode({
            reloading: () => portalNode(toolbar, span('refreshing users')),
          }),
        );
      }).pipe(withProviders(() => [provideReloadContract()]));
      const { nativeElement, flush, destroy } =
        await renderCraftComponent(root);
      try {
        expect(nativeElement.textContent).toBe('saveloading');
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

  describe('several sources in one block', () => {
    function* usersAndOrders() {
      const { label, save } = yield* ReloadContract();
      const orders = yield* query(
        'orders',
        {
          params: () => true,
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
      return { label, total, save };
    }

    async function timeline(root: Parameters<typeof renderCraftComponent>[0]) {
      vi.useFakeTimers();
      const { nativeElement, flush, destroy } =
        await renderCraftComponent(root);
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
        return seen;
      } finally {
        destroy();
        vi.useRealTimers();
      }
    }

    it('switches the exhaustive skeleton to the next source still loading', async () => {
      const root = craftComponent('exhaustiveSequence', function* () {
        const { label, total, save } = yield* usersAndOrders();
        return div([
          asyncStateNode(save, { loading: () => span('saving') }),
          button(
            {
              click: function* () {
                yield* save.mutate(1);
              },
            },
            'save',
          ),
          div([span(label), span(total)]).pipe(
            pendingNode.exhaustive({
              users: { pending: () => p('users…'), reloading: () => p('u↻') },
              orders: { pending: () => p('orders…'), reloading: () => p('o↻') },
            }),
          ),
        ]);
      }).pipe(withProviders(() => [provideReloadContract()]));
      expect(await timeline(root)).toEqual([
        'saveusers…',
        'saveorders…', // users arrived, orders still loading
        'saverevision 1total 7',
        'saveu↻revision 1total 7',
        'saveo↻revision 2total 7',
        'saverevision 2total 7',
      ]);
    });

    it('lets pendingNode.only hand unlisted sources to an ancestor', async () => {
      const root = craftComponent('onlyUsers', function* () {
        const { label, total, save } = yield* usersAndOrders();
        return div([
          asyncStateNode(save, { loading: () => span('saving') }),
          button(
            {
              click: function* () {
                yield* save.mutate(1);
              },
            },
            'save',
          ),
          div([span(label), span(total)])
            .pipe(
              pendingNode.only({
                users: { pending: () => p('users…'), reloading: () => p('u↻') },
              }),
            )
            .pipe(pendingNode.shared(() => p('global…'))),
        ]);
      }).pipe(withProviders(() => [provideReloadContract()]));
      expect(await timeline(root)).toEqual([
        'saveglobal…',
        'saveglobal…',
        'saverevision 1total 7',
        'saveglobal…u↻revision 1total 7',
        'saveglobal…revision 2total 7',
        'saverevision 2total 7',
      ]);
    });

    it('keeps unlisted obligations and rejects unknown keys in pendingNode.only', () => {
      craftComponent(
        'onlyWithoutAncestor',
        // @ts-expect-error orders still needs a boundary above
        function* () {
          const { label, total, save } = yield* usersAndOrders();
          return div([
            asyncStateNode(save, { loading: () => span('saving') }),
            span(label),
            span(total),
          ]).pipe(
            pendingNode.only({
              users: { pending: () => p('u'), reloading: () => p('u') },
            }),
          );
        },
      );
      craftComponent('onlyUnknownSource', function* () {
        const { label, save } = yield* ReloadContract();
        return div([
          asyncStateNode(save, { loading: () => span('saving') }),
          span(label),
        ])
          .pipe(
            // @ts-expect-error stats is never read below
            pendingNode.only({ stats: () => p('s') }),
          )
          .pipe(pendingNode.shared(() => p('…')));
      });
    });
  });

  it('does not discharge obligations of the shared indicator itself', () => {
    craftComponent(
      'asyncSharedIndicator',
      // @ts-expect-error the indicator reads users outside its own boundary
      function* () {
        const { label, save } = yield* ReloadContract();
        return div([
          asyncStateNode(save, { loading: () => span('saving') }),
        ]).pipe(pendingNode.shared(() => span(label)));
      },
    );
  });

  it.each(['inner', 'outer'] as const)(
    'keeps stale data visible with an %s refresh slot after mutation',
    async (owner) => {
      vi.useFakeTimers();
      try {
        const root = craftComponent(`splitReload${owner}`, function* () {
          const { label, save } = yield* ReloadContract();
          const view = div([span(label)]);
          return div([
            asyncStateNode(save, { loading: () => span('saving') }),
            button(
              {
                click: function* () {
                  yield* save.mutate(1);
                },
              },
              'save',
            ),
            view.pipe(
              pendingNode.exhaustive({
                users: {
                  pending: () => p('first'),
                  reloading: () => p('updating'),
                },
              }),
            ),
            owner === 'inner'
              ? view
                  .pipe(pendingNode({ reloading: refresh }))
                  .pipe(pendingNode({ fallback: skeleton }))
              : view
                  .pipe(pendingNode({ fallback: skeleton }))
                  .pipe(pendingNode({ reloading: refresh })),
          ]);
        }).pipe(withProviders(() => [provideReloadContract()]));
        const { nativeElement, flush, destroy } =
          await renderCraftComponent(root);
        try {
          expect(nativeElement.textContent).toBe('savefirstloading');
          await vi.runAllTimersAsync();
          await flush();
          expect(nativeElement.textContent).toBe('saverevision 1revision 1');
          nativeElement.querySelector('button')!.click();
          await vi.advanceTimersByTimeAsync(1);
          await flush();
          expect(nativeElement.textContent).toBe(
            'saveupdatingrevision 1refreshrevision 1',
          );
          await vi.runAllTimersAsync();
          await flush();
          expect(nativeElement.textContent).toBe('saverevision 2revision 2');
        } finally {
          destroy();
        }
      } finally {
        vi.useRealTimers();
      }
    },
  );
});
