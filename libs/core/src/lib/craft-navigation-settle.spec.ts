import { describe, expect, it } from 'vitest';
import { ɵCRAFT_NAVIGATION_SETTLE } from './craft-navigation-settle';
import { ɵinjectCraftAppState } from './host/craft-app-state';
import { CraftInjector } from './host/craft-compat';

describe('the row of refusals', () => {
  it('is kept while something is awaited, and forgotten once at rest', async () => {
    const injector = CraftInjector.create({ providers: [], name: 'root' });
    const settle = ɵinjectCraftAppState(ɵCRAFT_NAVIGATION_SETTLE, injector);
    let wait: (waiting: boolean) => void = () => undefined;
    const stop = settle.watch(() => '/a', {
      subscribeWaiting: (listener) => {
        wait = listener;
        return () => undefined;
      },
    });
    wait(true);
    settle.admit('/a');
    settle.redirections.push('/closed');
    settle.backTo(0, '/a');
    settle.handled('/a');
    await Promise.resolve();

    expect(settle.returns).toEqual(['0 /a']);
    expect(settle.redirections).toEqual(['/closed']);

    wait(false);
    await Promise.resolve();

    expect(settle.returns).toEqual([]);
    expect(settle.redirections).toEqual([]);
    stop();
  });
});
