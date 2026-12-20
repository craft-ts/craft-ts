import {
  craftComputed,
  craftException,
  craftService,
  craftSignal as signal,
  insertReactOnMutation,
  mutation,
  query,
  settled,
} from '@craft-ts/core';
import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  asyncStateNode,
  button,
  catchNode,
  craftComponent,
  div,
  footer,
  forNode,
  header,
  ifNode,
  noFeedback,
  p,
  pendingNode,
  span,
} from '../index';
import type { ComponentTemplateErrors } from './component';
import { slotted } from './async-slot.fixture';

const userId = signal<string | undefined>(undefined);
const row = () => span('row');
const note = () => p('…');

/**
 * What `craftComponent(...)` refuses about a template, by error name and by what
 * the error points at. `unknown` when the template is valid. Templates are
 * declared apart so that reading their errors does not feed back into them.
 */
type Errors<Template> = ComponentTemplateErrors<Template>;

describe('asyncStateNode type-level contract', () => {
  it('lifts the obligation of every state it answers', () => {
    const everyState = function* () {
      const users = yield* query('users', {
        params: () => userId(),
        loader: async ({ params }) =>
          params === 'x'
            ? craftException({ _tag: 'USERS_FORBIDDEN' })
            : [{ id: params }],
      });
      return div([
        header([
          slotted(
            asyncStateNode(users, {
              idle: note,
              loading: note,
              reloading: note,
              exception: { USERS_FORBIDDEN: () => p('forbidden') },
            }),
          ),
        ]),
        forNode(users.settledValue, { track: (user) => user.id }, row),
      ]);
    };
    expectTypeOf<Errors<typeof everyState>>().toEqualTypeOf<unknown>();
    craftComponent('everyState', everyState);
  });

  it('splits the states of one source between two nodes', () => {
    craftComponent('mixed', function* () {
      const users = yield* query('users', {
        params: () => userId(),
        loader: async ({ params }) => [{ id: params }],
      });
      return div([
        header([slotted(asyncStateNode(users, { idle: note }))]),
        footer([
          slotted(asyncStateNode(users, { loading: note, reloading: note })),
        ]),
        forNode(users.settledValue, { track: (user) => user.id }, row),
      ]);
    });
  });

  it('refuses a state nobody answers', () => {
    const missingIdle = function* () {
      const users = yield* query('users', {
        params: () => userId(),
        loader: async ({ params }) => [{ id: params }],
      });
      return div([
        header([asyncStateNode(users, { loading: note, reloading: note })]),
        forNode(users.settledValue, { track: (user) => user.id }, row),
      ]);
    };
    expectTypeOf<Errors<typeof missingIdle>>().toEqualTypeOf<{
      readonly ERROR_async_source_idle_without_a_handler: 'users';
    }>();

    const missingLoading = function* () {
      const orders = yield* query('orders', {
        params: () => true as const,
        loader: async () => [{ id: 1 }],
      });
      return div([
        header([asyncStateNode(orders, {})]),
        forNode(orders.settledValue, { track: (order) => order.id }, row),
      ]);
    };
    expectTypeOf<Errors<typeof missingLoading>>().toEqualTypeOf<{
      readonly ERROR_async_source_loading_without_a_handler: 'orders';
    }>();

    const missingException = function* () {
      const users = yield* query('users', {
        params: () => true as const,
        loader: async () =>
          Math.random() > 0.5
            ? craftException({ _tag: 'USERS_FORBIDDEN' })
            : [{ id: 1 }],
      });
      return div([
        header([asyncStateNode(users, { loading: note, reloading: note })]),
        forNode(users.settledValue, { track: (user) => user.id }, row),
      ]);
    };
    expectTypeOf<Errors<typeof missingException>>().toEqualTypeOf<{
      readonly ERROR_settled_read_exception_not_caught_by_a_catchNode: 'USERS_FORBIDDEN';
    }>();
  });

  it('checks exception handlers exhaustively on the codes of the source', () => {
    craftComponent('exhaustiveCodes', function* () {
      const users = yield* query('users', {
        params: () => true as const,
        loader: async () =>
          Math.random() > 0.5
            ? craftException({ _tag: 'A' })
            : Math.random() > 0.5
              ? craftException({ _tag: 'B' })
              : [{ id: 1 }],
      });
      return div([
        slotted(
          asyncStateNode(users, {
            loading: note,
            exception: { A: note, B: note },
          }),
        ),
        forNode(users.settledValue, { track: (user) => user.id }, row),
      ]);
    });
    void function* () {
      const users = yield* query('users', {
        params: () => true as const,
        loader: async () =>
          Math.random() > 0.5
            ? craftException({ _tag: 'A' })
            : Math.random() > 0.5
              ? craftException({ _tag: 'B' })
              : [{ id: 1 }],
      });
      asyncStateNode(users, {
        loading: note,
        // @ts-expect-error property 'B' is missing in the exception handlers
        exception: { A: note },
      });
      // @ts-expect-error 'C' is not a code of this source
      asyncStateNode(users, {
        loading: note,
        exception: { A: note, B: note, C: note },
      });
    };
  });

  it('refuses an idle handler for a source that is never idle', () => {
    void function* () {
      const orders = yield* query('orders', {
        params: () => true as const,
        loader: async () => [{ id: 1 }],
      });
      asyncStateNode(
        orders,
        // @ts-expect-error orders is always active
        { loading: note, idle: note },
      );
    };
  });

  it('refuses the same state answered twice', () => {
    const twoNodes = function* () {
      const orders = yield* query('orders', {
        params: () => true as const,
        loader: async () => [{ id: 1 }],
      });
      return div([
        header([asyncStateNode(orders, { loading: note })]),
        div([asyncStateNode(orders, { loading: note })]),
        forNode(orders.settledValue, { track: (order) => order.id }, row),
      ]);
    };
    expectTypeOf<Errors<typeof twoNodes>>().toEqualTypeOf<{
      readonly ERROR_async_state_handled_twice: 'orders:loading';
    }>();

    const nodeAndBoundary = function* () {
      const orders = yield* query('orders', {
        params: () => true as const,
        loader: async () => [{ id: 1 }],
      });
      return div([
        header([asyncStateNode(orders, { loading: note })]),
        forNode(orders.settledValue, { track: (order) => order.id }, row).pipe(
          pendingNode(),
        ),
      ]);
    };
    // A boundary answers nothing, so it can never double an answer.
    expectTypeOf<Errors<typeof nodeAndBoundary>>().toEqualTypeOf<unknown>();

    const twoNodesOtherStates = function* () {
      const users = yield* query('users', {
        params: () => userId(),
        loader: async ({ params }) => [{ id: params }],
      });
      return div([
        header([asyncStateNode(users, { loading: note, reloading: note })]),
        div([asyncStateNode(users, { idle: note })]),
        forNode(users.settledValue, { track: (user) => user.id }, row),
      ]);
    };
    expectTypeOf<Errors<typeof twoNodesOtherStates>>().toEqualTypeOf<unknown>();
  });

  it('refuses an exception answered twice', () => {
    const nodeAndCatch = function* () {
      const users = yield* query('users', {
        params: () => true as const,
        loader: async () =>
          Math.random() > 0.5 ? craftException({ _tag: 'A' }) : [{ id: 1 }],
      });
      return div([
        asyncStateNode(users, { loading: note, exception: { A: note } }),
        forNode(users.settledValue, { track: (user) => user.id }, row).pipe(
          catchNode.exhaustive({ A: note }),
        ),
      ]);
    };
    expectTypeOf<Errors<typeof nodeAndCatch>>().toEqualTypeOf<{
      readonly ERROR_async_state_exception_handled_twice: 'A';
    }>();
  });

  it('refuses a handler for a source this template does not render', () => {
    const notRendered = function* () {
      const orders = yield* query('orders', {
        params: () => true as const,
        loader: async () => [{ id: 1 }],
      });
      return div([asyncStateNode(orders, { loading: note })]);
    };
    expectTypeOf<Errors<typeof notRendered>>().toEqualTypeOf<{
      readonly ERROR_async_state_handled_for_a_source_not_rendered_here: 'orders';
    }>();
  });

  it('observes a source without answering anything', () => {
    const observeOnly = function* () {
      const save = yield* mutation('save', {
        method: (id: number) => id,
        loader: async ({ params }) => ({ id: params }),
      });
      return div([
        button(
          {
            click: function* () {
              yield* save.mutate(1);
            },
          },
          'Save',
        ),
        asyncStateNode.observe(save, { loading: () => span('Saving…') }),
      ]);
    };
    expectTypeOf<Errors<typeof observeOnly>>().toEqualTypeOf<unknown>();

    const observeDoesNotAnswer = function* () {
      const orders = yield* query('orders', {
        params: () => true as const,
        loader: async () => [{ id: 1 }],
      });
      return div([
        asyncStateNode.observe(orders, { loading: note }),
        forNode(orders.settledValue, { track: (order) => order.id }, row),
      ]);
    };
    expectTypeOf<Errors<typeof observeDoesNotAnswer>>().toEqualTypeOf<{
      readonly ERROR_async_source_loading_without_a_handler: 'orders';
    }>();
  });

  it('answers several sources with one shared handler set', () => {
    craftComponent('array', function* () {
      const orders = yield* query('orders', {
        params: () => true as const,
        loader: async () => [{ id: 1 }],
      });
      const users = yield* query('users', {
        params: () => true as const,
        loader: async () => [{ id: 2 }],
      });
      return div([
        slotted(asyncStateNode([users, orders], { loading: note })),
        forNode(users.settledValue, { track: (user) => user.id }, row),
        forNode(orders.settledValue, { track: (order) => order.id }, row),
      ]);
    });
    expectTypeOf<
      'each' extends keyof typeof asyncStateNode ? true : false
    >().toEqualTypeOf<false>();
  });

  it('does not let a handler escape a conditional, row or empty branch', () => {
    const conditional = function* () {
      const users = yield* query('users', {
        params: () => true as const,
        loader: async () => [1],
      });
      return div([
        ifNode(
          'visible',
          function* () {
            return false;
          },
          () => asyncStateNode(users, { loading: note, reloading: note }),
        ),
        forNode(users.settledValue, { track: (id) => id }, row),
      ]);
    };
    const loop = function* () {
      const users = yield* query('users', {
        params: () => true as const,
        loader: async () => [1],
      });
      return div([
        forNode([] as number[], { track: (id) => id }, () =>
          asyncStateNode(users, { loading: note, reloading: note }),
        ),
        forNode(users.settledValue, { track: (id) => id }, row),
      ]);
    };
    const empty = function* () {
      const users = yield* query('users', {
        params: () => true as const,
        loader: async () => [1],
      });
      return forNode(
        users.settledValue,
        {
          track: (id) => id,
          empty: () =>
            asyncStateNode(users, { loading: note, reloading: note }),
        },
        row,
      );
    };
    type Missing = {
      readonly ERROR_async_source_loading_without_a_handler: 'users';
    };
    expectTypeOf<Errors<typeof conditional>>().toEqualTypeOf<Missing>();
    expectTypeOf<Errors<typeof loop>>().toEqualTypeOf<Missing>();
    expectTypeOf<Errors<typeof empty>>().toEqualTypeOf<Missing>();
    // @ts-expect-error a conditional spinner cannot cover an unconditional list
    craftComponent('conditionalSpinner', conditional);
  });

  it('allows a response in the same branch as its read, or outside it', () => {
    craftComponent('branchLocal', function* () {
      const users = yield* query('users', {
        params: () => true as const,
        loader: async () => (userId() ? craftException({ _tag: 'FAIL' }) : [1]),
      });
      const branch = () =>
        div([
          slotted(
            asyncStateNode(users, { loading: note, exception: { FAIL: note } }),
          ),
          forNode(users.settledValue, { track: (id) => id }, row),
        ]);
      return ifNode(
        'visible',
        function* () {
          return true;
        },
        branch,
        branch,
      );
    });
    craftComponent('branchParent', function* () {
      const users = yield* query('users', {
        params: () => true as const,
        loader: async () => [1],
      });
      return div([
        slotted(asyncStateNode(users, { loading: note, reloading: note })),
        ifNode(
          'visible',
          function* () {
            return true;
          },
          () => forNode(users.settledValue, { track: (id) => id }, row),
        ),
      ]);
    });
  });

  it('does not consume another source’s exception with the same tag', () => {
    const loader = async () =>
      userId() ? craftException({ _tag: 'OFFLINE' }) : [1];
    const incomplete = function* () {
      const users = yield* query('users', {
        params: () => true as const,
        loader,
      });
      const orders = yield* query('orders', {
        params: () => true as const,
        loader,
      });
      return div([
        asyncStateNode(users, { loading: note, exception: { OFFLINE: note } }),
        asyncStateNode(orders, { loading: note }),
        forNode(users.settledValue, { track: (id) => id }, row),
        forNode(orders.settledValue, { track: (id) => id }, row),
      ]);
    };
    expectTypeOf<Errors<typeof incomplete>>().toEqualTypeOf<{
      readonly ERROR_settled_read_exception_not_caught_by_a_catchNode: 'OFFLINE';
    }>();
    // @ts-expect-error OFFLINE is still missing on orders
    craftComponent('incompletePair', incomplete);
    craftComponent('independentAnswers', function* () {
      const users = yield* query('users', {
        params: () => true as const,
        loader,
      });
      const orders = yield* query('orders', {
        params: () => true as const,
        loader,
      });
      return div([
        slotted(
          asyncStateNode(users, {
            loading: note,
            exception: { OFFLINE: note },
          }),
        ),
        slotted(asyncStateNode(orders, { loading: note })),
        forNode(users.settledValue, { track: (id) => id }, row),
        forNode(orders.settledValue, { track: (id) => id }, row).pipe(
          catchNode.exhaustive({ OFFLINE: note }),
        ),
      ]);
    });
  });

  it('keeps individual code sets through multiple settled reads in a computed', () => {
    craftComponent('computedPairs', function* () {
      const users = yield* query('users', {
        params: () => true as const,
        loader: async () =>
          userId() ? craftException({ _tag: 'FORBIDDEN' }) : [1],
      });
      const orders = yield* query('orders', {
        params: () => true as const,
        loader: async () =>
          userId() ? craftException({ _tag: 'OFFLINE' }) : [1],
      });
      const combined = yield* craftComputed('combined', function* () {
        return [...(yield* settled(users)), ...(yield* settled(orders))];
      });
      return div([
        slotted(
          asyncStateNode(users, {
            loading: note,
            exception: { FORBIDDEN: note },
          }),
        ),
        slotted(
          asyncStateNode(orders, {
            loading: note,
            exception: { OFFLINE: note },
          }),
        ),
        forNode(combined, { track: (id) => id }, row),
      ]);
    });
  });

  it('only credits a catch for a linked failure if the write itself is read on this path', () => {
    function* model() {
      const save = yield* mutation('save', {
        method: (id: number) => id,
        loader: async ({ params }) =>
          params ? [params] : craftException({ _tag: 'REFUSED' }),
      });
      const list = yield* query(
        'list',
        {
          params: () => true as const,
          loader: async () =>
            userId() ? craftException({ _tag: 'REFUSED' }) : [1],
        },
        insertReactOnMutation(save, { optimisticUpdate: () => [] }),
      );
      const rows = div([
        slotted(asyncStateNode(list, { loading: note })),
        forNode(list.settledValue, { track: (id) => id }, row).pipe(
          catchNode.exhaustive({ REFUSED: note }),
        ),
      ]);
      const result = () =>
        div([
          slotted(asyncStateNode(save, { loading: note, idle: note })),
          forNode(save.settledValue, { track: (id) => id }, row).pipe(
            catchNode.exhaustive({ REFUSED: note }),
          ),
        ]);
      return { rows, result, save };
    }
    function* conditional() {
      const { rows, result } = yield* model();
      return div([
        rows,
        ifNode(
          'visible',
          function* () {
            return false;
          },
          result,
        ),
      ]);
    }
    expectTypeOf<Errors<typeof conditional>>().toMatchTypeOf<{
      readonly ERROR_displayed_query_mutation_requires_exception_handler: 'save:REFUSED';
      readonly ERROR_displayed_query_mutation_requires_loading_handler: 'save';
    }>();
    craftComponent('samePathWrite', function* () {
      const { rows, result } = yield* model();
      return div([rows, result()]);
    });
    craftComponent('localWrite', function* () {
      const { rows, save } = yield* model();
      return ifNode(
        'visible',
        function* () {
          return true;
        },
        () =>
          div([
            rows,
            slotted(
              asyncStateNode(save, {
                loading: note,
                exception: { REFUSED: note },
              }),
            ),
          ]),
      );
    });
  });

  it('puts the obligation of a mutation on the component that shows its result', () => {
    const shown = function* () {
      const save = yield* mutation('save', {
        method: (id: number) => id,
        loader: async ({ params }) => [{ id: params }],
      });
      return div([
        button(
          {
            click: function* () {
              yield* save.mutate(1);
            },
          },
          'Save',
        ),
        forNode(save.settledValue, { track: (item) => item.id }, row),
        asyncStateNode(save, { loading: note }),
      ]);
    };
    expectTypeOf<Errors<typeof shown>>().toEqualTypeOf<{
      readonly ERROR_async_source_idle_without_a_handler: 'save';
    }>();
    craftComponent('answeredMutation', function* () {
      const save = yield* mutation('save', {
        method: (id: number) => id,
        loader: async ({ params }) => [{ id: params }],
      });
      return div([
        button(
          {
            click: function* () {
              yield* save.mutate(1);
            },
          },
          'Save',
        ),
        forNode(save.settledValue, { track: (item) => item.id }, row),
        slotted(asyncStateNode(save, { loading: note, idle: () => [] })),
      ]);
    });
    craftComponent('triggeredMutation', function* () {
      const save = yield* mutation('save', {
        method: (id: number) => id,
        loader: async ({ params }) => [{ id: params }],
      });
      return button(
        {
          click: function* () {
            yield* save.mutate(1);
          },
        },
        'Save',
      );
    });
  });

  it('follows a settled read through a computed, a service and control flow', () => {
    const { AsyncStateView, provideAsyncStateView } = craftService(
      { name: 'asyncStateView', providedIn: 'toProvide' },
      function* () {
        const users = yield* query('users', {
          params: () => userId(),
          loader: async ({ params }) => [{ id: params }],
        });
        yield* craftComputed('count', function* () {
          return (yield* settled(users)).length;
        });
        yield* craftComputed('open', () => true);
      },
    );
    void provideAsyncStateView;
    craftComponent('throughComputed', function* () {
      const { users, count, open } = yield* AsyncStateView();
      return div([
        slotted(
          asyncStateNode(users, { idle: note, loading: note, reloading: note }),
        ),
        ifNode(open, () => span(count)),
      ]);
    });
    const missing = function* () {
      const { users, count, open } = yield* AsyncStateView();
      return div([
        asyncStateNode(users, { loading: note, reloading: note }),
        ifNode(open, () => span(count)),
      ]);
    };
    expectTypeOf<Errors<typeof missing>>().toEqualTypeOf<{
      readonly ERROR_async_source_idle_without_a_handler: 'users';
    }>();
  });

  it('asks idle of the node that answers loading, boundary or not', () => {
    craftComponent('boundaryAndNode', function* () {
      const users = yield* query('users', {
        params: () => userId(),
        loader: async ({ params }) => [{ id: params }],
      });
      return div([
        slotted(
          asyncStateNode(users, { loading: note, idle: note, reloading: note }),
        ),
        forNode(users.settledValue, { track: (user) => user.id }, row).pipe(
          pendingNode(),
        ),
      ]);
    });
    const boundaryWithoutIdle = function* () {
      const users = yield* query('users', {
        params: () => userId(),
        loader: async ({ params }) => [{ id: params }],
      });
      return div([
        asyncStateNode(users, { loading: note, reloading: note }),
        forNode(users.settledValue, { track: (user) => user.id }, row).pipe(
          pendingNode(),
        ),
      ]);
    };
    expectTypeOf<Errors<typeof boundaryWithoutIdle>>().toEqualTypeOf<{
      readonly ERROR_async_source_idle_without_a_handler: 'users';
    }>();
    craftComponent('alwaysActiveNeedsNoIdle', function* () {
      const orders = yield* query('orders', {
        params: () => true as const,
        loader: async () => [{ id: 1 }],
      });
      return div([
        slotted(asyncStateNode(orders, { loading: note })),
        forNode(orders.settledValue, { track: (order) => order.id }, row).pipe(
          pendingNode(),
        ),
      ]);
    });
  });
  describe('busy and noFeedback', () => {
    const ordersOf = function* () {
      return yield* query('orders', {
        params: () => true as const,
        loader: async () => [{ id: 1 }],
      });
    };

    it('lets busy answer loading and reloading, and noFeedback answer a phase', () => {
      const _withBusy = function* () {
        const orders = yield* ordersOf();
        return div([
          asyncStateNode(orders, { busy: note }),
          forNode(orders.settledValue, { track: (o) => o.id }, row),
        ]);
      };
      expectTypeOf<Errors<typeof _withBusy>>().toEqualTypeOf<unknown>();

      const _withBusyOverride = function* () {
        const orders = yield* ordersOf();
        return div([
          asyncStateNode(orders, { busy: note, loading: note }),
          forNode(orders.settledValue, { track: (o) => o.id }, row),
        ]);
      };
      expectTypeOf<Errors<typeof _withBusyOverride>>().toEqualTypeOf<unknown>();

      const _withNoFeedback = function* () {
        const orders = yield* ordersOf();
        return div([
          asyncStateNode(orders, {
            loading: note,
            reloading: noFeedback('Les commandes restent valables.'),
          }),
          forNode(orders.settledValue, { track: (o) => o.id }, row),
        ]);
      };
      expectTypeOf<Errors<typeof _withNoFeedback>>().toEqualTypeOf<unknown>();

      const _withBusyNoFeedback = function* () {
        const orders = yield* ordersOf();
        return div([
          asyncStateNode(orders, { busy: noFeedback('Rien à signaler.') }),
          forNode(orders.settledValue, { track: (o) => o.id }, row),
        ]);
      };
      expectTypeOf<
        Errors<typeof _withBusyNoFeedback>
      >().toEqualTypeOf<unknown>();

      const _withArray = function* () {
        const orders = yield* ordersOf();
        const users = yield* query('users', {
          params: () => true as const,
          loader: async () => [{ id: 2 }],
        });
        return div([
          asyncStateNode([users, orders], { busy: note }),
          forNode(users.settledValue, { track: (u) => u.id }, row),
          forNode(orders.settledValue, { track: (o) => o.id }, row),
        ]);
      };
      expectTypeOf<Errors<typeof _withArray>>().toEqualTypeOf<unknown>();
    });

    it('still refuses what nothing answers', () => {
      const _nothing = function* () {
        const orders = yield* ordersOf();
        return div([
          asyncStateNode(orders, {}),
          forNode(orders.settledValue, { track: (o) => o.id }, row),
        ]);
      };
      expectTypeOf<Errors<typeof _nothing>>().toEqualTypeOf<{
        readonly ERROR_async_source_loading_without_a_handler: 'orders';
      }>();

      const _onlyLoading = function* () {
        const save = yield* mutation('save', {
          method: (id: number) => id,
          loader: async ({ params }) => [params],
        });
        const orders = yield* query(
          'orders',
          { params: () => true as const, loader: async () => [{ id: 1 }] },
          insertReactOnMutation(save, { reload: { onMutationResolved: true } }),
        );
        return div([
          asyncStateNode(save, { loading: note }),
          asyncStateNode(orders, { loading: note }),
          forNode(orders.settledValue, { track: (o) => o.id }, row),
        ]);
      };
      expectTypeOf<Errors<typeof _onlyLoading>>().toEqualTypeOf<{
        readonly ERROR_async_source_reloaded_without_a_reloading_handler: 'orders';
      }>();

      const _busyAnswersReload = function* () {
        const save = yield* mutation('save', {
          method: (id: number) => id,
          loader: async ({ params }) => [params],
        });
        const orders = yield* query(
          'orders',
          { params: () => true as const, loader: async () => [{ id: 1 }] },
          insertReactOnMutation(save, { reload: { onMutationResolved: true } }),
        );
        return div([
          asyncStateNode(save, { busy: note }),
          asyncStateNode(orders, { busy: note }),
          forNode(orders.settledValue, { track: (o) => o.id }, row),
        ]);
      };
      expectTypeOf<
        Errors<typeof _busyAnswersReload>
      >().toEqualTypeOf<unknown>();
    });

    it('requires a literal, non-empty reason', () => {
      const dynamic = 'x' as string;
      expect(() => {
        // @ts-expect-error an empty reason says nothing
        noFeedback('');
      }).toThrow('CRAFT_NO_FEEDBACK_REASON_REQUIRED');
      // @ts-expect-error the reason must be a literal
      expect(noFeedback(dynamic).reason).toBe('x');
      expectTypeOf(noFeedback('Pourquoi.').reason).toEqualTypeOf<'Pourquoi.'>();
    });
  });
});
