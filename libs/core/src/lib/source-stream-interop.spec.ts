import {
  CraftErrorHandler,
  CraftInjector,
  createCraftChildInjector,
  runInCraftContext,
} from './host/craft-compat';
import { CraftTestBed } from './host/craft-test-bed';
import { asyncProcess } from './async-process';
import { craftExpose } from './craft-primitive-gen';
import { craftUse } from './craft-use';
import { mutation } from './mutation';
import { on$ } from './on$';
import { query } from './query';
import type { CraftResourceMethodStream } from './resource-method-stream';
import { source$ } from './source$';
import { state } from './state';
import {
  isCraftStream,
  STREAM_RUN,
  type CraftStream,
} from './stream-kernel/craft-stream-carrier';
import { subject } from './stream-kernel';

/** A child injector owning the sources of one test. */
function owner() {
  const root = CraftTestBed.inject(CraftInjector);
  return createCraftChildInjector([], root);
}

describe('source$ is a hot CraftStream', () => {
  afterEach(() => CraftTestBed.resetTestingModule());

  it('carries the stream carrier, so stream operators and resources take it as is', () => {
    const injector = owner();
    runInCraftContext(injector, () => {
      const reset$ = source$<number, 'reset$'>('reset$');
      expect(isCraftStream(reset$)).toBe(true);
      expect(isCraftStream(reset$.asReadonly())).toBe(true);
      expectTypeOf(reset$).toExtend<CraftStream<number, unknown>>();
      expectTypeOf(reset$.asReadonly()).toExtend<
        CraftResourceMethodStream<number, unknown>
      >();

      const seen: number[] = [];
      const run = reset$[STREAM_RUN](
        { injector, destroyRef: undefined, temporal: undefined as never },
        {
          closed: false,
          next: (value) => seen.push(value),
          exception: () => undefined,
          error: () => undefined,
          complete: () => undefined,
        },
      );
      reset$.emit(1);
      run.unsubscribe();
      reset$.emit(2);
      expect(seen).toEqual([1]);
    });
  });

  it('pipes from its read-only view: no operator downstream can emit', () => {
    runInCraftContext(owner(), () => {
      const reset$ = source$<number, 'reset$'>('reset$');
      const piped = reset$.pipe((stream) => stream);
      expect(piped).toBe(reset$.asReadonly());
      expect(piped).not.toHaveProperty('emit');
    });
  });

  it('accepts an observer as well as a callback, both replayed', () => {
    runInCraftContext(owner(), () => {
      const last$ = source$<number, 'last$'>('last$', { replay: 1 });
      last$.emit(1);
      const viaCallback: number[] = [];
      const viaObserver: number[] = [];
      last$.subscribe((value) => viaCallback.push(value));
      last$.subscribe({ next: (value) => viaObserver.push(value) });
      last$.emit(2);
      expect(viaCallback).toEqual([1, 2]);
      expect(viaObserver).toEqual([1, 2]);
    });
  });
});

describe('aligned hot-source semantics (source$ and subject)', () => {
  afterEach(() => CraftTestBed.resetTestingModule());

  it('updates value() before notifying subscribers', () => {
    runInCraftContext(owner(), () => {
      const count$ = source$<number, 'count$'>('count$');
      const seen: Array<number | undefined> = [];
      count$.subscribe(() => seen.push(count$.value()));
      count$.emit(3);
      expect(seen).toEqual([3]);
    });
  });

  it('notifies every subscriber when one throws, then rethrows to the emitter', () => {
    runInCraftContext(owner(), () => {
      const count$ = source$<number, 'count$'>('count$');
      const hub = subject<number>();
      for (const target of [count$, hub]) {
        const after: number[] = [];
        target.subscribe({
          next: () => {
            throw new Error('boom');
          },
        });
        target.subscribe({ next: (value) => after.push(value) });
        expect(() =>
          'emit' in target ? target.emit(1) : target.next(1),
        ).toThrow('boom');
        expect(after).toEqual([1]);
      }
    });
  });

  it('delivers an emission only to the subscribers present when it started', () => {
    runInCraftContext(owner(), () => {
      const count$ = source$<number, 'count$'>('count$');
      const late: number[] = [];
      let added = false;
      count$.subscribe(() => {
        if (added) return;
        added = true;
        count$.subscribe((value) => late.push(value));
      });
      count$.emit(1);
      count$.emit(2);
      expect(late).toEqual([2]);
    });
  });

  it('completes its subscribers and ignores emissions once its owner is destroyed', () => {
    const injector = owner();
    const complete = vi.fn();
    const next = vi.fn();
    const count$ = runInCraftContext(injector, () =>
      source$<number, 'count$'>('count$'),
    );
    count$.subscribe({ next, complete });
    injector.destroy();
    count$.emit(1);
    expect(complete).toHaveBeenCalledOnce();
    expect(next).not.toHaveBeenCalled();
    expect(count$.value()).toBeUndefined();
  });
});

describe('on$ runs every source through one runtime', () => {
  afterEach(() => CraftTestBed.resetTestingModule());

  it('drives a generator callback on a source$ inside its host context', () => {
    runInCraftContext(owner(), () => {
      const reset$ = source$<number, 'reset$'>('reset$');
      const counter = craftUse(
        state('counter', 0, function* ({ set }) {
          yield* on$(reset$, function* (value) {
            yield* set(value);
          });
        }),
      );
      reset$.emit(4);
      expect(craftUse(counter())).toBe(4);
    });
  });

  it('reports a stream that ends with a defect to the CraftErrorHandler', () => {
    const handleError = vi.fn();
    CraftTestBed.configureTestingModule({
      providers: [{ provide: CraftErrorHandler, useValue: { handleError } }],
    });
    const failing = subject<number>();
    runInCraftContext(owner(), () => {
      const stream = {
        __craftResourceMethodStream: true as const,
        subscribe: (observer: Parameters<typeof failing.subscribe>[0]) =>
          failing.subscribe(observer),
      };
      on$(stream, () => undefined);
    });
    failing.error(new Error('defect'));
    expect(handleError).toHaveBeenCalledWith(new Error('defect'));
  });
});

describe('source$ as a resource trigger', () => {
  afterEach(() => CraftTestBed.resetTestingModule());

  it('triggers a query, a mutation and an asyncProcess with each emission', async () => {
    const loaded: string[] = [];
    const trigger$ = runInCraftContext(owner(), () => {
      const trigger$ = source$<number, 'trigger$'>('trigger$');
      craftUse(
        query('fromSourceQuery', {
          method: trigger$,
          loader: async ({ params }) => {
            expectTypeOf(params).toEqualTypeOf<number>();
            loaded.push(`query:${params}`);
            return params;
          },
        }),
      );
      craftUse(
        mutation('fromSourceMutation', {
          method: trigger$.asReadonly(),
          loader: async ({ params }) => {
            loaded.push(`mutation:${params}`);
            return params;
          },
        }),
      );
      craftUse(
        asyncProcess('fromSourceProcess', {
          method: trigger$,
          loader: async ({ params }) => {
            loaded.push(`process:${params}`);
            return params;
          },
        }),
      );
      return trigger$;
    });

    trigger$.emit(1);
    await vi.waitFor(() =>
      expect(loaded.sort()).toEqual(['mutation:1', 'process:1', 'query:1']),
    );
  });

  // A stream `method` names no identifier. Its group identifier used to default
  // to `string`, which typed the process as a grouped one: no `value`,
  // `status` or `isLoading`, only `select(id)`.
  it('types an asyncProcess whose method is a stream as a single resource, with or without an insertion', () => {
    runInCraftContext(owner(), () => {
      const trigger$ = source$<string, 'trigger$'>('trigger$');
      const plain = craftUse(
        asyncProcess('plain', {
          method: trigger$,
          loader: function* ({ params }) {
            return { term: params };
          },
        }),
      );
      expectTypeOf(plain).toHaveProperty('value');
      expectTypeOf(plain).toHaveProperty('status');
      expectTypeOf(plain).toHaveProperty('isLoading');
      expectTypeOf(plain).not.toHaveProperty('select');

      const inserted = craftUse(
        asyncProcess(
          'inserted',
          {
            method: trigger$,
            loader: function* ({ params }) {
              return { term: params };
            },
          },
          function* () {
            yield* craftExpose('marker', 'x' as const);
          },
        ),
      );
      expectTypeOf(inserted).toHaveProperty('value');
      expectTypeOf(inserted).toHaveProperty('isLoading');
      expectTypeOf(inserted).not.toHaveProperty('select');
      expectTypeOf(inserted.marker).toEqualTypeOf<'x'>();
    });
  });
});
