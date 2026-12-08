import { CraftTestBed } from './host/craft-test-bed';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  componentMonitoring,
  provideComponentMonitoring,
} from './component-monitoring';
import { SERVICE_YIELD_REQUEST_MARKER } from './craft-generator-runtime';

describe('componentMonitoring', () => {
  beforeEach(() => {
    CraftTestBed.resetTestingModule();
  });

  it('is a no-op by default (no provider registered)', () => {
    CraftTestBed.configureTestingModule({});
    expect(() =>
      CraftTestBed.runInCraftContext(() => componentMonitoring()),
    ).not.toThrow();
  });

  it('calls a sync monitor factory registered via provideComponentMonitoring', () => {
    let called = false;
    CraftTestBed.configureTestingModule({
      providers: [
        provideComponentMonitoring(() => {
          called = true;
        }),
      ],
    });
    CraftTestBed.runInCraftContext(() => componentMonitoring());
    expect(called).toBe(true);
  });

  it('drives a generator monitor factory through the craft generator runtime', () => {
    const resolvedValues: unknown[] = [];
    CraftTestBed.configureTestingModule({
      providers: [
        provideComponentMonitoring(function* (): Generator<
          unknown,
          void,
          unknown
        > {
          const value = yield {
            [SERVICE_YIELD_REQUEST_MARKER]: true,
            providedIn: 'function',
            resolve: () => 'monitored',
          };
          resolvedValues.push(value);
        }),
      ],
    });
    CraftTestBed.runInCraftContext(() => componentMonitoring());
    expect(resolvedValues).toEqual(['monitored']);
  });

  it('throws when called outside an injection context', () => {
    expect(() => componentMonitoring()).toThrow();
  });
});

describe('provideComponentMonitoring', () => {
  it('returns a provider accepted by the Craft injector', () => {
    const fn = () => undefined;
    const provider = provideComponentMonitoring(fn);
    CraftTestBed.configureTestingModule({ providers: [provider] });
    expect(() =>
      CraftTestBed.runInCraftContext(() => componentMonitoring()),
    ).not.toThrow();
  });
});
