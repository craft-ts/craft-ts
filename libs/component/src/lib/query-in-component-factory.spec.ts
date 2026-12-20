// @vitest-environment jsdom
import { getActiveSub } from 'alien-signals';
import { afterEach, describe, expect, it } from 'vitest';
import {
  asyncProcess,
  craftComputed,
  craftMethod,
  craftService,
  craftStateMachine,
  initStateMachine,
  insertForm,
  mutation,
  on$,
  provideCraftRouter,
  query,
  queryParams,
  source$,
  state,
  transitionStep,
  withProviders,
} from '@craft-ts/core';
import { asyncStateNode, noFeedback } from './async-state-node';
import { craftComponent } from './component';
import { button, div, p } from './hyperscript';
import { renderCraftComponent } from './testing';

afterEach(() => document.body.replaceChildren());

/** Lets the loader promises resolve and the renders they cause run. */
async function settle(view: { flush: () => Promise<void> }): Promise<void> {
  for (let round = 0; round < 10; round += 1) {
    await view.flush();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

/**
 * A loader that stops answering after `LOOP_LIMIT` calls, so that a reload
 * loop ends in a wrong count instead of hanging the run.
 */
const LOOP_LIMIT = 50;
function countedLoader() {
  let loads = 0;
  return {
    loads: () => loads,
    load: () => {
      loads += 1;
      return loads > LOOP_LIMIT
        ? new Promise<string>(() => undefined)
        : Promise.resolve('Ada');
    },
  };
}

describe('a primitive declared in a component factory', () => {
  it('loads a query once and renders its data, as through a service', async () => {
    const direct = countedLoader();
    const served = countedLoader();
    const Direct = craftComponent('DirectQuery', function* () {
      const user = yield* query('user', {
        params: () => true as const,
        loader: direct.load,
      });
      return div([
        asyncStateNode(user, {
          busy: noFeedback(
            'The spec asserts the settled text, not the loading state.',
          ),
        }),
        p(function* () {
          return String(yield* user.value());
        }),
      ]);
    });
    const { ServedUserView, provideServedUserView } = craftService(
      { name: 'servedUserView', providedIn: 'toProvide' },
      function* () {
        yield* query('user', {
          params: () => true as const,
          loader: served.load,
        });
      },
    );
    const Served = craftComponent('ServedQuery', function* () {
      const { user } = yield* ServedUserView();
      return div([
        asyncStateNode(user, {
          busy: noFeedback(
            'The spec asserts the settled text, not the loading state.',
          ),
        }),
        p(function* () {
          return String(yield* user.value());
        }),
      ]);
    }).pipe(withProviders(() => [provideServedUserView()]));

    const throughFactory = await renderCraftComponent(Direct);
    const throughService = await renderCraftComponent(Served);
    await settle(throughFactory);
    await settle(throughService);

    expect(served.loads()).toBe(1);
    expect(throughService.element.textContent).toBe('Ada');
    expect(direct.loads()).toBe(1);
    expect(throughFactory.element.textContent).toBe('Ada');
    throughFactory.destroy();
    throughService.destroy();
  });

  it('loads a query once when nothing reads it', async () => {
    const user = countedLoader();
    const Unread = craftComponent('UnreadQuery', function* () {
      yield* query('user', { params: () => true as const, loader: user.load });
      return p('static');
    });

    const view = await renderCraftComponent(Unread);
    await settle(view);

    expect(user.loads()).toBe(1);
    expect(view.element.textContent).toBe('static');
    view.destroy();
  });

  it('runs an asyncProcess once', async () => {
    const work = countedLoader();
    const Page = craftComponent('DirectAsyncProcess', function* () {
      const greeting = yield* asyncProcess('greeting', {
        params: () => true as const,
        loader: work.load,
      });
      return div([
        asyncStateNode(greeting, {
          busy: noFeedback(
            'The spec asserts the settled text, not the loading state.',
          ),
        }),
        p(function* () {
          return String(yield* greeting.value());
        }),
      ]);
    });

    const view = await renderCraftComponent(Page);
    await settle(view);

    expect(work.loads()).toBe(1);
    expect(view.element.textContent).toBe('Ada');
    view.destroy();
  });

  it('keeps the value of a state across its updates', async () => {
    let renders = 0;
    const Counter = craftComponent('DirectState', function* () {
      renders += 1;
      const count = yield* state('count', 0, function* ({ state, update }) {
        yield* craftMethod('increment', () => update((value) => value + 1));
        yield* craftComputed('double', function* () {
          return (yield* state()) * 2;
        });
      });
      return div([
        button('increment', { click: count.increment }, '+'),
        p([count, ' / ', count.double]),
      ]);
    });

    const view = await renderCraftComponent(Counter);
    for (let click = 0; click < 2; click += 1) {
      view.element.querySelector('button')!.click();
      await settle(view);
    }

    expect(view.element.querySelector('p')?.textContent).toBe('2 / 4');
    expect(renders).toBe(1);
    view.destroy();
  });

  it('keeps the outcome of a mutation', async () => {
    const save = countedLoader();
    const Page = craftComponent('DirectMutation', function* () {
      const saving = yield* mutation('save', {
        method: (name: string) => name,
        loader: save.load,
      });
      return div([
        button('save', { click: () => saving.mutate('Ada') }, 'Save'),
        asyncStateNode(saving, {
          busy: noFeedback(
            'The spec asserts the settled text, not the loading state.',
          ),
        }),
        p(saving.status),
      ]);
    });

    const view = await renderCraftComponent(Page);
    view.element.querySelector('button')!.click();
    await settle(view);

    expect(save.loads()).toBe(1);
    expect(view.element.querySelector('p')?.textContent).toBe('resolved');
    view.destroy();
  });
});

/** How many dependencies the running effect has: here, the component render. */
function subscriptions(): number {
  let count = 0;
  for (let link = getActiveSub()?.deps; link; link = link.nextDep) {
    count += 1;
  }
  return count;
}

// Shared by every run of a declaration, so that the cap ends a reload loop.
const queried = countedLoader();
const processed = countedLoader();
const mutated = countedLoader();

const declarations: Record<string, () => Generator<unknown, unknown, unknown>> =
  {
    query: () =>
      query('q', { params: () => true as const, loader: queried.load }),
    asyncProcess: () =>
      asyncProcess('a', {
        params: () => true as const,
        loader: processed.load,
      }),
    mutation: () =>
      mutation('m', {
        method: (name: string) => name,
        loader: mutated.load,
      }),
    'state with a computed insertion': () =>
      state('count', 0, function* ({ state }) {
        yield* craftComputed('double', function* () {
          return (yield* state()) * 2;
        });
      }),
    'state with a form': () => state('form', { name: 'Ada' }, insertForm()),
    'unnamed state': () => state(0),
    queryParams: () =>
      queryParams('pagination', {
        state: {
          page: {
            fallbackValue: 1,
            codec: {
              decode: (value: string) => Number(value),
              encode: (value: unknown) => String(value),
            },
          },
        },
      }),
    craftStateMachine: () =>
      craftStateMachine(
        'submission',
        function* () {
          yield* source$<void, 'submit$'>('submit$');
        },
        function* (context, transit) {
          return {
            open: transitionStep(function* () {
              yield* initStateMachine(() => transit());
            }),
            pending: transitionStep(function* () {
              yield* on$(context.submit$, () => transit());
            }),
          };
        },
        function* (context) {
          return { open: { submit$: context.submit$ } };
        },
      ),
  };

describe('declaring a primitive', () => {
  // A subscription runs the factory again, which declares the primitive again.
  it.each(Object.keys(declarations))(
    'does not subscribe the component factory: %s',
    async (kind) => {
      let added: number | undefined;
      let declared: unknown;
      const Page = craftComponent(
        `Declares-${kind.replaceAll(' ', '-')}`,
        function* () {
          const before = subscriptions();
          declared = yield* declarations[kind]!();
          added = subscriptions() - before;
          return p('declared');
        },
      );

      const view = await renderCraftComponent(Page, {
        providers: provideCraftRouter([]) as never,
      });

      expect(declared).toBeDefined();
      expect(added).toBe(0);
      expect(view.element.textContent).toBe('declared');
      view.destroy();
    },
  );
});
