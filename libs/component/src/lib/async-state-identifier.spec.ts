// @vitest-environment jsdom
import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  asyncProcess,
  craftSignal,
  insertCancelOnLeave,
  insertPaginationPlaceholderData,
  insertQueryPipe,
  insertReloadOnFocus,
  mutation,
  query,
} from '@craft-ts/core';
import {
  asyncStateNode,
  CraftUnhandledPendingError,
  craftComponent,
  div,
  ifNode,
  span,
} from '../index';
import { renderCraftComponent } from './testing';
import { slotted } from './async-slot.fixture';

/**
 * What `asyncStateNode` does on a `query` with an `identifier`.
 *
 * With an `identifier`, each key keeps its own resource: a change of key does
 * not move an existing resource to `reloading`, it points the query at another
 * resource, which starts empty. These specs pin, handler by handler and with
 * the DOM each state leaves, what that means for the single responder.
 *
 * A query with an `identifier` publishes no settled source of its own: the
 * only settled sources it has are the ones `select(key)` hands out, and
 * `select` is `undefined` until the resource of that key exists. So every
 * state is observed with one `asyncStateNode` per key, mounted once its
 * resource exists, which is what a page has to do to answer a key at all.
 */

type Rows = { readonly label: string };

/** A loader that answers only when the test lets it, key by key. */
function gatedLoader() {
  const open = new Map<number, (rows: Rows) => void>();
  const started: number[] = [];
  return {
    started,
    loader: ({ params }: { params: number }) =>
      new Promise<Rows>((resolve) => {
        started.push(params);
        open.set(params, resolve);
      }),
    release: (page: number) => open.get(page)?.({ label: `rows${page}` }),
  };
}

/**
 * The handlers of one key, labelled, and recorded when they are called. No
 * `idle`: the resource `select(key)` hands out has a request by then, and the
 * template checker refuses an `idle` handler for a state it can never reach.
 */
function answers(key: string, called: Set<string>) {
  const answer = (state: string) => () => {
    called.add(`${state} ${key}`);
    return span(`[${state} ${key}]`);
  };
  return {
    loading: answer('loading'),
    reloading: answer('reloading'),
  };
}

describe('asyncStateNode on a query with an identifier', () => {
  it('publishes no settled source of its own: the query as a whole is refused, in every form of call', async () => {
    const page = craftSignal(1);
    const gate = gatedLoader();
    const called = new Set<string>();
    const app = craftComponent('identifierHasNoSettledSource', function* () {
      const rows = yield* query('rows', {
        params: () => page(),
        identifier: (value) => String(value),
        loader: gate.loader,
      });
      expectTypeOf(rows).not.toHaveProperty('settledValue');
      const grouped = yield* asyncProcess('grouped', {
        method: (id: string) => id,
        identifier: (id) => id,
        loader: async ({ params }) => ({ id: params }),
      });
      const saved = yield* mutation('saved', {
        method: (id: string) => id,
        identifier: (id) => id,
        loader: async ({ params }) => ({ id: params }),
      });
      expectTypeOf(grouped).not.toHaveProperty('settledValue');
      expectTypeOf(saved).not.toHaveProperty('settledValue');
      const handlers = answers('query', called);
      // Every way to hand over the whole query is a compile error, and the
      // same call must not be accepted at run time either: it used to answer
      // nothing, in no state, and say nothing about it.
      const refused = [
        // @ts-expect-error a query with an identifier has no settledValue
        () => slotted(asyncStateNode(rows, handlers)),
        // @ts-expect-error the array form takes the same sources
        () => slotted(asyncStateNode([rows], handlers)),
        // @ts-expect-error `observe` reads the same members
        () => slotted(asyncStateNode.observe(rows, handlers)),
        // @ts-expect-error `observe` in its array form
        () => slotted(asyncStateNode.observe([rows], handlers)),
        // @ts-expect-error one whole query among resources spoils the array
        () => slotted(asyncStateNode([rows.select('1')!, rows], handlers)),
        // @ts-expect-error a grouped process has no settledValue either
        () => slotted(asyncStateNode(grouped, handlers)),
        // @ts-expect-error nor a grouped mutation
        () => slotted(asyncStateNode(saved, handlers)),
      ];
      // The one form the array type used to let through: no source at all.
      const empty = [
        // @ts-expect-error an empty array answers nothing
        () => slotted(asyncStateNode([], handlers)),
        // @ts-expect-error nor does an empty `observe`
        () => slotted(asyncStateNode.observe([], handlers)),
      ];
      for (const call of empty) {
        expect(call).toThrow(/CRAFT_ASYNC_STATE_SOURCE_INVALID.*no source/s);
      }
      for (const call of refused) {
        expect(call).toThrow(
          /asyncStateNode.*resource with an identifier.*select\(key\).*ifNode/s,
        );
      }
      expect(called.size).toBe(0);
      return span(function* () {
        const one = rows.select('1');
        // The status is read on purpose before any key exists: the per-key
        // answers are the subject of the other specs, not of this refusal.
        const status = one?.status as unknown as
          | (() => Generator<never, string, unknown>)
          | undefined;
        return `key1 ${status ? yield* status() : 'absent'}`;
      });
    });
    const {
      nativeElement: el,
      destroy,
      flush,
    } = await renderCraftComponent(app);
    try {
      expect(el.textContent).toBe('key1 loading');
      gate.release(1);
      await flush();
      expect(el.textContent).toBe('key1 resolved');
    } finally {
      destroy();
    }
  });

  it('refuses select(key) of a key whose resource does not exist yet, and names the guard', async () => {
    const page = craftSignal(1);
    const gate = gatedLoader();
    const called = new Set<string>();
    const app = craftComponent('identifierAbsentKey', function* () {
      const rows = yield* query('rows', {
        params: () => page(),
        identifier: (value) => String(value),
        loader: gate.loader,
      });
      // `!` hides the `undefined` from the compiler: key 2 has no resource
      // until the page reaches it. What is left to say so is the run time.
      expect(rows.select('2')).toBeUndefined();
      expect(() =>
        slotted(asyncStateNode(rows.select('2')!, answers('2', called))),
      ).toThrow(/asyncStateNode.*received undefined.*select\(key\).*ifNode/s);
      return span('mounted');
    });
    const { nativeElement: el, destroy } = await renderCraftComponent(app);
    try {
      expect(el.textContent).toBe('mounted');
    } finally {
      destroy();
    }
  });

  it('answers loading, never reloading, when the key changes, and nothing when it comes back', async () => {
    const page = craftSignal(1);
    const gate = gatedLoader();
    const called = new Set<string>();
    const app = craftComponent('identifierKeyChange', function* () {
      const rows = yield* query('rows', {
        params: () => page(),
        identifier: (value) => String(value),
        loader: gate.loader,
      });
      const keyed = (key: string) =>
        ifNode(
          `key${key}Exists`,
          function* () {
            return rows.select(key) !== undefined;
          },
          () => {
            const resource = rows.select(key)!;
            return div([
              slotted(asyncStateNode(resource, answers(key, called))),
              span(function* () {
                return `data${key}=${(yield* resource.settledValue()).label} `;
              }),
            ]);
          },
        );
      return div([keyed('1'), keyed('2')]);
    });
    const {
      nativeElement: el,
      destroy,
      flush,
    } = await renderCraftComponent(app);
    try {
      // First load of key 1: loading. Key 2 is not asked for, it has no node.
      expect(el.textContent).toBe('[loading 1]');
      expect(gate.started).toEqual([1]);
      gate.release(1);
      await flush();
      expect(el.textContent).toBe('data1=rows1 ');

      // The key changes: the resource of key 2 is new and empty, so it is
      // `loading`. The resource of key 1 is untouched: nothing is refetched,
      // nothing is announced for it, and its rows stay where they were.
      page.set(2);
      await flush();
      expect(gate.started).toEqual([1, 2]);
      expect(el.textContent).toBe('data1=rows1 [loading 2]');
      gate.release(2);
      await flush();
      expect(el.textContent).toBe('data1=rows1 data2=rows2 ');

      // Back on a key that is already loaded: its rows are there at once and
      // no handler of any state is called for it.
      page.set(1);
      await flush();
      expect(gate.started).toEqual([1, 2]);
      expect(el.textContent).toBe('data1=rows1 data2=rows2 ');

      // The verdict: on this path `reloading` is never called.
      expect([...called].sort()).toEqual(['loading 1', 'loading 2']);
    } finally {
      destroy();
    }
  });

  it('empties the screen of the current page at every change of key: only loading answers, reloading is dead on this path', async () => {
    const page = craftSignal(1);
    const gate = gatedLoader();
    const called = new Set<string>();
    const app = craftComponent('identifierCurrentPageOnly', function* () {
      const rows = yield* query('rows', {
        params: () => page(),
        identifier: (value) => String(value),
        loader: gate.loader,
      });
      // The page on screen: the node and the rows of the key in the URL only.
      const current = (key: string) =>
        ifNode(
          `current${key}`,
          function* () {
            return page() === Number(key) && rows.select(key) !== undefined;
          },
          () => {
            const resource = rows.select(key)!;
            return div([
              slotted(asyncStateNode(resource, answers(key, called))),
              span(function* () {
                return `rows${key}=${(yield* resource.settledValue()).label}`;
              }),
            ]);
          },
        );
      return div([current('1'), current('2')]);
    });
    const {
      nativeElement: el,
      destroy,
      flush,
    } = await renderCraftComponent(app);
    try {
      expect(el.textContent).toBe('[loading 1]');
      gate.release(1);
      await flush();
      expect(el.textContent).toBe('rows1=rows1');

      // Next page: the rows of page 1 are gone, the screen shows the loading
      // answer alone. Nothing is previous data to a new resource, so this is
      // `loading` and not `reloading`.
      page.set(2);
      await flush();
      expect(el.textContent).toBe('[loading 2]');
      gate.release(2);
      await flush();
      expect(el.textContent).toBe('rows2=rows2');

      // Back to page 1, which holds its rows: they are there at once.
      page.set(1);
      await flush();
      expect(el.textContent).toBe('rows1=rows1');

      expect([...called].sort()).toEqual(['loading 1', 'loading 2']);
    } finally {
      destroy();
    }
  });

  it('reaches reloading only when the same key is fetched again', async () => {
    const page = craftSignal(1);
    const gate = gatedLoader();
    const called = new Set<string>();
    const app = craftComponent('identifierSameKeyReload', function* () {
      const rows = yield* query(
        'rows',
        {
          params: () => page(),
          identifier: (value) => String(value),
          loader: gate.loader,
        },
        insertReloadOnFocus,
      );
      return ifNode(
        'key1Exists',
        function* () {
          return rows.select('1') !== undefined;
        },
        () => {
          const resource = rows.select('1')!;
          return div([
            slotted(asyncStateNode(resource, answers('1', called))),
            span(function* () {
              return `data1=${(yield* resource.settledValue()).label}`;
            }),
          ]);
        },
      );
    });
    const {
      nativeElement: el,
      destroy,
      flush,
    } = await renderCraftComponent(app);
    try {
      expect(el.textContent).toBe('[loading 1]');
      gate.release(1);
      await flush();
      expect(el.textContent).toBe('data1=rows1');

      // The same key is fetched again: the value stays and `reloading` shows.
      window.dispatchEvent(new Event('focus'));
      await flush();
      expect(gate.started).toEqual([1, 1]);
      expect(el.textContent).toBe('[reloading 1]data1=rows1');
      gate.release(1);
      await flush();
      expect(el.textContent).toBe('data1=rows1');
      expect([...called].sort()).toEqual(['loading 1', 'reloading 1']);
    } finally {
      destroy();
    }
  });
});

describe('asyncStateNode on a query with an identifier and insertPaginationPlaceholderData', () => {
  it('keeps the previous rows on screen through the change of key, with no handler at all for the page on screen', async () => {
    const page = craftSignal(1);
    const gate = gatedLoader();
    const called = new Set<string>();
    const app = craftComponent('identifierPlaceholder', function* () {
      const rows = yield* query(
        'rows',
        {
          params: () => page(),
          identifier: (value) => String(value),
          loader: gate.loader,
        },
        insertPaginationPlaceholderData({ initialValue: { label: 'initial' } }),
      );
      const keyed = (key: string) =>
        ifNode(
          `key${key}Exists`,
          function* () {
            return rows.select(key) !== undefined;
          },
          () => {
            const resource = rows.select(key)!;
            return div([
              slotted(asyncStateNode(resource, answers(key, called))),
              span(function* () {
                return `data${key}=${(yield* resource.settledValue()).label} `;
              }),
            ]);
          },
        );
      return div([
        // What the user sees. Nothing here answers `loading` for the page on
        // screen: no asyncStateNode, no pendingNode. The template compiles
        // (the source is declared replaced) and renders.
        span(function* () {
          return `shown=${(yield* rows.currentPageData()).label} `;
        }),
        span(function* () {
          return `status=${yield* rows.currentPageStatus()} `;
        }),
        span(function* () {
          return `placeholder=${yield* rows.isPlaceHolderData()} `;
        }),
        // Probes: what the resource of each key reports on its own.
        keyed('1'),
        keyed('2'),
      ]);
    });
    const {
      nativeElement: el,
      destroy,
      flush,
    } = await renderCraftComponent(app);
    try {
      // First load: the page has no rows yet, `initialValue` stands in.
      expect(el.textContent).toBe(
        'shown=initial status=loading placeholder=false [loading 1]',
      );
      gate.release(1);
      await flush();
      expect(el.textContent).toBe(
        'shown=rows1 status=resolved placeholder=false data1=rows1 ',
      );

      // The key changes: the screen keeps the rows of page 1, flagged as
      // placeholder, while page 2 loads. The `loading` handler of the NEW
      // resource is still called: the placeholder fills the screen, it does
      // not silence the resource.
      page.set(2);
      await flush();
      expect(gate.started).toEqual([1, 2]);
      expect(el.textContent).toBe(
        'shown=rows1 status=loading placeholder=true data1=rows1 [loading 2]',
      );
      gate.release(2);
      await flush();
      expect(el.textContent).toBe(
        'shown=rows2 status=resolved placeholder=false data1=rows1 data2=rows2 ',
      );

      // Back on page 1, already loaded: its rows are shown at once.
      page.set(1);
      await flush();
      expect(gate.started).toEqual([1, 2]);
      expect(el.textContent).toBe(
        'shown=rows1 status=resolved placeholder=false data1=rows1 data2=rows2 ',
      );

      // `reloading` is not called on this path either.
      expect([...called].sort()).toEqual(['loading 1', 'loading 2']);
    } finally {
      destroy();
    }
  });

  it('answers through currentPageStatus as a derived source, not as a settled source', () => {
    // Never mounted: this only has to compile, and to fail to compile where
    // the comment says it does.
    craftComponent('identifierPlaceholderStatusIsNotASource', function* () {
      const rows = yield* query(
        'rows',
        {
          params: () => 1,
          identifier: (value) => String(value),
          loader: async () => ({ label: 'rows' }) as Rows,
        },
        insertPaginationPlaceholderData({ initialValue: { label: '' } }),
      );
      expectTypeOf(rows.currentPageStatus).not.toHaveProperty('settledValue');
      // currentPageStatus is a computed derived from the query: a derived
      // source, it follows the phase of `rows`.
      slotted(
        asyncStateNode(rows.currentPageStatus, { loading: () => span('…') }),
      );
      return div([]);
    });
  });
});

describe('asyncStateNode on a query with an identifier and insertCancelOnLeave', () => {
  it('answers loading again when a key left before its first answer is selected again', async () => {
    const page = craftSignal(1);
    const gate = gatedLoader();
    const called = new Set<string>();
    const app = craftComponent('identifierCancelOnLeave', function* () {
      const rows = yield* query(
        'rows',
        {
          params: () => page(),
          identifier: (value) => String(value),
          loader: gate.loader,
        },
        insertCancelOnLeave(),
      );
      const current = (key: string) =>
        ifNode(
          `current${key}`,
          function* () {
            return page() === Number(key) && rows.select(key) !== undefined;
          },
          () => {
            const resource = rows.select(key)!;
            return div([
              slotted(asyncStateNode(resource, answers(key, called))),
              span(function* () {
                return `rows${key}=${(yield* resource.settledValue()).label}`;
              }),
            ]);
          },
        );
      return div([current('1'), current('2')]);
    });
    const {
      nativeElement: el,
      destroy,
      flush,
    } = await renderCraftComponent(app);
    try {
      expect(el.textContent).toBe('[loading 1]');

      // Page 1 is left before it answered: its request is dropped. Page 2 is
      // a new resource, `loading` as it always is.
      page.set(2);
      await flush();
      expect(el.textContent).toBe('[loading 2]');
      gate.release(2);
      await flush();
      expect(el.textContent).toBe('rows2=rows2');

      // Back on page 1: it asks again, so the node answers `loading` instead
      // of leaving an empty page behind, and then shows the rows.
      page.set(1);
      await flush();
      expect(gate.started).toEqual([1, 2, 1]);
      expect(el.textContent).toBe('[loading 1]');
      gate.release(1);
      await flush();
      expect(el.textContent).toBe('rows1=rows1');

      expect([...called].sort()).toEqual(['loading 1', 'loading 2']);
    } finally {
      destroy();
    }
  });

  it('leaves a node that outlives the turn of its key with an idle it cannot answer', async () => {
    const page = craftSignal(1);
    const gate = gatedLoader();
    const called = new Set<string>();
    const app = craftComponent('identifierCancelOnLeaveOutlived', function* () {
      const rows = yield* query(
        'rows',
        {
          params: () => page(),
          identifier: (value) => String(value),
          loader: gate.loader,
        },
        insertCancelOnLeave(),
      );
      // Mounted as soon as the resource of key 1 exists, and never unmounted:
      // not the page on screen, a node that outlives the turn of its key.
      return ifNode(
        'key1Exists',
        function* () {
          return rows.select('1') !== undefined;
        },
        () => {
          const resource = rows.select('1')!;
          return div([
            slotted(asyncStateNode(resource, answers('1', called))),
            span(function* () {
              return `data1=${(yield* resource.settledValue()).label}`;
            }),
          ]);
        },
      );
    });
    const { nativeElement: el, destroy } = await renderCraftComponent(app);
    try {
      expect(el.textContent).toBe('[loading 1]');
      // Key 1 is left before its answer: it is `idle` and empty. The source
      // is typed never idle (it has a request by the time `select` hands it
      // out), so no `idle` handler is accepted for it: answer a key while it
      // is the current one, as the specs above do, with an `ifNode` on it.
      expect(() => page.set(2)).toThrow(CraftUnhandledPendingError);
    } finally {
      destroy();
    }
  });

  it('keeps refusing the whole query as a source, and still takes select(key)', async () => {
    const page = craftSignal(1);
    const gate = gatedLoader();
    const called = new Set<string>();
    const app = craftComponent('identifierCancelOnLeaveSource', function* () {
      const rows = yield* query(
        'rows',
        {
          params: () => page(),
          identifier: (value) => String(value),
          loader: gate.loader,
        },
        insertCancelOnLeave(),
      );
      expect(() =>
        // @ts-expect-error a query with an identifier has no settledValue
        slotted(asyncStateNode(rows, answers('query', called))),
      ).toThrow(
        /CRAFT_ASYNC_STATE_SOURCE_INVALID.*resource with an identifier.*select\(key\).*ifNode/s,
      );
      expect(() =>
        slotted(asyncStateNode(rows.select('2')!, answers('2', called))),
      ).toThrow(/CRAFT_ASYNC_STATE_SOURCE_INVALID.*received undefined/s);
      expect(() =>
        slotted(asyncStateNode(rows.select('1')!, answers('1', called))),
      ).not.toThrow();
      return span('mounted');
    });
    const { nativeElement: el, destroy } = await renderCraftComponent(app);
    try {
      expect(el.textContent).toBe('mounted');
    } finally {
      destroy();
    }
  });

  it('keeps the previous rows on screen through a leave and a return, with no handler for the page on screen', async () => {
    const page = craftSignal(1);
    const gate = gatedLoader();
    const app = craftComponent(
      'identifierCancelOnLeavePlaceholder',
      function* () {
        const rows = yield* query(
          'rows',
          {
            params: () => page(),
            identifier: (value) => String(value),
            loader: gate.loader,
          },
          insertQueryPipe(
            insertCancelOnLeave(),
            insertPaginationPlaceholderData({
              initialValue: { label: 'initial' },
            }),
          ),
        );
        return div([
          span(function* () {
            return `shown=${(yield* rows.currentPageData()).label} `;
          }),
          span(function* () {
            return `status=${yield* rows.currentPageStatus()} `;
          }),
          span(function* () {
            return `placeholder=${yield* rows.isPlaceHolderData()}`;
          }),
        ]);
      },
    );
    const {
      nativeElement: el,
      destroy,
      flush,
    } = await renderCraftComponent(app);
    try {
      gate.release(1);
      await flush();
      expect(el.textContent).toBe(
        'shown=rows1 status=resolved placeholder=false',
      );

      page.set(2);
      page.set(3);
      await flush();
      expect(el.textContent).toBe(
        'shown=rows1 status=loading placeholder=true',
      );
      gate.release(3);
      await flush();
      expect(el.textContent).toBe(
        'shown=rows3 status=resolved placeholder=false',
      );

      // Page 2 was left before it answered: it asks again, and page 3 stays.
      page.set(2);
      await flush();
      expect(gate.started).toEqual([1, 2, 3, 2]);
      expect(el.textContent).toBe(
        'shown=rows3 status=loading placeholder=true',
      );
      gate.release(2);
      await flush();
      expect(el.textContent).toBe(
        'shown=rows2 status=resolved placeholder=false',
      );
    } finally {
      destroy();
    }
  });
});
