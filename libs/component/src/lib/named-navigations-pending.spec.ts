// @vitest-environment jsdom
import {
  craftAwait,
  craftException,
  craftExceptionHandler,
  craftRoute,
  craftRoutes,
  craftSignal,
  historyBack,
  parentRoute,
  provideCraftRouter,
  type CraftRouter,
} from '@craft-ts/core';
import { ɵinjectCraftRouterRuntime } from '@craft-ts/core/internal';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadCraftComponent } from './bridge';
import { craftComponent } from './component';
import { CraftRouterOutlet } from './craft-router-outlet';
import { forNode } from './for-node';
import { runInCraftContext } from './host-runtime';
import { a, div, main, p } from './hyperscript';
import { renameNavigations } from './rename-navigations';
import { renderCraftComponent } from './testing';

declare module '@craft-ts/core' {
  interface CraftRouterRoutesRegistry {
    PendingNamedNavigations: readonly (
      | { path: 'pend' }
      | { path: 'pend/home' }
      | { path: 'pend/fallback' }
      | { path: 'pend/slow/:id' }
    )[];
  }
}

/** Pages that wait until the test lets them through. */
const doors = new Map<string, () => void>();
const Home = craftComponent('PendHome', () => p('Home'));
const Slow = craftComponent('PendSlow', () =>
  p([a('up', { class: 'up' }, 'Haut')]),
);
const target = craftSignal('1');

// Named like the links of the page around it, without renaming anything.
const Card = craftComponent('PendCard', () =>
  div([
    a('back', { class: 'card-back' }, 'Retour'),
    forNode([{ id: '3' }, { id: '4' }], { track: (row) => row.id }, (row) =>
      a(
        'open',
        {
          class: function* () {
            return `row-${(yield* row()).id}`;
          },
          data: function* () {
            return { id: (yield* row()).id };
          },
        },
        'Ligne',
      ),
    ),
  ]),
);

// The links stay on screen above the outlet, as in a menu.
const Shell = craftComponent('PendShell', () =>
  main([
    a('open', { class: 'open', data: () => ({ id: target() }) }, 'Voir'),
    a('open', { class: 'again', data: () => ({ id: '1' }) }, 'Encore'),
    a('open', { class: 'other', data: () => ({ id: '2' }) }, 'Autre'),
    div([a('go', { class: 'renamed' }, 'Renommé')]).pipe(
      renameNavigations({ go: 'openFirst' }),
    ),
    a('back', { class: 'back' }, 'Retour'),
    a('home', { class: 'home' }, 'Accueil'),
    a('fallback', { class: 'fallback' }, 'Repli'),
    Card(),
    CraftRouterOutlet(),
  ]),
);

async function open(url: string) {
  const { pendChildRoutes } = craftRoutes('pendChild', [
    craftRoute('home', { ...loadCraftComponent(async () => Home) }),
    craftRoute('fallback', { ...loadCraftComponent(async () => Home) }),
    craftRoute(
      'slow/:id',
      {
        ...loadCraftComponent(async () => Slow),
        canActivate: function* () {
          const refused = yield* craftAwait(
            new Promise<boolean>((resolve) => {
              const { pathname } = window.location;
              doors.set(pathname, () => resolve(false));
              doors.set(`${pathname}!`, () => resolve(true));
            }),
          );
          return refused
            ? craftException({ _tag: 'PEND_REFUSED' })
            : (true as const);
        },
        stayMs: 60_000,
        handleNavigations: { up: parentRoute },
      },
      {
        CRAFT_PROMISE_REJECTED: craftExceptionHandler(function* ({ stay }) {
          return stay();
        }),
        PEND_REFUSED: craftExceptionHandler(function* ({ stay }) {
          return stay();
        }),
      },
    ),
  ]);
  const { pendRoutes } = craftRoutes('pend', [
    craftRoute('pend', {
      ...loadCraftComponent(async () => Shell),
      loadChildren: async () => pendChildRoutes,
      handleNavigations: {
        open: ({ id }) => ({ to: 'pend/slow/:id', params: { id } }),
        openFirst: () => ({ to: 'pend/slow/:id', params: { id: '1' } }),
        back: () => historyBack({ fallback: { to: 'pend/fallback' } }),
        up: () => ({ to: 'pend/home' }),
        home: () => ({ to: 'pend/home' }),
        fallback: () => ({ to: 'pend/fallback' }),
      },
    }),
  ]);
  window.history.replaceState(null, '', url);
  const view = await renderCraftComponent(CraftRouterOutlet as never, {
    providers: provideCraftRouter(pendRoutes.toRoutes()) as never,
  });
  destroys.push(() => view.destroy());
  const router = runInCraftContext(
    view.injector,
    () => ɵinjectCraftRouterRuntime() as CraftRouter,
  );
  const link = (name: string) =>
    view.element.querySelector<HTMLAnchorElement>(`.${name}`)!;
  await expect.poll(() => link('home')?.getAttribute('href')).toBeTruthy();
  return {
    router,
    link,
    text: () => view.element.textContent,
    /** The links that say the page they open is on its way. */
    pending: () =>
      [...view.element.querySelectorAll('[data-status=pending]')].map(
        (element) => element.className,
      ),
  };
}
const destroys: Array<() => void> = [];

async function letThrough(path: string) {
  await expect.poll(() => doors.has(path)).toBe(true);
  doors.get(path)!();
}

beforeEach(() => {
  document.body.replaceChildren();
  doors.clear();
  target.set('1');
});
afterEach(() => {
  for (const destroy of destroys.splice(0)) destroy();
});

describe('data-status="pending" on a named link', () => {
  it('marks every link to the page a click waits for, a renamed one too', async () => {
    const page = await open('/pend/home');
    expect(page.pending()).toEqual([]);
    page.link('open').click();
    await expect.poll(page.pending).toEqual(['open', 'again', 'renamed']);
    await letThrough('/pend/slow/1');
    await expect.poll(page.pending).toEqual([]);
    expect(page.text()).toContain('Haut');
  });

  it('does not depend on who navigates', async () => {
    const page = await open('/pend/home');
    void page.router.navigateByUrl('/pend/slow/2');
    await expect.poll(page.pending).toEqual(['other']);
    await letThrough('/pend/slow/2');
    await expect.poll(page.pending).toEqual([]);
  });

  it('follows the address of the link while the page is waited for', async () => {
    const page = await open('/pend/home');
    page.link('open').click();
    await expect.poll(page.pending).toEqual(['open', 'again', 'renamed']);
    target.set('2');
    await expect.poll(page.pending).toEqual(['again', 'renamed']);
    target.set('1');
    await expect.poll(page.pending).toEqual(['open', 'again', 'renamed']);
  });

  it('is removed when another navigation, or a refusal, ends the wait', async () => {
    const page = await open('/pend/home');
    page.link('open').click();
    await expect.poll(page.pending).toEqual(['open', 'again', 'renamed']);
    page.link('other').click();
    await expect.poll(page.pending).toEqual(['other']);
    await letThrough('/pend/slow/2!');
    await expect.poll(page.pending).toEqual([]);
    expect(page.text()).toContain('Home');
  });

  it('marks all the back links when one is clicked, and the links to the page it reaches', async () => {
    const page = await open('/pend/home');
    page.link('open').click();
    await letThrough('/pend/slow/1');
    await expect.poll(page.text).toContain('Haut');
    page.link('home').click();
    await expect.poll(page.text).toContain('Home');
    doors.clear();

    page.link('back').click();
    await expect
      .poll(page.pending)
      .toEqual(['open', 'again', 'renamed', 'back', 'card-back']);
    expect(window.location.pathname).toBe('/pend/slow/1');
    // Its address is only where it goes without a previous page.
    expect(page.link('back').getAttribute('href')).toBe('/pend/fallback');
    await letThrough('/pend/slow/1');
    await expect.poll(page.pending).toEqual([]);

    // The next wait is not its own.
    page.link('other').click();
    await expect.poll(page.pending).toEqual(['other']);
  });

  it('marks one row of a list whose links share a name', async () => {
    const page = await open('/pend/home');
    page.link('row-3').click();
    await expect.poll(page.pending).toEqual(['row-3']);
    page.link('row-4').click();
    await expect.poll(page.pending).toEqual(['row-4']);
    await letThrough('/pend/slow/4');
    await expect.poll(page.pending).toEqual([]);
  });

  it('forgets a back link whose move was refused', async () => {
    const page = await open('/pend/home');
    page.link('open').click();
    await letThrough('/pend/slow/1');
    await expect.poll(page.text).toContain('Haut');
    page.link('home').click();
    await expect.poll(page.text).toContain('Home');
    doors.clear();

    const blocker = page.router.block({ when: () => true });
    page.link('back').click();
    await expect.poll(() => blocker.status()).toBe('blocked');
    blocker.reset();
    blocker.dispose();
    await expect.poll(() => window.location.pathname).toBe('/pend/home');

    window.history.back();
    await expect.poll(page.pending).toEqual(['open', 'again', 'renamed']);
  });

  it('leaves the back links alone when the browser goes back by itself', async () => {
    const page = await open('/pend/home');
    page.link('open').click();
    await letThrough('/pend/slow/1');
    await expect.poll(page.text).toContain('Haut');
    page.link('home').click();
    await expect.poll(page.text).toContain('Home');
    doors.clear();
    window.history.back();
    await expect.poll(page.pending).toEqual(['open', 'again', 'renamed']);
  });
});
