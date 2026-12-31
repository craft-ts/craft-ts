/** A guard that reads `settledValue()` waits for the data, then goes on. */
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { craftComputed } from './craft-computed';
import { craftException } from './craft-exception';
import { withTransitionTimings } from './craft-pending';
import { createServerPlatform, provideCraftPlatform } from './craft-platform';
import { craftExceptionHandler } from './craft-route-exceptions';
import { craftRoute, craftRoutes } from './craft-routes';
import {
  provideCraftRouter,
  type CraftRouterNavigationApi,
} from './craft-router';
import { createCraftRouterOutletController } from './craft-router-outlet';
import { ɵinjectCraftRouterRuntime } from './craft-router-tokens';
import { craftService } from './craft-service';
import { ɵholdSettledRead, ɵsettledNoticeOf } from './craft-settled';
import { craftUntilSettled } from './craft-until-settled';
import { craftUse } from './craft-use';
import { type Type } from './host/craft-compat';
import { craftSignal } from './host/craft-signal';
import { CraftTestBed } from './host/craft-test-bed';
import { query } from './query';
import { rawReactiveFacade } from './reactive-read';

type Account = { pro: boolean };

class Page {}
class Login {}
class Other {}

/** A loader the test answers, one deferred answer per load. */
function deferred() {
  const loads: {
    ok: (pro: boolean) => void;
    gone: () => void;
    fail: () => void;
  }[] = [];
  const loader = () =>
    new Promise<Account | ReturnType<typeof gone>>((resolve, reject) => {
      loads.push({
        ok: (pro) => resolve({ pro }),
        gone: () => resolve(gone()),
        fail: () => reject(new Error('down')),
      });
    });
  return {
    loader,
    loads,
    last: () => loads[loads.length - 1],
  };
}
const gone = () => craftException({ _tag: 'GONE' });

function sources() {
  const account = deferred();
  const stock = deferred();
  const who = craftSignal('me');
  const { Account } = craftService(
    { name: 'Account', providedIn: 'global' },
    function* () {
      yield* query('current', { params: () => who(), loader: account.loader });
    },
  );
  const { Access } = craftService(
    { name: 'Access', providedIn: 'global' },
    function* () {
      const first = yield* query('first', {
        params: () => 'me',
        loader: account.loader,
      });
      const second = yield* query('second', {
        params: () => 'me',
        loader: stock.loader,
      });
      yield* craftComputed('allowed', function* () {
        const a = yield* first.settledValue();
        const b = yield* second.settledValue();
        return a.pro && b.pro;
      });
    },
  );
  return { account, stock, who, Account, Access };
}

type Step = 'canMatch' | 'canActivate';
type Guard = () => Generator<unknown, unknown, unknown>;

const goneToLogin = {
  GONE: craftExceptionHandler(function* ({ redirectUrl }) {
    return redirectUrl('/login');
  }),
  NOT_PRO: craftExceptionHandler(function* ({ redirectUrl }) {
    return redirectUrl('/login');
  }),
};

function open(step: Step, guard: Guard, server = false) {
  const route = craftRoute as unknown as (
    path: string,
    definition: object,
    handlers?: object,
  ) => ReturnType<typeof craftRoute>;
  const collection = craftRoutes as unknown as (
    name: 'settledGuard',
    list: unknown[],
  ) => {
    settledGuardRoutes: {
      toRoutes(): Parameters<typeof provideCraftRouter>[0];
    };
  };
  const page = (component: unknown) => ({
    loadComponent: async () => component as Type<unknown>,
  });
  const { settledGuardRoutes } = collection('settledGuard', [
    route('page', { ...page(Page), [step]: guard }, goneToLogin),
    route('login', page(Login)),
    route('other', page(Other)),
  ]);
  window.history.replaceState(null, '', '/page');
  CraftTestBed.configureTestingModule({
    providers: [
      provideCraftRouter(
        settledGuardRoutes.toRoutes(),
        withTransitionTimings({ stayMs: 0, blankMs: 0, pendingMinMs: 0 }),
      ),
      ...(server
        ? [provideCraftPlatform(createServerPlatform({ url: '/page' }))]
        : []),
    ],
  });
  return () =>
    CraftTestBed.runInCraftContext(() => createCraftRouterOutletController());
}

const flush = async () => {
  for (let turn = 0; turn < 5; turn += 1) {
    await new Promise((resolve) => setTimeout(resolve));
    CraftTestBed.tick?.();
  }
};

function screen(
  outlet: ReturnType<typeof createCraftRouterOutletController>,
): string {
  const name =
    outlet.errorComponent()?.name ?? outlet.displayedComponent()?.name ?? '-';
  return `${window.location.pathname} ${outlet.state()} ${name}`;
}

const router = () =>
  CraftTestBed.runInCraftContext(
    () => ɵinjectCraftRouterRuntime() as CraftRouterNavigationApi,
  );

beforeEach(() => vi.useRealTimers());
afterEach(() => {
  CraftTestBed.resetTestingModule();
  window.history.replaceState(null, '', '/');
});

describe.each(['canMatch', 'canActivate'] as const)(
  '`settledValue()` in `%s`',
  (step) => {
    const reading = (Source: ReturnType<typeof sources>['Account']) =>
      function* () {
        const me = yield* Source.current.settledValue();
        return me.pro ? true : craftException({ _tag: 'NOT_PRO' });
      };

    it('data already there', async () => {
      const { Account, account } = sources();
      const activate = open(step, reading(Account));
      CraftTestBed.runInCraftContext(() => craftUse(Account()));
      await flush();
      account.last().ok(true);
      await flush();
      const outlet = activate();
      await flush();
      expect(screen(outlet)).toBe('/page loaded Page');
      expect(account.loads).toHaveLength(1);
    });

    it('slow data', async () => {
      const { Account, account } = sources();
      const outlet = open(step, reading(Account))();
      await flush();
      expect(outlet.state()).not.toBe('loaded');
      account.last().ok(true);
      await flush();
      expect(screen(outlet)).toBe('/page loaded Page');
      expect(account.loads).toHaveLength(1);
    });

    it('a business exception goes to handleExceptions', async () => {
      const { Account, account } = sources();
      const outlet = open(step, reading(Account))();
      await flush();
      account.last().gone();
      await flush();
      expect(screen(outlet)).toBe('/login loaded Login');
    });

    it('a technical failure ends like with craftUntilSettled', async () => {
      const run = async (guard: (s: ReturnType<typeof sources>) => Guard) => {
        const source = sources();
        const outlet = open(step, guard(source))();
        await flush();
        source.account.last().fail();
        await flush();
        const result = screen(outlet);
        CraftTestBed.resetTestingModule();
        return result;
      };
      const reference = await run(
        ({ Account }) =>
          function* () {
            const me = yield* craftUntilSettled(yield* Account.current());
            return me !== undefined;
          },
      );
      expect(await run(({ Account }) => reading(Account))).toBe(reference);
      expect(reference).not.toContain('loading');
    });

    it('a visitor who left is not brought back by the late answer', async () => {
      const { Account, account } = sources();
      const outlet = open(step, reading(Account))();
      await flush();
      await router().navigateByUrl('/other');
      await flush();
      expect(screen(outlet)).toBe('/other loaded Other');
      account.last().ok(false);
      await flush();
      expect(screen(outlet)).toBe('/other loaded Other');
    });

    it('a query the guard creates is loaded a bounded number of times', async () => {
      const inline = deferred();
      const outlet = open(step, function* () {
        const me = yield* query('inline', {
          params: () => 'me',
          loader: inline.loader,
        });
        const value = yield* me.settledValue();
        return value !== undefined;
      })();
      for (let turn = 0; turn < 4; turn += 1) {
        await flush();
        for (const load of inline.loads) load.ok(true);
      }
      await flush();
      expect(screen(outlet)).toBe('/page loaded Page');
      // The entry, then, for a live guard, one run after the display.
      expect(inline.loads.length).toBeLessThanOrEqual(
        step === 'canActivate' ? 2 : 1,
      );
    });

    it('a computed that reads two sources', async () => {
      const { Access, account, stock } = sources();
      const outlet = open(step, function* () {
        const allowed = yield* Access.allowed();
        return allowed;
      })();
      await flush();
      account.last().ok(true);
      await flush();
      expect(outlet.state()).not.toBe('loaded');
      stock.last().ok(true);
      await flush();
      expect(screen(outlet)).toBe('/page loaded Page');
    });

    it('a read held for the minimum time of an indicator', async () => {
      const { Account, account } = sources();
      const activate = open(step, reading(Account));
      const service = CraftTestBed.runInCraftContext(() => craftUse(Account()));
      await flush();
      account.last().ok(true);
      await flush();
      const notice = ɵsettledNoticeOf(() =>
        rawReactiveFacade(service.current).settledValue(),
      );
      const release = ɵholdSettledRead(notice!);
      const outlet = activate();
      await flush();
      expect(outlet.state()).not.toBe('loaded');
      release();
      await flush();
      expect(screen(outlet)).toBe('/page loaded Page');
    });

    it('a server render starts the query the guard reads', async () => {
      const { Account, account } = sources();
      const outlet = open(step, reading(Account), true)();
      await flush();
      expect(account.loads).toHaveLength(1);
      account.last().ok(true);
      await flush();
      expect(outlet.state()).toBe('loaded');
    });
  },
);

describe('a live guard that reads `settledValue()`', () => {
  it('runs again when the data changes after the display', async () => {
    const { Account, account, who } = sources();
    const outlet = open('canActivate', function* () {
      const me = yield* Account.current.settledValue();
      return me.pro ? true : craftException({ _tag: 'NOT_PRO' });
    })();
    await flush();
    account.last().ok(true);
    await flush();
    expect(screen(outlet)).toBe('/page loaded Page');

    who.set('someone else');
    await flush();
    expect(account.loads).toHaveLength(2);
    account.last().ok(false);
    await flush();
    expect(screen(outlet)).toBe('/login loaded Login');
  });
});
