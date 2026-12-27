import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  asyncProcess,
  craftAwait,
  craftMethod,
  craftSignal,
  craftSleep,
  craftUse,
  mutation,
  query,
} from '../index';
import { CraftTestBed } from '../testing';

// What an aborted attempt still executes, per primitive. The recipe documented
// in `guide/state/server-state.md` and the Oxlint rule
// `no-dead-abort-check-in-query-loader` both rest on these facts.

afterEach(() => CraftTestBed.resetTestingModule());

const macrotask = () => new Promise((resolve) => setTimeout(resolve));

function deferred() {
  let resolve!: (value: string) => void;
  const promise = new Promise<string>((done) => (resolve = done));
  return { promise, resolve };
}

/** A loader that records every part of its own frame that still runs. */
function tracedLoader() {
  const steps: string[] = [];
  const requests: ReturnType<typeof deferred>[] = [];
  const loader = function* ({ abortSignal }: { abortSignal: AbortSignal }) {
    const request = deferred();
    requests.push(request);
    try {
      const value = yield* craftAwait(request.promise);
      steps.push(`resumed, aborted=${abortSignal.aborted}`);
      return value;
    } finally {
      steps.push('finally');
    }
  };
  return { steps, requests, loader };
}

describe('a query generator loader is never resumed once aborted', () => {
  function start() {
    const traced = tracedLoader();
    const params = craftSignal<string | undefined>('first');
    const ref = CraftTestBed.runInCraftContext(() =>
      craftUse(query('traced', { params, loader: traced.loader })),
    );
    return { ...traced, params, ref };
  }

  it.each([
    ['owner destroyed', () => CraftTestBed.resetTestingModule()],
    [
      'params cleared',
      ({ params }: ReturnType<typeof start>) => params.set(undefined),
    ],
    [
      'params replaced',
      ({ params }: ReturnType<typeof start>) => params.set('second'),
    ],
  ])('%s: neither the code after yield* nor finally runs', async (_, abort) => {
    const run = start();
    await vi.waitFor(() => expect(run.requests).toHaveLength(1));

    abort(run);
    run.requests[0].resolve('late');
    await macrotask();

    expect(run.steps).toEqual([]);
  });

  it('owner destroyed, with an identifier: same thing', async () => {
    const { steps, requests, loader } = tracedLoader();
    CraftTestBed.runInCraftContext(() =>
      craftUse(
        query('tracedById', {
          params: () => 'first',
          identifier: (id) => id,
          loader,
        }),
      ),
    );
    await vi.waitFor(() => expect(requests).toHaveLength(1));

    CraftTestBed.resetTestingModule();
    requests[0].resolve('late');
    await macrotask();

    expect(steps).toEqual([]);
  });

  it('runs both when the attempt is not aborted', async () => {
    const run = start();
    await vi.waitFor(() => expect(run.requests).toHaveLength(1));

    run.requests[0].resolve('value');
    await macrotask();

    expect(run.steps).toEqual(['resumed, aborted=false', 'finally']);
  });
});

describe('mutation and asyncProcess loaders are resumed once aborted', () => {
  it.each([
    [
      'mutation',
      (loader: ReturnType<typeof tracedLoader>['loader']) => {
        const ref = craftUse(
          mutation('tracedSave', { method: (id: string) => id, loader }),
        );
        return () => craftUse(ref.mutate('id'));
      },
    ],
    [
      'asyncProcess',
      (loader: ReturnType<typeof tracedLoader>['loader']) => {
        const ref = craftUse(
          asyncProcess('tracedRun', { method: (id: string) => id, loader }),
        );
        return () => craftUse(ref.method('id'));
      },
    ],
  ])('%s: the code after yield* sees the abort', async (_, create) => {
    const { steps, requests, loader } = tracedLoader();
    const trigger = CraftTestBed.runInCraftContext(() => create(loader));
    trigger();
    await vi.waitFor(() => expect(requests).toHaveLength(1));

    CraftTestBed.resetTestingModule();
    requests[0].resolve('late');
    await macrotask();

    expect(steps).toEqual(['resumed, aborted=true', 'finally']);
  });
});

describe('a retriggered mutation or asyncProcess loader is resumed', () => {
  it.each([
    [
      'mutation',
      (loader: ReturnType<typeof tracedLoader>['loader']) => {
        const ref = craftUse(
          mutation('retriggered', { method: (id: string) => id, loader }),
        );
        return (id: string) => craftUse(ref.mutate(id));
      },
    ],
    [
      'asyncProcess',
      (loader: ReturnType<typeof tracedLoader>['loader']) => {
        const ref = craftUse(
          asyncProcess('rerun', { method: (id: string) => id, loader }),
        );
        return (id: string) => craftUse(ref.method(id));
      },
    ],
  ])('%s: the superseded run sees the abort', async (_, create) => {
    const { steps, requests, loader } = tracedLoader();
    const trigger = CraftTestBed.runInCraftContext(() => create(loader));
    trigger('first');
    await vi.waitFor(() => expect(requests).toHaveLength(1));

    trigger('second');
    await vi.waitFor(() => expect(requests).toHaveLength(2));
    requests[0].resolve('late');
    await macrotask();

    expect(steps).toEqual(['resumed, aborted=true', 'finally']);
  });
});

// The signal is not the only thing that drops a loader: destroying the owner
// also rejects the awaits that registered on it, whatever the primitive.
describe('destroying the owner during a cancellable await', () => {
  it.each([
    ['craftSleep', () => craftSleep(5)],
    [
      'craftAwait with a cancel hook',
      () => craftAwait(new Promise(() => undefined), { cancel: () => {} }),
    ],
  ])('%s: a mutation loader is not resumed either', async (_, wait) => {
    const steps: string[] = [];
    let started = false;
    const ref = CraftTestBed.runInCraftContext(() =>
      craftUse(
        mutation('dropped', {
          method: (id: string) => id,
          loader: function* () {
            started = true;
            try {
              yield* wait();
              steps.push('resumed');
              return 'done';
            } finally {
              steps.push('finally');
            }
          },
        }),
      ),
    );
    craftUse(ref.mutate('id'));
    await vi.waitFor(() => expect(started).toBe(true));

    CraftTestBed.resetTestingModule();
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(steps).toEqual([]);
  });
});

describe('releasing a resource a query loader acquired', () => {
  type Stream = { readonly id: string };

  function deferredStream() {
    let resolve!: (stream: Stream) => void;
    const promise = new Promise<Stream>((done) => (resolve = done));
    return { promise, resolve };
  }

  function start() {
    const release = vi.fn<(stream: Stream) => void>();
    const requests: ReturnType<typeof deferredStream>[] = [];
    const params = craftSignal<string | undefined>('first');
    const ref = CraftTestBed.runInCraftContext(() =>
      craftUse(
        query(
          'held',
          {
            params,
            // The recipe of `guide/state/server-state.md`.
            loader: function* ({ abortSignal }) {
              const request = deferredStream();
              requests.push(request);
              abortSignal.addEventListener(
                'abort',
                () => void request.promise.then(release, () => undefined),
                { once: true },
              );
              return yield* craftAwait(request.promise);
            },
          },
          function* ({ reload, set }) {
            yield* craftMethod('refresh', () => reload());
            yield* craftMethod('overwrite', () => set({ id: 'manual' }));
          },
        ),
      ),
    );
    return { release, requests, params, ref };
  }

  async function loaded() {
    const run = start();
    await vi.waitFor(() => expect(run.requests).toHaveLength(1));
    run.requests[0].resolve({ id: 'first' });
    await vi.waitFor(() => expect(craftUse(run.ref.status())).toBe('resolved'));
    expect(run.release).not.toHaveBeenCalled();
    return run;
  }

  it('releases what arrives after the owner is destroyed', async () => {
    const { release, requests } = start();
    await vi.waitFor(() => expect(requests).toHaveLength(1));

    CraftTestBed.resetTestingModule();
    expect(release).not.toHaveBeenCalled();
    requests[0].resolve({ id: 'late' });
    await macrotask();

    expect(release).toHaveBeenCalledExactlyOnceWith({ id: 'late' });
  });

  it.each([
    ['the owner is destroyed', () => CraftTestBed.resetTestingModule()],
    [
      'params change',
      ({ params }: ReturnType<typeof start>) => params.set('second'),
    ],
    [
      'the query reloads',
      ({ ref }: ReturnType<typeof start>) => craftUse(ref.refresh()),
    ],
    [
      'an insertion writes the value',
      ({ ref }: ReturnType<typeof start>) => craftUse(ref.overwrite()),
    ],
  ])('releases a loaded resource when %s', async (_, abort) => {
    const run = await loaded();

    abort(run);
    await macrotask();

    expect(run.release).toHaveBeenCalledExactlyOnceWith({ id: 'first' });
  });

  it('keeps every entry of an identified query until the owner is destroyed', async () => {
    const release = vi.fn();
    const params = craftSignal('first');
    CraftTestBed.runInCraftContext(() =>
      craftUse(
        query('heldById', {
          params,
          identifier: (id) => id,
          loader: function* ({ params: id, abortSignal }) {
            const request = Promise.resolve({ id });
            abortSignal.addEventListener(
              'abort',
              () => void request.then(release, () => undefined),
              { once: true },
            );
            return yield* craftAwait(request);
          },
        }),
      ),
    );
    await macrotask();
    params.set('second');
    await macrotask();
    expect(release).not.toHaveBeenCalled();

    CraftTestBed.resetTestingModule();
    await macrotask();

    expect(release.mock.calls).toEqual([[{ id: 'first' }], [{ id: 'second' }]]);
  });
});

// A resource the load only uses (a lock, say) is released when the work settles,
// which the promise knows and the abandoned generator does not.
describe('releasing what a query loader only uses', () => {
  it.each(['resolves', 'rejects'] as const)(
    'releases once the request %s, even after an abort',
    async (outcome) => {
      const release = vi.fn();
      let settle!: () => void;
      const request = new Promise<string>((resolve, reject) => {
        settle = () =>
          outcome === 'resolves' ? resolve('done') : reject(new Error('down'));
      });
      let started = false;
      CraftTestBed.runInCraftContext(() =>
        craftUse(
          query('locked', {
            params: () => true,
            loader: function* () {
              started = true;
              void request.then(release, release);
              return yield* craftAwait(request);
            },
          }),
        ),
      );
      await vi.waitFor(() => expect(started).toBe(true));

      CraftTestBed.resetTestingModule();
      settle();
      await macrotask();

      expect(release).toHaveBeenCalledTimes(1);
    },
  );
});

describe('a superseded run and craftSleep', () => {
  const sleeping = (done: string[]) =>
    function* ({ params }: { params: string }) {
      yield* craftSleep(20);
      done.push(params);
      return params;
    };

  const settle = () => new Promise((resolve) => setTimeout(resolve, 60));

  it('asyncProcess with params stops there, as a query does', async () => {
    const done: string[] = [];
    const params = craftSignal<string | undefined>('a');
    CraftTestBed.runInCraftContext(() =>
      craftUse(asyncProcess('slept', { params, loader: sleeping(done) })),
    );
    await macrotask();

    params.set('b');
    await settle();

    expect(done).toEqual(['b']);
  });

  it('asyncProcess with a method stops there: a debounce runs once', async () => {
    const done: string[] = [];
    const ref = CraftTestBed.runInCraftContext(() =>
      craftUse(
        asyncProcess('debounced', {
          method: (term: string) => term,
          loader: sleeping(done),
        }),
      ),
    );

    craftUse(ref.method('a'));
    await macrotask();
    craftUse(ref.method('b'));
    await settle();

    expect(done).toEqual(['b']);
    expect(craftUse(ref.value())).toBe('b');
  });

  it('asyncProcess with an identifier only stops the same entry', async () => {
    const done: string[] = [];
    const ref = CraftTestBed.runInCraftContext(() =>
      craftUse(
        asyncProcess('perId', {
          method: (search: { id: string; term: string }) => search,
          identifier: (search) => search.id,
          loader: function* ({ params }) {
            yield* craftSleep(20);
            done.push(params.term);
            return params.term;
          },
        }),
      ),
    );

    craftUse(ref.method({ id: '1', term: 'a' }));
    craftUse(ref.method({ id: '2', term: 'other' }));
    await macrotask();
    craftUse(ref.method({ id: '1', term: 'ab' }));
    await settle();

    expect(done).toEqual(['other', 'ab']);
  });

  it('asyncProcess stops at a craftSleep reached after the abort', async () => {
    const { requests, loader } = tracedLoader();
    const steps: string[] = [];
    const ref = CraftTestBed.runInCraftContext(() =>
      craftUse(
        asyncProcess('late', {
          method: (id: string) => id,
          loader: function* (context) {
            const value = yield* loader(context);
            steps.push('after await');
            yield* craftSleep(1);
            steps.push('after sleep');
            return value;
          },
        }),
      ),
    );
    craftUse(ref.method('first'));
    await vi.waitFor(() => expect(requests).toHaveLength(1));
    craftUse(ref.method('second'));
    await vi.waitFor(() => expect(requests).toHaveLength(2));

    requests[0].resolve('late');
    await settle();

    expect(steps).toEqual(['after await']);
  });

  it('mutation is not stopped', async () => {
    const done: string[] = [];
    const ref = CraftTestBed.runInCraftContext(() =>
      craftUse(
        mutation('slow', {
          method: (id: string) => id,
          loader: sleeping(done),
        }),
      ),
    );

    craftUse(ref.mutate('a'));
    await macrotask();
    craftUse(ref.mutate('b'));
    await settle();

    expect(done).toEqual(['a', 'b']);
  });
});
