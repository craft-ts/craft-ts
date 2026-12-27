// @vitest-environment node
import {
  craftComponent,
  p,
  provideCraftRootComponent,
  renderCraft,
} from '@craft-ts/component';
import { describe, expect, it } from 'vitest';
import {
  mediaQuery,
  preferredColorScheme,
  preferredReducedMotion,
  provideCraftBrowser,
  windowSize,
} from '../index';

const App = craftComponent('ServerScheme', function* () {
  const scheme = yield* preferredColorScheme('scheme', { server: 'dark' });
  const isWide = yield* mediaQuery('isWide', '(min-width: 1024px)', {
    server: true,
  });
  const size = yield* windowSize('size', {
    server: { width: 1280, height: 800 },
  });
  const reduced = yield* preferredReducedMotion('reduced', { server: true });
  return p(function* () {
    const { width } = yield* size();
    return `${yield* scheme()} ${yield* isWide()} ${width} ${yield* reduced()}`;
  });
});

describe('without any browser global', () => {
  it.each([
    ['provideCraftBrowser()', provideCraftBrowser()],
    ['no provider', []],
  ])('renders the server values with %s', async (_, providers) => {
    expect(typeof window).toBe('undefined');

    const rendered = await renderCraft({
      config: { providers: [provideCraftRootComponent(App), ...providers] },
    });

    expect(rendered.rootHtml).toContain('dark true 1280 true');
  });
});
