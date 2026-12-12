// A settled read tells whoever renders it which async source it waits for and
// which exceptions it can raise. A template that binds the member through its
// service shortcut (`span(Profile.welcome)`) has to be told the same thing.
//
// The shortcut used to map the symbol keys of the member as if they were
// members to reach, the brand of the settled read among them. That mapping
// intersected with the brand the shortcut carries, and the exception codes read
// off the shortcut were no longer codes: no `catchNode` could cover them.
import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  craftComputed,
  craftException,
  craftGen,
  craftService,
  query,
  settled,
  state,
} from '../index';
import type { RAW_REACTIVE_VALUE } from './reactive-read';
import type {
  CraftSettledCodesOf,
  CraftSettledSourcesOf,
  GetServiceOutput,
} from '../index';

const loadUser = craftGen(function* (id: string) {
  if (id === 'guest') return craftException({ _tag: 'NOT_AUTHENTICATED' });
  if (!id) return craftException({ _tag: 'NOT_FOUND' }, { id });
  return { id, name: 'Ada' };
});

const { Profile } = craftService(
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

type Api = GetServiceOutput<typeof Profile>;

describe('the settled brand of a member, read through its shortcut', () => {
  it('names the same exception codes as the member', () => {
    expectTypeOf<CraftSettledCodesOf<Api['welcome']>>().toEqualTypeOf<
      'NOT_AUTHENTICATED' | 'NOT_FOUND'
    >();
    expectTypeOf<CraftSettledCodesOf<typeof Profile.welcome>>().toEqualTypeOf<
      'NOT_AUTHENTICATED' | 'NOT_FOUND'
    >();
    expectTypeOf<
      CraftSettledCodesOf<typeof Profile.user.settledValue>
    >().toEqualTypeOf<'NOT_AUTHENTICATED' | 'NOT_FOUND'>();

    expect(typeof Profile).toBe('function');
  });

  it('names the same async source as the member', () => {
    expectTypeOf<
      CraftSettledSourcesOf<typeof Profile.welcome>
    >().toEqualTypeOf<'user'>();
    expectTypeOf<
      CraftSettledSourcesOf<typeof Profile.user.settledValue>
    >().toEqualTypeOf<'user'>();
  });

  it('still reaches the named members of a member', () => {
    expectTypeOf(Profile.user.status).toBeFunction();
    expectTypeOf(Profile.greeting).toBeFunction();
  });

  it('still shows the reactive brand of the member it reaches', () => {
    // What tells a shortcut read (`yield* Profile.greeting()`) from a call
    // that can write: the lint rules look for this brand on the shortcut.
    type CarriesReactiveBrand<Shortcut> =
      typeof RAW_REACTIVE_VALUE extends keyof Shortcut ? true : false;

    expectTypeOf<
      CarriesReactiveBrand<typeof Profile.greeting>
    >().toEqualTypeOf<true>();
    expectTypeOf<
      CarriesReactiveBrand<typeof Profile.welcome>
    >().toEqualTypeOf<true>();
  });
});
