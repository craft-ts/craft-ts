/**
 * A feedback shown by an `asyncStateNode` needs a slot above it: a container
 * whose class says what the feedback takes from the layout. Without one,
 * `craftComponent` refuses the template and names the way out.
 *
 * Falsifiability: remove `ValidAsyncSlots` from `ComponentTemplateErrors` (or
 * `AsyncSlotDemand` from `AsyncStateNodeOf`) and every "refuses" test goes red;
 * make `noFeedback` demand a slot and "asks for nothing" goes red.
 */
import { query } from '@craft-ts/core';
import { asyncSlot, craftStyles, unit } from '@craft-ts/style';
import { describe, expectTypeOf, it } from 'vitest';
import {
  asyncStateNode,
  craftComponent,
  div,
  forNode,
  noFeedback,
  p,
  span,
} from '../index';
import type { ComponentSlotErrors } from './component';

type Errors<Template> = ComponentSlotErrors<Template>;
type NoSlot = {
  readonly ERROR_async_feedback_without_a_slot: 'Put the feedback under an element whose class uses asyncSlot.overlay, asyncSlot.stack, asyncSlot.reserved({ block }) or asyncSlot.shift(reason).';
};

const slots = craftStyles('typedSlots', {
  over: [asyncSlot.overlay],
  swap: [asyncSlot.stack],
  room: [asyncSlot.reserved({ block: unit.rem(2) })],
  moves: [asyncSlot.shift('this list grows on purpose')],
});
const note = () => p('…');
const row = () => span('row');

const usersOf = function* () {
  return yield* query('users', {
    params: () => 'a' as const,
    loader: async () => [{ label: 'x' }],
  });
};

describe('a loading feedback needs a slot', () => {
  it('is refused without one', () => {
    const bare = function* () {
      const users = yield* usersOf();
      return div([
        asyncStateNode(users, { loading: note }),
        forNode(users.settledValue, { track: (user) => user.label }, row),
      ]);
    };
    expectTypeOf<Errors<typeof bare>>().toMatchTypeOf<NoSlot>();
    // @ts-expect-error — no container declares what the feedback takes.
    craftComponent('bare', bare);
  });

  it('is refused for a reloading or a busy feedback too, and for `observe`', () => {
    const _reloading = function* () {
      const users = yield* usersOf();
      return div([
        asyncStateNode(users, { reloading: note, loading: note }),
        forNode(users.settledValue, { track: (user) => user.label }, row),
      ]);
    };
    const _busy = function* () {
      const users = yield* usersOf();
      return div([
        asyncStateNode(users, { busy: note }),
        forNode(users.settledValue, { track: (user) => user.label }, row),
      ]);
    };
    const _observed = function* () {
      const users = yield* usersOf();
      return div([
        asyncStateNode.observe(users, { loading: note }),
        forNode(users.settledValue, { track: (user) => user.label }, row),
      ]);
    };
    expectTypeOf<Errors<typeof _reloading>>().toMatchTypeOf<NoSlot>();
    expectTypeOf<Errors<typeof _busy>>().toMatchTypeOf<NoSlot>();
    expectTypeOf<Errors<typeof _observed>>().toMatchTypeOf<NoSlot>();
  });

  it.each(['over', 'swap', 'room', 'moves'] as const)(
    'is accepted under asyncSlot %s',
    (key) => {
      const slotted = function* () {
        const users = yield* usersOf();
        return div({ class: slots[key] }, [
          asyncStateNode(users, { loading: note }),
          forNode(users.settledValue, { track: (user) => user.label }, row),
        ]);
      };
      expectTypeOf<Errors<typeof slotted>>().toEqualTypeOf<unknown>();
      craftComponent(`slotted-${key}`, slotted);
    },
  );

  it('is accepted under a slot that is not the direct parent', () => {
    const _deep = function* () {
      const users = yield* usersOf();
      return div({ class: slots.room }, [
        div([div([asyncStateNode(users, { loading: note })])]),
        forNode(users.settledValue, { track: (user) => user.label }, row),
      ]);
    };
    expectTypeOf<Errors<typeof _deep>>().toEqualTypeOf<unknown>();
  });

  it('is not met by a slot that sits beside it', () => {
    const _beside = function* () {
      const users = yield* usersOf();
      return div([
        div({ class: slots.room }, [p('the slot holds something else')]),
        asyncStateNode(users, { loading: note }),
        forNode(users.settledValue, { track: (user) => user.label }, row),
      ]);
    };
    expectTypeOf<Errors<typeof _beside>>().toMatchTypeOf<NoSlot>();
  });

  it('asks for nothing when the feedback is a noFeedback ', () => {
    const _quiet = function* () {
      const users = yield* usersOf();
      return div([
        asyncStateNode(users, {
          loading: noFeedback('the previous list stays readable'),
          reloading: noFeedback('the previous list stays readable'),
        }),
        forNode(users.settledValue, { track: (user) => user.label }, row),
      ]);
    };
    expectTypeOf<Errors<typeof _quiet>>().toEqualTypeOf<unknown>();
  });
});
