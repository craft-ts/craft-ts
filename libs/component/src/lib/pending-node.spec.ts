// @vitest-environment jsdom
import { withProviders, craftService } from '@craft-ts/core';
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
  craftSignal as signal,
  query,
  settled,
  type CraftExceptionResult,
  type CraftSettledSignal,
} from '@craft-ts/core';
import {
  asyncStateNode,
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
import { slotted } from './async-slot.fixture';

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

  it('detaches the subtree until the source settles, while asyncStateNode shows the indicator', async () => {
    const session = recordRuntimeEvents();
    const { PendingRootView, providePendingRootView } = craftService(
      { name: 'pendingRootView', providedIn: 'toProvide' },
      function* () {
        const users = yield* query('users', {
          params: () => true as const,
          loader: async (): Promise<User[]> => {
            await new Promise((resolve) => setTimeout(resolve, 1000));
            return [{ id: '1', name: 'Ada' }];
          },
        });
        yield* craftComputed('firstName', function* () {
          const list = yield* settled(users);
          return list[0].name;
        });
      },
    );

    const root = craftComponent('pendingRoot', function* () {
      const { users, firstName } = yield* PendingRootView();
      return section([
        slotted(asyncStateNode(users, { loading: () => p('chargement') })),
        div([span(firstName)]).pipe(pendingNode()),
      ]);
    }).pipe(withProviders(() => [providePendingRootView()]));

    const {
      nativeElement: element,
      flush,
      destroy,
    } = await renderCraftComponentForSpec(root);

    expect(element.textContent).toContain('chargement');
    expect(element.textContent).not.toContain('Ada');
    // The boundary renders nothing of its own: no indicator is hosted in it.
    // (The only `div` is the slot fixture around the feedback.)
    expect(element.querySelectorAll('div')).toHaveLength(1);
    expect(element.querySelector('div > span > div')).toBeNull();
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
            fallbackRendered: false,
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
          params: () => true as const,
          loader: async (): Promise<User[]> => {
            await new Promise((resolve) => setTimeout(resolve, 1000));
            return [{ id: '1', name: 'Ada' }];
          },
        });
      },
    );
    const root = craftComponent('pendingCollection', function* () {
      const { users } = yield* CollectionView();
      return div([
        slotted(asyncStateNode(users, { loading: () => p('loading') })),
        forNode(users.settledValue, { track: (user) => user.id }, () =>
          span('row'),
        ).pipe(pendingNode()),
      ]);
    }).pipe(withProviders(() => [provideCollectionView()]));
    const { nativeElement, flush, destroy } =
      await renderCraftComponentForSpec(root);
    expect(nativeElement.textContent).toBe('loading');
    await vi.runAllTimersAsync();
    await flush();
    expect(nativeElement.textContent).toBe('row');
    destroy();
  });

  it('keeps the answer of another source visible while this boundary hides its subtree', async () => {
    const usersFail = signal(true);
    const { TwoSourcesView, provideTwoSourcesView } = craftService(
      { name: 'twoSourcesView', providedIn: 'toProvide' },
      function* () {
        yield* query('users', {
          params: () => true as const,
          loader: async () => {
            await new Promise((resolve) => setTimeout(resolve, 10));
            return usersFail()
              ? craftException({ _tag: 'USERS_ERR' })
              : [{ id: 'u', name: 'user' }];
          },
        });
        yield* query('orders', {
          params: () => true as const,
          loader: async (): Promise<User[]> => {
            await new Promise((resolve) => setTimeout(resolve, 100000));
            return [{ id: 'o', name: 'order' }];
          },
        });
      },
    );
    const root = craftComponent('pendingTwoSources', function* () {
      const { users, orders } = yield* TwoSourcesView();
      return div([
        slotted(
          asyncStateNode(users, {
            loading: () => p('USERS-LOADING'),
            exception: { USERS_ERR: () => p('USERS-ERR') },
          }),
        ),
        slotted(asyncStateNode(orders, { loading: () => p('ORDERS-LOADING') })),
        div([
          forNode(users.settledValue, { track: (u) => u.id }, () =>
            span('user'),
          ),
          forNode(orders.settledValue, { track: (o) => o.id }, () =>
            span('order'),
          ),
        ]).pipe(pendingNode()),
      ]);
    }).pipe(withProviders(() => [provideTwoSourcesView()]));
    const { nativeElement, flush, destroy } =
      await renderCraftComponentForSpec(root);
    await vi.advanceTimersByTimeAsync(50);
    await flush();
    expect(nativeElement.textContent).toContain('ORDERS-LOADING');
    expect(nativeElement.textContent).toContain('USERS-ERR');
    destroy();
  });

  it('renders a settledValue bound directly in the template', async () => {
    const { PendingDirectView, providePendingDirectView } = craftService(
      { name: 'pendingDirectView', providedIn: 'toProvide' },
      function* () {
        const label = yield* query('label', {
          params: () => true as const,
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
      const { label, text } = yield* PendingDirectView();
      return div([
        slotted(asyncStateNode(label, { loading: () => p('attente') })),
        div([span(text)]).pipe(pendingNode()),
      ]);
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

  it('routes a source exception to the catchNode, not to the boundary', async () => {
    const session = recordRuntimeEvents();
    const { PendingWithExceptionView, providePendingWithExceptionView } =
      craftService(
        { name: 'pendingWithExceptionView', providedIn: 'toProvide' },
        function* () {
          const users = yield* query('users', {
            params: () =>
              shouldFail() ? craftException({ _tag: 'MISSING_USER_ID' }) : true,
            loader: async (): Promise<User[]> => [{ id: '1', name: 'Ada' }],
          });
          yield* craftComputed('firstName', function* () {
            const list = yield* settled(users);
            return list[0].name;
          });
        },
      );

    const shouldFail = signal(true);
    const root = craftComponent('pendingWithException', function* () {
      const { users, firstName } = yield* PendingWithExceptionView();
      return section([
        slotted(
          asyncStateNode(users, {
            loading: () => p('chargement'),
            reloading: () => p('chargement'),
          }),
        ),
        div([span(firstName)])
          .pipe(pendingNode())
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
    // The query parameter is already an exception, so the boundary never
    // enters a suspended state and must not invent a pending lifecycle.
    expect(session.events.some((event) => event.kind === 'pending')).toBe(
      false,
    );
    await assertAccessible(element);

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
    const { users } = _asyncFailingTemplate();
    const list = forNode(
      users.settledValue as unknown as CraftSettledSignal<
        User[],
        'users',
        CraftExceptionResult<{ _tag: 'MISSING_USER_ID' }, undefined>
      >,
      { track: (user) => user.id },
      () => span('row'),
    );
    craftComponent(
      'missingListPending',
      // @ts-expect-error the collection itself suspends
      () => list,
    );
    const pending = list.pipe(pendingNode());
    craftComponent(
      'missingListCatch',
      // @ts-expect-error nobody answers users, and pending does not catch MISSING_USER_ID
      () => pending,
    );
    craftComponent('coveredList', () =>
      div([
        slotted(asyncStateNode(users, { loading: () => p('…') })),
        pending.pipe(
          catchNode.exhaustive({ MISSING_USER_ID: () => p('missing') }),
        ),
      ]),
    );
  });

  it('bubbles the async source up through the node tree', () => {
    const { users } = _asyncTemplate();
    const _tree = section([div([span(users.settledValue)])]);

    expectTypeOf<
      CraftNodeChildrenPendingSources<typeof _tree>
    >().toEqualTypeOf<'users'>();
  });

  it('does not clear the source: only asyncStateNode answers it', () => {
    const { users } = _asyncTemplate();
    const _bounded = div([span(users.settledValue)]).pipe(pendingNode());
    const _answered = div([
      asyncStateNode(users, { loading: () => p('…') }),
      _bounded,
    ]);

    expectTypeOf<
      CraftNodeChildrenPendingSources<typeof _bounded>
    >().toEqualTypeOf<'users'>();
    expectTypeOf<
      CraftNodeChildrenPendingSources<typeof _answered>
    >().toEqualTypeOf<'users'>();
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
            params: () => true as const,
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
      return div([
        slotted(asyncStateNode(users, { loading: () => p('…') })),
        div([span(users.count)]).pipe(pendingNode()),
      ]);
    }).pipe(withProviders(() => [providePendingInsertionResourceView()]));

    expect(root).toBeDefined();
  });

  it('takes the SSR mode as its only option', () => {
    const clientOnly = pendingNode({ ssr: 'client' });
    const defaults = pendingNode();
    // @ts-expect-error a boundary renders nothing: no fallback to name
    const withFallback = pendingNode({ fallback: () => p('shell') });

    expect(clientOnly).toBeTypeOf('function');
    expect(defaults).toBeTypeOf('function');
    expect(withFallback).toBeTypeOf('function');
  });

  it('bubbles a settled read exception up until a catchNode clears it', () => {
    const _uncaught = () => {
      const users = _asyncFailingTemplate().users;
      return div([span(users.settledValue)]).pipe(pendingNode());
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
        return div([
          slotted(asyncStateNode(users, { loading: () => p('…') })),
          div([span(users.settledValue)]).pipe(pendingNode()),
        ]);
      },
    );
  });

  it('rejects a template that renders an async craftComputed with no answer', () => {
    craftComponent(
      'uncoveredComputed',
      // @ts-expect-error the 'users' source reached through the computed has no
      // asyncStateNode to show its loading state
      function* () {
        const users = yield* query('users', {
          params: () => true as const,
          loader: async (): Promise<{ text: string }> => ({ text: '' }),
        });
        const label = yield* craftComputed('label', function* () {
          const settledUsers = yield* settled(users);
          return settledUsers.text;
        });
        return div([span(label)]).pipe(pendingNode());
      },
    );
  });

  it('rejects a template that renders an async source with no answer', () => {
    craftComponent(
      'uncovered',
      // @ts-expect-error the 'users' source has no asyncStateNode to show it
      () => {
        const { users } = _asyncTemplate();
        return div([span(users.settledValue)]);
      },
    );
  });
});
