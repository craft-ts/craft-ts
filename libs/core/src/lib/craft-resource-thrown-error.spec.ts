import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { asyncProcess } from './async-process';
import { craftException } from './craft-exception';
import { craftResource } from './craft-resource';
import { craftUse } from './craft-use';
import { CraftErrorHandler } from './host/craft-compat';
import { craftSignal } from './host/craft-signal';
import { mutation } from './mutation';
import { query } from './query';
import { setupCraftServiceTest } from './setup-craft-service-test';

type Run = (id: string) => void;
type Probe = {
  status(): unknown;
  exceptions(): unknown;
  run: Run;
};
type Loader = (id: string) => Promise<{ id: string }>;

/** The three primitives behind the same few gestures. */
const primitives: [string, (loader: Loader) => Probe][] = [
  [
    'mutation',
    (loader) => {
      const ref = craftUse(
        mutation('ref', {
          method: (id: string) => id,
          loader: ({ params }) => loader(params),
        }),
      ) as any;
      return {
        status: () => craftUse(ref.status()),
        exceptions: () => craftUse(ref.exceptions()),
        run: (id) => ref.mutate(id),
      };
    },
  ],
  [
    'query',
    (loader) => {
      const id = craftSignal<string | undefined>(undefined);
      const ref = craftUse(
        query('ref', {
          params: () => id(),
          loader: ({ params }) => loader(params),
        }),
      ) as any;
      return {
        status: () => craftUse(ref.status()),
        exceptions: () => craftUse(ref.exceptions()),
        run: (next) => id.set(next),
      };
    },
  ],
  [
    'asyncProcess',
    (loader) => {
      const ref = craftUse(
        asyncProcess('ref', {
          method: (id: string) => id,
          loader: ({ params }) => loader(params),
        }),
      ) as any;
      return {
        status: () => craftUse(ref.status()),
        exceptions: () => craftUse(ref.exceptions()),
        run: (id) => ref.method(id),
      };
    },
  ],
];

let consoleError: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.useFakeTimers();
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});
const reported = (): unknown[] =>
  consoleError.mock.calls.map((call: unknown[]) => call[0]);

function deferred() {
  let reject!: (error: unknown) => void;
  let resolve!: (value: { id: string }) => void;
  const promise = new Promise<{ id: string }>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

describe.each(primitives)('a value thrown by a %s loader', (_name, create) => {
  it.each([
    ['an Error', new TypeError('boom')],
    ['a string', 'plain'],
    ['an object', { code: 42 }],
    ['a craftException', craftException({ _tag: 'THROWN' })],
  ])('reports %s once, as it was thrown', async (_label, thrown) => {
    await setupCraftServiceTest().injector.run(async () => {
      const ref = create(() => Promise.reject(thrown));
      ref.run('a');
      await vi.runAllTimersAsync();

      expect(ref.status()).toBe('exception');
      expect((ref.exceptions() as { list: unknown[] }).list).toEqual([]);
      expect(reported()).toHaveLength(1);
      expect(reported()[0]).toBe(thrown);
    });
  });

  it('does not report a returned craftException', async () => {
    await setupCraftServiceTest().injector.run(async () => {
      const ref = create(() => craftException({ _tag: 'REFUSED' }) as any);
      ref.run('a');
      await vi.runAllTimersAsync();

      expect(ref.status()).toBe('exception');
      expect(reported()).toEqual([]);
    });
  });

  it('does not report a superseded attempt', async () => {
    await setupCraftServiceTest().injector.run(async () => {
      const attempts = [deferred(), deferred()];
      let next = 0;
      const ref = create(() => attempts[next++]!.promise);
      ref.run('a');
      await vi.runAllTimersAsync();
      ref.run('b');
      await vi.runAllTimersAsync();
      attempts[0]!.reject(new Error('stale'));
      attempts[1]!.resolve({ id: 'b' });
      await vi.runAllTimersAsync();

      expect(next).toBe(2);
      expect(reported()).toEqual([]);
    });
  });
});

describe('a resource', () => {
  function resource(options: object) {
    const test = setupCraftServiceTest();
    const id = craftSignal('a');
    const ref = test.injector.run(() =>
      craftResource({ params: () => id(), ...options } as any),
    ) as any;
    return { ref, id };
  }

  it.each(['cancelLoading', 'destroy'])(
    'does not report an attempt stopped by %s',
    async (stop) => {
      const attempt = deferred();
      const { ref } = resource({ loader: () => attempt.promise });
      await vi.runAllTimersAsync();

      ref[stop]();
      attempt.reject(new Error('late'));
      await vi.runAllTimersAsync();

      expect(reported()).toEqual([]);
    },
  );

  it('keeps a thrown value that is not an Error in the cause', async () => {
    const thrown = { code: 42 };
    const { ref } = resource({ loader: () => Promise.reject(thrown) });
    await vi.runAllTimersAsync();

    expect(ref.error()).toMatchObject({
      cause: thrown,
    });
  });

  it('reports the failure of a stream once, and the next one too', async () => {
    const first = new Error('first');
    const second = new Error('second');
    const item = craftSignal<{ value?: number; error?: Error }>({
      error: first,
    });
    const tick = craftSignal(0);
    resource({
      stream: async () => () => {
        tick();
        return item();
      },
    });
    await vi.runAllTimersAsync();
    tick.set(1);
    await vi.runAllTimersAsync();
    expect(reported()).toEqual([first]);

    item.set({ error: second });
    await vi.runAllTimersAsync();
    expect(reported()).toEqual([first, second]);
  });

  it('does not report a restored error', async () => {
    const { ref } = resource({ loader: async () => 1 });
    await vi.runAllTimersAsync();

    ref.restoreError({ name: 'TypeError', message: 'boom' });

    expect(reported()).toEqual([]);
  });

  it('reports through the CraftErrorHandler of the application', async () => {
    const handleError = vi.fn();
    const thrown = new Error('boom');
    const test = setupCraftServiceTest();
    vi.spyOn(
      test.injector.get(CraftErrorHandler),
      'handleError',
    ).mockImplementation(handleError);
    test.injector.run(() =>
      craftResource({
        params: () => 'a',
        loader: () => Promise.reject(thrown),
      }),
    );
    await vi.runAllTimersAsync();

    expect(handleError.mock.calls).toEqual([[thrown]]);
    expect(reported()).toEqual([]);
  });
});
