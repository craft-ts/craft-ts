/** A guard that reads `settledValue()` waits for the data, then goes on. */
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { craftComputed } from './craft-computed';
import { craftException } from './craft-exception';
import { craftGen } from './craft-gen';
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
import { catchTag } from './craft-program-operators';
import {
  CraftNotSettled,
  ɵholdSettledRead,
  ɵsettledNoticeOf,
} from './craft-settled';
import { craftUntilSettled } from './craft-until-settled';
import { craftUse } from './craft-use';
import { type Type } from './host/craft-compat';
import { craftBatch, craftSignal, craftWatch } from './host/craft-signal';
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

type Step = 'canMatch' | 'canActivate' | 'holdUntil';
type Guard = () => Generator<unknown, unknown, unknown>;

const goneToLogin = {
  GONE: craftExceptionHandler(function* ({ redirectUrl }) {
    return redirectUrl('/login');
  }),
  NOT_PRO: craftExceptionHandler(function* ({ redirectUrl }) {
    return redirectUrl('/login');
  }),
};

function open(
  step: Step,
  guard: Guard,
  server = false,
  handlers: typeof goneToLogin = goneToLogin,
) {
  const page = <Component>(component: Type<Component>) => ({
    loadComponent: async () => component,
  });
  const { settledGuardRoutes } = craftRoutes('settledGuard', [
    craftRoute('page', { ...page(Page), [step]: guard }, handlers),
    craftRoute('login', page(Login)),
    craftRoute('other', page(Other)),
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

/** Shared services a live guard only reads once `role` is no longer 'admin'. */
function liveSources() {
  const rights = deferred();
  const byId = deferred();
  const role = craftSignal('admin');
  const owner = craftSignal('me');
  const id = craftSignal('a');
  const { Perm } = craftService(
    { name: 'Perm', providedIn: 'global' },
    function* () {
      yield* query('rights', { params: () => owner(), loader: rights.loader });
    },
  );
  const { Users } = craftService(
    { name: 'Users', providedIn: 'global' },
    function* () {
      const users = yield* query('byId', {
        params: () => id(),
        identifier: (params: string) => params,
        loader: byId.loader,
      });
      yield* craftComputed('current', function* () {
        const me = yield* users.select(id())!.settledValue();
        return me.pro;
      });
    },
  );
  return { rights, byId, role, owner, id, Perm, Users };
}

const allow = (pro: boolean) =>
  pro ? true : craftException({ _tag: 'NOT_PRO' });

describe('a live guard that discovers a source after the display', () => {
  const display = async (guard: Guard, before?: () => void) => {
    const activate = open('canActivate', guard);
    before?.();
    const outlet = activate();
    await flush();
    expect(screen(outlet)).toBe('/page loaded Page');
    return outlet;
  };

  const readingRights = ({ role, Perm }: ReturnType<typeof liveSources>) =>
    function* () {
      if (role() === 'admin') return true;
      const me = yield* Perm.rights.settledValue();
      return allow(me.pro);
    };

  it.each(['already created', 'created by that run'] as const)(
    'judges a shared service %s',
    async (when) => {
      const sources = liveSources();
      const { role, rights, Perm } = sources;
      const outlet = await display(
        readingRights(sources),
        when === 'already created'
          ? () => CraftTestBed.runInCraftContext(() => craftUse(Perm()))
          : undefined,
      );

      role.set('guest');
      await flush();
      expect(screen(outlet)).toBe('/page loaded Page');
      rights.last().ok(false);
      await flush();

      expect(screen(outlet)).toBe('/login loaded Login');
      expect(rights.loads).toHaveLength(1);
    },
  );

  it('keeps following it once it has allowed', async () => {
    const sources = liveSources();
    const { role, owner, rights } = sources;
    const outlet = await display(readingRights(sources));
    role.set('guest');
    await flush();
    rights.last().ok(true);
    await flush();
    expect(screen(outlet)).toBe('/page loaded Page');

    owner.set('someone else');
    await flush();
    rights.last().ok(false);
    await flush();

    expect(screen(outlet)).toBe('/login loaded Login');
    expect(rights.loads).toHaveLength(2);
  });

  it('goes on following a selection whose id changes twice', async () => {
    const { byId, id, Users } = liveSources();
    const activate = open('canActivate', function* () {
      return allow(yield* Users.current());
    });
    const outlet = activate();
    await flush();
    byId.last().ok(true);
    await flush();
    expect(screen(outlet)).toBe('/page loaded Page');

    id.set('b');
    await flush();
    id.set('c');
    await flush();
    byId.loads[1].ok(false);
    await flush();
    expect(screen(outlet)).toBe('/page loaded Page');
    byId.loads[2].ok(false);
    await flush();

    expect(screen(outlet)).toBe('/login loaded Login');
    expect(byId.loads).toHaveLength(3);
  });

  it.each([true, false])(
    'judges a query the guard creates, loaded once (pro: %s)',
    async (pro) => {
      const { role } = liveSources();
      const inline = deferred();
      const outlet = await display(function* () {
        if (role() === 'admin') return true;
        const me = yield* query('inline', {
          params: () => 'me',
          loader: inline.loader,
        });
        return allow((yield* me.settledValue()).pro);
      });

      role.set('guest');
      await flush();
      expect(screen(outlet)).toBe('/page loaded Page');
      inline.last().ok(pro);
      await flush();
      await flush();

      expect(screen(outlet)).toBe(
        pro ? '/page loaded Page' : '/login loaded Login',
      );
      expect(inline.loads).toHaveLength(1);
    },
  );

  it.each([true, false])(
    'judges a query and a computed the guard creates (pro: %s)',
    async (pro) => {
      const { role } = liveSources();
      const inline = deferred();
      const outlet = await display(function* () {
        if (role() === 'admin') return true;
        const me = yield* query('inline', {
          params: () => 'me',
          loader: inline.loader,
        });
        const allowed = yield* craftComputed('allowed', function* () {
          return (yield* me.settledValue()).pro;
        });
        return allow(yield* allowed());
      });

      role.set('guest');
      await flush();
      inline.last().ok(pro);
      await flush();
      await flush();

      expect(screen(outlet)).toBe(
        pro ? '/page loaded Page' : '/login loaded Login',
      );
      expect(inline.loads).toHaveLength(1);
    },
  );

  it('loads once each query the guard creates one after the other', async () => {
    const { role } = liveSources();
    const first = deferred();
    const second = deferred();
    const outlet = await display(function* () {
      if (role() === 'admin') return true;
      const account = yield* query('one', {
        params: () => 'me',
        loader: first.loader,
      });
      const me = yield* account.settledValue();
      const plan = yield* query('two', {
        params: () => 'me',
        loader: second.loader,
      });
      const offer = yield* plan.settledValue();
      return allow(me.pro && offer.pro);
    });

    role.set('guest');
    await flush();
    first.last().ok(true);
    await flush();
    await flush();
    second.last().ok(false);
    await flush();
    await flush();

    expect(screen(outlet)).toBe('/login loaded Login');
    expect(first.loads).toHaveLength(1);
    expect(second.loads).toHaveLength(1);
  });

  it('waits for both sources of a shared computed', async () => {
    const { role } = liveSources();
    const { Access, account, stock } = sources();
    const outlet = await display(function* () {
      if (role() === 'admin') return true;
      return allow(yield* Access.allowed());
    });

    role.set('guest');
    await flush();
    account.last().ok(true);
    await flush();
    expect(screen(outlet)).toBe('/page loaded Page');
    stock.last().ok(false);
    await flush();

    expect(screen(outlet)).toBe('/login loaded Login');
    expect(account.loads).toHaveLength(1);
    expect(stock.loads).toHaveLength(1);
  });

  it('forgets the pending run when what led to it changes', async () => {
    const sources = liveSources();
    const { role, rights } = sources;
    const outlet = await display(readingRights(sources));
    role.set('guest');
    await flush();
    role.set('admin');
    await flush();
    rights.last().ok(false);
    await flush();

    expect(screen(outlet)).toBe('/page loaded Page');
    expect(rights.loads).toHaveLength(1);
  });

  it('judges with what changed during the wait', async () => {
    const { role, rights, Perm } = liveSources();
    const strict = craftSignal(true);
    const outlet = await display(function* () {
      if (role() === 'admin') return true;
      const demanding = strict();
      const me = yield* Perm.rights.settledValue();
      return demanding ? allow(me.pro) : true;
    });
    role.set('guest');
    await flush();
    strict.set(false);
    await flush();
    rights.last().ok(false);
    await flush();

    expect(screen(outlet)).toBe('/page loaded Page');
    expect(rights.loads).toHaveLength(1);
  });

  it('does not bring back a visitor who left during the wait', async () => {
    const sources = liveSources();
    const { role, rights } = sources;
    const outlet = await display(readingRights(sources));
    role.set('guest');
    await flush();
    await router().navigateByUrl('/other');
    await flush();
    rights.last().ok(false);
    await flush();

    expect(screen(outlet)).toBe('/other loaded Other');
    expect(rights.loads).toHaveLength(1);
  });
});

/** Two shared values the test gives, without one at first. */
function answers() {
  const first = craftSignal<boolean | undefined>(undefined);
  const second = craftSignal<boolean | undefined>(undefined);
  const settled = (value: boolean | undefined) => {
    if (value === undefined) throw new CraftNotSettled('answer');
    return value;
  };
  const { Answers } = craftService(
    { name: 'Answers', providedIn: 'global' },
    function* () {
      yield* craftComputed('one', () => settled(first()));
      yield* craftComputed('two', () => settled(second()));
    },
  );
  return { first, second, Answers };
}

const displayed = async (guard: Guard, handlers?: typeof goneToLogin) => {
  const outlet = open('canActivate', guard, false, handlers)();
  await flush();
  expect(screen(outlet)).toBe('/page loaded Page');
  return outlet;
};

describe('a live guard whose answer comes with a change of what it read before', () => {
  it.each([
    [true, '/page loaded Page'],
    [false, '/login loaded Login'],
  ])('a role derived from the answer (admin: %s)', async (pro, expected) => {
    const { Account, account } = sources();
    const known = craftSignal(true);
    const { Role } = craftService(
      { name: 'Role', providedIn: 'global' },
      function* () {
        yield* craftComputed('current', function* () {
          const me = yield* Account.current.value();
          return me?.pro ? 'admin' : 'guest';
        });
      },
    );
    const outlet = await displayed(function* () {
      if (known()) return true;
      if ((yield* Role.current()) === 'admin') return true;
      yield* Account.current.settledValue();
      return craftException({ _tag: 'NOT_PRO' });
    });
    known.set(false);
    await flush();
    expect(screen(outlet)).toBe('/page loaded Page');

    account.last().ok(pro);
    await flush();

    expect(screen(outlet)).toBe(expected);
    expect(account.loads).toHaveLength(1);
  });

  it.each(['answer first', 'role first'])(
    'one batch writes both, %s',
    async (order) => {
      const role = craftSignal('admin');
      const { first, Answers } = answers();
      const outlet = await displayed(function* () {
        if (role() === 'admin') return true;
        return allow(yield* Answers.one());
      });
      role.set('guest');
      await flush();

      const writes = [() => first.set(false), () => role.set('admin')];
      craftBatch(() => {
        for (const write of order === 'role first' ? writes.reverse() : writes)
          write();
      });
      await flush();

      expect(screen(outlet)).toBe('/page loaded Page');
    },
  );

  it('an effect writes the role once it sees the answer', async () => {
    const role = craftSignal('admin');
    const { first, Answers } = answers();
    const outlet = await displayed(function* () {
      if (role() === 'admin') return true;
      return allow(yield* Answers.one());
    });
    role.set('guest');
    await flush();
    const sync = craftWatch(() => {
      if (first() === false) role.set('admin');
    });

    first.set(false);
    await flush();
    sync.destroy();

    expect(screen(outlet)).toBe('/page loaded Page');
  });

  it.each(['answer first', 'plan first'])(
    'what was read between two waits, %s',
    async (order) => {
      const role = craftSignal('admin');
      const plan = craftSignal('free');
      const { first, second, Answers } = answers();
      const outlet = await displayed(function* () {
        if (role() === 'admin') return true;
        yield* Answers.one();
        if (plan() === 'paid') return true;
        return allow(yield* Answers.two());
      });
      role.set('guest');
      await flush();
      first.set(true);
      await flush();

      const writes = [() => second.set(false), () => plan.set('paid')];
      craftBatch(() => {
        for (const write of order === 'plan first' ? writes.reverse() : writes)
          write();
      });
      await flush();

      expect(screen(outlet)).toBe('/page loaded Page');
    },
  );

  it('the visitor leaves as the answer comes', async () => {
    const role = craftSignal('admin');
    const { first, Answers } = answers();
    const outlet = await displayed(function* () {
      if (role() === 'admin') return true;
      return allow(yield* Answers.one());
    });
    role.set('guest');
    await flush();

    first.set(false);
    void router().navigateByUrl('/other');
    await flush();

    expect(screen(outlet)).toBe('/other loaded Other');
  });
});

describe.each(['canMatch', 'canActivate'] as const)(
  'a source that failed, read in `%s`',
  (step) => {
    const caught = (Source: ReturnType<typeof sources>['Account']) => {
      const seen = { finally: 0 };
      const guard = function* () {
        try {
          yield* Source.current.settledValue();
          return true;
        } catch {
          return craftException({ _tag: 'NOT_PRO' });
        } finally {
          seen.finally += 1;
        }
      };
      return { guard, seen };
    };
    const recovered = (Source: ReturnType<typeof sources>['Account']) => {
      const read = craftGen(function* () {
        yield* Source.current.settledValue();
        return true;
      });
      return () =>
        read().pipe(
          catchTag('GONE', function* () {
            return true;
          }),
        );
    };

    it.each(['slow', 'ready'] as const)(
      'can be caught with `try`, %s',
      async (speed) => {
        const { Account, account } = sources();
        const { guard, seen } = caught(Account);
        const activate = open(step, guard);
        if (speed === 'ready') {
          CraftTestBed.runInCraftContext(() => craftUse(Account()));
          await flush();
          account.last().fail();
          await flush();
        }
        const outlet = activate();
        await flush();
        if (speed === 'slow') {
          expect(seen.finally).toBe(0);
          account.last().fail();
          await flush();
        }
        expect(screen(outlet)).toBe('/login loaded Login');
        expect(seen.finally).toBeGreaterThan(0);
      },
    );

    it.each(['slow', 'ready'] as const)(
      'can be recovered with `catchTag`, %s',
      async (speed) => {
        const { Account, account } = sources();
        const activate = open(step, recovered(Account) as Guard);
        if (speed === 'ready') {
          CraftTestBed.runInCraftContext(() => craftUse(Account()));
          await flush();
          account.last().gone();
          await flush();
        }
        const outlet = activate();
        await flush();
        if (speed === 'slow') {
          account.last().gone();
          await flush();
        }
        expect(screen(outlet)).toBe('/page loaded Page');
      },
    );
  },
);

describe('a live guard that catches a failed source', () => {
  it('judges the failure that happens after the display', async () => {
    const { Account, account, who } = sources();
    const outlet = open('canActivate', function* () {
      try {
        yield* Account.current.settledValue();
        return true;
      } catch {
        return craftException({ _tag: 'NOT_PRO' });
      }
    })();
    await flush();
    account.last().ok(true);
    await flush();
    expect(screen(outlet)).toBe('/page loaded Page');

    who.set('someone else');
    await flush();
    expect(screen(outlet)).toBe('/page loaded Page');
    account.last().fail();
    await flush();

    expect(screen(outlet)).toBe('/login loaded Login');
  });
});

describe('`settledValue()` in `holdUntil`', () => {
  it.each(['slow', 'failed'] as const)('%s', async (outcome) => {
    const { Account, account } = sources();
    const outlet = open('holdUntil', function* () {
      const query = yield* Account.current();
      yield* Account.current.settledValue();
      return query;
    })();
    await flush();
    expect(outlet.state()).not.toBe('loaded');
    if (outcome === 'slow') account.last().ok(true);
    else account.last().fail();
    await flush();

    expect(account.loads).toHaveLength(1);
    expect(outlet.state()).toBe(outcome === 'slow' ? 'loaded' : 'error');
  });
});
