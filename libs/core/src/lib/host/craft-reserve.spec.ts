import { readFileSync, readdirSync } from 'node:fs';
import * as path from 'node:path';
import { effect as alienEffect } from 'alien-signals';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mutation } from '../mutation';
import { resourceById } from '../resource-by-id';
import { setupCraftServiceTest } from '../setup-craft-service-test';
import { craftUse } from '../craft-use';
import { signalChanges, waitUntilTrue } from '../stream-kernel/interop';
import { CraftInjector, CraftToken, effect, ɵdataEffect } from './craft-compat';
import {
  craftBatch,
  craftComputed,
  craftLinkedSignal,
  craftSignal,
  craftWatch,
  ɵcraftDetachedEffect,
  ɵcraftViewWatch,
  ɵcreateReserve,
  ɵcurrentReserve,
  ɵholdReserve,
  ɵisReserveHeld,
  ɵonReserveChange,
  ɵrunAsReserveHost,
  ɵrunInReserve,
  ɵwakeReserves,
  ɵwhenAwake,
  type ɵReserve,
} from './craft-signal';

// What each effect body hands back to alien-signals: the only trace, from
// outside, of whether an effect was wrapped.
const kernel = vi.hoisted(() => {
  // A setup file may already have loaded the kernel, unmocked.
  vi.resetModules();
  return { returned: [] as unknown[] };
});

vi.mock('alien-signals', async (importOriginal) => {
  const actual = await importOriginal<typeof import('alien-signals')>();
  return {
    ...actual,
    effect: vi.fn((fn: () => void) =>
      actual.effect(() => {
        const result: unknown = fn();
        kernel.returned.push(result);
        return result as void;
      }),
    ),
  };
});

/** A view effect created in `reserve`, logging `name` and what it reads. */
function watching(
  reserve: ɵReserve | undefined,
  log: string[],
  name: string,
  read: () => unknown,
) {
  return ɵrunInReserve(reserve, () =>
    ɵcraftViewWatch(() => {
      log.push(`${name}:${String(read())}`);
      return () => {
        log.push(`${name}:cleanup`);
      };
    }),
  );
}

describe('reserve: a held effect', () => {
  it('runs neither its body nor its cleanup, whatever is written', () => {
    const value = craftSignal(0);
    const log: string[] = [];
    const reserve = ɵcreateReserve();
    watching(reserve, log, 'watch', value);
    const stop = ɵrunInReserve(reserve, () =>
      ɵcraftDetachedEffect(() => {
        log.push(`render:${value()}`);
      }),
    );
    log.length = 0;

    ɵholdReserve(reserve);
    value.set(1);
    value.set(2);

    expect(log).toEqual([]);

    ɵwakeReserves([reserve]);
    expect(log).toEqual(['watch:cleanup', 'watch:2', 'render:2']);
    stop();
  });

  it('runs again only if a change reached it, in creation order', () => {
    const a = craftSignal(0);
    const b = craftSignal(0);
    const other = craftSignal(0);
    const log: string[] = [];
    const reserve = ɵcreateReserve();
    watching(reserve, log, 'a', a);
    watching(reserve, log, 'b', b);
    watching(reserve, log, 'other', other);
    ɵholdReserve(reserve);
    log.length = 0;

    b.set(1);
    a.set(1);
    ɵwakeReserves([reserve]);

    expect(log).toEqual(['a:cleanup', 'a:1', 'b:cleanup', 'b:1']);
  });

  it('follows its dependencies again once it has run', () => {
    const value = craftSignal(0);
    const derived = craftComputed(() => value() * 10);
    const log: string[] = [];
    const reserve = ɵcreateReserve();
    watching(reserve, log, 'watch', derived);

    for (const round of [1, 2]) {
      ɵholdReserve(reserve);
      value.set(round);
      ɵwakeReserves([reserve]);
    }
    log.length = 0;
    value.set(3);

    expect(log).toEqual(['watch:cleanup', 'watch:30']);
  });

  it('runs after the effect that wakes it has returned', () => {
    const value = craftSignal(0);
    const shown = craftSignal(false);
    const log: string[] = [];
    const reserve = ɵcreateReserve();
    watching(reserve, log, 'view', value);
    ɵholdReserve(reserve);
    craftWatch(() => {
      if (!shown()) return;
      ɵwakeReserves([reserve]);
      log.push('host:end');
    });
    value.set(1);
    log.length = 0;

    shown.set(true);

    expect(log).toEqual(['host:end', 'view:cleanup', 'view:1']);
  });

  it('destroyed while held, runs its cleanup once and nothing else', () => {
    const value = craftSignal(0);
    const log: string[] = [];
    const reserve = ɵcreateReserve();
    const watch = watching(reserve, log, 'watch', value);
    ɵholdReserve(reserve);
    value.set(1);
    expect(reserve.stale.size).toBe(1);
    log.length = 0;

    watch.destroy();
    watch.destroy();

    expect(reserve.stale.size).toBe(0);
    ɵwakeReserves([reserve]);
    value.set(2);
    expect(log).toEqual(['watch:cleanup']);
  });

  it('does not run its body when its own cleanup destroys it', () => {
    const value = craftSignal(0);
    const log: string[] = [];
    const reserve = ɵcreateReserve();
    const watch: { destroy(): void } = ɵrunInReserve(reserve, () =>
      ɵcraftViewWatch(() => {
        log.push(`body:${value()}`);
        return () => watch.destroy();
      }),
    );
    log.length = 0;

    value.set(1);

    expect(log).toEqual([]);
  });

  it('lets the others run when one throws, and raises at the wake', () => {
    const value = craftSignal(0);
    const log: string[] = [];
    const reserve = ɵcreateReserve();
    ɵrunInReserve(reserve, () =>
      ɵcraftViewWatch(() => {
        if (value() > 0) throw new Error('broken view');
      }),
    );
    watching(reserve, log, 'next', value);
    ɵholdReserve(reserve);
    value.set(1);
    log.length = 0;

    expect(() => ɵwakeReserves([reserve])).toThrow('broken view');
    expect(log).toEqual(['next:cleanup', 'next:1']);
  });

  it('keeps cycle detection for what it writes', () => {
    const value = craftSignal(0);
    let writes = 0;
    const reserve = ɵcreateReserve();
    craftWatch(() => {
      value();
      craftBatch(() => undefined);
    });
    ɵrunInReserve(reserve, () =>
      ɵcraftViewWatch(() => {
        const current = value();
        // Stops a test whose guard is gone instead of hanging.
        if (++writes < 500) value.set(current + 1);
      }),
    );

    expect(() => value.set(1000)).toThrow(
      expect.objectContaining({ code: 'CRAFT_REACTIVE_CYCLE' }),
    );
    expect(writes).toBeLessThan(500);
  });
});

describe('reserve: the order effects run in', () => {
  it('runs a view effect after the other effects of the same write', () => {
    const value = craftSignal(0);
    const log: string[] = [];
    const reserve = ɵcreateReserve();
    // Subscribed first, so woken first by the kernel.
    watching(reserve, log, 'view', value);
    craftWatch(() => {
      log.push(`guard:${value()}`);
    });
    log.length = 0;

    value.set(1);

    expect(log).toEqual(['guard:1', 'view:cleanup', 'view:1']);
  });

  it('runs the waiting view effects in creation order', () => {
    const early = craftSignal(0);
    const late = craftSignal(0);
    const log: string[] = [];
    const reserve = ɵcreateReserve();
    watching(reserve, log, 'guard', () => `${early()}${late()}`);
    watching(reserve, log, 'guarded', late);
    // The guard subscribes to `late` again, behind what it guards.
    ɵholdReserve(reserve);
    early.set(1);
    ɵwakeReserves([reserve]);
    log.length = 0;

    late.set(1);

    expect(log.filter((line) => !line.endsWith('cleanup'))).toEqual([
      'guard:11',
      'guarded:1',
    ]);
  });

  it('gives the place of the reserve to the effect that guards it', () => {
    const value = craftSignal(0);
    const log: string[] = [];
    const reserve = ɵcreateReserve();
    watching(reserve, log, 'content', value);
    // Created after the content, as a row effect is when its item changes.
    ɵrunAsReserveHost(reserve, () =>
      ɵcraftViewWatch(() => {
        log.push(`host:${value()}`);
      }),
    );
    log.length = 0;

    value.set(1);

    expect(log).toEqual(['host:1', 'content:cleanup', 'content:1']);
  });

  it('runs before the write of a linked signal returns', () => {
    const value = craftLinkedSignal({
      source: () => 0,
      computation: () => 0,
    });
    const log: string[] = [];
    const reserve = ɵcreateReserve();
    watching(reserve, log, 'view', value);
    log.length = 0;

    value.set(1);

    expect(log).toEqual(['view:cleanup', 'view:1']);
  });

  it('runs the other view effects when some of them throw', () => {
    const value = craftSignal(0);
    const log: number[] = [];
    const reserve = ɵcreateReserve();
    ɵrunInReserve(reserve, () => {
      for (const name of ['first', 'second']) {
        ɵcraftDetachedEffect(() => {
          if (value() > 0) throw new Error(name);
        });
      }
      ɵcraftDetachedEffect(() => {
        log.push(value());
      });
    });

    expect(() => value.set(1)).toThrow(
      expect.objectContaining({
        errors: [new Error('first'), new Error('second')],
      }),
    );
    expect(log).toEqual([0, 1]);
  });

  it('does not raise the failure of one view effect inside another', () => {
    const value = craftSignal(0);
    const written = craftSignal(0);
    const log: string[] = [];
    const reserve = ɵcreateReserve();
    ɵrunInReserve(reserve, () => {
      ɵcraftDetachedEffect(() => {
        if (value() > 0) throw new Error('broken view');
      });
      ɵcraftDetachedEffect(() => {
        written.set(value());
        log.push(`after writing ${value()}`);
      });
    });
    log.length = 0;

    expect(() => value.set(1)).toThrow('broken view');
    expect(log).toEqual(['after writing 1']);
  });

  it('counts one run of the body per change towards a cycle', () => {
    const value = craftSignal(0);
    const seen = craftSignal(0);
    const reserve = ɵcreateReserve();
    ɵrunInReserve(reserve, () => {
      // Each run writes what wakes the other, eighty times: not a cycle.
      ɵcraftViewWatch(() => {
        const current = value();
        if (current > 0 && current <= 80) seen.set(current);
      });
      ɵcraftViewWatch(() => {
        const current = seen();
        if (current > 0 && current < 80) value.set(current + 1);
      });
    });

    value.set(1);

    expect(seen()).toBe(80);
  });
});

describe('reserve: nesting', () => {
  function nested() {
    const value = craftSignal(0);
    const log: string[] = [];
    const parent = ɵcreateReserve();
    const child = ɵrunInReserve(parent, () => ɵcreateReserve());
    watching(parent, log, 'parent', value);
    watching(child, log, 'child', value);
    log.length = 0;
    const ran = () => log.filter((line) => !line.endsWith('cleanup'));
    return { value, parent, child, ran };
  }

  it('suspends the children of a held reserve', () => {
    const { value, parent, child, ran } = nested();

    ɵholdReserve(parent);
    value.set(1);

    expect(ɵisReserveHeld(child)).toBe(true);
    expect(ran()).toEqual([]);
    ɵwakeReserves([parent]);
    expect(ran()).toEqual(['parent:1', 'child:1']);
  });

  it('leaves a child that is itself held asleep when the parent wakes', () => {
    const { value, parent, child, ran } = nested();
    ɵholdReserve(child);
    ɵholdReserve(parent);
    value.set(1);

    ɵwakeReserves([parent]);
    expect(ran()).toEqual(['parent:1']);

    ɵwakeReserves([child]);
    expect(ran()).toEqual(['parent:1', 'child:1']);
  });

  it('keeps a woken child waiting for its held parent', () => {
    const { value, parent, child, ran } = nested();
    ɵholdReserve(child);
    value.set(1);
    ɵholdReserve(parent);
    value.set(2);
    // The parent was still awake at the first write.
    expect(ran()).toEqual(['parent:1']);

    ɵwakeReserves([child]);
    expect(ran()).toEqual(['parent:1']);

    ɵwakeReserves([parent]);
    expect(ran()).toEqual(['parent:1', 'parent:2', 'child:2']);
  });

  it('puts what a held view creates when it runs again in its reserve', () => {
    const value = craftSignal(0);
    const reserve = ɵcreateReserve();
    const seen: (ɵReserve | undefined)[] = [];
    ɵrunInReserve(reserve, () =>
      ɵcraftViewWatch(() => {
        value();
        seen.push(ɵcurrentReserve());
      }),
    );

    value.set(1);

    expect(seen).toEqual([reserve, reserve]);
  });
});

describe('reserve: outside a kept view', () => {
  beforeEach(() => {
    vi.mocked(alienEffect).mockClear();
    kernel.returned.length = 0;
  });

  it('hands alien-signals the effect it always did', () => {
    const value = craftSignal(0);
    const cleanup = () => undefined;
    const watch = ɵcraftViewWatch(() => {
      value();
      return cleanup;
    });
    value.set(1);

    expect(alienEffect).toHaveBeenCalledTimes(1);
    // Unwrapped: the cleanup is alien-signals' to run.
    expect(kernel.returned).toEqual([
      expect.any(Function),
      expect.any(Function),
    ]);
    watch.destroy();

    // The control: a reserved effect keeps its cleanup to itself.
    kernel.returned.length = 0;
    ɵrunInReserve(ɵcreateReserve(), () =>
      ɵcraftViewWatch(() => cleanup),
    ).destroy();
    expect(kernel.returned).toEqual([undefined]);
  });

  it('does not give it to what an outside effect creates when woken from inside', () => {
    const trigger = craftSignal(0);
    const value = craftSignal(0);
    const log: string[] = [];
    let created = false;
    craftWatch(() => {
      if (trigger() === 0 || created) return;
      created = true;
      ɵcraftViewWatch(() => {
        log.push(`child:${value()}`);
      });
    });
    const reserve = ɵcreateReserve();
    ɵrunInReserve(reserve, () => ɵcraftViewWatch(() => trigger.set(1)));

    ɵholdReserve(reserve);
    value.set(1);

    expect(log).toEqual(['child:0', 'child:1']);
  });
});

describe('reserve: what keeps running', () => {
  it('leaves a plain watch running: the plumbing of streams', async () => {
    const source = craftSignal(0);
    const ready = craftSignal(false);
    const seen: number[] = [];
    const injector = CraftInjector.create({ providers: [] });
    const reserve = ɵcreateReserve();
    const { waiting, linked } = ɵrunInReserve(reserve, () => {
      signalChanges(source, { injector }).subscribe({
        next: (value: number) => seen.push(value),
      });
      const linked = craftLinkedSignal({
        source: () => source(),
        computation: () => source() * 2,
      });
      return { waiting: waitUntilTrue(ready, injector), linked };
    });
    ɵholdReserve(reserve);

    source.set(1);
    ready.set(true);

    expect(seen).toEqual([0, 1]);
    expect(linked()).toBe(2);
    await expect(waiting).resolves.toBeUndefined();
  });

  it('leaves a data effect running and suspends an application effect', () => {
    const value = craftSignal(0);
    const log: string[] = [];
    const reserve = ɵcreateReserve();
    ɵrunInReserve(reserve, () => {
      effect(() => log.push(`app:${value()}`));
      ɵdataEffect(() => log.push(`data:${value()}`));
    });
    ɵholdReserve(reserve);
    log.length = 0;

    value.set(1);

    expect(log).toEqual(['data:1']);
  });

  it('runs a data effect after what guards it in the reserve', () => {
    const user = craftSignal<string | null>('Ada');
    const log: string[] = [];
    const reserve = ɵcreateReserve();
    let stop: (() => void) | undefined;
    ɵrunInReserve(reserve, () => {
      // The guard is created first, then subscribes again: it is behind the
      // data effect on the signal and must still run before it.
      const again = craftSignal(false);
      effect(() => {
        if (again() && user() === null) stop?.();
      });
      const data = ɵdataEffect(() => log.push(`data:${user()}`));
      stop = () => data.destroy();
      again.set(true);
    });

    user.set(null);

    expect(log).toEqual(['data:Ada']);
  });

  it('loads what a held view asks a mutation for, not a query by id', async () => {
    const loads: string[] = [];
    const id = craftSignal<string | undefined>(undefined);
    const { injector } = setupCraftServiceTest();
    const reserve = ɵcreateReserve();
    const { save, byId } = injector.run(() =>
      ɵrunInReserve(reserve, () => ({
        save: craftUse(
          mutation('save', {
            method: (name: string) => name,
            loader: async ({ params }) => {
              loads.push(`save:${params}`);
              return params;
            },
          }),
        ),
        byId: resourceById({
          params: () => id(),
          identifier: (params: string) => params,
          loader: async ({ params }) => {
            loads.push(`byId:${params}`);
            return params;
          },
        }),
      })),
    );
    ɵholdReserve(reserve);

    craftUse(save.mutate('draft'));
    id.set('1');
    await Promise.resolve();

    expect(loads).toEqual(['save:draft']);
    expect(Object.keys(byId())).toEqual([]);

    ɵwakeReserves([reserve]);
    await Promise.resolve();

    expect(loads).toEqual(['save:draft', 'byId:1']);
    expect(Object.keys(byId())).toEqual(['1']);
  });

  it('is used by every effect core creates for itself', () => {
    const root = path.resolve(import.meta.dirname, '..');
    const importing = readdirSync(root, { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.ts') && !file.includes('.spec.'))
      .filter((file) =>
        /import\s*\{[^}]*(?<![\wɵ])effect,[^}]*\}\s*from\s*'[./]*(host\/)?craft-compat'/.test(
          readFileSync(path.join(root, file), 'utf8'),
        ),
      )
      .sort();

    // These create the application's effects, or a DOM binding. Anything else
    // creates data effects, which must use `ɵdataEffect`.
    expect(importing).toEqual([
      'craft-effect.ts',
      // Imports it without calling it.
      'craft-state-machine-runtime.ts',
      'form/craft-field.directive.ts',
      // Its effects that call `params`: those read the state of their view.
      'resource-by-id.ts',
      'util/explicit-effect.ts',
    ]);
  });
});

describe('reserve: services', () => {
  it('builds a provider in the reserve of the injector that keeps it', () => {
    const value = craftSignal(0);
    const log: string[] = [];
    const service = (name: string) => () =>
      effect(() => log.push(`${name}:${value()}`));
    const PROVIDED = new CraftToken<unknown>('provided by the app');
    const DEFAULT = new CraftToken<unknown>('default', {
      providedIn: null,
      factory: service('default'),
    });
    const LOCAL = new CraftToken<unknown>('provided in the view');
    const app = CraftInjector.create({
      providers: [{ provide: PROVIDED, useFactory: service('app') }],
    });
    const reserve = ɵcreateReserve();

    ɵrunInReserve(reserve, () => {
      const view = app.createChild([
        { token: LOCAL, useFactory: service('view') },
      ]);
      view.get(LOCAL);
      // Asked for the first time by the view, kept by the application.
      view.get(PROVIDED);
      app.get(DEFAULT);
    });
    ɵholdReserve(reserve);
    log.length = 0;
    value.set(1);

    expect(log).toEqual(['app:1', 'default:1']);
    log.length = 0;
    ɵwakeReserves([reserve]);
    expect(log).toEqual(['view:1']);
  });

  it('keeps a provider of the view in it when first asked from outside', () => {
    const value = craftSignal(0);
    const log: string[] = [];
    const LOCAL = new CraftToken<unknown>('provided in the view');
    const app = CraftInjector.create({ providers: [] });
    const reserve = ɵcreateReserve();
    const view = ɵrunInReserve(reserve, () =>
      app.createChild([
        {
          token: LOCAL,
          useFactory: () => effect(() => log.push(`view:${value()}`)),
        },
      ]),
    );
    view.get(LOCAL);
    ɵholdReserve(reserve);
    log.length = 0;

    value.set(1);

    expect(log).toEqual([]);
  });
});

describe('reserve: following it from outside', () => {
  it('tells a listener when the effective state changes, until it leaves', () => {
    const parent = ɵcreateReserve();
    const child = ɵrunInReserve(parent, () => ɵcreateReserve());
    const changes: boolean[] = [];
    const off = ɵonReserveChange(child, (held) => changes.push(held));

    ɵholdReserve(parent);
    ɵholdReserve(child);
    ɵwakeReserves([parent]);
    ɵwakeReserves([child]);
    expect(changes).toEqual([true, false]);

    off();
    ɵholdReserve(parent);
    expect(changes).toEqual([true, false]);
    expect(parent.listeners?.size).toBe(0);
  });

  it('runs a late task in the reserve, once it is awake', () => {
    const reserve = ɵcreateReserve();
    const runs: (ɵReserve | undefined)[] = [];
    const task = () => runs.push(ɵcurrentReserve());

    ɵwhenAwake(reserve, task);
    expect(runs).toEqual([reserve]);

    ɵholdReserve(reserve);
    ɵwhenAwake(reserve, task);
    const cancel = ɵwhenAwake(reserve, () => runs.push(undefined));
    cancel();
    expect(runs).toEqual([reserve]);

    ɵwakeReserves([reserve]);
    ɵholdReserve(reserve);
    ɵwakeReserves([reserve]);
    expect(runs).toEqual([reserve, reserve]);
  });
});
