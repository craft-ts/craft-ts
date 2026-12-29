// @vitest-environment jsdom
import {
  craftRoute,
  craftRoutes,
  craftSignal,
  navigate,
  parentRoute,
  provideCraftRouter,
  type CraftCompiledRoute,
} from '@craft-ts/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadCraftComponent } from './bridge';
import { craftComponent } from './component';
import { CraftRouterOutlet } from './craft-router-outlet';
import { deferNode } from './defer-node';
import { forNode } from './for-node';
import { handleNavigations } from './handle-navigations';
import { a, button, div, main } from './hyperscript';
import { ifNode } from './if-node';
import { renameNavigations } from './rename-navigations';
import { renderCraftComponent } from './testing';

declare module '@craft-ts/core' {
  interface CraftRouterRoutesRegistry {
    RenamedNavigationsRuntime: readonly (
      | { path: 'ren-one' }
      | { path: 'ren-two' }
      | { path: 'ren-item/:id' }
    )[];
  }
}

const id = craftSignal('p1');
const Panel = craftComponent('RenPanel', () =>
  div([
    a('back', { class: 'back' }, 'Retour'),
    a('open', { class: 'open', data: () => ({ id: id() }) }, 'Voir'),
    button(
      {
        type: 'button',
        class: 'go',
        *click() {
          yield* navigate('open', { id: 'clicked' });
        },
      },
      'Ouvrir',
    ),
  ]),
);

const destroys: Array<() => void> = [];
afterEach(() => {
  for (const destroy of destroys.splice(0)) destroy();
});
beforeEach(() => {
  document.body.replaceChildren();
  id.set('p1');
});

async function open(routes: readonly CraftCompiledRoute[], url: string) {
  window.history.replaceState(null, '', url);
  const view = await renderCraftComponent(CraftRouterOutlet as never, {
    providers: provideCraftRouter(routes) as never,
  });
  destroys.push(() => view.destroy());
  return {
    link: (selector: string) =>
      view.element.querySelector<HTMLElement>(selector),
    href: (selector: string) =>
      view.element.querySelector(selector)?.getAttribute('href'),
  };
}

const item = ({ id }: { id: string }) =>
  ({ to: 'ren-item/:id', params: { id } }) as const;

describe('renameNavigations', () => {
  it('sends the links and the buttons to the answer of the new name', async () => {
    const Page = craftComponent('RenPage', () =>
      main([
        Panel().pipe(renameNavigations({ back: 'closePanel', open: 'show' })),
        a('back', { class: 'page-back' }, 'Page'),
      ]),
    );
    const { renPageRoutes } = craftRoutes('renPage', [
      craftRoute('ren', {
        ...loadCraftComponent(async () => Page),
        handleNavigations: {
          back: () => ({ to: 'ren-one' }),
          closePanel: () => ({ to: 'ren-two' }),
          show: item,
        },
      }),
    ]);
    const page = await open(renPageRoutes.toRoutes(), '/ren');
    await expect.poll(() => page.href('.back')).toBe('/ren-two');
    expect(page.href('.page-back')).toBe('/ren-one');
    expect(page.href('.open')).toBe('/ren-item/p1');
    id.set('p2');
    await expect.poll(() => page.href('.open')).toBe('/ren-item/p2');
    page.link('.go')!.click();
    await expect.poll(() => window.location.pathname).toBe('/ren-item/clicked');
  });

  it('follows two pipes, and exchanges two names', async () => {
    const Page = craftComponent('RenStacked', () =>
      main([
        div({ class: 'twice' }, [
          Panel()
            .pipe(renameNavigations({ back: 'close', open: 'show' }))
            .pipe(renameNavigations({ close: 'closePanel' })),
        ]),
        div({ class: 'exchanged' }, [
          div([
            a('left', { class: 'left' }, 'G'),
            a('right', { class: 'right' }, 'D'),
          ]).pipe(renameNavigations({ left: 'right', right: 'left' })),
        ]),
      ]),
    );
    const { renStackedRoutes } = craftRoutes('renStacked', [
      craftRoute('ren', {
        ...loadCraftComponent(async () => Page),
        handleNavigations: {
          closePanel: () => ({ to: 'ren-two' }),
          show: item,
          left: () => ({ to: 'ren-one' }),
          right: () => ({ to: 'ren-two' }),
        },
      }),
    ]);
    const page = await open(renStackedRoutes.toRoutes(), '/ren');
    await expect.poll(() => page.href('.twice .back')).toBe('/ren-two');
    expect(page.href('.left')).toBe('/ren-two');
    expect(page.href('.right')).toBe('/ren-one');
  });

  it('works on a list, a condition and a lazy component', async () => {
    const shown = craftSignal(true);
    const Page = craftComponent('RenNodes', () =>
      main([
        forNode([{ id: 'x' }], { track: (row) => row.id }, () =>
          a('row', { class: 'row' }, 'L'),
        ).pipe(renameNavigations({ row: 'first' })),
        ifNode(
          'shown',
          function* () {
            return shown();
          },
          () => a('yes', { class: 'yes' }, 'O'),
          () => a('no', { class: 'no' }, 'N'),
        ).pipe(renameNavigations({ yes: 'first', no: 'second' })),
        deferNode(async () => ({ Panel }))
          .pick('Panel', { trigger: 'immediate' })
          .pipe(renameNavigations({ back: 'second', open: 'show' })),
      ]),
    );
    const { renNodesRoutes } = craftRoutes('renNodes', [
      craftRoute('ren', {
        ...loadCraftComponent(async () => Page),
        handleNavigations: {
          first: () => ({ to: 'ren-one' }),
          second: () => ({ to: 'ren-two' }),
          show: item,
        },
      }),
    ]);
    const page = await open(renNodesRoutes.toRoutes(), '/ren');
    await expect.poll(() => page.href('.row')).toBe('/ren-one');
    expect(page.href('.yes')).toBe('/ren-one');
    await expect.poll(() => page.href('.back')).toBe('/ren-two');
    shown.set(false);
    await expect.poll(() => page.href('.no')).toBe('/ren-two');
  });

  it('is read below and above an answer of the component', async () => {
    const Page = craftComponent('RenLayers', () =>
      main([
        div({ class: 'below' }, [
          handleNavigations(
            Panel().pipe(renameNavigations({ back: 'closePanel' })),
            { closePanel: () => ({ to: 'ren-one' }) },
          ),
        ]),
        div({ class: 'above' }, [
          handleNavigations(Panel(), {
            back: () => ({ to: 'ren-one' }),
          }).pipe(renameNavigations({ open: 'back' })),
        ]),
      ]),
    );
    const { renLayersRoutes } = craftRoutes('renLayers', [
      craftRoute('ren', {
        ...loadCraftComponent(async () => Page),
        handleNavigations: {
          open: item,
          back: () => ({ to: 'ren-two' }),
        },
      }),
    ]);
    const page = await open(renLayersRoutes.toRoutes(), '/ren');
    await expect.poll(() => page.href('.below .back')).toBe('/ren-one');
    expect(page.href('.below .open')).toBe('/ren-item/p1');
    // The answer below the pipe spoke first; `open` became `back` above it.
    expect(page.href('.above .back')).toBe('/ren-one');
    expect(page.href('.above .open')).toBe('/ren-two');
  });

  it('follows the names the component gives now', async () => {
    const confirmed = craftSignal(false);
    const Leaf = craftComponent('RenLeafNow', () =>
      div([a('back', { class: 'back' }, 'Retour')]),
    );
    const Page = craftComponent('RenNow', () => {
      const next: 'stay' | 'leave' = confirmed() ? 'leave' : 'stay';
      return main([Leaf().pipe(renameNavigations({ back: next }))]);
    });
    const { renNowRoutes } = craftRoutes('renNow', [
      craftRoute('ren', {
        ...loadCraftComponent(async () => Page),
        handleNavigations: {
          stay: () => ({ to: 'ren-one' }),
          leave: () => ({ to: 'ren-two' }),
        },
      }),
    ]);
    const page = await open(renNowRoutes.toRoutes(), '/ren');
    await expect.poll(() => page.href('.back')).toBe('/ren-one');
    confirmed.set(true);
    await expect.poll(() => page.href('.back')).toBe('/ren-two');
  });

  it('is what a parent route answers', async () => {
    const Shell = craftComponent('RenShell', () => main([CraftRouterOutlet()]));
    const Page = craftComponent('RenLeaf', () =>
      div([a('back', { class: 'back' }, 'Retour')]).pipe(
        renameNavigations({ back: 'closePanel' }),
      ),
    );
    const { renLeafRoutes } = craftRoutes('renLeaf', [
      craftRoute('leaf', {
        ...loadCraftComponent(async () => Page),
        handleNavigations: { closePanel: parentRoute },
      }),
    ]);
    const { renShellRoutes } = craftRoutes('renShell', [
      craftRoute('ren', {
        ...loadCraftComponent(async () => Shell),
        loadChildren: async () => renLeafRoutes,
        handleNavigations: { closePanel: () => ({ to: 'ren-two' }) },
      }),
    ]);
    const page = await open(renShellRoutes.toRoutes(), '/ren/leaf');
    await expect.poll(() => page.href('.back')).toBe('/ren-two');
  });
});
