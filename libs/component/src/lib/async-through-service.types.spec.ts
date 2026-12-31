import {
  craftComputed,
  craftException,
  craftExpose,
  craftService,
  query,
  state,
} from '@craft-ts/core';
import { describe, expectTypeOf, it } from 'vitest';
import { asyncStateNode, div, forNode, li, span, ul } from '../index';
import type { ComponentTemplateErrors } from './component';

type Errors<Template> = ComponentTemplateErrors<Template>;

const { Users } = craftService(
  { name: 'Users', providedIn: 'toProvide' },
  function* () {
    yield* query('list', {
      params: () => 1,
      loader: async () => [{ id: 'a' }],
    });
  },
);

const { View } = craftService(
  { name: 'View', providedIn: 'toProvide' },
  function* () {
    yield* craftComputed('rows', function* () {
      return (yield* Users.list.settledValue()).filter((user) => user.id);
    });
    yield* craftComputed('count', function* () {
      return (yield* Users.list.settledValue()).length;
    });
  },
);

const { Profile } = craftService(
  { name: 'Profile', providedIn: 'toProvide' },
  function* () {
    yield* query('user', {
      params: () => '1',
      loader: function* () {
        if (Math.random() > 2) return craftException({ _tag: 'NOT_FOUND' });
        return { name: 'Ada' };
      },
    });
  },
);
const { Welcome } = craftService(
  { name: 'Welcome', providedIn: 'toProvide' },
  function* () {
    yield* craftComputed('greeting', function* () {
      return `Hello ${(yield* Profile.user.settledValue()).name}`;
    });
  },
);

const { Summary } = craftService(
  { name: 'Summary', providedIn: 'toProvide' },
  function* () {
    yield* craftComputed('label', function* () {
      return `${yield* View.count()} users`;
    });
  },
);

// A member typed `any`, and one whose value only is `any`.
const { Loose } = craftService(
  { name: 'Loose', providedIn: 'toProvide' },
  function* () {
    yield* craftExpose('anyv', null as any);
    yield* query('raw', {
      params: () => 1,
      loader: async () => null as any,
    });
  },
);
const { Raw } = craftService(
  { name: 'Raw', providedIn: 'toProvide' },
  function* () {
    yield* craftComputed('rawValue', function* () {
      return yield* Loose.raw.settledValue();
    });
  },
);

const { Renamed } = craftService(
  { name: 'Renamed', providedIn: 'toProvide' },
  function* () {
    const count = yield* craftComputed('count', function* () {
      return (yield* Users.list.settledValue()).length;
    });
    const holder = yield* state('inState', 1, function* () {
      yield* craftExpose('total', count);
    });
    yield* craftComputed('readLocally', function* () {
      return (yield* holder.total()) + 1;
    });
    yield* query(
      'inQuery',
      { params: () => 1, loader: async () => 1 },
      function* () {
        yield* craftExpose('total', count);
      },
    );
  },
);

const track = { track: (user: { id: string }) => user.id };

describe('a phase read through another service', () => {
  type Loading = {
    readonly ERROR_async_source_loading_without_a_handler: 'list';
  } & {
    readonly ERROR_async_source_reloaded_without_a_reloading_handler: 'list';
  };

  it('is required when read directly', () => {
    const _direct = () =>
      div([ul(forNode(Users.list.settledValue, track, () => li('x')))]);
    expectTypeOf<Errors<typeof _direct>>().toEqualTypeOf<Loading>();
  });

  it('is required when a second service derives from it', () => {
    const _through = () => div([ul(forNode(View.rows, track, () => li('x')))]);
    expectTypeOf<Errors<typeof _through>>().toEqualTypeOf<Loading>();
    const _text = () => div([span(View.count)]);
    expectTypeOf<Errors<typeof _text>>().toEqualTypeOf<Loading>();
  });

  it('is required three services away from the source', () => {
    const _text = () => div([span(Summary.label)]);
    expectTypeOf<Errors<typeof _text>>().toEqualTypeOf<Loading>();
  });

  it('is required by a generator binding reading through the shortcut', () => {
    const _settled = () =>
      div([
        span(function* () {
          return (yield* Users.list.settledValue()).length;
        }),
      ]);
    expectTypeOf<Errors<typeof _settled>>().toEqualTypeOf<Loading>();
  });

  it('requires the exception codes of the source as well', () => {
    const _text = () => div([span(Welcome.greeting)]);
    expectTypeOf<ComponentTemplateErrors<typeof _text>>().toHaveProperty(
      'ERROR_settled_read_exception_not_caught_by_a_catchNode',
    );
  });

  it('requires the exception codes in a generator binding', () => {
    const _greeting = () =>
      div([
        span(function* () {
          return yield* Welcome.greeting();
        }),
      ]);
    expectTypeOf<ComponentTemplateErrors<typeof _greeting>>().toHaveProperty(
      'ERROR_settled_read_exception_not_caught_by_a_catchNode',
    );
  });

  it('can be handled where the derived value is rendered', () => {
    const _handled = () =>
      div([
        asyncStateNode(Users.list, { busy: () => span('…') }),
        ul(forNode(View.rows, track, () => li('x'))),
      ]);
    expectTypeOf<Errors<typeof _handled>>().toEqualTypeOf<unknown>();
  });

  it('is not erased by a neighbouring member typed any', () => {
    const _computed = () => {
      const label = craftComputed('label', function* () {
        return (
          String(yield* Loose.anyv()) +
          (yield* Profile.user.settledValue()).name
        );
      });
      return div([span(label)]);
    };
    expectTypeOf<ComponentTemplateErrors<typeof _computed>>().toHaveProperty(
      'ERROR_settled_read_exception_not_caught_by_a_catchNode',
    );
    const _binding = () =>
      div([
        span(function* () {
          return (
            String(yield* Loose.anyv()) +
            (yield* Users.list.settledValue()).length
          );
        }),
      ]);
    expectTypeOf<Errors<typeof _binding>>().toEqualTypeOf<Loading>();
  });

  it('keeps the phases of a source whose value is any', () => {
    const _text = () => div([span(Raw.rawValue)]);
    expectTypeOf<Errors<typeof _text>>().toHaveProperty(
      'ERROR_async_source_loading_without_a_handler',
    );
  });

  it('follows a derived value exposed under another name', () => {
    expectTypeOf<
      [typeof Renamed.inState.total] extends [never] ? true : false
    >().toEqualTypeOf<false>();
    expectTypeOf<
      [typeof Renamed.inQuery.total] extends [never] ? true : false
    >().toEqualTypeOf<false>();
    const _state = () => div([span(Renamed.inState.total)]);
    expectTypeOf<Errors<typeof _state>>().toEqualTypeOf<Loading>();
    const _query = () => div([span(Renamed.inQuery.total)]);
    expectTypeOf<
      'ERROR_async_source_loading_without_a_handler' extends keyof Errors<
        typeof _query
      >
        ? true
        : false
    >().toEqualTypeOf<true>();
  });

  it('follows it when read locally too', () => {
    const _text = () => div([span(Renamed.readLocally)]);
    expectTypeOf<Errors<typeof _text>>().toEqualTypeOf<Loading>();
  });
});
