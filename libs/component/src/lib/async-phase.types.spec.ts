import {
  asyncProcess,
  craftSignal as signal,
  query,
  settled,
} from '@craft-ts/core';
import {
  asyncPhase,
  craftStyles,
  motion,
  num,
  opacity,
  when,
} from '@craft-ts/style';
import { describe, expectTypeOf, it } from 'vitest';
import { asyncStateNode, div, p, span } from '../index';
import type { ComponentTemplateErrors } from './component';

type Errors<Template> = ComponentTemplateErrors<Template>;
const note = () => p('…');

const look = craftStyles('phaseTypes', {
  both: [
    when(asyncPhase.loading, [opacity(num(0.4))]),
    when(asyncPhase.reloading, [opacity(num(0.55))]),
  ],
  loadingOnly: [when(asyncPhase.loading, [opacity(num(0.4))])],
  reloadingOnly: [when(asyncPhase.reloading, [opacity(num(0.55))])],
  // Styled, but only under a media condition: still a decision about the phase.
  nestedBoth: [
    when(motion.reduced, [
      when(asyncPhase.loading, [opacity(num(0.4))]),
      when(asyncPhase.reloading, [opacity(num(0.55))]),
    ]),
  ],
  unrelated: [opacity(num(1))],
  onlyOtherStates: [when(asyncPhase.exception, [opacity(num(0.2))])],
});

const usersOf = function* () {
  return yield* query('users', {
    params: () => signal<string | undefined>('a')(),
    loader: async () => [{ label: 'x' }],
  });
};
const reportOf = function* () {
  return yield* asyncProcess('report', {
    method: (id: number) => id,
    preservePreviousValue: () => true,
    loader: async ({ params }) => ({ total: params }),
  });
};

describe('asyncPhase discharges the phases its class styles', () => {
  it('answers loading when the class styles asyncPhase.loading', () => {
    const answered = function* () {
      const users = yield* usersOf();
      return div({ class: look.loadingOnly, asyncPhase: users }, [
        span(function* () {
          return (yield* users.value())?.[0]?.label ?? '';
        }),
      ]);
    };
    expectTypeOf<Errors<typeof answered>>().toEqualTypeOf<unknown>();
  });

  it('keeps the loading error when the class styles another state', () => {
    const wrong = function* () {
      const users = yield* usersOf();
      return div({ class: look.reloadingOnly, asyncPhase: users }, [
        span(function* () {
          return (yield* users.value())?.[0]?.label ?? '';
        }),
      ]);
    };
    expectTypeOf<Errors<typeof wrong>>().toEqualTypeOf<{
      readonly ERROR_async_source_loading_without_a_handler: 'users';
    }>();
    const other = function* () {
      const users = yield* usersOf();
      return div({ class: look.onlyOtherStates, asyncPhase: users }, [
        span(function* () {
          return (yield* users.value())?.[0]?.label ?? '';
        }),
      ]);
    };
    expectTypeOf<Errors<typeof other>>().toEqualTypeOf<{
      readonly ERROR_async_source_loading_without_a_handler: 'users';
    }>();
  });

  it('keeps the error when the class styles no phase, or there is no class', () => {
    const unstyled = function* () {
      const users = yield* usersOf();
      return div({ class: look.unrelated, asyncPhase: users }, [
        span(function* () {
          return (yield* users.value())?.[0]?.label ?? '';
        }),
      ]);
    };
    expectTypeOf<Errors<typeof unstyled>>().toEqualTypeOf<{
      readonly ERROR_async_source_loading_without_a_handler: 'users';
    }>();
    const classless = function* () {
      const users = yield* usersOf();
      return div({ asyncPhase: users }, [
        span(function* () {
          return (yield* users.value())?.[0]?.label ?? '';
        }),
      ]);
    };
    expectTypeOf<Errors<typeof classless>>().toEqualTypeOf<{
      readonly ERROR_async_source_loading_without_a_handler: 'users';
    }>();
  });

  it('counts a state styled under another condition', () => {
    const nested = function* () {
      const users = yield* usersOf();
      return div({ class: look.nestedBoth, asyncPhase: users }, [
        span(function* () {
          return (yield* users.value())?.[0]?.label ?? '';
        }),
      ]);
    };
    expectTypeOf<Errors<typeof nested>>().toEqualTypeOf<unknown>();
  });

  it('answers loading and reloading separately for a source that keeps its value', () => {
    const both = function* () {
      const report = yield* reportOf();
      return div({ class: look.both, asyncPhase: report }, [
        span(function* () {
          return String((yield* settled(report)).total);
        }),
        asyncStateNode(report, { idle: () => p('…') }),
      ]);
    };
    expectTypeOf<Errors<typeof both>>().toEqualTypeOf<unknown>();

    const loadingOnly = function* () {
      const report = yield* reportOf();
      return div({ class: look.loadingOnly, asyncPhase: report }, [
        span(function* () {
          return String((yield* settled(report)).total);
        }),
        asyncStateNode(report, { idle: () => p('…') }),
      ]);
    };
    expectTypeOf<Errors<typeof loadingOnly>>().toEqualTypeOf<{
      readonly ERROR_async_source_reloaded_without_a_reloading_handler: 'report';
    }>();

    const reloadingOnly = function* () {
      const report = yield* reportOf();
      return div({ class: look.reloadingOnly, asyncPhase: report }, [
        span(function* () {
          return String((yield* settled(report)).total);
        }),
        asyncStateNode(report, { idle: () => p('…') }),
      ]);
    };
    expectTypeOf<Errors<typeof reloadingOnly>>().toEqualTypeOf<{
      readonly ERROR_async_source_loading_without_a_handler: 'report';
    }>();
  });

  it('answers several sources at once, each phase only when styled', () => {
    const two = function* () {
      const users = yield* usersOf();
      const orders = yield* query('orders', {
        params: () => signal<string | undefined>('a')(),
        loader: async () => [{ total: 1 }],
      });
      return div({ class: look.loadingOnly, asyncPhase: [users, orders] }, [
        span(function* () {
          return (yield* users.value())?.[0]?.label ?? '';
        }),
        span(function* () {
          return String((yield* orders.value())?.[0]?.total ?? 0);
        }),
      ]);
    };
    expectTypeOf<Errors<typeof two>>().toEqualTypeOf<unknown>();

    const unstyled = function* () {
      const users = yield* usersOf();
      const orders = yield* query('orders', {
        params: () => signal<string | undefined>('a')(),
        loader: async () => [{ total: 1 }],
      });
      return div({ class: look.unrelated, asyncPhase: [users, orders] }, [
        span(function* () {
          return (yield* users.value())?.[0]?.label ?? '';
        }),
        span(function* () {
          return String((yield* orders.value())?.[0]?.total ?? 0);
        }),
      ]);
    };
    expectTypeOf<Errors<typeof unstyled>>().toEqualTypeOf<{
      readonly ERROR_async_source_loading_without_a_handler: 'users' | 'orders';
    }>();
  });

  it('refuses a class union where one branch does not style the phase', () => {
    const branch = function* (flag: boolean) {
      const users = yield* usersOf();
      return div(
        {
          class: flag ? look.loadingOnly : look.unrelated,
          asyncPhase: users,
        },
        [
          span(function* () {
            return (yield* users.value())?.[0]?.label ?? '';
          }),
        ],
      );
    };
    expectTypeOf<Errors<typeof branch>>().toEqualTypeOf<{
      readonly ERROR_async_source_loading_without_a_handler: 'users';
    }>();
  });

  it('observePhase wears the phase and answers nothing', () => {
    const observed = function* () {
      const users = yield* usersOf();
      return div([
        div({ class: look.both, observePhase: users }, [p('decor')]),
        span(function* () {
          return (yield* users.value())?.[0]?.label ?? '';
        }),
      ]);
    };
    expectTypeOf<Errors<typeof observed>>().toEqualTypeOf<{
      readonly ERROR_async_source_loading_without_a_handler: 'users';
    }>();
  });

  it('refuses a second answer to a phase another node already answers', () => {
    const twice = function* () {
      const users = yield* usersOf();
      return div([
        asyncStateNode(users, { loading: note }),
        div({ class: look.loadingOnly, asyncPhase: users }, [
          span(function* () {
            return (yield* users.value())?.[0]?.label ?? '';
          }),
        ]),
      ]);
    };
    expectTypeOf<Errors<typeof twice>>().toEqualTypeOf<{
      readonly ERROR_async_state_handled_twice: 'users:loading';
    }>();
  });

  it('refuses a binding for a source the template never renders', () => {
    const lonely = function* () {
      const users = yield* usersOf();
      return div({ class: look.both, asyncPhase: users }, [p('static')]);
    };
    expectTypeOf<
      keyof Errors<typeof lonely>
    >().toEqualTypeOf<'ERROR_async_state_handled_for_a_source_not_rendered_here'>();
  });
});
