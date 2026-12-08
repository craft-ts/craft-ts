import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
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
} from './craft-compat';
import type { CraftSignal } from './craft-signal';
import { CRAFT_SIGNAL } from './craft-signal';

describe('isCraftDevMode', () => {
  afterEach(() => {
    ɵsetCraftDevMode(undefined);
  });

  it('is not hardcoded to true', () => {
    ɵsetCraftDevMode(false);
    expect(isCraftDevMode()).toBe(false);
    ɵsetCraftDevMode(true);
    expect(isCraftDevMode()).toBe(true);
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
