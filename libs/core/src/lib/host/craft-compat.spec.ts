import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createCraftChildInjector,
  DestroyRef,
  effect,
  inject,
  CraftToken,
  CraftInjector,
  isCraftDevMode,
  signal,
  ɵsetCraftDevMode,
  ɵcreatePreparedChildInjector,
  ɵinjectorInstance,
  ɵprepareChildInjectorProviders,
} from './craft-compat';
import type { CraftSignal } from './craft-signal';
import { CRAFT_SIGNAL } from './craft-signal';

describe('isCraftDevMode', () => {
  afterEach(() => {
    ɵsetCraftDevMode(undefined);
    vi.unstubAllGlobals();
  });

  it('is not hardcoded to true', () => {
    ɵsetCraftDevMode(false);
    expect(isCraftDevMode()).toBe(false);
    ɵsetCraftDevMode(true);
    expect(isCraftDevMode()).toBe(true);
  });

  // A browser has no `process`: only a bundler can say "development" there, by
  // writing the value of `process.env.NODE_ENV` into the code.
  it('is production where nothing names the mode', () => {
    vi.stubGlobal('process', undefined);
    const isDev = isCraftDevMode();
    vi.unstubAllGlobals();

    expect(isDev).toBe(false);
  });

  it.each([
    ['production', false],
    ['development', true],
    [undefined, true],
  ])('reads NODE_ENV %s from the runtime', (mode, expected) => {
    vi.stubGlobal('process', { env: { NODE_ENV: mode } });
    const isDev = isCraftDevMode();
    vi.unstubAllGlobals();

    expect(isDev).toBe(expected);
  });

  it('follows an explicit production override', () => {
    ɵsetCraftDevMode(false);
    expect(isCraftDevMode()).toBe(false);
  });
});

describe('effect destroy', () => {
  it('stops after the injector DestroyRef is destroyed', () => {
    const count = signal(0);
    const seen: number[] = [];
    const injector = createCraftChildInjector([], CraftInjector.NULL);

    injector.run(() => {
      effect(() => {
        seen.push(count());
      });
    });

    expect(seen).toEqual([0]);
    count.set(1);
    expect(seen).toEqual([0, 1]);

    injector.destroy();
    count.set(2);
    expect(seen).toEqual([0, 1]);
  });

  it('binds to options.injector DestroyRef', () => {
    const count = signal(0);
    const seen: number[] = [];
    const injector = createCraftChildInjector([], CraftInjector.NULL);

    effect(
      () => {
        seen.push(count());
      },
      { injector },
    );

    count.set(1);
    expect(seen).toEqual([0, 1]);
    injector.destroy();
    count.set(2);
    expect(seen).toEqual([0, 1]);
  });
});

describe('inject skipSelf', () => {
  it('does not recurse into the current injector factory', () => {
    const Token = new CraftToken<readonly string[]>('HostTagList');
    const parent = createCraftChildInjector(
      [{ provide: Token, useValue: ['root'] }],
      CraftInjector.NULL,
    );
    const child = createCraftChildInjector(
      [
        {
          provide: Token,
          useFactory: () => {
            const inherited =
              inject(Token, { optional: true, skipSelf: true }) ?? [];
            return [...inherited, 'child'];
          },
        },
      ],
      parent,
    );

    expect(child.get(Token)).toEqual(['root', 'child']);
  });
});

describe('CraftSignal brand', () => {
  type PlainFunctionIsNotCraftSignal =
    (() => number) extends CraftSignal<number> ? never : true;

  it('requires the brand so a plain callable is not a CraftSignal', () => {
    const brandRequired: PlainFunctionIsNotCraftSignal = true;
    expect(brandRequired).toBe(true);
    expect(CRAFT_SIGNAL).toBeDefined();
    const source = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), 'craft-signal.ts'),
      'utf8',
    );
    expect(source).toMatch(/readonly \[CRAFT_SIGNAL\]: true;/);
    expect(source).not.toMatch(/readonly \[CRAFT_SIGNAL\]\?: true;/);
  });
});

describe('a prepared child injector', () => {
  const prepared = ɵprepareChildInjectorProviders([]);
  const create = (instance?: unknown) =>
    ɵcreatePreparedChildInjector(prepared, CraftInjector.NULL, instance);
  const onDestroy = (injector: CraftInjector, callback: () => void) =>
    (
      injector as CraftInjector & {
        ɵonDestroy(callback: () => void): void;
      }
    ).ɵonDestroy(callback);

  it('runs a DestroyRef asked for before destruction, ahead of its own callbacks', () => {
    const injector = create();
    const order: string[] = [];
    onDestroy(injector, () => order.push('injector'));

    const destroyRef = injector.get(DestroyRef);
    destroyRef.onDestroy(() => order.push('ref'));

    expect(injector.run(() => inject(DestroyRef))).toBe(destroyRef);
    expect(order).toEqual([]);
    injector.destroy();
    expect(order).toEqual(['ref', 'injector']);
  });

  it('keeps open a DestroyRef first asked for while its children are destroyed', () => {
    const injector = create();
    const order: string[] = [];
    onDestroy(injector, () => order.push('injector'));
    const child = ɵcreatePreparedChildInjector(prepared, injector);
    onDestroy(child, () => {
      injector.get(DestroyRef).onDestroy(() => order.push('ref'));
      order.push('child');
    });

    injector.destroy();

    expect(order).toEqual(['child', 'ref', 'injector']);
  });

  it('closes a DestroyRef first asked for while its own callbacks run', () => {
    const injector = create();
    const order: string[] = [];
    onDestroy(injector, () => {
      injector.get(DestroyRef).onDestroy(() => order.push('ref'));
      order.push('injector');
    });

    injector.destroy();

    expect(order).toEqual(['ref', 'injector']);
  });

  it('closes a DestroyRef first asked for after destruction', () => {
    const injector = create();
    injector.destroy();
    const order: string[] = [];

    const destroyRef = injector.run(() => inject(DestroyRef));
    destroyRef.onDestroy(() => order.push('ref'));
    order.push('registered');

    expect(order).toEqual(['ref', 'registered']);
    expect(injector.run(() => inject(DestroyRef))).toBe(destroyRef);
  });

  it('tells its instance it is destroyed after every callback, then drops it', () => {
    const order: string[] = [];
    const instance = { ɵinjectorDestroyed: () => order.push('instance') };
    const injector = create(instance);
    onDestroy(injector, () => {
      expect(ɵinjectorInstance(injector)).toBe(instance);
      order.push('callback');
    });
    injector.get(DestroyRef).onDestroy(() => order.push('ref'));

    injector.destroy();
    injector.destroy();

    expect(order).toEqual(['ref', 'callback', 'instance']);
    expect(ɵinjectorInstance(injector)).toBeUndefined();
  });
});
