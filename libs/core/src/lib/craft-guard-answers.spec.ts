import { describe, expect, it } from 'vitest';
import { CraftInjector } from './host/craft-compat';
import { craftException } from './craft-exception';
import {
  evaluateCraftGuardSync,
  runCraftRouteChainAsync,
  type CraftRouteChainSteps,
} from './craft-guard-runtime';

const injector = CraftInjector.create({ providers: [] });
const router = {
  createUrlTree: () => ({}),
  navigate: async () => true,
  navigateByUrl: async () => true,
};
const tree = { __craftUrlTree: true, toString: () => '/login' } as const;

function* answer(value: unknown): Generator<unknown, unknown, unknown> {
  return value;
}
const run = (steps: CraftRouteChainSteps) =>
  runCraftRouteChainAsync(steps, injector, router, {});

// What each step may answer to let the navigation go on. Nothing else does.
const values: Record<string, unknown> = {
  true: true,
  'an object': { user: 'ada' },
  'an array': ['ada'],
  false: false,
  'a redirect tree': tree,
  undefined: undefined,
  null: null,
  0: 0,
  1: 1,
  'an empty string': '',
  'a string': 'yes',
  'a function': () => true,
  'a promise': Promise.resolve(true),
  'a generator that was not run': answer(true),
  'an exception without handler': craftException({ _tag: 'Denied' }),
};
const allows: Record<keyof CraftRouteChainSteps & string, readonly string[]> = {
  match: ['true'],
  guard: ['true', 'an object', 'an array'],
  holdUntil: ['undefined'],
  afterGuards: [],
};
const stopsWith: Record<string, string> = {
  false: 'stay',
  'a redirect tree': 'redirect',
};

describe.each(['match', 'guard', 'holdUntil'] as const)(
  'what the step `%s` may answer',
  (step) => {
    it.each(Object.keys(values))('%s', async (name) => {
      const outcome = await run({ [step]: answer(values[name]) });
      expect(outcome.kind).toBe(
        allows[step].includes(name)
          ? 'data'
          : (stopsWith[name] ?? 'thrownError'),
      );
    });
  },
);

describe('what a live guard may answer', () => {
  it.each(Object.keys(values))('%s', (name) => {
    const result = evaluateCraftGuardSync(answer(values[name]), injector);
    expect(result.kind).toBe(
      allows.guard.includes(name)
        ? 'valid'
        : name === 'an exception without handler'
          ? 'exception'
          : 'refused',
    );
  });

  it('an error thrown', () => {
    const error = new Error('boom');
    const result = evaluateCraftGuardSync(
      // oxlint-disable-next-line require-yield
      (function* () {
        throw error;
      })(),
      injector,
    );
    expect(result).toEqual({
      kind: 'refused',
      outcome: { kind: 'thrownError', error },
    });
  });
});

describe('a handler that answers noop()', () => {
  const handlers = {
    Ignored: function* ({ noop }: { noop: () => { kind: 'noop' } }) {
      return noop();
    },
  } as never;
  const ignored = () => answer(craftException({ _tag: 'Ignored' }));

  it('skips the canMatch that failed, not the canActivate after it', async () => {
    const outcome = await runCraftRouteChainAsync(
      { match: ignored(), guard: answer(false) },
      injector,
      router,
      handlers,
    );
    expect(outcome).toEqual({ kind: 'stay' });
  });

  it('skips the canActivate that failed, not the holdUntil after it', async () => {
    const error = new Error('held');
    const outcome = await runCraftRouteChainAsync(
      {
        guard: ignored(),
        // oxlint-disable-next-line require-yield
        holdUntil: (function* () {
          throw error;
        })(),
      },
      injector,
      router,
      handlers,
    );
    expect(outcome).toEqual({ kind: 'thrownError', error });
  });

  it('keeps the data of the guard that passed', async () => {
    const outcome = await runCraftRouteChainAsync(
      { guard: answer({ user: 'ada' }), holdUntil: ignored() },
      injector,
      router,
      handlers,
    );
    expect(outcome).toEqual({ kind: 'data', guardData: { user: 'ada' } });
  });
});
