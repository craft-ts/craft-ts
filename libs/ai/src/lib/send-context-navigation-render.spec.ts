// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { provideCraftRouter } from '@craft-ts/core';
import { ɵinjectCraftRouterRuntime } from '@craft-ts/core/internal';
import {
  craftComponent,
  CraftRouterOutlet,
  div,
  p,
  renderCraftComponent,
} from '@craft-ts/component';
import { runInCraftContext } from './host-runtime';
import { provideSendContextToAi } from './send-context-to-ai';

let shellRuns = 0;
const Home = craftComponent('RecordedHome', () => p('home'));
const Other = craftComponent('RecordedOther', () => p('other'));
const Header = craftComponent('RecordedHeader', () => p('header'));
const Shell = craftComponent('RecordedShell', () => {
  shellRuns += 1;
  return div([Header(), CraftRouterOutlet()]);
});

/**
 * The recorder notes the address when a component is created. That happens
 * while the parent renders: a tracked read would subscribe the parent to the
 * address, and every navigation would render the whole app shell again.
 */
async function textAfterNavigation(recording: boolean) {
  shellRuns = 0;
  const rendered = await renderCraftComponent(Shell, {
    providers: [
      ...provideCraftRouter([
        { path: '', component: Home },
        { path: 'other', component: Other },
      ]),
      ...provideSendContextToAi({ recording }),
    ],
  });
  const router = runInCraftContext(rendered.injector, () =>
    ɵinjectCraftRouterRuntime(),
  );
  await router?.navigateByUrl('/other');
  await rendered.flush();
  const text = document.body.textContent;
  rendered.destroy();
  return text;
}

describe('provideSendContextToAi around a navigation', () => {
  beforeEach(() => window.history.replaceState(null, '', '/'));

  it.each([true, false])(
    'renders the new page and leaves the shell alone (recording: %s)',
    async (recording) => {
      expect(await textAfterNavigation(recording)).toContain('other');
      expect(shellRuns).toBe(1);
    },
  );
});
