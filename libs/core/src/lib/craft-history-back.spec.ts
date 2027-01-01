// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CraftTestBed } from './host/craft-test-bed';
import { craftUse } from './craft-use';
import { CraftRouter, provideCraftRouter } from './craft-router';
import { ɵinjectCraftHistory } from './craft-router-tokens';
import { createBrowserHistory } from './host/craft-router-runtime';
import { craftSignal } from './host/craft-signal';

class Page {}

// jsdom traverses on its own turns, one for the move and one to undo a refused
// one: wait until the history has been still for a while.
const settled = () => new Promise((resolve) => setTimeout(resolve, 50));

const setup = () => {
  CraftTestBed.configureTestingModule({
    providers: [
      provideCraftRouter(
        ['a', 'b', 'c', 'd'].map((path) => ({ path, component: Page })),
      ),
    ],
  });
  const dirty = craftSignal(false);
  const router = CraftTestBed.runInCraftContext(() => craftUse(CraftRouter()));
  const history = CraftTestBed.runInCraftContext(() => ɵinjectCraftHistory()!);
  const blocker = router.block({ when: () => dirty() });
  const visit = async (...urls: string[]) => {
    for (const url of urls) await router.navigateByUrl(url);
  };
  const back = () => history.back!();
  const browser = async (delta: number) => {
    window.history.go(delta);
    await settled();
  };
  return { router, history, blocker, dirty, visit, back, browser };
};

beforeEach(() => {
  CraftTestBed.resetTestingModule();
  window.history.replaceState(null, '', '/a');
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('an address the history refuses', () => {
  it('does not count the entry it did not write', async () => {
    const history = createBrowserHistory(window);

    // A browser refuses a foreign origin, or too many writes; jsdom does not
    // refuse what it should.
    vi.spyOn(window.history, 'pushState').mockImplementationOnce(() => {
      throw new DOMException('refused', 'SecurityError');
    });
    expect(() => history.push('/b')).toThrow('refused');

    expect(history.back!()).toBe(false);
    expect(history.getState()).toBeNull();
    history.dispose();
  });
});
