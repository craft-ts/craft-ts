import { afterEach, describe, expect, it } from 'vitest';
import { craftComputed } from './craft-computed';
import { craftMethod } from './craft-method';
import { craftService } from './craft-service';
import { craftUse } from './craft-use';
import {
  CRAFT_DEVTOOLS_HOOK_KEY,
  craftDevToolsHook,
  installCraftDevToolsHook,
} from './dev-tools-hook';
import { setupCraftServiceTest } from './setup-craft-service-test';
import { state } from './state';

const { Cart } = craftService(
  { name: 'Cart', providedIn: 'function' },
  function* () {
    yield* state('count', 1, function* ({ update, state: count }) {
      yield* craftMethod('add', () => update((value) => value + 1));
      yield* craftComputed('isOdd', function* () {
        return (yield* count()) % 2 === 1;
      });
    });
  },
);

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe('the CraftTS DevTools page hook', () => {
  const uninstalls: (() => void)[] = [];
  afterEach(() => {
    for (const uninstall of uninstalls.splice(0)) uninstall();
  });

  const install = () => {
    const { injector } = setupCraftServiceTest();
    uninstalls.push(installCraftDevToolsHook(injector));
    return injector;
  };

  it('is absent until an application installs it, and gone once it leaves', () => {
    expect(craftDevToolsHook()).toBeUndefined();
    const { injector } = setupCraftServiceTest();
    const uninstall = installCraftDevToolsHook(injector);

    expect(craftDevToolsHook()?.version).toBe(1);
    expect(
      (globalThis as Record<string, unknown>)[CRAFT_DEVTOOLS_HOOK_KEY],
    ).toBe(craftDevToolsHook());
    uninstall();
    expect(craftDevToolsHook()).toBeUndefined();
  });

  it('lists the live primitives with their owner chain and current value', () => {
    const injector = install();
    injector.run(() => craftUse(Cart()));

    const primitives = craftDevToolsHook()!.inspect().primitives;
    const count = primitives.find(
      (p) => p.kind === 'state' && p.name === 'count',
    );
    expect(count).toMatchObject({ value: 1 });
    expect(count?.id).toMatch(/state:count#\d+$/);
    expect(count?.hostTags).toEqual([
      expect.stringMatching(/^service:Cart#\d+$/),
    ]);

    const add = primitives.find((p) => p.kind === 'method' && p.name === 'add');
    expect(add).toBeDefined();
    expect(add).not.toHaveProperty('value');

    const isOdd = primitives.find((p) => p.name === 'isOdd');
    expect(isOdd).toMatchObject({ kind: 'computed', value: true });
    // Declared inside the state's insertion: the state owns it.
    expect(isOdd?.hostTags).toEqual([...count!.hostTags, 'state:count']);
  });

  it('notifies a subscriber with the id of the primitive that changed', async () => {
    const injector = install();
    const cart = injector.run(() => craftUse(Cart()));
    const changed: string[] = [];
    const unsubscribe = craftDevToolsHook()!.subscribe((id) =>
      changed.push(id),
    );

    craftUse(cart.count.add());
    await flush();

    expect(changed).toEqual([expect.stringMatching(/state:count#\d+$/)]);
    expect(
      craftDevToolsHook()!
        .inspect()
        .primitives.find((p) => p.id === changed[0])?.value,
    ).toBe(2);
    unsubscribe();
  });

  it('keeps one hook for several applications on the page', () => {
    install();
    const second = setupCraftServiceTest().injector;
    const uninstallSecond = installCraftDevToolsHook(second);
    const hook = craftDevToolsHook();

    uninstallSecond();
    expect(craftDevToolsHook()).toBe(hook);
  });

  it('reports an unreadable value instead of failing the whole read', () => {
    const injector = install();
    injector.run(() => {
      const { Broken } = craftService(
        { name: 'Broken', providedIn: 'function' },
        function* () {
          yield* craftComputed('explodes', () => {
            throw new Error('boom');
          });
        },
      );
      craftUse(Broken());
    });

    const broken = craftDevToolsHook()!
      .inspect()
      .primitives.find((p) => p.name === 'explodes');
    expect(broken?.value).toEqual({ error: 'boom' });
  });
});
