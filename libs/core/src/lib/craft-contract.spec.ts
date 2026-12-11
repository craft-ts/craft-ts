// The contract readers answer the same four questions whatever they are given.
// One `it` per kind of thing: what it gives, how it can fail, what it needs,
// what it waits for.
import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  catchTag,
  craftComputed,
  craftException,
  craftExceptionHandler,
  craftGen,
  craftRoute,
  craftRoutes,
  craftService,
  mutation,
  query,
  settled,
  state,
} from '../index';
import type {
  ContractOf,
  CraftExceptionResult,
  CraftRouteOf,
  CraftSettledSignal,
  ExceptionCodesOf,
  ExceptionsOf,
  GetServiceOutput,
  PendingSourcesOf,
  RequirementsOf,
  Signal,
  SuccessOf,
} from '../index';

type User = { id: string; name: string };

const { Session, provideSession } = craftService(
  { name: 'Session', providedIn: 'toProvide' },
  function* () {
    yield* state('token', '');
  },
);
const { Clock } = craftService(
  { name: 'Clock', providedIn: 'global' },
  function* () {
    yield* state('now', 0);
  },
);

/** Needs `Session`; fails with `NOT_AUTHENTICATED` or `NOT_FOUND`. */
const loadUser = craftGen(function* (id: string) {
  const session = yield* Session();
  yield* Clock();
  if (!session.token()) return craftException({ _tag: 'NOT_AUTHENTICATED' });
  if (!id) return craftException({ _tag: 'NOT_FOUND' }, { id });
  return { id, name: 'Ada' } satisfies User;
});

const { Users } = craftService(
  { name: 'Users', providedIn: 'toProvide' },
  function* () {
    const users = yield* query('users', {
      params: () => '1',
      loader: function* ({ params }) {
        return yield* loadUser(params);
      },
    });
    yield* mutation('rename', {
      method: (name: string) => name,
      loader: function* ({ params }) {
        return yield* loadUser(params);
      },
    });
    yield* state('count', 0);
    yield* craftComputed('firstName', function* () {
      const user = yield* settled(users);
      return user.name;
    });
  },
);
type UsersApi = GetServiceOutput<typeof Users>;

describe('contract readers', () => {
  it('reads a craftGen program, from its factory or from an invocation', () => {
    type Expected = {
      readonly success: User;
      readonly exceptions: 'NOT_AUTHENTICATED' | 'NOT_FOUND';
      readonly requirements: 'Session';
      readonly pendingSources: never;
    };

    expectTypeOf<ContractOf<typeof loadUser>>().toEqualTypeOf<Expected>();
    expectTypeOf<
      ContractOf<ReturnType<typeof loadUser>>
    >().toEqualTypeOf<Expected>();
    // A global service is nobody's to provide.
    expectTypeOf<RequirementsOf<typeof loadUser>>().toEqualTypeOf<'Session'>();

    expect(typeof loadUser).toBe('function');
  });

  it('keeps the payload of each exception', () => {
    expectTypeOf<
      Extract<ExceptionsOf<typeof loadUser>, { _tag: 'NOT_FOUND' }>
    >().toExtend<CraftExceptionResult<{ _tag: 'NOT_FOUND' }, { id: string }>>();
    expectTypeOf<ExceptionCodesOf<typeof loadUser>>().toEqualTypeOf<
      'NOT_AUTHENTICATED' | 'NOT_FOUND'
    >();
  });

  it('reads the exceptions a bare generator still returns', () => {
    const bare = function* (id: string) {
      if (!id) return craftException({ _tag: 'EMPTY' });
      return id.length;
    };

    expectTypeOf<ContractOf<typeof bare>>().toEqualTypeOf<{
      readonly success: number;
      readonly exceptions: 'EMPTY';
      readonly requirements: never;
      readonly pendingSources: never;
    }>();

    expect(typeof bare).toBe('function');
  });

  it('follows catchTag: one code less, a wider success, the same requirements', () => {
    const userOrNull = () =>
      loadUser('1').pipe(
        catchTag('NOT_FOUND', function* () {
          return null;
        }),
      );

    expectTypeOf<ContractOf<typeof userOrNull>>().toEqualTypeOf<{
      readonly success: User | null;
      readonly exceptions: 'NOT_AUTHENTICATED';
      readonly requirements: 'Session';
      readonly pendingSources: never;
    }>();

    expect(typeof userOrNull).toBe('function');
  });

  it('merges what two programs carry when one delegates to the other', () => {
    const page = craftGen(function* () {
      const user = yield* loadUser('1');
      if (user.name === '') return craftException({ _tag: 'ANONYMOUS' });
      return user.name;
    });

    expectTypeOf<ContractOf<typeof page>>().toEqualTypeOf<{
      readonly success: string;
      readonly exceptions: 'NOT_AUTHENTICATED' | 'NOT_FOUND' | 'ANONYMOUS';
      readonly requirements: 'Session';
      readonly pendingSources: never;
    }>();

    expect(typeof page).toBe('function');
  });

  it('reads a service: its API, itself to provide, and what it needs in turn', () => {
    expectTypeOf<SuccessOf<typeof Users>>().toEqualTypeOf<UsersApi>();
    expectTypeOf<keyof SuccessOf<typeof Users>>().toEqualTypeOf<
      'users' | 'rename' | 'count' | 'firstName'
    >();
    expectTypeOf<RequirementsOf<typeof Users>>().toEqualTypeOf<
      'Users' | 'Session'
    >();
    // What its resources hold stays on them.
    expectTypeOf<ExceptionCodesOf<typeof Users>>().toEqualTypeOf<never>();
    expectTypeOf<PendingSourcesOf<typeof Users>>().toEqualTypeOf<never>();

    expectTypeOf<RequirementsOf<typeof Clock>>().toEqualTypeOf<never>();
    expectTypeOf<keyof SuccessOf<typeof Clock>>().toEqualTypeOf<'now'>();

    expect(typeof Users).toBe('function');
    expect(typeof Clock).toBe('function');
  });

  it('reads a resource through its settled value', () => {
    expectTypeOf<ContractOf<UsersApi['users']>>().toEqualTypeOf<{
      readonly success: User;
      readonly exceptions: 'NOT_AUTHENTICATED' | 'NOT_FOUND';
      readonly requirements: 'Session';
      readonly pendingSources: 'users';
    }>();
    expectTypeOf<ContractOf<UsersApi['rename']>>().toEqualTypeOf<{
      readonly success: User;
      readonly exceptions: 'NOT_AUTHENTICATED' | 'NOT_FOUND';
      readonly requirements: 'Session';
      readonly pendingSources: 'rename';
    }>();
  });

  it('reads a reactive value, and what a settled read left on it', () => {
    expectTypeOf<ContractOf<UsersApi['count']>>().toEqualTypeOf<{
      readonly success: number;
      readonly exceptions: never;
      readonly requirements: never;
      readonly pendingSources: never;
    }>();
    // A computed that consumed `settled(users)` waits and fails like `users`.
    expectTypeOf<ContractOf<UsersApi['firstName']>>().toEqualTypeOf<{
      readonly success: string;
      readonly exceptions: 'NOT_AUTHENTICATED' | 'NOT_FOUND';
      readonly requirements: never;
      readonly pendingSources: 'users';
    }>();
    expectTypeOf<
      ContractOf<UsersApi['users']['settledValue']>
    >().toEqualTypeOf<{
      readonly success: User;
      readonly exceptions: 'NOT_AUTHENTICATED' | 'NOT_FOUND';
      readonly requirements: never;
      readonly pendingSources: 'users';
    }>();
    expectTypeOf<
      PendingSourcesOf<CraftSettledSignal<number, 'prices'>>
    >().toEqualTypeOf<'prices'>();
    expectTypeOf<SuccessOf<Signal<number>>>().toEqualTypeOf<number>();
  });

  it('reads a route: what handleExceptions has to cover, what is left to provide', () => {
    const guard = craftGen(function* () {
      const user = yield* loadUser('1');
      return user.name.length > 0;
    });
    const handlers = {
      NOT_AUTHENTICATED: craftExceptionHandler(function* ({ globalError }) {
        return globalError();
      }),
      NOT_FOUND: craftExceptionHandler(function* ({ globalError }) {
        return globalError();
      }),
    };
    const { contractRoutes } = craftRoutes('contract', [
      craftRoute(
        'guarded',
        { canActivate: guard, loadChildren: () => Promise.resolve([]) },
        handlers,
      ),
      craftRoute(
        'provided',
        { canActivate: guard, loadChildren: () => Promise.resolve([]) },
        handlers,
      ).withProviders(() => [provideSession()]),
    ]);
    type Route<Path extends string> = CraftRouteOf<typeof contractRoutes, Path>;

    // The guard needs Session: a route with no component still has requirements.
    expectTypeOf<ContractOf<Route<'guarded'>>>().toEqualTypeOf<{
      readonly success: never;
      readonly exceptions: 'NOT_AUTHENTICATED' | 'NOT_FOUND';
      readonly requirements: 'Session';
      readonly pendingSources: never;
    }>();
    // Its own providers answer for it.
    expectTypeOf<RequirementsOf<Route<'provided'>>>().toEqualTypeOf<never>();
    // A path the collection does not have carries nothing.
    expectTypeOf<ContractOf<Route<'elsewhere'>>>().toEqualTypeOf<{
      readonly success: never;
      readonly exceptions: never;
      readonly requirements: never;
      readonly pendingSources: never;
    }>();

    expect(contractRoutes.name).toBe('contract');
  });

  it('reads a route mounted by loadChildren, by its full path', () => {
    const guard = craftGen(function* () {
      const user = yield* loadUser('1');
      return user.name.length > 0;
    });
    const handlers = {
      NOT_AUTHENTICATED: craftExceptionHandler(function* ({ globalError }) {
        return globalError();
      }),
      NOT_FOUND: craftExceptionHandler(function* ({ globalError }) {
        return globalError();
      }),
    };
    const { childRoutes } = craftRoutes('child', [
      craftRoute(
        'users',
        { canActivate: guard, loadChildren: () => Promise.resolve([]) },
        handlers,
      ),
    ]);
    const { parentRoutes } = craftRoutes('parent', [
      { path: 'team/:teamId', loadChildren: async () => childRoutes },
      {
        path: 'admin',
        providers: [provideSession()],
        loadChildren: async () => childRoutes,
      },
    ]);
    type Route<Path extends string> = CraftRouteOf<typeof parentRoutes, Path>;

    // The same route, in its own collection and through its parent.
    expectTypeOf<
      ContractOf<CraftRouteOf<typeof childRoutes, 'users'>>
    >().toEqualTypeOf<ContractOf<Route<'team/:teamId/users'>>>();
    expectTypeOf<ContractOf<Route<'team/:teamId/users'>>>().toEqualTypeOf<{
      readonly success: never;
      readonly exceptions: 'NOT_AUTHENTICATED' | 'NOT_FOUND';
      readonly requirements: 'Session';
      readonly pendingSources: never;
    }>();
    // What a parent provides is taken off its children.
    expectTypeOf<RequirementsOf<Route<'admin/users'>>>().toEqualTypeOf<never>();
    expectTypeOf<ExceptionCodesOf<Route<'admin/users'>>>().toEqualTypeOf<
      'NOT_AUTHENTICATED' | 'NOT_FOUND'
    >();
    // The parent itself guards nothing.
    expectTypeOf<
      ExceptionCodesOf<Route<'team/:teamId'>>
    >().toEqualTypeOf<never>();

    expect(parentRoutes.name).toBe('parent');
  });

  it('reads a resource by identifier through what selectOrCreate hands back', () => {
    const { Team } = craftService(
      { name: 'Team', providedIn: 'toProvide' },
      function* () {
        yield* query('members', {
          params: () => '1',
          identifier: (id: string) => id,
          loader: function* ({ params }) {
            return yield* loadUser(params);
          },
        });
        yield* query('archived', {
          params: () => '1',
          identifier: (id: string) => id,
          loader: async ({ params }) =>
            params ? { id: params } : craftException({ _tag: 'ARCHIVE_GONE' }),
        });
      },
    );
    type TeamApi = GetServiceOutput<typeof Team>;

    expectTypeOf<ContractOf<TeamApi['members']>>().toEqualTypeOf<{
      readonly success: User;
      readonly exceptions: 'NOT_AUTHENTICATED' | 'NOT_FOUND';
      readonly requirements: 'Session';
      readonly pendingSources: 'members';
    }>();
    expectTypeOf<ContractOf<TeamApi['archived']>>().toEqualTypeOf<{
      readonly success: { id: string };
      readonly exceptions: 'ARCHIVE_GONE';
      readonly requirements: never;
      readonly pendingSources: 'archived';
    }>();

    expect(typeof Team).toBe('function');
  });

  it('reads a service shortcut: its member, and the service to provide', () => {
    // A settled computed, reached without resolving the service first.
    expectTypeOf<ContractOf<typeof Users.firstName>>().toEqualTypeOf<{
      readonly success: string;
      readonly exceptions: 'NOT_AUTHENTICATED' | 'NOT_FOUND';
      readonly requirements: 'Users' | 'Session';
      readonly pendingSources: 'users';
    }>();
    expectTypeOf<ContractOf<typeof Users.count>>().toEqualTypeOf<{
      readonly success: number;
      readonly exceptions: never;
      readonly requirements: 'Users' | 'Session';
      readonly pendingSources: never;
    }>();
    expectTypeOf<ContractOf<typeof Users.users>>().toEqualTypeOf<{
      readonly success: User;
      readonly exceptions: 'NOT_AUTHENTICATED' | 'NOT_FOUND';
      readonly requirements: 'Users' | 'Session';
      readonly pendingSources: 'users';
    }>();
    // A global service is nobody's to provide.
    expectTypeOf<RequirementsOf<typeof Clock.now>>().toEqualTypeOf<never>();
    expectTypeOf<SuccessOf<typeof Clock.now>>().toEqualTypeOf<number>();
  });

  it('answers a plain value with itself, and `any` with nothing it can vouch for', () => {
    expectTypeOf<ContractOf<{ a: 1 }>>().toEqualTypeOf<{
      readonly success: { a: 1 };
      readonly exceptions: never;
      readonly requirements: never;
      readonly pendingSources: never;
    }>();
    expectTypeOf<ContractOf<never>>().toEqualTypeOf<{
      readonly success: never;
      readonly exceptions: never;
      readonly requirements: never;
      readonly pendingSources: never;
    }>();
    expectTypeOf<ContractOf<any>>().toEqualTypeOf<{
      readonly success: unknown;
      readonly exceptions: unknown;
      readonly requirements: unknown;
      readonly pendingSources: unknown;
    }>();
  });
});
