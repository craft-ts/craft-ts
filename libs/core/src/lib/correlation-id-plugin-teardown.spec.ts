// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { provideCorrelationIdTracking } from './correlation-id-plugin';
import { CRAFT_APP_START } from './host/craft-compat';
import { CraftTestBed } from './host/craft-test-bed';

describe('correlation id tracking after the application is destroyed', () => {
  it('stops listening to popstate', () => {
    const added = vi.spyOn(window, 'addEventListener');
    const removed = vi.spyOn(window, 'removeEventListener');
    CraftTestBed.configureTestingModule({
      providers: [provideCorrelationIdTracking()],
    });
    CraftTestBed.runInCraftContext(() => {
      for (const start of CraftTestBed.inject(CRAFT_APP_START)) start();
    });
    const listener = added.mock.calls.find(
      ([type]) => type === 'popstate',
    )?.[1];
    expect(listener).toBeDefined();

    CraftTestBed.resetTestingModule();

    expect(removed).toHaveBeenCalledWith('popstate', listener);
    vi.restoreAllMocks();
  });
});
