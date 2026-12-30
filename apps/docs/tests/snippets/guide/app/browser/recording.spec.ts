// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

document.body.replaceChildren(document.createElement('craft-root'));

// #region recording
import { provideCraftBrowser } from '@craft-ts/browser';
import {
  craftComponent,
  h1,
  provideCraftRootComponent,
  startCraft,
} from '@craft-ts/component';

const App = craftComponent('app', () => h1({}, 'Hello'));

startCraft({
  config: {
    providers: [provideCraftRootComponent(App), ...provideCraftBrowser()],
  },
});
// #endregion recording

describe('the recording example', () => {
  it('starts the application', () => {
    expect(document.querySelector('h1')?.textContent).toBe('Hello');
  });
});
