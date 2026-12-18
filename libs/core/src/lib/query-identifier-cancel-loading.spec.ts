import { signal } from './host/craft-compat';
import { query } from './query';
import { craftUse } from './craft-use';
import { craftMethod } from './craft-method';
import { insertCancelOnLeave } from './insert-cancel-on-leave';
import { insertPaginationPlaceholderData } from './insert-pagination-placeholder-data';
import { insertByIdentifierQuery, insertQueryPipe } from './insert-typed-pipes';
import { setupCraftServiceTest } from './setup-craft-service-test';

const runInCraftContext = <T>(fn: () => T): T =>
  setupCraftServiceTest().injector.run(fn);

type Params = { page: number; sort?: string };
type Page = { page: number; call: number; sort?: string };

/** One pending request per loader call, settled by hand. */
const createDeferredLoader = () => {
  const requests: Array<{
    page: number;
    call: number;
    sort?: string;
    signal: AbortSignal;
    resolve: (value: Page) => void;
  }> = [];
  const calls = new Map<number, number>();
  return {
    requests,
    callsOf: (page: number) => calls.get(page) ?? 0,
    request: (page: number, call: number) =>
      requests.find((entry) => entry.page === page && entry.call === call)!,
    /** Answer the `call`-th request of `page`, as the server would. */
    answer: (page: number, call: number) => {
      const entry = requests.find(
        (it) => it.page === page && it.call === call,
      )!;
      entry.resolve({ page, call, sort: entry.sort });
    },
    loader: ({
      params,
      abortSignal,
    }: {
      params: Params;
      abortSignal: AbortSignal;
    }) =>
      new Promise<Page>((resolve) => {
        const call = (calls.get(params.page) ?? 0) + 1;
        calls.set(params.page, call);
        requests.push({
          page: params.page,
          call,
          sort: params.sort,
          signal: abortSignal,
          resolve,
        });
      }),
  };
};

describe('query with identifier> leaving a key whose load is pending', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const undo = insertByIdentifierQuery(function* ({ resource }) {
    yield* craftMethod('undo', () => resource.cancelLoading());
  });
  const inputs = () => {
    const page = signal(1);
    const sort = signal<string | undefined>(undefined);
    const deferred = createDeferredLoader();
    return {
      page,
      sort,
      deferred,
      config: {
        params: () => ({ page: page(), sort: sort() }),
        identifier: (current: Params) => String(current.page),
        loader: deferred.loader,
      },
    };
  };
  const setupWithoutPolicy = () => {
    const { config, ...rest } = inputs();
    return {
      ...rest,
      pages: craftUse(query('pagesWithoutPolicy', config, undo)),
    };
  };
  const setup = () => {
    const { config, ...rest } = inputs();
    return {
      ...rest,
      pages: craftUse(
        query(
          'pagesWithPolicy',
          config,
          insertQueryPipe(insertCancelOnLeave(), undo),
        ),
      ),
    };
  };
  const status = (pages: ReturnType<typeof setup>['pages'], key: string) =>
    craftUse(pages.select(key)!.status());
  const value = (pages: ReturnType<typeof setup>['pages'], key: string) =>
    craftUse(pages.select(key)!.value());

  describe('without a policy, cancelLoading is an explicit gesture', () => {
    it('cancels the first load of a key: aborted, value empty, status back to idle', async () => {
      await runInCraftContext(async () => {
        const { page, deferred, pages } = setupWithoutPolicy();

        expect(craftUse(pages.select('1')!.status())).toBe('loading');
        page.set(2);
        expect(craftUse(pages.select('1')!.undo())).toBe(true);

        expect(deferred.request(1, 1).signal.aborted).toBe(true);
        expect(craftUse(pages.select('1')!.status())).toBe('idle');
        expect(craftUse(pages.select('1')!.value())).toBeUndefined();
        // The key still being loaded is untouched.
        expect(craftUse(pages.select('2')!.status())).toBe('loading');
      });
    });

    it('does not load the key again on its own when it is selected again', async () => {
      await runInCraftContext(async () => {
        const { page, deferred, pages } = setupWithoutPolicy();

        page.set(2);
        craftUse(pages.select('1')!.undo());
        deferred.answer(2, 1);
        await vi.runAllTimersAsync();
        page.set(1);
        await vi.runAllTimersAsync();

        // The contract of `cancelLoading`: it never starts a load.
        expect(craftUse(pages.select('1')!.status())).toBe('idle');
        expect(deferred.callsOf(1)).toBe(1);
      });
    });
  });

  describe('insertCancelOnLeave', () => {
    it('aborts the load of the key it leaves, and empties it', async () => {
      await runInCraftContext(async () => {
        const { page, deferred, pages } = setup();

        expect(status(pages, '1')).toBe('loading');
        page.set(2);

        expect(deferred.request(1, 1).signal.aborted).toBe(true);
        expect(status(pages, '1')).toBe('idle');
        expect(value(pages, '1')).toBeUndefined();
        expect(status(pages, '2')).toBe('loading');
        expect(deferred.request(2, 1).signal.aborted).toBe(false);
      });
    });

    it('loads a key left before its first answer again when it is selected again', async () => {
      await runInCraftContext(async () => {
        const { page, deferred, pages } = setup();

        page.set(2);
        deferred.answer(2, 1);
        await vi.runAllTimersAsync();
        page.set(1);
        await vi.runAllTimersAsync();

        expect(status(pages, '1')).toBe('loading');
        expect(deferred.callsOf(1)).toBe(2);

        deferred.answer(1, 2);
        await vi.runAllTimersAsync();

        expect(status(pages, '1')).toBe('resolved');
        expect(value(pages, '1')).toEqual({ page: 1, call: 2 });
        // Page 2 answered before it was left: it keeps its rows, nothing asks again.
        expect(value(pages, '2')).toEqual({ page: 2, call: 1 });
        expect(deferred.callsOf(2)).toBe(1);
      });
    });

    it('survives a quick round trip: one load in flight, no cancelled answer published', async () => {
      await runInCraftContext(async () => {
        const { page, deferred, pages } = setup();

        // 1 -> 2 -> 1, before page 2 has answered.
        page.set(2);
        page.set(1);
        await vi.runAllTimersAsync();

        // Page 1 asked twice, the first request aborted; page 2's was aborted
        // when it was left. Exactly one request is still alive.
        expect(deferred.callsOf(1)).toBe(2);
        expect(deferred.callsOf(2)).toBe(1);
        expect(deferred.request(1, 1).signal.aborted).toBe(true);
        expect(deferred.request(2, 1).signal.aborted).toBe(true);
        expect(deferred.request(1, 2).signal.aborted).toBe(false);
        expect(
          deferred.requests.filter((entry) => !entry.signal.aborted),
        ).toHaveLength(1);

        // The answers of the aborted requests arrive late: neither is published.
        deferred.answer(1, 1);
        deferred.answer(2, 1);
        await vi.runAllTimersAsync();
        expect(status(pages, '1')).toBe('loading');
        expect(value(pages, '1')).toBeUndefined();
        expect(status(pages, '2')).toBe('idle');
        expect(value(pages, '2')).toBeUndefined();

        deferred.answer(1, 2);
        await vi.runAllTimersAsync();
        expect(status(pages, '1')).toBe('resolved');
        expect(value(pages, '1')).toEqual({ page: 1, call: 2 });
        expect(deferred.callsOf(1)).toBe(2);
      });
    });

    it('loads once when the key comes back, whatever else moved in the params meanwhile', async () => {
      await runInCraftContext(async () => {
        const { page, sort, deferred, pages } = setup();

        page.set(2);
        sort.set('name');
        page.set(1);
        await vi.runAllTimersAsync();

        expect(deferred.callsOf(1)).toBe(2);
        expect(status(pages, '1')).toBe('loading');
        expect(
          deferred.requests.filter((entry) => !entry.signal.aborted),
        ).toHaveLength(1);
        // The identifier is the identity of a key: the load it relaunches is
        // the one it was asked with, so an identifier must carry every param
        // the loader reads.
        expect(deferred.request(1, 2).sort).toBeUndefined();
      });
    });

    it('puts a key left while it reloads back to its value, and does not load it again', async () => {
      await runInCraftContext(async () => {
        const { page, deferred, pages } = setup();

        deferred.answer(1, 1);
        await vi.runAllTimersAsync();
        expect(value(pages, '1')).toEqual({ page: 1, call: 1 });

        craftUse(pages._resourceById())['1']!.reload();
        expect(status(pages, '1')).toBe('reloading');
        page.set(2);

        expect(deferred.request(1, 2).signal.aborted).toBe(true);
        expect(status(pages, '1')).toBe('resolved');
        expect(value(pages, '1')).toEqual({ page: 1, call: 1 });

        deferred.answer(2, 1);
        await vi.runAllTimersAsync();
        page.set(1);
        await vi.runAllTimersAsync();

        expect(status(pages, '1')).toBe('resolved');
        expect(value(pages, '1')).toEqual({ page: 1, call: 1 });
        expect(deferred.callsOf(1)).toBe(2);
      });
    });

    it('leaves a key that already answered alone', async () => {
      await runInCraftContext(async () => {
        const { page, deferred, pages } = setup();

        deferred.answer(1, 1);
        await vi.runAllTimersAsync();
        page.set(2);
        deferred.answer(2, 1);
        await vi.runAllTimersAsync();
        page.set(1);
        await vi.runAllTimersAsync();

        expect(value(pages, '1')).toEqual({ page: 1, call: 1 });
        expect(deferred.callsOf(1)).toBe(1);
        expect(deferred.requests.every((entry) => !entry.signal.aborted)).toBe(
          true,
        );
      });
    });

    it('leaves a key that failed alone', async () => {
      await runInCraftContext(async () => {
        const page = signal(1);
        const failing = vi.fn(({ params }: { params: number }) =>
          params === 1
            ? Promise.reject(new Error('down'))
            : new Promise<Page>(() => undefined),
        );
        const pages = craftUse(
          query(
            'pagesFailing',
            {
              params: () => page(),
              identifier: (current) => String(current),
              loader: failing,
            },
            insertCancelOnLeave(),
          ),
        );
        await vi.runAllTimersAsync();
        expect(craftUse(pages.select('1')!.status())).toBe('exception');

        page.set(2);
        page.set(1);
        await vi.runAllTimersAsync();

        expect(craftUse(pages.select('1')!.status())).toBe('exception');
        expect(failing).toHaveBeenCalledTimes(2);
      });
    });
  });

  describe('with insertPaginationPlaceholderData', () => {
    it('keeps the rows on screen while the key it came back to loads again', async () => {
      await runInCraftContext(async () => {
        const page = signal(1);
        const deferred = createDeferredLoader();
        const pages = craftUse(
          query(
            'pagesPlaceholder',
            {
              params: () => ({ page: page() }),
              identifier: (current) => String(current.page),
              loader: deferred.loader,
            },
            insertQueryPipe(
              insertCancelOnLeave(),
              insertPaginationPlaceholderData<Page>({
                initialValue: { page: 0, call: 0 },
              }),
            ),
          ),
        );
        const shown = () => ({
          rows: craftUse(pages.currentPageData()).page,
          status: craftUse(pages.currentPageStatus()),
          placeholder: craftUse(pages.isPlaceHolderData()),
        });

        deferred.answer(1, 1);
        await vi.runAllTimersAsync();
        expect(shown()).toEqual({
          rows: 1,
          status: 'resolved',
          placeholder: false,
        });

        // 2 is left before it answers: page 1 stays on screen throughout.
        page.set(2);
        expect(shown()).toEqual({
          rows: 1,
          status: 'loading',
          placeholder: true,
        });
        page.set(3);
        expect(deferred.request(2, 1).signal.aborted).toBe(true);
        expect(shown()).toEqual({
          rows: 1,
          status: 'loading',
          placeholder: true,
        });
        deferred.answer(3, 1);
        await vi.runAllTimersAsync();
        expect(shown().rows).toBe(3);

        // Back on 2: it asks again and the rows of 3 stay until it answers.
        page.set(2);
        await vi.runAllTimersAsync();
        expect(deferred.callsOf(2)).toBe(2);
        expect(shown()).toEqual({
          rows: 3,
          status: 'loading',
          placeholder: true,
        });
        deferred.answer(2, 2);
        await vi.runAllTimersAsync();
        expect(shown()).toEqual({
          rows: 2,
          status: 'resolved',
          placeholder: false,
        });
      });
    });
  });
});
