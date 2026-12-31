import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { craftComputed } from './craft-computed';
import { craftMethod } from './craft-method';
import { craftExpose } from './craft-primitive-gen';
import { craftUse } from './craft-use';
import { CraftInjector, effect, runInCraftContext } from './host/craft-compat';
import { craftSignal } from './host/craft-signal';
import { insertDeepYieldable, rawReactiveFacade } from './reactive-read';
import { state } from './state';
import type { StandardSchemaV1 } from './standard-schema';
import { isYieldableValue } from './yieldable';

const kernel = vi.hoisted(() => {
  // A setup file may already have loaded the kernel, unmocked.
  vi.resetModules();
  return { computeds: 0 };
});

vi.mock('alien-signals', async (importOriginal) => {
  const actual = await importOriginal<typeof import('alien-signals')>();
  return {
    ...actual,
    computed: <T>(getter: (previous?: T) => T) => {
      kernel.computeds++;
      return actual.computed(getter);
    },
  };
});

function inApp<Result>(run: () => Result): Result {
  const injector = CraftInjector.create({ providers: [] });
  onTestFinished(() => injector.destroy());
  return runInCraftContext(injector, run);
}

// The type of a state only has these members with a schema.
const schema: StandardSchemaV1<number> = {
  '~standard': {
    version: 1,
    vendor: 'test',
    validate: (value) =>
      typeof value === 'number'
        ? { value }
        : { issues: [{ message: 'not a number' }] },
  },
};

const createCount = () =>
  craftUse(
    state('count', { $self: 0, schema }, function* ({ set, state: count }) {
      yield* craftMethod('to', (value: number) => set(value));
      yield* craftComputed('double', function* () {
        return (yield* count()) * 2;
      });
    }),
  );

type Count = ReturnType<typeof createCount>;

const STATUS_MEMBERS = ['hasSchema', 'exceptions', 'hasException'] as const;

/** How many facades `run` builds: each one is a proxy. */
function proxiesDuring(run: () => void): number {
  let built = 0;
  vi.stubGlobal(
    'Proxy',
    new Proxy(Proxy, {
      construct(target, args, newTarget) {
        built++;
        return Reflect.construct(target, args, newTarget);
      },
    }),
  );
  try {
    run();
    return built;
  } finally {
    vi.unstubAllGlobals();
  }
}

describe('the status members of a state', () => {
  it('reads, lists and copies them', () => {
    inApp(() => {
      const count = createCount();
      const copy = { ...count };

      expect(Object.keys(count)).toEqual([
        'asReadonly',
        'to',
        'double',
        ...STATUS_MEMBERS,
      ]);
      for (const status of [count, copy]) {
        expect(craftUse(status.hasSchema())).toBe(true);
        expect(craftUse(status.exceptions())).toEqual({ list: [], parse: {} });
        expect(craftUse(status.hasException())).toBe(false);
      }
      for (const member of STATUS_MEMBERS) {
        expect(member in count).toBe(true);
        expect(count[member]).toBe(count[member]);
        expect(copy[member]).toBe(count[member]);
      }
    });
  });

  it('copies them as plain members, which can be replaced', () => {
    inApp(() => {
      const count = createCount();
      const copy = { ...count };
      const replaced = { ...count, hasException: () => 'replaced' };

      for (const member of STATUS_MEMBERS) {
        expect(Object.getOwnPropertyDescriptor(copy, member)).toMatchObject({
          value: count[member],
          writable: true,
          enumerable: true,
          configurable: true,
        });
      }
      expect(replaced.hasException()).toBe('replaced');
      expect(craftUse(count.hasException())).toBe(false);
    });
  });

  it('declares them as accessors', () => {
    inApp(() => {
      const count = createCount();

      for (const member of STATUS_MEMBERS) {
        expect(Object.getOwnPropertyDescriptor(count, member)).toEqual({
          get: expect.any(Function),
          set: expect.any(Function),
          enumerable: true,
          configurable: true,
        });
      }
    });
  });

  it('refuses a write on the reference when it is made, and still reads them', () => {
    inApp(() => {
      const count = createCount();

      for (const member of STATUS_MEMBERS) {
        const before = count[member];
        expect(() =>
          Object.assign(count, { [member]: () => 'replaced' }),
        ).toThrow(TypeError);
        expect(count[member]).toBe(before);
      }
      expect(craftUse(count.hasException())).toBe(false);
    });
  });

  it('never lets a write on the reference go unnoticed', () => {
    inApp(() => {
      for (const member of STATUS_MEMBERS) {
        const count = createCount();
        expect(() => {
          Object.assign(count, { [member]: () => 'replaced' });
          return count[member];
        }).toThrow(TypeError);
      }
    });
  });

  it('takes a write on the raw signal, before or after the first read', () => {
    inApp(() => {
      for (const readFirst of [false, true]) {
        const count = createCount();
        if (readFirst) expect(craftUse(count.hasException())).toBe(false);
        Object.assign(rawReactiveFacade(count), {
          hasException: () => 'replaced',
        });

        expect(Reflect.apply(count.hasException, undefined, [])).toBe(
          'replaced',
        );
      }
    });
  });

  it('keeps hasException up to date after its first read', () => {
    inApp(() => {
      const count = craftUse(
        state(
          'count',
          {
            $self: 0,
            schema: {
              '~standard': {
                ...schema['~standard'],
                validate: (value: unknown) =>
                  typeof value === 'number' && value >= 0
                    ? { value }
                    : { issues: [{ message: 'negative' }] },
              },
            } satisfies StandardSchemaV1<number>,
          },
          function* ({ set }) {
            yield* craftMethod('to', (value: number) => set(value));
          },
        ),
      );
      craftUse(count.to(-1));
      expect(craftUse(count.hasException())).toBe(true);

      craftUse(count.to(1));

      expect(craftUse(count.hasException())).toBe(false);
    });
  });

  it('creates their nodes at the first read, once', () => {
    inApp(() => {
      const count = createCount();
      const createdBy = (read: () => unknown) => {
        const before = kernel.computeds;
        read();
        return kernel.computeds - before;
      };

      expect(createdBy(() => count.exceptions)).toBe(1);
      expect(createdBy(() => count.exceptions)).toBe(0);
      expect(createdBy(() => count.hasException)).toBe(1);
      expect(createdBy(() => count.hasException)).toBe(0);
    });
  });

  it('builds the facade of a member at its first read, once', () => {
    inApp(() => {
      const raw = craftSignal('raw');
      const count = craftUse(
        state('count', 0, function* () {
          yield* craftExpose('raw', raw);
        }),
      );

      // The first read builds the facade, the second one finds it.
      expect(proxiesDuring(() => count.raw)).toBe(1);
      expect(proxiesDuring(() => count.raw)).toBe(0);
      expect(craftUse(count.raw())).toBe('raw');
    });
  });
});

describe('the raw signal of a state', () => {
  it.each([
    ['a state', () => craftUse(state('count', 0))],
    [
      'a deep yieldable state',
      () => craftUse(state('tree', { a: 1 }, insertDeepYieldable())),
    ],
  ])('is still a named reactive value for %s', (_title, create) => {
    inApp(() => {
      const created: unknown = create();

      expect(isYieldableValue(rawReactiveFacade(created))).toBe(true);
    });
  });
});

describe('the effects a state wakes', () => {
  let log: string[];
  let runs: Record<string, unknown[]>;

  beforeEach(() => {
    log = [];
    runs = {};
  });

  const watch = (name: string, read: () => unknown) => {
    const values: unknown[] = (runs[name] = []);
    effect(() => {
      values.push(read());
      log.push(name);
    });
  };
  const readers = (count: Count) => ({
    value: () => craftUse(count()),
    double: () => craftUse(count.double()),
    exceptions: () => craftUse(count.exceptions()).list.length,
  });
  const afterWriting = (count: Count, value: number) => {
    log = [];
    craftUse(count.to(value));
    return log;
  };

  it('wakes a reader of exceptions created first before a reader of the value', () => {
    inApp(() => {
      const count = createCount();
      const read = readers(count);
      watch('exceptions', read.exceptions);
      watch('value', read.value);

      expect(afterWriting(count, 1)).toEqual(['exceptions', 'value']);
      expect(afterWriting(count, 2)).toEqual(['exceptions', 'value']);
    });
  });

  it('wakes a reader of exceptions created first before a reader of a derived value', () => {
    inApp(() => {
      const count = createCount();
      const read = readers(count);
      watch('exceptions', read.exceptions);
      watch('double', read.double);

      expect(afterWriting(count, 1)).toEqual(['exceptions', 'double']);
    });
  });

  it('wakes each of them once a write, with the same values', () => {
    inApp(() => {
      const count = createCount();
      const read = readers(count);
      watch('exceptions', read.exceptions);
      watch('value', read.value);
      watch('double', read.double);

      craftUse(count.to(1));
      craftUse(count.to(1));
      craftUse(count.to(2));

      expect(runs).toEqual({
        exceptions: [0, 0, 0],
        value: [0, 1, 2],
        double: [0, 2, 4],
      });
    });
  });

  it('wakes the readers of the value in creation order, and before a later reader of exceptions', () => {
    inApp(() => {
      const count = createCount();
      const read = readers(count);
      watch('value', read.value);
      watch('double', read.double);
      watch('exceptions', read.exceptions);

      expect(afterWriting(count, 1)).toEqual(['value', 'double', 'exceptions']);
    });
  });

  it('shows a reader of the value only what an earlier reader of exceptions leaves', () => {
    inApp(() => {
      const count = createCount();
      const read = readers(count);
      effect(() => {
        read.exceptions();
        craftUse(count.to(3));
      });
      watch('value', read.value);

      craftUse(count.to(1));

      expect(runs).toEqual({ value: [3] });
    });
  });

  it('shows a reader of the value created first every value it goes through', () => {
    inApp(() => {
      const count = createCount();
      const read = readers(count);
      watch('value', read.value);
      effect(() => {
        read.exceptions();
        craftUse(count.to(3));
      });

      craftUse(count.to(1));

      expect(runs).toEqual({ value: [0, 3, 1, 3] });
    });
  });

  describe('created with the state or a turn later', () => {
    /** Lets go of the computeds that were only read while creating the state. */
    const nextTurn = async () => {
      for (let step = 0; step < 3; step++) await Promise.resolve();
    };

    /** What the effects `create` adds do, from their creation to the last write. */
    async function journal(
      create: (count: Count) => void,
      { later }: { later: boolean },
    ): Promise<string[]> {
      const injector = CraftInjector.create({ providers: [] });
      onTestFinished(() => injector.destroy());
      const count = runInCraftContext(injector, createCount);
      if (later) await nextTurn();
      log = [];
      runInCraftContext(injector, () => {
        create(count);
        for (const value of [1, 1, 2]) {
          log.push(`to ${value}`);
          craftUse(count.to(value));
        }
      });
      return log;
    }

    const note = (name: string, read: () => unknown) =>
      effect(() => {
        log.push(`${name} ${read()}`);
      });

    const readOnly = (count: Count) => {
      const read = readers(count);
      note('exceptions', read.exceptions);
      note('value', read.value);
      note('double', read.double);
    };

    const readAndWrite = (count: Count) => {
      const read = readers(count);
      effect(() => {
        read.exceptions();
        log.push('back to 3');
        craftUse(count.to(3));
      });
      note('value', read.value);
      note('double', read.double);
    };

    it.each([
      ['only read', readOnly],
      ['write too', readAndWrite],
    ])('does the same when its effects %s', async (_title, create) => {
      const withTheState = await journal(create, { later: false });
      const aTurnLater = await journal(create, { later: true });

      expect(withTheState).toEqual(aTurnLater);
    });

    it('runs effects created a turn later in their creation order', async () => {
      expect(await journal(readOnly, { later: true })).toEqual([
        'exceptions 0',
        'value 0',
        'double 0',
        'to 1',
        'exceptions 0',
        'value 1',
        'double 2',
        'to 1',
        'to 2',
        'exceptions 0',
        'value 2',
        'double 4',
      ]);
    });

    it.each([false, true])(
      'wakes the value first when it was read before the effects (a turn later: %s)',
      async (later) => {
        const journaled = await journal(
          (count) => {
            craftUse(count());
            readOnly(count);
          },
          { later },
        );

        expect(journaled.slice(3, 7)).toEqual([
          'to 1',
          'value 1',
          'double 2',
          'exceptions 0',
        ]);
      },
    );
  });
});
