// @vitest-environment jsdom
import { asyncProcess } from './async-process';
import { craftException } from './craft-exception';
import type { CraftExposeRequest } from './craft-primitive-gen';
import { craftMethod } from './craft-method';
import { craftPipe } from './craft-pipe';
import { craftUnique } from './craft-unique';
import { craftUse } from './craft-use';
import { CraftTestBed } from './host/craft-test-bed';
import { insertPersisted } from './insert-persisted';
import { insertQueryCache } from './insert-query-cache';
import {
  LocalStoragePersister,
  provideLocalStoragePersister,
  provideStoragePersister,
} from './storage-persister.service';
import {
  insertMutationPipe,
  insertQueryPipe,
  insertStatePipe,
} from './insert-typed-pipes';
import { mutation } from './mutation';
import { query } from './query';
import type {
  InsertionParams,
  ResourceExceptionConstraints,
} from './query.core';
import type { YieldableReactiveValue } from './reactive-read';
import { state } from './state';

const id = () => craftUnique({ storeName: 'types', key: 'k' });
const loader = async () => ({ v: 1 });
const method = (value: string) => value;
const noop = function* () {};

describe('insertPersisted and insertQueryCache typing', () => {
  it('each refuses the primitives of the other', () => {
    // never called: types only
    () => {
      state('s', 1, insertPersisted(id()));
      mutation('m', { method, loader }, insertPersisted(id()));
      asyncProcess('a', { method, loader }, insertPersisted(id()));
      asyncProcess('p', { params: () => 'a', loader }, insertPersisted(id()));
      query('q', { params: () => 'a', loader }, insertQueryCache(id()));
      query('q', { params: () => 'a', loader }, insertQueryCache());

      // @ts-expect-error state
      state('s', 1, insertQueryCache(id()));
      // @ts-expect-error state, in memory
      state('s', 1, insertQueryCache());
      // @ts-expect-error mutation
      mutation('m', { method, loader }, insertQueryCache(id()));
      // @ts-expect-error asyncProcess with a method
      asyncProcess('a', { method, loader }, insertQueryCache(id()));
      // @ts-expect-error asyncProcess with params
      asyncProcess('p', { params: () => 'a', loader }, insertQueryCache(id()));
      // @ts-expect-error query
      query('q', { params: () => 'a', loader }, insertPersisted(id()));
      query(
        'q',
        { params: () => 'a', identifier: (p: string) => p, loader },
        // @ts-expect-error query with an identifier
        insertPersisted(id()),
      );
    };
  });

  it('refuses them too inside a state pipe and a context pipe', () => {
    () => {
      state(
        's',
        1,
        insertStatePipe(
          insertPersisted(id()),
          // @ts-expect-error state pipe
          insertQueryCache(id()),
        ),
      );
      state('s', 1, function* (context) {
        // @ts-expect-error craftPipe
        yield* craftPipe(context, insertQueryCache(id()), noop);
        yield* craftPipe(context, insertPersisted(id()), noop);
      });
    };
  });

  it('takes only the options that mean something', () => {
    () => {
      const stale = () => insertPersisted(id(), { staleTime: 1000 });
      asyncProcess('p', { params: () => 'a', loader }, stale());
      // @ts-expect-error nothing reloads a state
      state('s', 1, stale());
      // @ts-expect-error nothing reloads a mutation
      mutation('m', { method, loader }, stale());
      // @ts-expect-error nothing reloads an asyncProcess with a method
      asyncProcess('a', { method, loader }, stale());
      // @ts-expect-error gcTime is a query option
      insertPersisted(id(), { gcTime: 1 });
      // @ts-expect-error an identity is required
      insertPersisted();
    };
  });

  it('leaves the exception codes to a generic insertion', () => {
    // The refusal is carried by the context alias. Intersected with it, it hid
    // the codes from inference and they widened to `unknown`.
    const failing = async () =>
      Math.random() > 0.5 ? craftException({ _tag: 'DOWN' }) : { v: 1 };
    const codes =
      () =>
      <
        State extends object | undefined,
        Params,
        Exceptions extends ResourceExceptionConstraints,
        Previous,
      >(
        _context: InsertionParams<State, Params, Exceptions, Previous>,
      ) =>
        noop() as unknown as Generator<
          CraftExposeRequest<
            'codes',
            YieldableReactiveValue<Exceptions['loader'], 'codes'>
          >,
          void,
          unknown
        >;
    () => {
      const read = function* () {
        const onQuery = yield* query(
          'q',
          { params: () => 'a', loader: failing },
          codes(),
        );
        const onMutation = yield* mutation(
          'm',
          { method, loader: failing },
          codes(),
        );
        const onProcess = yield* asyncProcess(
          'p',
          { params: () => 'a', loader: failing },
          codes(),
        );
        return {
          query: yield* onQuery.codes(),
          mutation: yield* onMutation.codes(),
          process: yield* onProcess.codes(),
        };
      };
      type Down = Exclude<Awaited<ReturnType<typeof failing>>, { v: number }>;
      type Codes =
        ReturnType<typeof read> extends Generator<unknown, infer Result>
          ? Result
          : never;
      expectTypeOf<Codes>().toEqualTypeOf<{
        query: Down;
        mutation: Down;
        process: Down;
      }>();
    };
  });

  it('refuses at runtime what a shared pipe lets through', () =>
    CraftTestBed.runInCraftContext(() => {
      expect(() =>
        craftUse(
          mutation(
            'm',
            { method, loader },
            insertMutationPipe(insertQueryCache(), noop),
          ),
        ),
      ).toThrow(/use insertPersisted\(/);
      expect(() =>
        craftUse(
          query(
            'q',
            { params: () => 'a', loader },
            insertQueryPipe(insertPersisted(id()), noop),
          ),
        ),
      ).toThrow(/use insertQueryCache\(/);
    }));
});

// Entries written by `insertQueryCache` before the rename, as literals: the key
// and the format must not move, or users lose their stored data.
describe('insertPersisted: data already stored', () => {
  const stored = (key: string) => craftUnique({ storeName: 'kept', key });
  const single = (key: string) => `craft-ts-kept-resource-${key}`;
  const byId = (key: string) => `craft-ts-kept-resourceById-${key}`;
  const seed = (storageKey: string, value: unknown) =>
    localStorage.setItem(storageKey, JSON.stringify(value));
  const read = (storageKey: string) =>
    JSON.parse(localStorage.getItem(storageKey) ?? 'null');
  const load = async ({ params }: { params: string }) => ({ saved: params });
  const byIdConfig = {
    method: (value: string) => value,
    identifier: (value: string) => value,
    loader: load,
  };
  const byIdEntry = () => ({
    queryParams: 'a',
    queryByIdValue: {
      a: {
        params: 'a',
        value: { saved: 'before' },
        reloadOnMount: false,
        timestamp: Date.now(),
      },
    },
    timestamp: Date.now(),
  });

  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    CraftTestBed.resetTestingModule();
    CraftTestBed.configureTestingModule({
      providers: [
        provideLocalStoragePersister(),
        provideStoragePersister(function* () {
          return yield* LocalStoragePersister();
        }),
      ],
    });
  });
  afterEach(() => vi.useRealTimers());

  it('restores a state, and writes back under the same key and format', () =>
    CraftTestBed.runInCraftContext(async () => {
      seed(single('draft'), { queryValue: 'before', timestamp: Date.now() });
      const draft = craftUse(
        state(
          'draft',
          '',
          insertStatePipe(
            function* ({ set }) {
              yield* craftMethod('write', (value: string) => set(value));
            },
            insertPersisted(stored('draft')),
          ),
        ),
      );
      expect(craftUse(draft())).toBe('before');

      craftUse(draft.write('after'));
      await vi.advanceTimersByTimeAsync(500);
      expect(read(single('draft'))).toEqual({
        queryValue: 'after',
        timestamp: expect.any(Number),
      });
    }));

  it('restores a mutation and an asyncProcess', () =>
    CraftTestBed.runInCraftContext(async () => {
      const entry = () => ({
        queryParams: 'a',
        queryValue: { saved: 'before' },
        timestamp: Date.now(),
      });
      seed(single('save'), entry());
      seed(single('compute'), entry());
      const save = craftUse(
        mutation(
          'save',
          { method, loader: load },
          insertPersisted(stored('save')),
        ),
      );
      const compute = craftUse(
        asyncProcess(
          'compute',
          { method, loader: load },
          insertPersisted(stored('compute')),
        ),
      );
      await vi.advanceTimersByTimeAsync(500);
      expect(craftUse(save.value())).toEqual({ saved: 'before' });
      expect(craftUse(compute.value())).toEqual({ saved: 'before' });
    }));

  it('restores the entries of a mutation and an asyncProcess by identifier', () =>
    CraftTestBed.runInCraftContext(async () => {
      seed(byId('saveById'), byIdEntry());
      seed(byId('computeById'), byIdEntry());
      const save = craftUse(
        mutation('saveById', byIdConfig, insertPersisted(stored('saveById'))),
      );
      const compute = craftUse(
        asyncProcess(
          'computeById',
          byIdConfig,
          insertPersisted(stored('computeById')),
        ),
      );
      await vi.advanceTimersByTimeAsync(500);
      expect(craftUse(save.select('a')!.value())).toEqual({ saved: 'before' });
      expect(craftUse(compute.select('a')!.value())).toEqual({
        saved: 'before',
      });
    }));
});
