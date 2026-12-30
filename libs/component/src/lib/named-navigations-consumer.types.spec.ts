// @vitest-environment jsdom
import {
  LibraryCard,
  LibraryPanel,
  libraryAnswers,
  libraryAnswersOf,
} from '../../declaration-emit/src/named-navigations-library.types.spec';
import {
  craftRoute,
  craftRoutes,
  provideCraftRouter,
  type CraftNavigationsOf,
} from '@craft-ts/core';
// oxlint-disable-next-line @nx/enforce-module-boundaries -- this spec stands for an application that consumes a built library, so it imports the package.
import {
  CraftRouterOutlet,
  handleNavigations,
  loadCraftComponent,
} from '@craft-ts/component';
import { renderCraftComponent } from './testing';
import { it, expect } from 'vitest';
declare module '@craft-ts/core' {
  interface CraftRouterRoutesRegistry {
    ReviewLib: readonly { path: 'rv/:id' }[];
  }
}
type Exact<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
    ? true
    : false;
const exact = <_Equal extends true>(): void => undefined;
for (const Page of [LibraryCard, LibraryPanel] as const) {
  exact<Exact<keyof CraftNavigationsOf<typeof Page>, 'x'>>();
  const { consumerRoutes } = craftRoutes('consumer', [
    craftRoute('lib', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, { readonly id: 'a' }>>();
          return { to: 'rv/:id', params: { id: d.id } };
        },
      },
    }),
  ]);
  it('library ' + (Page === LibraryCard ? 'card' : 'sealed'), async () => {
    window.history.replaceState(null, '', '/lib');
    const view = await renderCraftComponent(CraftRouterOutlet as never, {
      providers: provideCraftRouter(consumerRoutes.toRoutes()) as never,
    });
    try {
      const link = () => view.element.querySelector('a')!;
      await expect.poll(() => link()?.getAttribute('href')).toBe('/rv/a');
      link().click();
      await expect.poll(() => window.location.pathname).toBe('/rv/a');
    } finally {
      view.destroy();
    }
  });
}
it('accepts the tables of a library, in a component and on a route', () => {
  const page = loadCraftComponent(async () => LibraryPanel);
  handleNavigations(LibraryCard(), libraryAnswers);
  craftRoute('lib', { ...page, handleNavigations: libraryAnswers });
  const made = libraryAnswersOf(
    () => ({ to: 'rv/:id', params: { id: 'a' } }) as const,
  );
  handleNavigations(LibraryCard(), made);
  craftRoute('lib', { ...page, handleNavigations: made });
  const wrong = libraryAnswersOf(() => ({ to: 'nowhere' }) as const);
  // @ts-expect-error -- the answer of a library is still checked
  craftRoute('lib', { ...page, handleNavigations: wrong });
});
