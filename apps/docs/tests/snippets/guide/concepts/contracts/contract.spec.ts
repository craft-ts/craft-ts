import { describe, expect, expectTypeOf, it } from 'vitest';

// #region program
import {
  withProviders,
  craftException,
  craftGen,
  craftService,
  state,
  type ContractOf,
} from '@craft-ts/core';

type User = { id: string; name: string };

const { Session, provideSession } = craftService(
  { name: 'Session', providedIn: 'toProvide' },
  function* () {
    yield* state('token', '');
  },
);

const loadUser = craftGen(function* (id: string) {
  const token = yield* Session.token(); // needs Session
  if (!token) return craftException({ _tag: 'NOT_AUTHENTICATED' });
  if (!id) return craftException({ _tag: 'NOT_FOUND' }, { id });
  return { id, name: 'Ada' } satisfies User;
});

type LoadUser = ContractOf<typeof loadUser>;
// {
//   success: User;
//   exceptions: 'NOT_AUTHENTICATED' | 'NOT_FOUND';
//   requirements: 'Session';
//   pendingSources: never;
// }
// #endregion program

// #region compose
import { catchTag } from '@craft-ts/core';

const loadUserOrNull = craftGen(function* (id: string) {
  return yield* loadUser(id).pipe(
    catchTag('NOT_FOUND', function* () {
      return null;
    }),
  );
});

type LoadUserOrNull = ContractOf<typeof loadUserOrNull>;
// {
//   success: User | null; // the handler's value joins the success
//   exceptions: 'NOT_AUTHENTICATED'; // NOT_FOUND was taken
//   requirements: 'Session'; // untouched
//   pendingSources: never;
// }
// #endregion compose

// #region resource
import {
  craftComputed,
  query,
  settled,
  type GetServiceOutput,
} from '@craft-ts/core';

const { Profile, provideProfile } = craftService(
  { name: 'Profile', providedIn: 'toProvide' },
  function* () {
    const user = yield* query('user', {
      params: () => '1',
      loader: function* ({ params }) {
        return yield* loadUser(params);
      },
    });
    const greeting = yield* state('greeting', 'Hello');
    yield* craftComputed('welcome', function* () {
      return `${yield* greeting()}, ${(yield* settled(user)).name}`;
    });
  },
);

type ProfileContract = ContractOf<typeof Profile>;
// {
//   success: { user: …; greeting: …; welcome: … }; // its API
//   exceptions: never; // the query holds them
//   requirements: 'Profile' | 'Session';
//   pendingSources: never;
// }

type Welcome = ContractOf<GetServiceOutput<typeof Profile>['welcome']>;
// {
//   success: string;
//   exceptions: 'NOT_AUTHENTICATED' | 'NOT_FOUND';
//   requirements: never;
//   pendingSources: 'user';
// }
// #endregion resource

// #region component
import {
  asyncStateNode,
  catchNode,
  craftComponent,
  p,
  pendingNode,
  div,
  span,
} from '@craft-ts/component';
import type { ExceptionCodesOf, RequirementsOf } from '@craft-ts/core';
import { asyncSlot, craftStyles, unit } from '@craft-ts/style';

const ui = craftStyles('profile', {
  status: [asyncSlot.reserved({ block: unit.rem(1.5) })],
});

const ProfileCard = craftComponent('ProfileCard', function* () {
  return div([
    div({ class: ui.status }, [
      asyncStateNode(Profile.user, { loading: () => p('Loading…') }), // answers 'user'
    ]),
    span(Profile.welcome)
      .pipe(pendingNode())
      .pipe(
        catchNode.exhaustive({
          NOT_AUTHENTICATED: () => p('Sign in first'),
          NOT_FOUND: () => p('Nobody here'),
        }),
      ),
  ]);
});

type Bare = RequirementsOf<typeof ProfileCard>;
// 'Profile' | 'Session'

const ProvidedProfileCard = ProfileCard.pipe(
  withProviders(() => [provideProfile(), provideSession()]),
);

type Provided = RequirementsOf<typeof ProvidedProfileCard>;
// never

type FromItsScope = ExceptionCodesOf<typeof ProvidedProfileCard>;
// 'NOT_AUTHENTICATED' | 'NOT_FOUND'
// #endregion component

// #region route
import { loadCraftComponent } from '@craft-ts/component';
import { craftRoute, craftRoutes, type CraftRouteOf } from '@craft-ts/core';

const { accountRoutes } = craftRoutes('account', [
  craftRoute('profile', {
    ...loadCraftComponent(async () => ProfileCard),
  }).withProviders(() => [provideProfile()]),
]);

type ProfileRoute = CraftRouteOf<typeof accountRoutes, 'profile'>;

type StillToProvide = RequirementsOf<ProfileRoute>;
// 'Session' — the route provides Profile, somebody above provides Session

type ToHandle = ExceptionCodesOf<ProfileRoute>;
// never — the template caught both codes
// #endregion route

describe('guide/concepts/contracts.md', () => {
  it('#program', () => {
    expectTypeOf<LoadUser>().toEqualTypeOf<{
      readonly success: User;
      readonly exceptions: 'NOT_AUTHENTICATED' | 'NOT_FOUND';
      readonly requirements: 'Session';
      readonly pendingSources: never;
    }>();
    expect(typeof loadUser).toBe('function');
  });

  it('#compose', () => {
    expectTypeOf<LoadUserOrNull>().toEqualTypeOf<{
      readonly success: User | null;
      readonly exceptions: 'NOT_AUTHENTICATED';
      readonly requirements: 'Session';
      readonly pendingSources: never;
    }>();
    expect(typeof loadUserOrNull).toBe('function');
  });

  it('#resource', () => {
    expectTypeOf<keyof ProfileContract['success']>().toEqualTypeOf<
      'user' | 'greeting' | 'welcome'
    >();
    expectTypeOf<Omit<ProfileContract, 'success'>>().toEqualTypeOf<{
      readonly exceptions: never;
      readonly requirements: 'Profile' | 'Session';
      readonly pendingSources: never;
    }>();
    expectTypeOf<Welcome>().toEqualTypeOf<{
      readonly success: string;
      readonly exceptions: 'NOT_AUTHENTICATED' | 'NOT_FOUND';
      readonly requirements: never;
      readonly pendingSources: 'user';
    }>();
    expect(typeof Profile).toBe('function');
  });

  it('#route', () => {
    expectTypeOf<StillToProvide>().toEqualTypeOf<'Session'>();
    expectTypeOf<ToHandle>().toEqualTypeOf<never>();
    expect(accountRoutes.name).toBe('account');
  });

  it('#component', () => {
    expectTypeOf<Bare>().toEqualTypeOf<'Profile' | 'Session'>();
    expectTypeOf<Provided>().toEqualTypeOf<never>();
    expectTypeOf<FromItsScope>().toEqualTypeOf<
      'NOT_AUTHENTICATED' | 'NOT_FOUND'
    >();
    expect(typeof ProvidedProfileCard).toBe('function');
  });
});
