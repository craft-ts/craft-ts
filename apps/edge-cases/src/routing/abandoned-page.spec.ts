/**
 * Routage : une page quittée avant d’être apparue. Le routeur garde la route
 * affichée tant qu’il ne sait pas ce que désigne la nouvelle adresse
 * (`loadChildren`, `redirectTo` calculé) ; rien de ce qui était attendu ne doit
 * alors s’afficher ni agir.
 */
import { afterEach, describe, expect, it } from 'vitest';
import {
  craftException,
  craftExceptionHandler,
  craftRoute,
  craftRoutes,
  craftSignal,
  craftSleep,
} from '@craft-ts/core';
import { CraftRouterOutlet, craftComponent, div, p } from '@craft-ts/component';
import { lazy, mountRouter, page, settleRouter } from '../support/router';

afterEach(() => {
  document.body.replaceChildren();
});

/** Une promesse que le test règle quand il le décide. */
function gate<T = void>() {
  let open!: (value: T) => void;
  let fail!: (error: unknown) => void;
  const promise = new Promise<T>((resolve, reject) => {
    open = resolve;
    fail = reject;
  });
  return { promise, open, fail };
}

const GUARD_MS = 500;
const afterGuard = () =>
  new Promise((resolve) => setTimeout(resolve, GUARD_MS));

/** Passe le nouvel essai que le routeur tente 250 ms après un premier échec. */
const afterRetry = () => new Promise((resolve) => setTimeout(resolve, 300));

const slowPage = (ready: Promise<void>) => ({
  path: 'b',
  loadComponent: () => ready.then(() => page('B')),
});

const failingArea = {
  path: 'a',
  loadChildren: () => Promise.reject(new Error('chunk A')),
};

const home = { path: 'home', component: page('Home') };

/** `b` met un moment à juger ; refusée, elle renvoie vers `c`. */
function guardedRoutes(allowed: () => boolean) {
  const { abandonedRoutes } = craftRoutes('abandoned', [
    craftRoute('home', { ...lazy('Home') }),
    craftRoute(
      'b',
      {
        ...lazy('B'),
        canActivate: function* () {
          yield* craftSleep(GUARD_MS);
          return allowed() ? true : craftException({ _tag: 'REFUSED' });
        },
      },
      {
        REFUSED: craftExceptionHandler(function* ({ redirectUrl }) {
          return redirectUrl('/c');
        }),
      },
    ),
    craftRoute('c', { ...lazy('C') }),
  ]);
  return [...abandonedRoutes.toRoutes(), failingArea];
}

async function start(routes: unknown[]) {
  const r = await mountRouter(routes, '/home');
  await r.go('/home');
  const settle = () => settleRouter(r.rendered.flush);
  return { ...r, settle };
}

describe('[NAV] page quittée avant d’être apparue', () => {
  it('[NAV-05] une page encore en chargement ne s’affiche pas sous l’adresse d’une zone dont le chargement échoue — docs route-load-errors « a failed loadChildren leaves the current page in place »', async () => {
    const b = gate();
    const r = await start([home, slowPage(b.promise), failingArea]);
    await r.go('/b');
    await r.go('/a');
    await afterRetry();
    b.open();
    await r.settle();
    expect(r.location()).toBe('/a');
    expect(r.text()).toBe('Home');
    r.rendered.destroy();
  });

  it('[NAV-06] une page encore en chargement ne s’affiche pas pendant que la zone suivante charge', async () => {
    const b = gate();
    const a = gate<unknown[]>();
    const r = await start([
      home,
      slowPage(b.promise),
      { path: 'a', loadChildren: () => a.promise },
    ]);
    await r.go('/b');
    await r.go('/a');
    b.open();
    await r.settle();
    expect(r.text()).toBe('Home');
    a.open([{ path: '', component: page('A') }]);
    await r.settle();
    expect(r.text()).toBe('A');
    r.rendered.destroy();
  });

  it('[NAV-07] une adresse sans route ne laisse pas apparaître la page en chargement', async () => {
    const b = gate();
    const r = await start([home, slowPage(b.promise)]);
    await r.go('/b');
    await r.go('/nowhere');
    b.open();
    await r.settle();
    expect(r.location()).toBe('/nowhere');
    expect(r.text()).toBe('');
    r.rendered.destroy();
  });

  it('[NAV-08] une page en chargement ne s’affiche pas pendant qu’un redirectTo calculé s’exécute', async () => {
    const b = gate();
    const target = gate<string>();
    const r = await start([
      home,
      slowPage(b.promise),
      { path: 'c', component: page('C') },
      {
        path: 'a',
        redirectTo: () => target.promise,
      },
    ]);
    await r.go('/b');
    await r.go('/a');
    b.open();
    await r.settle();
    expect(r.text()).toBe('Home');
    target.open('/c');
    await r.settle();
    expect(r.location()).toBe('/c');
    expect(r.text()).toBe('C');
    r.rendered.destroy();
  });

  it('[NAV-09] le guard lent d’une page quittée ne redirige pas le visiteur — docs guards « an answer about an address that has been left is ignored »', async () => {
    const r = await start(guardedRoutes(() => false));
    await r.go('/b');
    await r.go('/a');
    await afterRetry();
    await afterGuard();
    await r.settle();
    expect(r.location()).toBe('/a');
    expect(r.text()).toBe('Home');
    r.rendered.destroy();
  });

  it('[NAV-10] le guard lent d’une page quittée qui accepte n’affiche rien et n’installe aucun guard actif', async () => {
    const allowed = craftSignal(true);
    const r = await start(guardedRoutes(allowed));
    await r.go('/b');
    await r.go('/a');
    await afterRetry();
    await afterGuard();
    await r.settle();
    expect(r.text()).toBe('Home');
    allowed.set(false);
    await r.settle();
    expect(r.location()).toBe('/a');
    expect(r.text()).toBe('Home');
    r.rendered.destroy();
  });

  it('[NAV-11] redemander la page abandonnée la charge et l’affiche', async () => {
    const b = gate();
    const r = await start([home, slowPage(b.promise), failingArea]);
    await r.go('/b');
    await r.go('/a');
    await afterRetry();
    await r.go('/b');
    b.open();
    await r.settle();
    expect(r.location()).toBe('/b');
    expect(r.text()).toBe('B');
    r.rendered.destroy();
  });

  it('[NAV-12] outlet imbriqué : la page enfant abandonnée n’apparaît pas, le parent reste', async () => {
    const b = gate();
    const shell = craftComponent('AbandonShell', () =>
      div([p('Parent'), CraftRouterOutlet({})]),
    );
    const r = await mountRouter(
      [
        {
          path: 'p',
          component: shell,
          children: [
            { path: '', component: page('Index') },
            slowPage(b.promise),
          ],
        },
        failingArea,
      ],
      '/p',
    );
    await r.go('/p');
    await r.go('/p/b');
    await r.go('/a');
    await afterRetry();
    b.open();
    await settleRouter(r.rendered.flush);
    expect(r.text()).toBe('ParentIndex');
    r.rendered.destroy();
  });

  it('[NAV-13] le composant d’attente d’une page quittée disparaît avec elle', async () => {
    const { skeletonRoutes } = craftRoutes('skeleton', [
      craftRoute('home', { ...lazy('Home') }),
      craftRoute('b', {
        ...lazy('B'),
        stayMs: 0,
        blankMs: 0,
        pendingComponent: async () => ({ default: page('Skeleton') as never }),
        canActivate: function* () {
          yield* craftSleep(GUARD_MS);
          return true;
        },
      }),
    ]);
    const r = await start([...skeletonRoutes.toRoutes(), failingArea]);
    await r.go('/b');
    expect(r.text()).toBe('Skeleton');
    await r.go('/a');
    expect(r.text()).toBe('');
    await afterRetry();
    await afterGuard();
    await r.settle();
    expect(r.text()).toBe('');
    r.rendered.destroy();
  });

  it('[NAV-14] la redirection d’un guard vers une zone lente à charger aboutit : ce n’est pas un départ du visiteur', async () => {
    const area = gate<unknown[]>();
    const { redirectingRoutes } = craftRoutes('redirecting', [
      craftRoute('home', { ...lazy('Home') }),
      craftRoute(
        'b',
        {
          component: page('B') as never,
          canActivate: function* () {
            return craftException({ _tag: 'REFUSED' });
          },
        },
        {
          REFUSED: craftExceptionHandler(function* ({ redirectUrl }) {
            return redirectUrl('/z');
          }),
        },
      ),
    ]);
    const r = await start([
      ...redirectingRoutes.toRoutes(),
      { path: 'z', loadChildren: () => area.promise },
    ]);
    await r.go('/b');
    expect(r.text()).toBe('Home');
    area.open([{ path: '', component: page('Z') }]);
    await r.settle();
    expect(r.location()).toBe('/z');
    expect(r.text()).toBe('Z');
    r.rendered.destroy();
  });
});
