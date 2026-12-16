// @vitest-environment jsdom
// jsdom only because insert-select.ts reads an undeclared `name`, which resolves
// to `window.name`: drop this docblock once that defect is fixed.
import { describe, expect, expectTypeOf, it } from 'vitest';
import { CraftTestBed } from './host/craft-test-bed';
import { craftComputed } from './craft-computed';
import { craftMethod } from './craft-method';
import { craftExpose, craftPrivate } from './craft-primitive-gen';
import { craftPipe } from './craft-pipe';
import { craftUse } from './craft-use';
import { insertStatePipe } from './insert-typed-pipes';
import { on$ } from './on$';
import { source$ } from './source$';
import { state } from './state';
import { query } from './query';
import { mutation } from './mutation';
import type { CraftResourceMethodStream } from './resource-method-stream';
import { fromEventToSource$ } from './from-event-to-source$';
import { insertSelect } from './insert-select';
import { insertForm } from './form/insert-form';
import { afterRecomputation } from './after-recomputation';
import { signalSource } from './signal-source';

describe('insertions expose what they yield', () => {
  it('exposes the named primitives an insertion yields', () => {
    CraftTestBed.runInCraftContext(() => {
      const counter = craftUse(
        state('counter', 1, function* ({ update, set, state: value }) {
          yield* craftMethod('increment', () => update((count) => count + 1));
          yield* craftMethod('reset', () => set(0));
          yield* craftComputed('isOdd', function* () {
            return (yield* value()) % 2 === 1;
          });
        }),
      );

      expectTypeOf(counter).toHaveProperty('increment');
      expectTypeOf(counter).toHaveProperty('reset');
      expectTypeOf(counter).toHaveProperty('isOdd');
      expect(craftUse(counter.isOdd())).toBe(true);
      expect(craftUse(counter.increment())).toBe(2);
      expect(craftUse(counter())).toBe(2);
      expect(craftUse(counter.isOdd())).toBe(false);
      craftUse(counter.reset());
      expect(craftUse(counter())).toBe(0);
    });
  });

  it('lets a member call a method it declared earlier without insertions', () => {
    CraftTestBed.runInCraftContext(() => {
      const counter = craftUse(
        state('counter', 0, function* ({ update }) {
          const increment = yield* craftMethod('increment', () =>
            update((count) => count + 1),
          );
          yield* craftMethod('incrementTwice', function* () {
            increment();
            return increment();
          });
        }),
      );

      expect(craftUse(counter.incrementTwice())).toBe(2);
      expect(craftUse(counter())).toBe(2);
    });
  });

  it('never exposes a listener, nor a private primitive', () => {
    CraftTestBed.runInCraftContext(() => {
      const reset$ = source$('reset$');
      const counter = craftUse(
        state('counter', 3, function* ({ set }) {
          yield* on$(reset$, () => set(0));
          yield* craftPrivate(craftMethod('hidden', () => set(42)));
          yield* craftExpose('label', 'counter');
        }),
      );

      expect(Object.keys(counter)).not.toContain('hidden');
      expectTypeOf(counter).not.toHaveProperty('hidden');
      expectTypeOf(counter.label).toEqualTypeOf<string>();
      expect(counter.label).toBe('counter');
      reset$.emit();
      expect(craftUse(counter())).toBe(0);
    });
  });

  it('exposes a source$ yielded by an insertion as an emit method', () => {
    CraftTestBed.runInCraftContext(() => {
      const counter = craftUse(
        state('counter', 0, function* ({ update }) {
          const bump$ = yield* source$<number, 'bump$'>('bump$');
          yield* on$(bump$, (by) => update((count) => count + by));
        }),
      );

      craftUse(counter.bump$(5));
      expect(craftUse(counter())).toBe(5);
    });
  });

  it('composes insertions with insertStatePipe, later members reading earlier ones', () => {
    CraftTestBed.runInCraftContext(() => {
      const counter = craftUse(
        state(
          'counter',
          0,
          insertStatePipe(
            function* ({ update }) {
              yield* craftMethod('increment', () => update((c) => c + 1));
            },
            function* ({ insertions }) {
              yield* craftMethod('incrementTwice', function* () {
                yield* insertions.increment();
                return yield* insertions.increment();
              });
            },
          ),
        ),
      );

      expectTypeOf(counter).toHaveProperty('increment');
      expectTypeOf(counter).toHaveProperty('incrementTwice');
      expect(craftUse(counter.incrementTwice())).toBe(2);
      expect(craftUse(counter())).toBe(2);
    });
  });

  it('composes with craftPipe inside an insertion', () => {
    CraftTestBed.runInCraftContext(() => {
      const counter = craftUse(
        state('counter', 0, function* (context) {
          yield* craftPipe(
            context,
            function* ({ set }) {
              yield* craftMethod('reset', () => set(0));
            },
            function* ({ insertions, update }) {
              yield* craftMethod('bumpThenReset', function* () {
                update((c) => c + 10);
                return yield* insertions.reset();
              });
            },
          );
        }),
      );

      expectTypeOf(counter).toHaveProperty('reset');
      expectTypeOf(counter).toHaveProperty('bumpThenReset');
      expect(craftUse(counter.bumpThenReset())).toBe(0);
    });
  });

  it('types the exposures of stream-triggered query and mutation', () => {
    const refresh: CraftResourceMethodStream<number> = {
      __craftResourceMethodStream: true,
      subscribe: () => ({ unsubscribe: () => undefined }),
    };
    CraftTestBed.runInCraftContext(() => {
      const list = craftUse(
        query(
          'list',
          { method: refresh, loader: () => [1, 2] },
          function* ({ resource }) {
            yield* craftComputed('count', function* () {
              return (yield* resource.value())?.length ?? 0;
            });
          },
        ),
      );
      const save = craftUse(
        mutation(
          'save',
          { method: refresh, loader: () => ({ saved: true }) },
          function* ({ resource }) {
            yield* craftComputed('saving', function* () {
              return yield* resource.isLoading();
            });
          },
        ),
      );
      expectTypeOf(list).toHaveProperty('count');
      expectTypeOf(save).toHaveProperty('saving');
      expect(craftUse(list.count())).toBe(0);
    });
  });

  it('rejects an insertion that is not a generator', () => {
    CraftTestBed.runInCraftContext(() => {
      expect(() =>
        craftUse(
          // @ts-expect-error an insertion must be a generator function
          state('counter', 0, ({ set }) => ({ reset: () => set(0) })),
        ),
      ).toThrow('state("counter"): an insertion must be a generator function');
    });
  });

  it('rejects an insertion that returns a value', () => {
    CraftTestBed.runInCraftContext(() => {
      expect(() =>
        craftUse(
          // @ts-expect-error an insertion cannot return a value
          state('counter', 0, function* ({ set }) {
            yield* craftMethod('reset', () => set(0));
            return { other: 1 };
          }),
        ),
      ).toThrow('state("counter"): an insertion returned a value');
    });
  });

  it('rejects two exposures under the same name', () => {
    CraftTestBed.runInCraftContext(() => {
      expect(() =>
        craftUse(
          state('counter', 0, function* ({ set }) {
            yield* craftMethod('reset', () => set(0));
            yield* craftMethod('reset', () => set(1));
          }),
        ),
      ).toThrow('exposes "reset" twice');
    });
  });

  describe('an explicitly exposed source keeps the shape its type gives', () => {
    it('state: a yielded fromEventToSource$ is a readonly source with dispose', () => {
      CraftTestBed.runInCraftContext(() => {
        const target = new EventTarget();
        const ref = craftUse(
          state('example', 0, function* () {
            yield* fromEventToSource$<Event, 'tick'>(target, 'tick');
          }),
        );

        expectTypeOf(ref.tick.dispose).toEqualTypeOf<() => void>();
        const seen: string[] = [];
        ref.tick.subscribe((event) => seen.push(event.type));
        target.dispatchEvent(new Event('tick'));
        expect(seen).toEqual(['tick']);
        expect(craftUse(ref.tick.value())?.type).toBe('tick');
        ref.tick.dispose();
        target.dispatchEvent(new Event('tick'));
        expect(seen).toEqual(['tick']);
      });
    });

    it('state: a readonly source$ given to craftExpose is exposed as is', () => {
      CraftTestBed.runInCraftContext(() => {
        const changes$ = source$<number, 'changes$'>('changes$');
        const ref = craftUse(
          state('example', 0, function* () {
            yield* craftExpose('changes', changes$.asReadonly());
          }),
        );

        expectTypeOf(ref.changes).not.toHaveProperty('emit');
        const seen: number[] = [];
        ref.changes.subscribe((value) => seen.push(value));
        changes$.emit(3);
        expect(seen).toEqual([3]);
        expect(craftUse(ref.changes.value())).toBe(3);
      });
    });

    it('state: a yielded source$ stays an emit method', () => {
      CraftTestBed.runInCraftContext(() => {
        const ref = craftUse(
          state('example', 0, function* ({ set }) {
            const ping$ = yield* source$<number, 'ping'>('ping');
            yield* on$(ping$, (value) => set(value));
          }),
        );

        expectTypeOf(ref.ping).toBeFunction();
        craftUse(ref.ping(5));
        expect(craftUse(ref())).toBe(5);
      });
    });

    it('state: a listener or a derived source given to craftExpose stays hidden', () => {
      CraftTestBed.runInCraftContext(() => {
        const reset$ = source$('reset$');
        const trigger = signalSource<number>('trigger');
        const ref = craftUse(
          state('example', 1, function* ({ set }) {
            yield* craftExpose(
              'listen',
              on$(reset$, () => {
                set(0);
              }),
            );
            yield* craftExpose(
              'follow',
              afterRecomputation(trigger, (value) => {
                set(value);
              }),
            );
          }),
        );

        expectTypeOf(ref).not.toHaveProperty('listen');
        expectTypeOf(ref).not.toHaveProperty('follow');
        expect(Object.keys(ref)).not.toContain('listen');
        expect(Object.keys(ref)).not.toContain('follow');
        reset$.emit();
        expect(craftUse(ref())).toBe(0);
      });
    });

    it('insertSelect: exposes a yielded source$ as an emit method and a fromEventToSource$ as a readonly source', () => {
      CraftTestBed.runInCraftContext(() => {
        const target = new EventTarget();
        const ref = craftUse(
          state(
            'example',
            { value: 0 },
            insertSelect('value', function* ({ set }) {
              const ping$ = yield* source$<number, 'ping'>('ping');
              yield* on$(ping$, (value) => set(value));
              yield* fromEventToSource$<Event, 'tick'>(target, 'tick');
            }),
          ),
        );

        const selected = ref.selectValue();
        expectTypeOf(selected.ping).toBeFunction();
        expectTypeOf(selected.tick.dispose).toEqualTypeOf<() => void>();
        craftUse(selected.ping(7));
        expect(craftUse(ref()).value).toBe(7);

        const seen: string[] = [];
        selected.tick.subscribe((event) => seen.push(event.type));
        target.dispatchEvent(new Event('tick'));
        selected.tick.dispose();
        target.dispatchEvent(new Event('tick'));
        expect(seen).toEqual(['tick']);
      });
    });

    it('insertForm: exposes a yielded source$ as an emit method and a fromEventToSource$ as a readonly source', () => {
      CraftTestBed.runInCraftContext(() => {
        const target = new EventTarget();
        const pings: number[] = [];
        const ref = craftUse(
          state(
            'example',
            { name: 'a' },
            insertForm(function* () {
              const ping$ = yield* source$<number, 'ping'>('ping');
              yield* on$(ping$, (value) => pings.push(value));
              yield* fromEventToSource$<Event, 'tick'>(target, 'tick');
            }),
          ),
        );

        expectTypeOf(ref.form.ping).toBeFunction();
        expectTypeOf(ref.form.tick.dispose).toEqualTypeOf<() => void>();
        craftUse(ref.form.ping(9));
        expect(pings).toEqual([9]);

        const seen: string[] = [];
        ref.form.tick.subscribe((event) => seen.push(event.type));
        target.dispatchEvent(new Event('tick'));
        ref.form.tick.dispose();
        target.dispatchEvent(new Event('tick'));
        expect(seen).toEqual(['tick']);
      });
    });
  });
});
