import { AppStartStatus, CraftToken } from './host/craft-compat';
import { CraftTestBed } from './host/craft-test-bed';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { craftAppConfig, toApplicationConfig } from './craft-app-config';
import {
  appStartCalls,
  requiredAppStart,
} from './craft-app-config.app-start.fixture';
import type { AppProvidedServiceNamesOf } from './route-checked-di';
import { craftService, onAppStart, runServiceAppStart } from './craft-service';
import { craftUse } from './craft-use';
import { withProviders } from './with-providers';

describe('craftAppConfig', () => {
  it('should not accept route metadata or inline providers through the app config', () => {
    // @ts-expect-error Route metadata belongs to the craftRoutes collection.
    craftAppConfig({ routingDeps: [] as const });
    // @ts-expect-error Providers must be added with withProviders in pipe.
    craftAppConfig({ appStart: requiredAppStart, providers: [] });
    // @ts-expect-error The augmented registry still requires appStart.
    craftAppConfig();
  });

  it('should ignore unregistered provider objects when extracting Craft provider names', () => {
    const { provideCounter } = craftService(
      { name: 'Counter', providedIn: 'toProvide' },
      function* () {
        // Nothing to expose.
      },
    );
    const token = new CraftToken<string>('plain-provider');

    const _appConfig = craftAppConfig({ appStart: requiredAppStart }).pipe(
      withProviders(() => [
        { provide: token, useValue: 'value' },
        provideCounter(),
      ]),
    );

    type ProvidedNames = AppProvidedServiceNamesOf<typeof _appConfig>;

    expectTypeOf<ProvidedNames>().toEqualTypeOf<
      'Counter' | 'AppStartCounter'
    >();
  });

  it('should convert to CraftApplicationConfig', () => {
    const marker = new CraftToken<string>('marker');
    const appConfig = craftAppConfig({ appStart: requiredAppStart }).pipe(
      withProviders(() => [{ provide: marker, useValue: 'kept' }]),
    );

    const applicationConfig = toApplicationConfig(appConfig);

    expect(applicationConfig.providers).toEqual(appConfig.providers);
    expect(applicationConfig.providers).not.toBe(appConfig.providers);
  });
});

describe('craftAppConfig appStart', () => {
  it('should run registered appStart services during app initialization', async () => {
    appStartCalls.length = 0;

    CraftTestBed.resetTestingModule();
    CraftTestBed.configureTestingModule({
      providers: [
        ...craftAppConfig({
          appStart: requiredAppStart,
        }).providers,
      ],
    });

    await CraftTestBed.inject(AppStartStatus).donePromise;

    expect(appStartCalls).toEqual(['started']);
  });

  it('should run generator-based appStart callbacks during app initialization', async () => {
    const generatorAppStartCalls: string[] = [];
    let resolveAppStart!: () => void;
    const waitForAppStart = new Promise<void>((resolve) => {
      resolveAppStart = resolve;
    });

    craftService(
      {
        name: 'GeneratorAppStart',
        providedIn: 'global',
        appStart: true,
      },
      function* () {
        yield* onAppStart(() => {
          generatorAppStartCalls.push('generator-started');
          return waitForAppStart;
        });
      },
    );

    CraftTestBed.resetTestingModule();
    CraftTestBed.configureTestingModule({
      providers: [
        ...craftAppConfig({
          appStart: requiredAppStart,
        }).providers,
      ],
    });

    const pendingInitialization =
      CraftTestBed.inject(AppStartStatus).donePromise;

    expect(generatorAppStartCalls).toEqual(['generator-started']);

    resolveAppStart();
    await pendingInitialization;
  });

  it('should reject nested onAppStart declarations inside generator callbacks', () => {
    const { NestedAppStart } = craftService(
      {
        name: 'NestedAppStart',
        providedIn: 'global',
        appStart: true,
      },
      function* () {
        yield* onAppStart(function* () {
          yield* onAppStart(() => undefined) as Generator<any, void, unknown>;

          return undefined;
        });
      },
    );

    CraftTestBed.runInCraftContext(() => {
      const service = craftUse(NestedAppStart());

      expect(() => runServiceAppStart(NestedAppStart, service)).toThrow(
        'onAppStart(...) generator callbacks cannot declare onAppStart(...) recursively.',
      );
    });
  });
});
