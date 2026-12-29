import type { Provider, EmptyComponentDependencies } from '@craft-ts/core';
import {
  provideCraftRootComponent,
  startCraft,
  type CraftComponent,
} from '@craft-ts/component';
import { provideCraftBrowser } from '../../index';
import { createFakeElementBrowser } from './fake-element-browser';

/** A spec application on a fake browser. */
export function startOnFakeBrowser(
  root: CraftComponent<object, EmptyComponentDependencies>,
  providers: readonly Provider[] = [],
) {
  document.body.replaceChildren(document.createElement('craft-root'));
  const browser = createFakeElementBrowser();
  const app = startCraft({
    config: {
      providers: [
        provideCraftRootComponent(root),
        ...provideCraftBrowser({ environment: browser.environment }),
        ...providers,
      ],
    },
  });
  return { app, browser };
}
