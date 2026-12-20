import {
  craftEntityCache,
  craftException,
  craftService,
  insertEntityCache,
  insertQueryPipe,
  insertReloadInterval,
  insertPaginationPlaceholderData,
  query,
} from '@craft-ts/core';
import { describe, expectTypeOf, it } from 'vitest';
import {
  asyncStateNode,
  catchNode,
  craftComponent,
  div,
  footer,
  forNode,
  header,
  ifNode,
  p,
  pendingNode,
  span,
} from '../index';
import type { ComponentTemplateErrors } from './component';
import { slotted } from './async-slot.fixture';

type Errors<Template> = ComponentTemplateErrors<Template>;
const row = () => span('row');
const note = () => p('…');
const loaderA = async () =>
  Math.random() > 0.5 ? craftException({ _tag: 'A' }) : [{ id: 1 }];
const loaderOk = async () => [{ id: 1 }];

/**
 * `asyncStateNode` is the only node that answers a state. `pendingNode` is a
 * suspension boundary without slots: what a template once refused slot by slot
 * (B2) has no way to be written any more, and what the boundary hides can no
 * longer hold the answer of another source (B1).
 */
describe('single responder: a boundary answers nothing (B2)', () => {
  it('has no fallback, reloading or idle slot to get wrong', () => {
    craftComponent('noSlots', function* () {
      const users = yield* query('users', {
        params: () => true as const,
        loader: loaderOk,
      });
      return div([
        slotted(asyncStateNode(users, { loading: note })),
        forNode(users.settledValue, { track: (u) => u.id }, row).pipe(
          // @ts-expect-error a boundary has no fallback: asyncStateNode answers
          pendingNode({ fallback: note }),
        ),
      ]);
    });
    craftComponent('noIdle', function* () {
      const users = yield* query('users', {
        params: () => true as const,
        loader: loaderOk,
      });
      return div([
        slotted(asyncStateNode(users, { loading: note })),
        forNode(users.settledValue, { track: (u) => u.id }, row).pipe(
          // @ts-expect-error a boundary has no idle slot
          pendingNode({ idle: note }),
        ),
      ]);
    });
    craftComponent('noReloading', function* () {
      const users = yield* query('users', {
        params: () => true as const,
        loader: loaderOk,
      });
      return div([
        slotted(asyncStateNode(users, { loading: note })),
        forNode(users.settledValue, { track: (u) => u.id }, row).pipe(
          // @ts-expect-error a boundary has no reloading slot
          pendingNode({ reloading: note }),
        ),
      ]);
    });
  });

  it('has no per-source forms', () => {
    craftComponent('noForms', function* () {
      const users = yield* query('users', {
        params: () => true as const,
        loader: loaderOk,
      });
      return div([
        slotted(asyncStateNode(users, { loading: note })),
        forNode(users.settledValue, { track: (u) => u.id }, row).pipe(
          // @ts-expect-error a boundary is not a responder
          pendingNode.exhaustive({ users: { pending: note, idle: note } }),
        ),
        forNode(users.settledValue, { track: (u) => u.id }, row).pipe(
          // @ts-expect-error a boundary is not a responder
          pendingNode.only({ users: { pending: note, idle: note } }),
        ),
        forNode(users.settledValue, { track: (u) => u.id }, row).pipe(
          // @ts-expect-error a boundary is not a responder
          pendingNode.shared(note),
        ),
      ]);
    });
  });

  it('leaves the obligations to the one node that answers them', () => {
    const _unanswered = function* () {
      const users = yield* query('users', {
        params: () => true as const,
        loader: loaderOk,
      });
      return div([
        forNode(users.settledValue, { track: (u) => u.id }, row).pipe(
          pendingNode(),
        ),
      ]);
    };
    expectTypeOf<Errors<typeof _unanswered>>().toEqualTypeOf<{
      readonly ERROR_async_source_loading_without_a_handler: 'users';
    }>();

    const _answered = function* () {
      const users = yield* query('users', {
        params: () => true as const,
        loader: loaderOk,
      });
      return div([
        asyncStateNode(users, { loading: note }),
        forNode(users.settledValue, { track: (u) => u.id }, row).pipe(
          pendingNode(),
        ),
      ]);
    };
    expectTypeOf<Errors<typeof _answered>>().toEqualTypeOf<unknown>();
  });
});

describe('single responder: a hidden answer is refused (B1)', () => {
  it('refuses an asyncStateNode inside the subtree a boundary detaches', () => {
    const _detached = function* () {
      const users = yield* query('users', {
        params: () => true as const,
        loader: loaderA,
      });
      const orders = yield* query('orders', {
        params: () => true as const,
        loader: loaderOk,
      });
      return div([
        asyncStateNode(orders, { loading: note }),
        div([
          header([
            asyncStateNode(users, { loading: note, exception: { A: note } }),
          ]),
          forNode(users.settledValue, { track: (u) => u.id }, row),
          forNode(orders.settledValue, { track: (o) => o.id }, row),
        ]).pipe(pendingNode()),
      ]);
    };
    expectTypeOf<Errors<typeof _detached>>().toEqualTypeOf<{
      readonly ERROR_async_state_answered_inside_a_pendingNode:
        | 'users:loading'
        | 'users:exception:A';
    }>();
  });
});

describe('single responder: one answer per source and state (B3)', () => {
  it('refuses the same state answered in two sibling divs', () => {
    const _siblings = function* () {
      const users = yield* query('users', {
        params: () => true as const,
        loader: loaderOk,
      });
      return div([
        div([asyncStateNode(users, { loading: note })]),
        div([asyncStateNode(users, { loading: note })]),
        forNode(users.settledValue, { track: (u) => u.id }, row),
      ]);
    };
    expectTypeOf<Errors<typeof _siblings>>().toEqualTypeOf<{
      readonly ERROR_async_state_handled_twice: 'users:loading';
    }>();
  });

  it('refuses two sibling divs answering while a catchNode covers the read', () => {
    const _siblingsWithCatch = function* () {
      const users = yield* query('users', {
        params: () => true as const,
        loader: loaderA,
      });
      return div([
        div([asyncStateNode(users, { loading: note })]),
        div([asyncStateNode(users, { loading: note })]),
        forNode(users.settledValue, { track: (u) => u.id }, row).pipe(
          catchNode.exhaustive({ A: note }),
        ),
      ]);
    };
    expectTypeOf<Errors<typeof _siblingsWithCatch>>().toEqualTypeOf<{
      readonly ERROR_async_state_handled_twice: 'users:loading';
    }>();
  });

  it('refuses the same state answered in a header and a footer', () => {
    const _headerFooter = function* () {
      const users = yield* query('users', {
        params: () => true as const,
        loader: loaderOk,
      });
      return div([
        header([asyncStateNode(users, { loading: note })]),
        footer([asyncStateNode(users, { loading: note })]),
        forNode(users.settledValue, { track: (u) => u.id }, row),
      ]);
    };
    expectTypeOf<Errors<typeof _headerFooter>>().toEqualTypeOf<{
      readonly ERROR_async_state_handled_twice: 'users:loading';
    }>();
  });

  it('refuses nodes produced by a map, which can repeat an answer', () => {
    const _mapped = function* () {
      const users = yield* query('users', {
        params: () => true as const,
        loader: loaderOk,
      });
      const nodes = [1, 2].map(() => asyncStateNode(users, { loading: note }));
      return div([
        div(nodes),
        forNode(users.settledValue, { track: (u) => u.id }, row),
      ]);
    };
    expectTypeOf<Errors<typeof _mapped>>().toEqualTypeOf<{
      readonly ERROR_async_state_handled_twice: 'users:loading';
    }>();
  });
});

describe('single responder: reloadException is checked like exception', () => {
  it('refuses a code the source never raises', () => {
    craftComponent('reloadExtra', function* () {
      const users = yield* query('users', {
        params: () => true as const,
        loader: loaderA,
      });
      return div([
        slotted(
          asyncStateNode(
            users,
            // @ts-expect-error ZZZ is not an exception code of users
            {
              loading: note,
              exception: { A: note },
              reloadException: { A: note, ZZZ: note },
            },
          ),
        ),
        forNode(users.settledValue, { track: (u) => u.id }, row),
      ]);
    });
  });
});

describe('single responder: replacement data answers loading by itself', () => {
  it('demands no loading handler, but still demands the exceptions', () => {
    const _replaced = function* () {
      const users = yield* query(
        'users',
        {
          params: () => 1,
          identifier: (page: number) => `${page}`,
          loader: loaderOk,
        },
        insertPaginationPlaceholderData({ initialValue: [{ id: 0 }] }),
      );
      return div([
        span(users.currentPageStatus),
        forNode(users.currentPageData, { track: (u) => u.id }, row),
      ]);
    };
    expectTypeOf<Errors<typeof _replaced>>().toEqualTypeOf<unknown>();

    const _failing = function* () {
      const users = yield* query(
        'users',
        {
          params: () => 1,
          identifier: (page: number) => `${page}`,
          loader: loaderA,
        },
        insertPaginationPlaceholderData({ initialValue: [{ id: 0 }] }),
      );
      return div([
        span(users.currentPageStatus),
        forNode(users.currentPageData, { track: (u) => u.id }, row),
      ]);
    };
    expectTypeOf<Errors<typeof _failing>>().toEqualTypeOf<{
      readonly ERROR_settled_read_exception_not_caught_by_a_catchNode: 'A';
    }>();
  });
});

describe('single responder: a seeded entity answers loading, not the exceptions', () => {
  const { Rows } = craftService(
    { name: 'Rows', providedIn: 'toProvide' },
    function* () {
      yield* craftEntityCache<{ id: number }>('rows', { id: (row) => row.id });
    },
  );
  const loadRow = async () => ({ id: 1 });
  const loadRowOrFail = async () =>
    Math.random() > 0.5 ? craftException({ _tag: 'A' }) : { id: 1 };

  it('demands no loading handler for the entity', () => {
    const _seeded = function* () {
      const row = yield* query(
        'row',
        { params: () => 1, loader: loadRow },
        insertEntityCache(Rows, { entity: ({ params }) => params }),
      );
      return div([ifNode(row.entity, () => span('known'))]);
    };
    expectTypeOf<Errors<typeof _seeded>>().toEqualTypeOf<unknown>();
  });

  it('still demands the exception codes of its query, like the placeholder of a page', () => {
    // The seed answers `loading`, never an exception: the query may fail while
    // the cached version is on screen, so a template that binds `entity` must
    // answer the codes of its query.
    const _entityAlone = function* () {
      const row = yield* query(
        'row',
        { params: () => 1, loader: loadRowOrFail },
        insertEntityCache(Rows, { entity: ({ params }) => params }),
      );
      return div([ifNode(row.entity, () => span('known'))]);
    };
    expectTypeOf<Errors<typeof _entityAlone>>().toEqualTypeOf<{
      readonly ERROR_settled_read_exception_not_caught_by_a_catchNode: 'A';
    }>();

    // Inside an `insertQueryPipe` the codes reach `entity` too; only the name
    // of the query does not (see the spec of the insertion).
    const _piped = function* () {
      const row = yield* query(
        'row',
        { params: () => 1, loader: loadRowOrFail },
        insertQueryPipe(
          insertReloadInterval(1000),
          insertEntityCache(Rows, { entity: ({ params }) => params }),
        ),
      );
      return div([ifNode(row.entity, () => span('known'))]);
    };
    expectTypeOf<Errors<typeof _piped>>().toEqualTypeOf<{
      readonly ERROR_settled_read_exception_not_caught_by_a_catchNode: 'A';
    }>();

    // A query with an identifier takes the same insertion.
    const _byId = function* () {
      const rows = yield* query(
        'row',
        {
          params: () => 1,
          identifier: (id: number) => `${id}`,
          loader: loadRowOrFail,
        },
        insertEntityCache(Rows, { entity: ({ params }) => params }),
      );
      return div([ifNode(rows.entity, () => span('known'))]);
    };
    expectTypeOf<Errors<typeof _byId>>().toEqualTypeOf<{
      readonly ERROR_settled_read_exception_not_caught_by_a_catchNode: 'A';
    }>();

    const _answered = function* () {
      const row = yield* query(
        'row',
        { params: () => 1, loader: loadRowOrFail },
        insertEntityCache(Rows, { entity: ({ params }) => params }),
      );
      return div([
        asyncStateNode(row, { exception: { A: () => span('down') } }),
        ifNode(row.entity, () => span('known')),
      ]);
    };
    expectTypeOf<Errors<typeof _answered>>().toEqualTypeOf<unknown>();

    const _settledToo = function* () {
      const row = yield* query(
        'row',
        { params: () => 1, loader: loadRowOrFail },
        insertEntityCache(Rows, { entity: ({ params }) => params }),
      );
      return div([
        ifNode(row.entity, () => span('known')),
        ifNode(row.settledValue, () => span('settled')),
      ]);
    };
    expectTypeOf<Errors<typeof _settledToo>>().toMatchObjectType<{
      readonly ERROR_async_source_loading_without_a_handler: 'row';
      readonly ERROR_settled_read_exception_not_caught_by_a_catchNode: 'A';
    }>();
  });
});
