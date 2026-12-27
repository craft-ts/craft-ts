import { describe, expect, it } from 'vitest';
import {
  activateCraftRandomRuntime,
  SeededCraftRandomRuntime,
  ɵinjectCraftRandomRuntime,
} from './craft-random-runtime';

describe('activateCraftRandomRuntime', () => {
  it('forgets a released override, whatever the release order', () => {
    const first = new SeededCraftRandomRuntime(1);
    const second = new SeededCraftRandomRuntime(2);
    const releaseFirst = activateCraftRandomRuntime(first);
    const releaseSecond = activateCraftRandomRuntime(second);

    releaseFirst();
    expect(ɵinjectCraftRandomRuntime()).toBe(second);

    releaseSecond();
    expect(ɵinjectCraftRandomRuntime()).not.toBe(first);
    expect(ɵinjectCraftRandomRuntime()).not.toBe(second);
  });
});
