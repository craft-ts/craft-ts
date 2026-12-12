// @vitest-environment jsdom
import {
  withProviders,
  craftService,
  craftSignal as signal,
  craftPrivate,
  craftMethod,
} from '@craft-ts/core';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  expectTypeOf,
  it,
  onTestFinished,
  vi,
} from 'vitest';
import {
  ɵsetDebugSessionRecorderLookup,
  type ɵDebugSessionEventDetails,
  type ɵDebugSessionEventPhase,
  type ɵDebugSessionRecorder,
} from '@craft-ts/core/internal';
import {
  craftComputed,
  craftException,
  query,
  settled,
  state,
  type CraftExceptionResult,
  type CraftSettledSignal,
} from '@craft-ts/core';
import {
  button,
  catchNode,
  craftComponent,
  div,
  forNode,
  p,
  pendingNode,
  section,
  span,
  assertAccessible,
} from '../index';
import { renderCraftComponent } from './testing';
import type {
  CraftNodeChildrenPendingSources,
  CraftNodeChildrenSettledExceptions,
} from './render/vnode';

/** Records what the renderer reports to a debug session, without `@craft-ts/ai`. */
function recordRuntimeEvents() {
  const events: Array<
    Readonly<{ id: string; kind: string; phase: ɵDebugSessionEventPhase }> &
      ɵDebugSessionEventDetails
  > = [];
  const recorder: ɵDebugSessionRecorder = {
    activeClip: {},
    elapsedTime: () => 0,
    capture: (kind, phase, details = {}) => {
      const event = {
        id: `event-${events.length + 1}`,
        kind,
        phase,
        ...details,
      };
      events.push(event);
      return event;
    },
  };
  ɵsetDebugSessionRecorderLookup(() => recorder);
  onTestFinished(() => ɵsetDebugSessionRecorderLookup(() => null));
  return { events };
}

interface User {
  readonly id: string;
  readonly name: string;
}

const renderCraftComponentForSpec = renderCraftComponent as unknown as (
  component: unknown,
) => Promise<{
  nativeElement: HTMLElement;
  flush: () => Promise<void>;
  destroy: () => void;
}>;

describe('pendingNode', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.replaceChildren();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows the fallback until the source settles, then the subtree', async () => {
    const session = recordRuntimeEvents();
    const { PendingRootView, providePendingRootView } = craftService(
      { name: 'pendingRootView', providedIn: 'toProvide' },
      function* () {
        const users = yield* craftPrivate(
          query('users', {
            params: () => true,
            loader: async (): Promise<User[]> => {
              await new Promise((resolve) => setTimeout(resolve, 1000));
              return [{ id: '1', name: 'Ada' }];
            },
          }),
        );
        yield* craftComputed('firstName', function* () {
          const list = yield* settled(users);
          return list[0].name;
        });
      },
    );

    const root = craftComponent('pendingRoot', function* () {
      const { firstName } = yield* PendingRootView();
      return section([
        div([span(firstName)]).pipe(
          pendingNode({ fallback: () => p('chargement') }),
        ),
      ]);
    }).pipe(withProviders(() => [providePendingRootView()]));

    const {
      nativeElement: element,
      flush,
      destroy,
    } = await renderCraftComponentForSpec(root);

    expect(element.textContent).toContain('chargement');
    expect(element.textContent).not.toContain('Ada');
    const live = element.querySelector(
      '[aria-live="polite"][aria-busy="true"]',
    );
    expect(live?.getAttribute('aria-live')).toBe('polite');
    expect(live?.getAttribute('aria-busy')).toBe('true');
    await assertAccessible(element);

    await vi.runAllTimersAsync();
    await flush();

    expect(element.textContent).toContain('Ada');
    expect(element.textContent).not.toContain('chargement');
    expect(session.events).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'pending',
          phase: 'started',
          operationId: expect.any(String),
          payload: expect.objectContaining({
            source: 'users',
            mode: 'suspended',
            transition: 'visible',
            fallbackRendered: true,
          }),
        }),
        expect.objectContaining({
          kind: 'pending',
          phase: 'succeeded',
          payload: expect.objectContaining({
            source: 'users',
            mode: 'suspended',
            transition: 'settled',
          }),
        }),
      ]),
    );

    destroy();
  });

  it('suspends on a settled collection before rendering the first row', async () => {
    const { CollectionView, provideCollectionView } = craftService(
      { name: 'collectionView', providedIn: 'toProvide' },
      function* () {
        yield* query('users', {
          params: () => true,
          loader: async (): Promise<User[]> => {
            await new Promise((resolve) => setTimeout(resolve, 1000));
            return [{ id: '1', name: 'Ada' }];
          },
        });
      },
    );
    const root = craftComponent('pendingCollection', function* () {
      const { users } = yield* CollectionView();
      return forNode(users.settledValue, { track: (user) => user.id }, () =>
        span('row'),
      ).pipe(pendingNode.exhaustive({ users: () => p('loading') }));
    }).pipe(withProviders(() => [provideCollectionView()]));
    const { nativeElement, flush, destroy } =
      await renderCraftComponentForSpec(root);
    expect(nativeElement.textContent).toBe('loading');
    await vi.runAllTimersAsync();
    await flush();
    expect(nativeElement.textContent).toBe('row');
    destroy();
  });

  it('renders a settledValue bound directly in the template', async () => {
    const { PendingDirectView, providePendingDirectView } = craftService(
      { name: 'pendingDirectView', providedIn: 'toProvide' },
      function* () {
        const label = yield* query('label', {
          params: () => true,
          loader: async (): Promise<{ text: string }> => {
            await new Promise((resolve) => setTimeout(resolve, 1000));
            return { text: 'prêt' };
          },
        });
        yield* craftComputed('text', function* () {
          const settledLabel = yield* settled(label);
          return settledLabel.text;
        });
      },
    );

    const root = craftComponent('pendingDirect', function* () {
      const { text } = yield* PendingDirectView();
      return div([span(text)]).pipe(
        pendingNode({ fallback: () => p('attente') }),
      );
    }).pipe(withProviders(() => [providePendingDirectView()]));

    const {
      nativeElement: element,
      flush,
      destroy,
    } = await renderCraftComponentForSpec(root);
    expect(element.textContent).toContain('attente');

    await vi.runAllTimersAsync();
    await flush();
    expect(element.textContent).toContain('prêt');

    destroy();
  });

  it.each(['local', 'ancestor'] as const)(
    'shows the %s reloading slot while a settled source refetches',
    async (owner) => {
      const session = recordRuntimeEvents();
      const { PendingReloadingView, providePendingReloadingView } =
        craftService(
          { name: 'pendingReloadingView', providedIn: 'toProvide' },
          function* () {
            const reload = yield* state('reload', 0, function* ({ update }) {
              yield* craftMethod('again', () =>
                update((current) => current + 1),
              );
            });
            const users = yield* craftPrivate(
              query('users', {
                params: function* () {
                  const _reload = yield* reload();
                  return _reload;
                },
                loader: async ({ params }): Promise<User[]> => {
                  await new Promise((resolve) => setTimeout(resolve, 1000));
                  return [{ id: String(params), name: `Ada ${params}` }];
                },
              }),
            );
            yield* craftComputed('firstName', function* () {
              const list = yield* settled(users);
              return list[0].name;
            });
          },
        );

      const root = craftComponent(`pendingReloading-${owner}`, function* () {
        const { firstName, reload } = yield* PendingReloadingView();
        return section([
          button({ click: reload.again }, 'recharger'),
          div([span(firstName)])
            .pipe(
              pendingNode.exhaustive({
                users:
                  owner === 'local'
                    ? {
                        pending: () => p('vide'),
                        reloading: () => p('rafraichissement'),
                      }
                    : () => p('vide'),
              }),
            )
            .pipe(
              pendingNode({
                reloading: () =>
                  p(owner === 'ancestor' ? 'rafraichissement' : 'duplicate'),
              }),
            ),
        ]);
      }).pipe(withProviders(() => [providePendingReloadingView()]));

      const {
        nativeElement: element,
        flush,
        destroy,
      } = await renderCraftComponentForSpec(root);
      expect(element.textContent).toContain('vide');

      await vi.runAllTimersAsync();
      await flush();
      expect(element.textContent).toContain('Ada 0');

      (element.querySelector('button') as HTMLButtonElement).click();
      await flush();

      // A refetch keeps the stale value on screen and adds the indicator next
      // to it — it does not suspend.
      expect(element.textContent).toContain('rafraichissement');
      expect(element.textContent).not.toContain('duplicate');
      expect(element.textContent).toContain('Ada 0');
      expect(element.textContent).not.toContain('vide');

      await vi.runAllTimersAsync();
      await flush();
      expect(element.textContent).toContain('Ada 1');
      expect(element.textContent).not.toContain('rafraichissement');
      expect(session.events).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            kind: 'pending',
            phase: 'started',
            payload: expect.objectContaining({
              source: 'users',
              mode: 'reloading',
              transition: 'visible',
              fallbackRendered: true,
            }),
          }),
          expect.objectContaining({
            kind: 'pending',
            phase: 'succeeded',
            payload: expect.objectContaining({
              source: 'users',
              mode: 'reloading',
              transition: 'settled',
            }),
          }),
        ]),
      );

      destroy();
    },
  );

  it('routes a source exception to the catchNode, not to the fallback', async () => {
    const session = recordRuntimeEvents();
    const { PendingWithExceptionView, providePendingWithExceptionView } =
      craftService(
        { name: 'pendingWithExceptionView', providedIn: 'toProvide' },
        function* () {
          const users = yield* craftPrivate(
            query('users', {
              params: () =>
                shouldFail()
                  ? craftException({ _tag: 'MISSING_USER_ID' })
                  : true,
              loader: async (): Promise<User[]> => [{ id: '1', name: 'Ada' }],
            }),
          );
          yield* craftComputed('firstName', function* () {
            const list = yield* settled(users);
            return list[0].name;
          });
        },
      );

    const shouldFail = signal(true);
    const root = craftComponent('pendingWithException', function* () {
      const { firstName } = yield* PendingWithExceptionView();
      return section([
        div([span(firstName)])
          .pipe(pendingNode({ fallback: () => p('chargement') }))
          .pipe(
            catchNode.exhaustive({
              MISSING_USER_ID: () => p('identifiant manquant'),
            }),
          ),
      ]);
    }).pipe(withProviders(() => [providePendingWithExceptionView()]));

    const {
      nativeElement: element,
      flush,
      destroy,
    } = await renderCraftComponentForSpec(root);
    await vi.runAllTimersAsync();
    await flush();

    expect(element.textContent).toContain('identifiant manquant');
    expect(element.textContent).not.toContain('chargement');
    expect(element.querySelector('[role="alert"]')?.textContent).toContain(
      'identifiant manquant',
    );
    // The query parameter is already an exception, so the pending boundary
    // never enters a suspended state and must not invent a pending lifecycle.
    expect(session.events.some((event) => event.kind === 'pending')).toBe(
      false,
    );
    await assertAccessible(element);

    destroy();
  });

  it('picks the fallback of the pending source with the exhaustive form', async () => {
    const { PendingExhaustiveView, providePendingExhaustiveView } =
      craftService(
        { name: 'pendingExhaustiveView', providedIn: 'toProvide' },
        function* () {
          const users = yield* craftPrivate(
            query('users', {
              params: () => true,
              loader: async (): Promise<User[]> => {
                await new Promise((resolve) => setTimeout(resolve, 1000));
                return [{ id: '1', name: 'Ada' }];
              },
            }),
          );
          // The boundary is keyed on the QUERY name, even when the template only
          // ever sees the computed derived from it.
          yield* craftComputed('firstName', function* () {
            const list = yield* settled(users);
            return list[0].name;
          });
        },
      );

    const root = craftComponent('pendingExhaustive', function* () {
      const { firstName } = yield* PendingExhaustiveView();
      return div([span(firstName)]).pipe(
        pendingNode.exhaustive({ users: () => p('squelette utilisateurs') }),
      );
    }).pipe(withProviders(() => [providePendingExhaustiveView()]));

    const {
      nativeElement: element,
      flush,
      destroy,
    } = await renderCraftComponent(root);
    expect(element.textContent).toContain('squelette utilisateurs');

    await vi.runAllTimersAsync();
    await flush();
    expect(element.textContent).toContain('Ada');

    destroy();
  });
});

describe('pendingNode type-level contract', () => {
  // A type-only stand-in for `yield* query('users', ...)`: the contract under
  // test is the brand on `settledValue`, not how the ref is built.
  // Same fixture, with a source whose settled read can raise MISSING_USER_ID.
  const _asyncFailingTemplate = (): {
    readonly users: {
      readonly settledValue: CraftSettledSignal<
        string,
        'users',
        CraftExceptionResult<{ _tag: 'MISSING_USER_ID' }, undefined>
      >;
    };
  } => ({ users: { settledValue: (() => '') as never } });

  const _asyncTemplate = (): {
    readonly users: {
      readonly settledValue: CraftSettledSignal<string, 'users', never>;
    };
  } => ({ users: { settledValue: (() => '') as never } });

  it('tracks the list source even when rows read nothing asynchronous', () => {
    const users = signal<User[]>([]) as unknown as CraftSettledSignal<
      User[],
      'users',
      CraftExceptionResult<{ _tag: 'MISSING_USER_ID' }, undefined>
    >;
    const list = forNode(users, { track: (user) => user.id }, () =>
      span('row'),
    );
    craftComponent(
      'missingListPending',
      // @ts-expect-error the collection itself suspends
      () => list,
    );
    const pending = list.pipe(
      pendingNode.exhaustive({ users: () => p('loading') }),
    );
    craftComponent(
      'missingListCatch',
      // @ts-expect-error pending does not catch MISSING_USER_ID
      () => pending,
    );
    craftComponent('coveredList', () =>
      pending.pipe(
        catchNode.exhaustive({ MISSING_USER_ID: () => p('missing') }),
      ),
    );
  });

  it('bubbles the async source up through the node tree', () => {
    const { users } = _asyncTemplate();
    const _tree = section([div([span(users.settledValue)])]);

    expectTypeOf<
      CraftNodeChildrenPendingSources<typeof _tree>
    >().toEqualTypeOf<'users'>();
  });

  it('clears the source once a pendingNode covers it', () => {
    const { users } = _asyncTemplate();
    const _covered = div([span(users.settledValue)]).pipe(
      pendingNode({ fallback: () => p('…') }),
    );

    expectTypeOf<
      CraftNodeChildrenPendingSources<typeof _covered>
    >().toBeNever();
  });

  it('keeps obligations from the reloading UI separate from the initial fallback', () => {
    const { users } = _asyncFailingTemplate();
    const _tree = div('content').pipe(
      pendingNode({
        fallback: () => p('loading'),
        reloading: () => span(users.settledValue),
      }),
    );
    expectTypeOf<
      CraftNodeChildrenPendingSources<typeof _tree>
    >().toEqualTypeOf<'users'>();
    expectTypeOf<
      CraftNodeChildrenSettledExceptions<typeof _tree>
    >().toEqualTypeOf<'MISSING_USER_ID'>();
  });

  it('clears only the sources the exhaustive form lists', () => {
    const { users } = _asyncTemplate();
    const _covered = div([span(users.settledValue)]).pipe(
      pendingNode.exhaustive({ users: () => p('…') }),
    );

    expectTypeOf<
      CraftNodeChildrenPendingSources<typeof _covered>
    >().toBeNever();
  });

  it('rejects an exhaustive block that misses a source', () => {
    const { users } = _asyncTemplate();

    div([span(users.settledValue)]).pipe(
      // @ts-expect-error 'users' has no fallback in this boundary
      pendingNode.exhaustive({ orders: () => p('…') }),
    );
  });

  it('preserves insertion resource sources through the template boundary', () => {
    const {
      PendingInsertionResourceView,
      providePendingInsertionResourceView,
    } = craftService(
      { name: 'pendingInsertionResourceView', providedIn: 'toProvide' },
      function* () {
        yield* query(
          'users',
          {
            params: () => true,
            loader: async (): Promise<User[]> => [],
          },
          function* ({ resource }) {
            yield* craftComputed('count', function* () {
              return (yield* settled(resource)).length;
            });
          },
        );
      },
    );

    const root = craftComponent('pendingInsertionResource', function* () {
      const { users } = yield* PendingInsertionResourceView();
      return div([span(users.count)]).pipe(
        pendingNode.exhaustive({ users: () => p('…') }),
      );
    }).pipe(withProviders(() => [providePendingInsertionResourceView()]));

    expect(root).toBeDefined();
  });

  it('requires an explicit shell for client-only SSR', () => {
    const invalidBoundary = () =>
      // @ts-expect-error client-only SSR must render a stable server shell
      pendingNode({ ssr: 'client' });
    const validBoundary = pendingNode({
      ssr: 'client',
      fallback: () => p('browser shell'),
    });

    expect(invalidBoundary).toBeTypeOf('function');
    expect(validBoundary).toBeTypeOf('function');
  });

  it('bubbles a settled read exception up until a catchNode clears it', () => {
    const _uncaught = () => {
      const users = _asyncFailingTemplate().users;
      return div([span(users.settledValue)]).pipe(
        pendingNode({ fallback: () => p('…') }),
      );
    };
    const _caught = () =>
      _uncaught().pipe(catchNode.exhaustive({ MISSING_USER_ID: () => p('…') }));

    // A pending boundary is not an exception boundary.
    expectTypeOf<
      CraftNodeChildrenSettledExceptions<ReturnType<typeof _uncaught>>
    >().toEqualTypeOf<'MISSING_USER_ID'>();
    expectTypeOf<
      CraftNodeChildrenSettledExceptions<ReturnType<typeof _caught>>
    >().toBeNever();
  });

  it('rejects a template whose settled read exception has no catchNode', () => {
    craftComponent(
      'uncaughtSettledException',
      // @ts-expect-error MISSING_USER_ID can be raised by the settled read and
      // is not handled by any catchNode
      () => {
        const { users } = _asyncFailingTemplate();
        return div([span(users.settledValue)]).pipe(
          pendingNode({ fallback: () => p('…') }),
        );
      },
    );
  });

  it('rejects a template that renders an async craftComputed with no boundary', () => {
    craftComponent(
      'uncoveredComputed',
      // @ts-expect-error the 'users' source reached through the computed has no
      // pendingNode to show its loading state
      function* () {
        const users = yield* query('users', {
          params: () => true,
          loader: async (): Promise<{ text: string }> => ({ text: '' }),
        });
        const label = yield* craftComputed('label', function* () {
          const settledUsers = yield* settled(users);
          return settledUsers.text;
        });
        return div([span(label)]);
      },
    );
  });

  it('rejects a template that renders an async source with no boundary', () => {
    craftComponent(
      'uncovered',
      // @ts-expect-error the 'users' source has no pendingNode to show it
      () => {
        const { users } = _asyncTemplate();
        return div([span(users.settledValue)]);
      },
    );
  });
});
