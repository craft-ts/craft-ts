// @vitest-environment jsdom
import {
  craftException,
  craftExceptionHandler,
  craftRoute,
  craftRoutes,
  provideCraftRouter,
} from '@craft-ts/core';
import { ɵinjectCraftRouterRuntime } from '@craft-ts/core/internal';
import { afterEach, expect, it } from 'vitest';
import { craftComponent, CraftRouterOutlet, p } from '../index';
import { runInCraftContext } from './host-runtime';
import { renderCraftComponent } from './testing';

const page = (name: string) => craftComponent(`Late${name}`, () => p(name));
const Refused = page('Refused');
const Home = page('Home');
const Never = page('Never');
const Next = page('Next');

let destroy: (() => void) | undefined;
afterEach(() => {
  destroy?.();
  destroy = undefined;
});

it.each([
  ['loads', () => Refused],
  [
    'fails to load',
    () => {
      throw new Error('chunk');
    },
  ],
])(
  'an error component that %s after its route was left changes nothing',
  async (_, outcome) => {
    let arrive!: () => void;
    const arrival = new Promise<void>((resolve) => (arrive = resolve));
    const { lateRoutes } = craftRoutes('late', [
      { path: '', component: Home },
      (craftRoute as any)(
        'refused',
        {
          component: Never,
          canActivate: function* () {
            return craftException({ _tag: 'LATE_REFUSED' });
          },
        },
        {
          LATE_REFUSED: craftExceptionHandler(function* ({
            renderComponent,
          }: any) {
            return renderComponent({
              loadComponent: async () => {
                await arrival;
                return outcome();
              },
            });
          } as never),
        },
      ),
      { path: 'next', component: Next },
    ] as never) as unknown as Record<string, { toRoutes(): unknown[] }>;

    window.history.replaceState(null, '', '/');
    const view = await renderCraftComponent(CraftRouterOutlet as never, {
      providers: provideCraftRouter(lateRoutes!.toRoutes() as never) as never,
    });
    destroy = () => view.destroy();
    const router = runInCraftContext(
      view.injector,
      () => ɵinjectCraftRouterRuntime()!,
    ) as unknown as { navigateByUrl(url: string): Promise<unknown> };
    const settle = async () => {
      for (let turn = 0; turn < 6; turn++) {
        await new Promise((resolve) => setTimeout(resolve, 1));
        await view.flush();
      }
      return (view.element.textContent ?? '').trim();
    };

    await router.navigateByUrl('/refused');
    await settle();
    await router.navigateByUrl('/next');
    expect(await settle()).toBe('Next');
    arrive();
    expect(await settle()).toBe('Next');
  },
);
