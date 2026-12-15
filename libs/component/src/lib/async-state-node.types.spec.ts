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
import { describe, expectTypeOf, it } from 'vitest';
import {
  asyncStateNode,
  button,
  catchNode,
  craftComponent,
  div,
  forNode,
  header,
  ifNode,
  p,
  pendingNode,
  span,
} from '../index';
import type { ComponentTemplateErrors } from './component';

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
          asyncStateNode(users, {
            idle: note,
            loading: note,
            exception: { USERS_FORBIDDEN: () => p('forbidden') },
          }),
        ]),
        forNode(users.settledValue, { track: (user) => user.id }, row),
      ]);
    };
    expectTypeOf<Errors<typeof everyState>>().toEqualTypeOf<unknown>();
    craftComponent('everyState', everyState);
  });

  it('combines handlers state by state with a pendingNode', () => {
    craftComponent('mixed', function* () {
      const users = yield* query('users', {
        params: () => userId(),
        loader: async ({ params }) => [{ id: params }],
      });
      return div([
        header([asyncStateNode(users, { idle: note })]),
        // loading is answered here, idle above
        forNode(users.settledValue, { track: (user) => user.id }, row).pipe(
          pendingNode({ fallback: note }),
        ),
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
        header([asyncStateNode(users, { loading: note })]),
        forNode(users.settledValue, { track: (user) => user.id }, row),
      ]);
    };
    expectTypeOf<Errors<typeof missingIdle>>().toEqualTypeOf<{
      readonly ERROR_async_source_idle_without_a_handler: 'users';
    }>();

    const missingLoading = function* () {
      const orders = yield* query('orders', {
        params: () => true,
        loader: async () => [{ id: 1 }],
      });
      return div([
        header([asyncStateNode(orders, {})]),
        forNode(orders.settledValue, { track: (order) => order.id }, row),
      ]);
    };
    expectTypeOf<Errors<typeof missingLoading>>().toEqualTypeOf<{
      readonly ERROR_async_source_rendered_outside_a_pendingNode: 'orders';
    }>();

    const missingException = function* () {
      const users = yield* query('users', {
        params: () => true,
        loader: async () =>
          Math.random() > 0.5
            ? craftException({ _tag: 'USERS_FORBIDDEN' })
            : [{ id: 1 }],
      });
      return div([
        header([asyncStateNode(users, { loading: note })]),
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
        params: () => true,
        loader: async () =>
          Math.random() > 0.5
            ? craftException({ _tag: 'A' })
            : Math.random() > 0.5
              ? craftException({ _tag: 'B' })
              : [{ id: 1 }],
      });
      return div([
        asyncStateNode(users, {
          loading: note,
          exception: { A: note, B: note },
        }),
        forNode(users.settledValue, { track: (user) => user.id }, row),
      ]);
    });
    void function* () {
      const users = yield* query('users', {
        params: () => true,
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
        params: () => true,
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
        params: () => true,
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
        params: () => true,
        loader: async () => [{ id: 1 }],
      });
      return div([
        header([asyncStateNode(orders, { loading: note })]),
        forNode(orders.settledValue, { track: (order) => order.id }, row).pipe(
          pendingNode({ fallback: note }),
        ),
      ]);
    };
    expectTypeOf<Errors<typeof nodeAndBoundary>>().toEqualTypeOf<{
      readonly ERROR_async_state_handled_twice: 'orders:loading';
    }>();

    const twoNodesOtherStates = function* () {
      const users = yield* query('users', {
        params: () => userId(),
        loader: async ({ params }) => [{ id: params }],
      });
      return div([
        header([asyncStateNode(users, { loading: note })]),
        div([asyncStateNode(users, { idle: note })]),
        forNode(users.settledValue, { track: (user) => user.id }, row),
      ]);
    };
    expectTypeOf<Errors<typeof twoNodesOtherStates>>().toEqualTypeOf<unknown>();
  });

  it('refuses an exception answered twice', () => {
    const nodeAndCatch = function* () {
      const users = yield* query('users', {
        params: () => true,
        loader: async () =>
          Math.random() > 0.5 ? craftException({ _tag: 'A' }) : [{ id: 1 }],
      });
      return div([
        asyncStateNode(users, { exception: { A: note } }),
        forNode(users.settledValue, { track: (user) => user.id }, row)
          .pipe(pendingNode({ fallback: note }))
          .pipe(catchNode.exhaustive({ A: note })),
      ]);
    };
    expectTypeOf<Errors<typeof nodeAndCatch>>().toEqualTypeOf<{
      readonly ERROR_async_state_exception_handled_twice: 'A';
    }>();
  });

  it('refuses a handler for a source this template does not render', () => {
    const notRendered = function* () {
      const orders = yield* query('orders', {
        params: () => true,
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
        params: () => true,
        loader: async () => [{ id: 1 }],
      });
      return div([
        asyncStateNode.observe(orders, { loading: note }),
        forNode(orders.settledValue, { track: (order) => order.id }, row),
      ]);
    };
    expectTypeOf<Errors<typeof observeDoesNotAnswer>>().toEqualTypeOf<{
      readonly ERROR_async_source_rendered_outside_a_pendingNode: 'orders';
    }>();
  });

  it('answers several sources with one shared handler set', () => {
    craftComponent('array', function* () {
      const orders = yield* query('orders', {
        params: () => true,
        loader: async () => [{ id: 1 }],
      });
      const users = yield* query('users', {
        params: () => true,
        loader: async () => [{ id: 2 }],
      });
      return div([
        asyncStateNode([users, orders], { loading: note }),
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
        params: () => true,
        loader: async () => [1],
      });
      return div([
        ifNode(
          'visible',
          function* () {
            return false;
          },
          () => asyncStateNode(users, { loading: note }),
        ),
        forNode(users.settledValue, { track: (id) => id }, row),
      ]);
    };
    const loop = function* () {
      const users = yield* query('users', {
        params: () => true,
        loader: async () => [1],
      });
      return div([
        forNode([] as number[], { track: (id) => id }, () =>
          asyncStateNode(users, { loading: note }),
        ),
        forNode(users.settledValue, { track: (id) => id }, row),
      ]);
    };
    const empty = function* () {
      const users = yield* query('users', {
        params: () => true,
        loader: async () => [1],
      });
      return forNode(
        users.settledValue,
        {
          track: (id) => id,
          empty: () => asyncStateNode(users, { loading: note }),
        },
        row,
      );
    };
    type Missing = {
      readonly ERROR_async_source_rendered_outside_a_pendingNode: 'users';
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
        params: () => true,
        loader: async () => (userId() ? craftException({ _tag: 'FAIL' }) : [1]),
      });
      const branch = () =>
        div([
          asyncStateNode(users, { loading: note, exception: { FAIL: note } }),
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
        params: () => true,
        loader: async () => [1],
      });
      return div([
        asyncStateNode(users, { loading: note }),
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
      const users = yield* query('users', { params: () => true, loader });
      const orders = yield* query('orders', { params: () => true, loader });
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
      const users = yield* query('users', { params: () => true, loader });
      const orders = yield* query('orders', { params: () => true, loader });
      return div([
        asyncStateNode(users, { loading: note, exception: { OFFLINE: note } }),
        asyncStateNode(orders, { loading: note }),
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
        params: () => true,
        loader: async () =>
          userId() ? craftException({ _tag: 'FORBIDDEN' }) : [1],
      });
      const orders = yield* query('orders', {
        params: () => true,
        loader: async () =>
          userId() ? craftException({ _tag: 'OFFLINE' }) : [1],
      });
      const combined = yield* craftComputed('combined', function* () {
        return [...(yield* settled(users)), ...(yield* settled(orders))];
      });
      return div([
        asyncStateNode(users, {
          loading: note,
          exception: { FORBIDDEN: note },
        }),
        asyncStateNode(orders, { loading: note, exception: { OFFLINE: note } }),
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
          params: () => true,
          loader: async () =>
            userId() ? craftException({ _tag: 'REFUSED' }) : [1],
        },
        insertReactOnMutation(save, { optimisticUpdate: () => [] }),
      );
      const rows = forNode(list.settledValue, { track: (id) => id }, row)
        .pipe(pendingNode({ fallback: note }))
        .pipe(catchNode.exhaustive({ REFUSED: note }));
      const result = () =>
        forNode(save.settledValue, { track: (id) => id }, row)
          .pipe(pendingNode({ fallback: note, idle: note }))
          .pipe(catchNode.exhaustive({ REFUSED: note }));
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
            asyncStateNode(save, {
              loading: note,
              exception: { REFUSED: note },
            }),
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
        asyncStateNode(save, { loading: note, idle: () => [] }),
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
        asyncStateNode(users, { idle: note, loading: note }),
        ifNode(open, () => span(count)),
      ]);
    });
    const missing = function* () {
      const { users, count, open } = yield* AsyncStateView();
      return div([
        asyncStateNode(users, { loading: note }),
        ifNode(open, () => span(count)),
      ]);
    };
    expectTypeOf<Errors<typeof missing>>().toEqualTypeOf<{
      readonly ERROR_async_source_idle_without_a_handler: 'users';
    }>();
  });

  it('adds idle to the existing boundaries', () => {
    craftComponent('boundaryOnly', function* () {
      const users = yield* query('users', {
        params: () => userId(),
        loader: async ({ params }) => [{ id: params }],
      });
      return forNode(
        users.settledValue,
        { track: (user) => user.id },
        row,
      ).pipe(pendingNode({ fallback: note, idle: note }));
    });
    const boundaryWithoutIdle = function* () {
      const users = yield* query('users', {
        params: () => userId(),
        loader: async ({ params }) => [{ id: params }],
      });
      return forNode(
        users.settledValue,
        { track: (user) => user.id },
        row,
      ).pipe(pendingNode({ fallback: note }));
    };
    expectTypeOf<Errors<typeof boundaryWithoutIdle>>().toEqualTypeOf<{
      readonly ERROR_async_source_idle_without_a_handler: 'users';
    }>();
    craftComponent('exhaustiveObjectIdle', function* () {
      const users = yield* query('users', {
        params: () => userId(),
        loader: async ({ params }) => [{ id: params }],
      });
      return forNode(
        users.settledValue,
        { track: (user) => user.id },
        row,
      ).pipe(pendingNode.exhaustive({ users: { pending: note, idle: note } }));
    });
    craftComponent('alwaysActiveNeedsNoIdle', function* () {
      const orders = yield* query('orders', {
        params: () => true,
        loader: async () => [{ id: 1 }],
      });
      return forNode(
        orders.settledValue,
        { track: (order) => order.id },
        row,
      ).pipe(pendingNode({ fallback: note }));
    });
  });
});
