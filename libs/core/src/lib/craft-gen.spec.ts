import { describe, expect, expectTypeOf, it } from 'vitest';
import { craftException, type CraftException } from './craft-exception';
import { runCraftRouteChainAsync } from './craft-guard-runtime';
import { CraftInjector } from './host/craft-compat';
import { craftRoutes } from './craft-routes';
import {
  craftGen,
  CraftGenShortCircuit,
  isCraftGenShortCircuit,
  type CraftGenExceptionMarker,
  type ExtractCraftGenExceptions,
} from './craft-gen';

type GeneratorYielded<Gen> = Gen extends () => Generator<
  infer Yielded,
  any,
  any
>
  ? Yielded
  : never;

describe('craftGen', () => {
  it('propagates the success value through yield*', () => {
    const okGuard = craftGen(function* () {
      return true;
    });

    const composed = function* () {
      const result = yield* okGuard();
      return result;
    };

    expect(composed().next()).toEqual({ value: true, done: true });
  });

  it('short-circuits the enclosing generator when a guard returns a craftException', () => {
    const failGuard = craftGen(function* () {
      return craftException({ _tag: 'FORBIDDEN' });
    });

    let reachedAfterGuard = false;
    const composed = function* () {
      yield* failGuard();
      reachedAfterGuard = true;
      return true;
    };

    const iterator = composed();

    expect(() => iterator.next()).toThrow(CraftGenShortCircuit);
    expect(reachedAfterGuard).toBe(false);
  });

  it('exposes the produced exception on the short-circuit marker', () => {
    const failGuard = craftGen(function* () {
      return craftException({ _tag: 'FORBIDDEN' }, { reason: 'role' });
    });

    const composed = function* () {
      yield* failGuard();
      return true;
    };

    try {
      composed().next();
      expect.unreachable('expected a short-circuit throw');
    } catch (error) {
      expect(isCraftGenShortCircuit(error)).toBe(true);
      if (isCraftGenShortCircuit(error)) {
        expect(error.exception._tag).toBe('FORBIDDEN');
        expect(error.exception.payload).toEqual({ reason: 'role' });
      }
    }
  });

  it('relays the inner generator dependency yields to the driver', () => {
    const sentinel = { dependency: 'request' };
    const depGuard = craftGen(function* () {
      const resolved = yield sentinel;
      return resolved;
    });

    const composed = function* () {
      const resolved = yield* depGuard();
      return resolved;
    };

    const iterator = composed();

    expect(iterator.next()).toEqual({ value: sentinel, done: false });
    expect(iterator.next('resolved-value')).toEqual({
      value: 'resolved-value',
      done: true,
    });
  });

  it('forwards factory arguments to the inner generator factory', () => {
    const roleGuard = craftGen(function* (...roles: string[]) {
      return roles.includes('admin')
        ? true
        : craftException({ _tag: 'FORBIDDEN_ROLE' });
    });

    const allowed = function* () {
      return yield* roleGuard('admin');
    };
    expect(allowed().next()).toEqual({ value: true, done: true });

    const denied = function* () {
      yield* roleGuard('user');
      return true;
    };
    expect(() => denied().next()).toThrow(CraftGenShortCircuit);
  });

  describe('types', () => {
    it('strips the exception from the invocation success value', () => {
      const roleGuard = craftGen(function* (role: string) {
        return role === 'x'
          ? craftException({ _tag: 'FORBIDDEN' })
          : (true as const);
      });

      // The invocation's return value has the exception stripped to its success.
      type InvocationReturn =
        ReturnType<typeof roleGuard> extends Generator<any, infer R, any>
          ? R
          : never;
      expectTypeOf<InvocationReturn>().toEqualTypeOf<true>();

      // The `yield*` result is the success value with the exception stripped.
      const composed = function* () {
        const value = yield* roleGuard('a');
        return value;
      };

      expectTypeOf<
        ReturnType<typeof composed> extends Generator<any, infer R, any>
          ? R
          : never
      >().toEqualTypeOf<true>();
    });

    it('advertises the reachable exception codes on the invocation Yielded', () => {
      const roleGuard = craftGen(function* () {
        if (Math.random() > 0.5) return craftException({ _tag: 'A' });
        return craftException({ _tag: 'B' });
      });

      const composed = function* () {
        yield* roleGuard();
        return true;
      };

      type Exceptions = ExtractCraftGenExceptions<
        GeneratorYielded<typeof composed>
      >;

      expectTypeOf<Exceptions['_tag']>().toEqualTypeOf<'A' | 'B'>();
    });

    it('keeps the exception marker distinct from arbitrary yields', () => {
      type Yielded =
        | { some: 'service-request' }
        | CraftGenExceptionMarker<
            CraftException<{ _tag: 'X'; scope: undefined }>
          >;

      type Exceptions = ExtractCraftGenExceptions<Yielded>;

      expectTypeOf<Exceptions['_tag']>().toEqualTypeOf<'X'>();
    });
  });

  describe('a factory that answers a function', () => {
    // `craftGen((...roles) => function* () {})`: the body would never run.
    const curried = (...roles: string[]) =>
      function* () {
        return roles.includes('admin')
          ? true
          : craftException({ _tag: 'FORBIDDEN_ROLE' });
      };

    it('is a compile error', () => {
      // @ts-expect-error the factory must be the generator function itself
      craftGen(curried);
      // @ts-expect-error same for any other function
      craftGen(() => () => true);
    });

    it('throws with the correct form instead of passing', () => {
      // @ts-expect-error reaches the runtime from untyped code
      const roleGuard = craftGen(curried);

      expect(() => roleGuard('user').next()).toThrow(
        /craftGen\(function\* \(\.\.\.args\) \{/,
      );
    });

    it('stops the route whose guard composes it', async () => {
      // @ts-expect-error reaches the runtime from untyped code
      const roleGuard = craftGen(curried);
      const guard = (function* () {
        yield* roleGuard('user') as Generator<never, unknown>;
        return true;
      })();

      const outcome = await runCraftRouteChainAsync(
        { guard },
        CraftInjector.create({ providers: [] }),
        {
          createUrlTree: () => ({}),
          navigate: async () => true,
          navigateByUrl: async () => true,
        },
        {},
      );

      expect(outcome.kind).toBe('thrownError');
    });

    it('still lets a generator return a function', () => {
      const format = craftGen(function* (prefix: string) {
        return (value: string) => prefix + value;
      });

      const result = format('#').next();

      if (!result.done) throw new Error('expected a return value');
      expectTypeOf(result.value).toEqualTypeOf<(value: string) => string>();
      expect(result.value('1')).toBe('#1');
    });
  });

  // A guard is a function the route calls. Anything else used to be dropped,
  // which left the route open.
  describe.each(['canMatch', 'canActivate', 'holdUntil'] as const)(
    'a route whose %s is not a function',
    (step) => {
      it.each([
        [
          'an invocation',
          craftGen(function* () {
            return true;
          })(),
        ],
        ['a list', [() => false]],
        ['false', false],
        ['null', null],
      ])('refuses %s', (_name, value) => {
        const { demoRoutes } = craftRoutes('Demo', [
          { path: 'secret', [step]: value } as never,
        ]);

        expect(() => (demoRoutes as any).toRoutes()).toThrow(
          new RegExp(`"secret".*${step} must be a function`),
        );
      });
    },
  );
});
