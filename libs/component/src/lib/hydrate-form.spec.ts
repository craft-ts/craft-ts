// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  craftComponent,
  hydrateCraft,
  p,
  provideCraftRootComponent,
} from '../index';

const App = craftComponent('HydrateFormApp', () => p('ready'));

describe('hydration of a page that answers a refused form', () => {
  it('puts the address of the page back before the application starts', () => {
    window.history.replaceState(null, '', '/__server-forms?craft-function=a');
    document.body.innerHTML =
      '<craft-root></craft-root><script id="__CRAFT_FORM__" type="application/json" data-path="/animals?sent=1">{}</script>';

    const app = hydrateCraft({
      config: { providers: [provideCraftRootComponent(App)] },
    });

    expect(`${location.pathname}${location.search}`).toBe('/animals?sent=1');
    app.destroy();
  });
});
