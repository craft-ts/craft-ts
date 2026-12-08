// @vitest-environment jsdom
import { createCraftInjector } from './host/craft-injector';
import {
  CRAFT_APP_START,
  createCraftChildInjector,
  CraftInjector,
  runInCraftContext,
} from './host/craft-compat';
import { CraftTestBed } from './host/craft-test-bed';
import { beforeAll, describe, expect, it } from 'vitest';
import { CraftRouter, provideCraftRouter } from './craft-router';
import {
  ɵinjectCraftRouterRuntime,
  provideCraftRouterRuntimeValue,
} from './craft-router-tokens';
import {
  executeCraftRouterTrace,
  provideCraftRouterTrace,
  type CraftRouterTraceContext,
} from './craft-router-trace';
import { craftUse } from './craft-use';

const context: CraftRouterTraceContext = {
  kind: 'routeStage',
  phase: 'run',
  stage: 'guard',
  routePhase: 'enter',
  url: '/demo',
};

function runAppInitializers(injector: CraftInjector): void {
  const initializers = injector.get(CRAFT_APP_START, []);
  for (const initializer of initializers) {
    runInCraftContext(injector, initializer);
  }
}

describe('craft router trace', () => {
  it('composes router trace wrappers in registration order', () => {
    const calls: string[] = [];

    const injector = createCraftChildInjector(
      [
        provideCraftRouterTrace(
          (_trace: CraftRouterTraceContext, next: () => unknown) => {
            calls.push('outer:start');
            const result = next();
            calls.push('outer:end');
            return result;
          },
        ),
        provideCraftRouterTrace(
          (_trace: CraftRouterTraceContext, next: () => unknown) => {
            calls.push('inner:start');
            const result = next();
            calls.push('inner:end');
            return result;
          },
        ),
      ],
      createCraftInjector([]),
    );

    const result = executeCraftRouterTrace(injector, context, () => 'rendered');

    expect(result).toBe('rendered');
    expect(calls).toEqual([
      'outer:start',
      'inner:start',
      'inner:end',
      'outer:end',
    ]);
  });

  it('boots standalone and traces Craft navigation events', async () => {
    const traces: CraftRouterTraceContext[] = [];
    const injector = createCraftChildInjector(
      [
        provideCraftRouter([]),
        provideCraftRouterTrace((traceContext, next) => {
          traces.push(traceContext);
          return next();
        }),
      ],
      createCraftInjector([]),
    );

    expect(() => runAppInitializers(injector)).not.toThrow();

    const router = runInCraftContext(injector, () => craftUse(CraftRouter()));
    await router.navigateByUrl('/home', { replaceUrl: true });

    const events = traces.filter((trace) => trace.kind === 'routerEvent');
    expect(events.map((event) => event.eventName)).toEqual([
      'NavigationStart',
      'NavigationEnd',
    ]);
    expect(events.map((event) => event.url)).toEqual(['/home', '/home']);
    expect(events[0]?.event?.navigationId).toEqual(
      events[1]?.event?.navigationId,
    );
    expect(events[0]?.event?.navigationId).toEqual(expect.any(Number));
    expect(events.map((event) => event.navigationOptions)).toEqual([
      { replaceUrl: true },
      { replaceUrl: true },
    ]);
  });

  it('does not throw when Craft router is absent', () => {
    const injector = createCraftChildInjector(
      [provideCraftRouterTrace((_traceContext, next) => next())],
      createCraftInjector([]),
    );

    expect(() => runAppInitializers(injector)).not.toThrow();
  });
});
