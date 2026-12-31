// @vitest-environment jsdom
import {
  craftException,
  craftExceptionHandler,
  craftMethod,
  craftRoute,
  craftRoutes,
  craftService,
  provideCraftRouter,
  state,
} from '@craft-ts/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { craftComponent } from './component';
import { button, div, p } from './hyperscript';
import { CraftRouterOutlet } from './craft-router-outlet';
import { renderCraftComponent } from './testing';

const warned = () =>
  vi
    .mocked(console.warn)
    .mock.calls.map(([message]) => String(message))
    .filter((message) => message.startsWith('[craft router]'));

describe('a guard redirecting to the address it refuses', () => {
  afterEach(() => vi.restoreAllMocks());

  it('leaves the outlet empty and says why', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    window.history.replaceState(null, '', '/here');
    const { Access } = craftService(
      { name: 'Access', providedIn: 'global' },
      function* () {
        yield* state('open', true, function* ({ set }) {
          yield* craftMethod('close', function* () {
            yield* set(false);
          });
        });
      },
    );
    const Here = craftComponent('Here', () => p('HERE'));
    const { guardedRoutes } = craftRoutes('guarded', [
      craftRoute(
        'here',
        {
          component: Here,
          canActivate: function* () {
            return (yield* Access.open())
              ? true
              : craftException({ _tag: 'CLOSED' }, {});
          },
        },
        {
          CLOSED: craftExceptionHandler(function* ({ redirectUrl }) {
            return redirectUrl('/here');
          }),
        },
      ),
    ]);
    const App = craftComponent('App', () =>
      div([
        CraftRouterOutlet(),
        button(
          'close',
          { id: 'close', type: 'button', click: Access.open.close },
          '',
        ),
      ]),
    );
    const view = await renderCraftComponent(App, {
      providers: provideCraftRouter(guardedRoutes.toRoutes()),
    });
    const element = view.element as HTMLElement;
    await vi.waitFor(() => expect(element.textContent).toBe('HERE'));

    element.querySelector<HTMLElement>('#close')!.click();

    await vi.waitFor(() =>
      expect(warned()).toEqual([expect.stringContaining('/here')]),
    );
    expect(element.textContent).toBe('');
  });
});
