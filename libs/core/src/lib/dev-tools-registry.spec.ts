// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { craftService } from './craft-service';
import { craftMethod } from './craft-method';
import { craftUse } from './craft-use';
import { ɵanswerCraftBridgeRequest } from './dev-tools-bridge-methods';
import { provideCraftDevTools } from './dev-tools';
import {
  ɵanswerCraftRegistryRequest,
  ɵcreateCraftFunctionRegistry,
  type CraftFunctionRegistryEntry,
} from './dev-tools-function-registry';
import { ɵprovideCraftFunctionRegistry } from './dev-tools-registry';
import { CRAFT_APP_START } from './host/craft-compat';
import { CraftTestBed } from './host/craft-test-bed';
import {
  flushCraftTest,
  setupCraftServiceTest,
} from './setup-craft-service-test';
import { state } from './state';

const { RegistrySpecHost } = craftService(
  { name: 'RegistrySpecHost', providedIn: 'global' },
  function* () {
    // Nothing to expose.
  },
);

function counterApp(providers: readonly unknown[]) {
  const { injector } = setupCraftServiceTest(
    RegistrySpecHost,
    {},
    {
      providers: providers as never,
    },
  );
  const counter = injector.run(() =>
    craftUse(
      state('count', 0, function* ({ update }) {
        yield* craftMethod('increment', () => update((count) => count + 1));
      }),
    ),
  );
  return {
    counter,
    increment: () => {
      injector.run(() => craftUse(counter.increment()));
      flushCraftTest(injector);
    },
    value: () => injector.run(() => craftUse(counter())),
  };
}

describe('dev tools function registry providers', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    CraftTestBed.resetTestingModule();
  });

  it('registers the methods the app runs and applies an override installed through it', () => {
    const registry = ɵcreateCraftFunctionRegistry();
    const app = counterApp(ɵprovideCraftFunctionRegistry(registry, () => true));

    app.increment();
    expect(app.value()).toBe(1);
    const entry = (
      ɵanswerCraftRegistryRequest(
        registry,
        'registry/list',
        {},
      ) as readonly CraftFunctionRegistryEntry[]
    ).find((candidate) => candidate.capabilities.includes('state.update'));
    expect(entry).toBeDefined();

    ɵanswerCraftRegistryRequest(registry, 'registry/override', {
      key: entry!.key,
      source: '({ state }) => state.update(count => count + 10)',
    });
    app.increment();
    expect(app.value()).toBe(11);

    ɵanswerCraftRegistryRequest(registry, 'registry/restore', {
      key: entry!.key,
    });
    app.increment();
    expect(app.value()).toBe(12);
  });

  it('stays inert when the tab is not one an agent drives', () => {
    const registry = ɵcreateCraftFunctionRegistry();
    const app = counterApp(
      ɵprovideCraftFunctionRegistry(registry, () => false),
    );
    app.increment();
    expect(app.value()).toBe(1);
    expect(registry.entries()).toEqual([]);
  });

  it('answers registry/list on the bridge of any app with provideCraftDevTools', async () => {
    vi.stubGlobal(
      'WebSocket',
      class {
        static readonly OPEN = 1;
        readonly readyState = 0;
        send(): void {
          // The socket never opens in this test.
        }
        close(): void {
          // Nothing to close.
        }
      },
    );
    CraftTestBed.configureTestingModule({
      providers: [...provideCraftDevTools()],
    });
    const initializers = CraftTestBed.inject(CRAFT_APP_START, []) ?? [];
    for (const initializer of initializers)
      CraftTestBed.runInCraftContext(initializer as () => unknown);

    await expect(
      ɵanswerCraftBridgeRequest('registry/list', {}, async () => undefined),
    ).resolves.toEqual(expect.any(Array));
  });
});

describe('dev tools function registry wrapper on a call outside any primitive', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    CraftTestBed.resetTestingModule();
  });

  it('builds no Error to find out the call has no primitive runtime context', () => {
    const registry = ɵcreateCraftFunctionRegistry();
    const { injector } = setupCraftServiceTest(
      RegistrySpecHost,
      {},
      {
        providers: ɵprovideCraftFunctionRegistry(registry, () => true) as never,
      },
    );
    // A method of a service, not of a state or a query: no primitive provides
    // its runtime context, and every call asks for it.
    const { PingHost } = craftService(
      { name: 'PingHost', providedIn: 'global' },
      function* () {
        yield* craftMethod('ping', () => 1);
      },
    );
    const ping = injector.run(() => craftUse(PingHost()));
    injector.run(() => craftUse(ping.ping()));

    const built: string[] = [];
    const NativeError = globalThis.Error;
    vi.stubGlobal(
      'Error',
      new Proxy(NativeError, {
        construct(target, args, newTarget) {
          built.push(String(args[0]));
          return Reflect.construct(target, args, newTarget);
        },
      }),
    );
    for (let call = 0; call < 50; call++)
      injector.run(() => craftUse(ping.ping()));
    vi.unstubAllGlobals();

    expect([...new Set(built)]).toEqual([]);
  });
});
