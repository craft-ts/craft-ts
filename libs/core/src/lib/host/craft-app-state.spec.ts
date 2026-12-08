import { describe, expect, it } from 'vitest';
import { createCorrelationIdService } from '../correlation-id';
import {
  registerCraftSyncTemplateFlush,
  ɵinjectCraftSyncTemplateFlush,
} from '../craft-router-outlet';
import { VirtualCraftTemporalRuntime } from '../temporal-runtime';
import {
  ɵcraftAppSequence,
  ɵcraftAppState,
  ɵinjectCraftAppState,
} from './craft-app-state';
import {
  createCraftChildInjector,
  getCraftRootDefaultProviders,
  runInCraftContext,
} from './craft-compat';
import { createCraftInjector, type CraftInjector } from './craft-injector';

/** An application environment, as bootstrap and SSR build one. */
function createApp(): CraftInjector {
  return createCraftChildInjector(
    [...getCraftRootDefaultProviders()],
    createCraftInjector([]),
    'CraftApp',
  );
}

describe('per-application state', () => {
  it('builds the state lazily, once per application, and shares it with its children', () => {
    let builds = 0;
    const state = ɵcraftAppState('SpecAppState', () => ({ build: ++builds }));
    const first = createApp();
    const second = createApp();
    const child = first.createChild([]);

    expect(builds).toBe(0);
    expect(ɵinjectCraftAppState(state, child)).toBe(
      ɵinjectCraftAppState(state, first),
    );
    expect(ɵinjectCraftAppState(state, second)).not.toBe(
      ɵinjectCraftAppState(state, first),
    );
    expect(builds).toBe(2);
    expect(runInCraftContext(child, () => ɵinjectCraftAppState(state))).toBe(
      ɵinjectCraftAppState(state, first),
    );
  });

  it('restarts a sequence for every application', () => {
    const ids = ɵcraftAppSequence('SpecIds');
    const first = createApp();
    const second = createApp();

    expect(ɵinjectCraftAppState(ids, first).next()).toBe(0);
    expect(ɵinjectCraftAppState(ids, first).next()).toBe(1);
    expect(ɵinjectCraftAppState(ids, second).next()).toBe(0);
  });

  it('flushes only the templates of the application that commits', () => {
    const first = createApp();
    const second = createApp();
    const flushed: string[] = [];
    registerCraftSyncTemplateFlush(() => flushed.push('first'), first);
    registerCraftSyncTemplateFlush(() => flushed.push('second'), second);

    runInCraftContext(first, () => ɵinjectCraftSyncTemplateFlush())();

    expect(flushed).toEqual(['first']);
  });

  it('carries and restores only the correlation flow of the scheduling application', async () => {
    const clock = new VirtualCraftTemporalRuntime();
    const first = createApp();
    const second = createApp();
    const firstFlow = runInCraftContext(first, () =>
      createCorrelationIdService(clock),
    );
    const secondFlow = runInCraftContext(second, () =>
      createCorrelationIdService(clock),
    );
    firstFlow.generateAndSet('click');
    secondFlow.generateAndSet('click');
    const firstId = firstFlow.lastCorrelationId();

    const seen: Array<string | null> = [];
    runInCraftContext(first, () =>
      clock.schedule(() => {
        seen.push(firstFlow.lastCorrelationId());
        seen.push(secondFlow.lastCorrelationId());
      }, 10),
    );
    // The other request moves on before the first one's timer fires.
    const secondLater = secondFlow.generateAndSet('enter');
    firstFlow.generateAndSet('enter');
    await clock.advanceBy(10);

    expect(seen).toEqual([firstId, secondLater]);
  });
});
