import { describe, expect, it, vi } from 'vitest';
import {
  AppStartStatus,
  createCraftChildInjector,
  DestroyRef,
  CraftInjector,
  inject,
  CraftToken,
} from './craft-compat';
import { createCraftInjector, type CraftProvider } from './craft-injector';

// Contracts of the provider records and declarations an injector keeps for
// itself: shared declarations never share values, caches or lifetimes.
describe('CraftInjector records', () => {
  it('gives every environment injector its own CraftInjector, CraftInjector, DestroyRef and AppStartStatus', () => {
    const root = createCraftInjector([]);
    const first = createCraftChildInjector([], root);
    const second = createCraftChildInjector([], root);

    expect(first.get(CraftInjector)).toBe(first);
    expect(first.get(CraftInjector)).toBe(first);
    expect(second.get(CraftInjector)).toBe(second);
    expect(second.get(CraftInjector)).toBe(second);
    expect(first.get(DestroyRef)).not.toBe(second.get(DestroyRef));
    expect(first.get(AppStartStatus)).not.toBe(second.get(AppStartStatus));
    expect(first.get(AppStartStatus)).toBe(first.get(AppStartStatus));
    first.destroy();
    expect(second.destroyed).toBe(false);
    expect(second.get(CraftInjector)).toBe(second);
  });

  it('runs a nested environment injector in its own context', () => {
    const root = createCraftInjector([]);
    const parent = createCraftChildInjector([], root);
    const child = createCraftChildInjector([], parent);
    expect(child.run(() => inject(CraftInjector))).toBe(child);
    expect(parent.run(() => inject(CraftInjector))).toBe(parent);
  });

  it('keeps value providers live, null and undefined included, per injector', () => {
    const token = new CraftToken<unknown>('value');
    const provider: { token: object; useValue: unknown } = {
      token,
      useValue: null,
    };
    const first = createCraftInjector([provider]);
    const second = createCraftInjector([provider]);
    expect(first.get(token)).toBeNull();
    expect(first.getOptional(token)).toBeNull();
    provider.useValue = undefined;
    expect(first.get(token)).toBeUndefined();
    expect(first.get(token, 'fallback')).toBeUndefined();
    provider.useValue = 3;
    expect(first.get(token)).toBe(3);
    expect(second.get(token)).toBe(3);
    first.destroy();
    expect(second.get(token)).toBe(3);
  });

  it('composes multi and collection providers in order, mixing values and factories', () => {
    const multi = new CraftToken<unknown[]>('multi');
    const collection = new CraftToken<unknown[]>('collection');
    const factory = vi.fn(() => 'built');
    const providers: CraftProvider[] = [
      { token: multi, useValue: 'a', multi: true },
      { token: multi, useFactory: factory, multi: true },
      { token: multi, useValue: undefined, multi: true },
      { token: collection, useValue: ['x', 'y'], collection: true },
      { token: collection, useValue: null, collection: true },
      { token: collection, useFactory: () => ['z'], collection: true },
    ];
    const parent = createCraftInjector([
      { token: multi, useValue: 'parent', multi: true },
    ]);
    const child = parent.createChild(providers);

    expect(child.get(multi)).toEqual(['parent', 'a', 'built', undefined]);
    expect(child.get(multi)).toEqual(['parent', 'a', 'built', undefined]);
    expect(factory).toHaveBeenCalledTimes(1);
    expect(child.get(collection)).toEqual(['x', 'y', 'z']);
    expect(parent.get(multi)).toEqual(['parent']);

    const sibling = parent.createChild(providers);
    expect(sibling.get(multi)).toEqual(['parent', 'a', 'built', undefined]);
    expect(factory).toHaveBeenCalledTimes(2);
  });

  it('keeps factory results per injector when the same declarations are reused', () => {
    const token = new CraftToken<object>('instance');
    const declarations: CraftProvider[] = [{ token, useFactory: () => ({}) }];
    const first = createCraftInjector(declarations);
    const second = createCraftInjector(declarations);
    expect(first.get(token)).toBe(first.get(token));
    expect(first.get(token)).not.toBe(second.get(token));
  });

  it('builds defaults and children on demand and still cleans them up', () => {
    let built = 0;
    const token = new CraftToken<object>('default', {
      factory: () => ({ built: ++built }),
    });
    const parent = createCraftInjector([]);
    expect(parent.get(token)).toBe(parent.get(token));
    expect(built).toBe(1);

    const owner = createCraftChildInjector([], createCraftInjector([]));
    const destroyed: string[] = [];
    const child = createCraftChildInjector([], owner);
    child.get(DestroyRef).onDestroy(() => destroyed.push('child'));
    const removed = createCraftChildInjector([], owner);
    removed.get(DestroyRef).onDestroy(() => destroyed.push('removed'));
    removed.destroy();
    owner.get(DestroyRef).onDestroy(() => destroyed.push('owner'));
    owner.destroy();
    owner.destroy();
    expect(destroyed).toEqual(['removed', 'child', 'owner']);
    expect(child.destroyed).toBe(true);

    const leaf = createCraftInjector([]);
    expect(() => leaf.destroy()).not.toThrow();
  });
});
