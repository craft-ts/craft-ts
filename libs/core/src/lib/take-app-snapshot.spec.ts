import { afterEach, describe, expect, it } from 'vitest';
import { craftUse } from './craft-use';
import { setupCraftServiceTest } from './setup-craft-service-test';
import {
  AppSnapshotRegistry,
  provideTakeAppSnapshot,
  type SnapshotReport,
} from './take-app-snapshot';
import { CraftTestBed } from './host/craft-test-bed';
import { craftMethod } from './craft-method';
import { insertSelect } from './insert-select';
import { insertStatePipe } from './insert-typed-pipes';
import { state } from './state';
import type { DestroyRef } from './host/craft-compat';

describe('AppSnapshotRegistry', () => {
  it('reads registered producers and keeps going when a reader throws', () => {
    const { injector } = setupCraftServiceTest();
    const registry = injector.run(() => craftUse(AppSnapshotRegistry()));
    registry.registerSnapshotReader('state', ['component:root'], () => ({
      value: 3,
    }));
    registry.registerSnapshotReader('computed', ['component:root'], () => {
      throw new Error('cannot read');
    });

    expect(registry.snapshot()).toEqual([
      {
        source: 'state',
        from: ['component:root'],
        state: { value: 3 },
      },
      {
        source: 'computed',
        from: ['component:root'],
        state: { error: 'cannot read' },
      },
    ]);
    injector.destroy();
  });

  it('removes a reader when its owner is destroyed', () => {
    const { injector } = setupCraftServiceTest();
    const registry = injector.run(() => craftUse(AppSnapshotRegistry()));
    let onDestroy: (() => void) | undefined;
    const destroyRef = {
      onDestroy(callback: () => void) {
        onDestroy = callback;
        return () => undefined;
      },
    } as unknown as DestroyRef;
    registry.registerSnapshotReader('state', [], () => 1, destroyRef);

    expect(registry.snapshot()).toHaveLength(1);
    onDestroy?.();
    expect(registry.snapshot()).toEqual([]);
    injector.destroy();
  });

  it('returns an empty dump when no readers are registered', () => {
    const { injector } = setupCraftServiceTest();
    const registry = injector.run(() => craftUse(AppSnapshotRegistry()));

    expect(registry.snapshot()).toEqual([]);
    expect(registry.activeEffects()).toEqual([]);
    injector.destroy();
  });
});

describe('provideTakeAppSnapshot', () => {
  afterEach(() => {
    CraftTestBed.resetTestingModule();
  });

  it('reports the current value of a state, and of what its insertions select', () => {
    let reports: SnapshotReport[] = [];
    CraftTestBed.configureTestingModule({
      providers: [
        provideTakeAppSnapshot((taken) => {
          reports = taken;
        }),
      ],
    });
    const cart = CraftTestBed.runInCraftContext(() =>
      craftUse(
        state(
          'cart',
          { owner: 'Ada', address: { city: 'Paris' } },
          insertStatePipe(
            insertSelect('address', function* ({ set }) {
              yield* craftMethod('moveTo', (city: string) => set({ city }));
            }),
            function* () {
              yield* craftMethod('pay', () => {
                throw new Error('payment failed');
              });
            },
          ),
        ),
      ),
    );
    craftUse(cart.selectAddress().moveTo('Lyon'));

    expect(() => craftUse(cart.pay())).toThrow('payment failed');

    expect(reports).toContainEqual({
      source: 'state',
      from: ['state:cart'],
      state: {
        value: { owner: 'Ada', address: { city: 'Lyon' } },
        insertions: { selectAddress: { city: 'Lyon' } },
      },
    });
  });
});
