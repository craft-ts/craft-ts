// A template that binds a settled read through its service shortcut is held to
// the same two answers as one that binds the member itself: an `asyncStateNode`
// for its source, a `catchNode` for exactly its codes.
import {
  craftComputed,
  craftException,
  craftGen,
  craftService,
  query,
  settled,
  state,
} from '@craft-ts/core';
import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  asyncStateNode,
  catchNode,
  craftComponent,
  div,
  p,
  span,
} from '../index';
import type {
  CraftNodeChildrenPendingSources,
  CraftNodeChildrenSettledExceptions,
} from './render/vnode';
import { slotted } from './async-slot.fixture';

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

describe('a settled read bound through a service shortcut', () => {
  it('asks for its source and its exact codes', () => {
    const _bare = span(Profile.welcome);

    expectTypeOf<
      CraftNodeChildrenPendingSources<typeof _bare>
    >().toEqualTypeOf<'user'>();
    expectTypeOf<
      CraftNodeChildrenSettledExceptions<typeof _bare>
    >().toEqualTypeOf<'NOT_AUTHENTICATED' | 'NOT_FOUND'>();
  });

  it('is accepted once the node and the catchNode cover it', () => {
    const Card = craftComponent('ShortcutSettledCard', function* () {
      return div([
        slotted(asyncStateNode(Profile.user, { loading: () => p('Loading…') })),
        span(Profile.welcome).pipe(
          catchNode.exhaustive({
            NOT_AUTHENTICATED: () => p('Sign in first'),
            NOT_FOUND: () => p('Nobody here'),
          }),
        ),
      ]);
    });

    expect(typeof Card).toBe('function');
  });

  it('is refused while a code has no catchNode', () => {
    const _typeOnly = () =>
      craftComponent(
        'ShortcutSettledUncaught',
        // @ts-expect-error - NOT_AUTHENTICATED and NOT_FOUND are not caught.
        function* () {
          return div([
            slotted(
              asyncStateNode(Profile.user, { loading: () => p('Loading…') }),
            ),
            span(Profile.welcome),
          ]);
        },
      );

    expect(typeof _typeOnly).toBe('function');
  });
});
