import { describe, expect, expectTypeOf, it, vi } from 'vitest';
import {
  craftService,
  craftUse,
  CraftInjector,
  on$,
  runInCraftContext,
  source$,
  state,
  type GetServiceOutput,
  type SourceInstance,
} from '@craft-ts/core';
import { ɵcreateCraftChildInjector as createCraftChildInjector } from '@craft-ts/core/internal';
import { CraftTestBed as TestBed } from '@craft-ts/core/testing';
import {
  combineLatest,
  debounce,
  filter,
  fromSource,
  isCraftStream,
  map,
  of,
  scan,
  streamSignal,
  switchMap,
  take,
  type CraftStream,
  type StreamValue,
} from '../index';

function owner() {
  return createCraftChildInjector([], TestBed.inject(CraftInjector));
}

function values<A>(stream: CraftStream<A, unknown>): A[] {
  const seen: A[] = [];
  stream.subscribe({ next: (value) => seen.push(value) });
  return seen;
}

describe('source$ consumed by @craft-ts/stream, without an adapter', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('is a craft stream: pipe, operators and combinators take it as is', () => {
    runInCraftContext(owner(), () => {
      const query$ = source$<string, 'query$'>('query$');
      expect(isCraftStream(query$)).toBe(true);

      const lengths = query$.pipe(
        filter((text) => text.length > 0),
        map((text) => text.length),
        scan((total, length) => total + length, 0),
      );
      expectTypeOf<StreamValue<typeof lengths>>().toEqualTypeOf<number>();
      const seen = values(lengths);
      const combined = values(combineLatest([query$, of(1)]));

      query$.emit('');
      query$.emit('ab');
      query$.emit('cde');

      expect(seen).toEqual([2, 5]);
      expect(combined).toEqual([
        ['', 1],
        ['ab', 1],
        ['cde', 1],
      ]);
    });
  });

  it('keeps fromSource as an identity on a source$', () => {
    runInCraftContext(owner(), () => {
      const reset$ = source$('reset$');
      expect(fromSource(reset$)).toBe(reset$);
    });
  });

  it('runs timed operators on the craft temporal runtime', async () => {
    vi.useFakeTimers();
    try {
      const seen = runInCraftContext(owner(), () => {
        const query$ = source$<string, 'query$'>('query$');
        const seen = values(query$.pipe(debounce(50)));
        query$.emit('a');
        query$.emit('ab');
        return seen;
      });
      await vi.advanceTimersByTimeAsync(60);
      expect(seen).toEqual(['ab']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('closes a synchronous consumer during the replay (take(1))', () => {
    runInCraftContext(owner(), () => {
      const last$ = source$<number, 'last$'>('last$', { replay: 3 });
      last$.emit(1);
      last$.emit(2);
      last$.emit(3);
      expect(values(last$.pipe(take(1)))).toEqual([1]);
    });
  });

  it('completes stream consumers when the source owner is destroyed', () => {
    const injector = owner();
    const complete = vi.fn();
    runInCraftContext(injector, () => {
      const tick$ = source$<number, 'tick$'>('tick$');
      tick$.pipe(map((n) => n * 2)).subscribe({ complete });
    });
    injector.destroy();
    expect(complete).toHaveBeenCalledOnce();
  });

  it('exposes a source$ and the streamSignal it feeds from a service', () => {
    const { Search } = craftService(
      { name: 'Search', providedIn: 'global' },
      function* () {
        const query$ = yield* source$<string, 'query$'>('query$');
        // No payload: the name alone is enough, and stays a literal.
        const reset$ = yield* source$('reset$');
        yield* streamSignal(
          'upper',
          query$.pipe(switchMap((text) => of(text.toUpperCase()))),
        );
        yield* streamSignal(
          'resets',
          reset$.pipe(scan((total) => total + 1, 0)),
        );
      },
    );

    type Search = GetServiceOutput<typeof Search>;
    expectTypeOf<keyof Search>().toEqualTypeOf<
      'query$' | 'reset$' | 'upper' | 'resets'
    >();
    expectTypeOf<Search['query$']>().toEqualTypeOf<
      SourceInstance<string, 'query$'>
    >();
    expectTypeOf<Search['reset$']>().toEqualTypeOf<
      SourceInstance<void, 'reset$'>
    >();

    runInCraftContext(owner(), () => {
      const search = craftUse(Search());
      search.query$.emit('craft');
      search.reset$.emit();
      search.reset$.emit();
      expect(search.upper.value()).toBe('CRAFT');
      expect(search.resets.value()).toBe(2);
    });
  });

  it('refuses a source$ whose name would widen to string', () => {
    runInCraftContext(owner(), () => {
      // Writing only the payload type leaves `Name` to its default: a service
      // would drop the source from its API without a word. It does not compile.
      // @ts-expect-error -- write source$<string, 'query$'>('query$')
      source$<string>('query$');
      // A name that really is dynamic says so.
      const named = (name: string) => source$<string, string>(name);
      named('dynamic$');
    });
  });

  it('gives a piped source$ to on$ (stream overload)', () => {
    runInCraftContext(owner(), () => {
      const clicks$ = source$<number, 'clicks$'>('clicks$');
      const total = craftUse(
        state('total', 0, function* ({ update }) {
          yield* on$(clicks$.pipe(filter((n) => n > 0)), (n) =>
            update((current) => current + n),
          );
        }),
      );
      clicks$.emit(2);
      clicks$.emit(-5);
      clicks$.emit(3);
      expect(craftUse(total())).toBe(5);
    });
  });
});
