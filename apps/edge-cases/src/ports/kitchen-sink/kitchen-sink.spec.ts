/**
 * Kitchen-sink TanStack Router — chaque `describe` nomme l'exemple d'origine.
 * Les mécanismes unitaires sont déjà prouvés dans src/routing ; ici on vérifie
 * leur composition dans une application.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { settleRouter, mountRouter } from '../../support/router';
import { activityGate, kitchenSinkRoutes, session } from './kitchen-sink';

afterEach(() => {
  document.body.replaceChildren();
  session.set(undefined);
  activityGate.reset(Promise.resolve('3 events'));
  vi.useRealTimers();
});

const open = (url: string) => mountRouter(kitchenSinkRoutes.toRoutes(), url);
const page = (r: Awaited<ReturnType<typeof open>>) =>
  r.rendered.element.querySelector('[data-page]')?.getAttribute('data-page');

describe('[KS] kitchen-sink — examples/react/kitchen-sink (routes de base)', () => {
  it('[KS-01] la page d’accueil, la navigation par lien et le 404 — kitchen-sink « __root + index + notFound »', async () => {
    const r = await open('/');
    await r.go('/');
    expect(page(r)).toBe('home');
    r.rendered.element.querySelector<HTMLAnchorElement>('nav a')!.click();
    await settleRouter(r.rendered.flush);
    expect(page(r)).toBe('invoices');
    await r.go('/nope');
    expect(page(r)).toBe('not-found');
    r.rendered.destroy();
  });
});

describe('[KS] kitchen-sink — search-validator-adapters (filter / page typés)', () => {
  it('[KS-02] le filtre de recherche est dans l’URL, typé, avec repli pour une page invalide', async () => {
    const r = await open('/invoices?filter=beta&page=2');
    await r.go('/invoices?filter=beta&page=2');
    expect(r.rendered.element.querySelectorAll('li')).toHaveLength(1);
    expect(r.rendered.element.querySelector('.page')!.textContent).toBe('page 2');
    await r.go('/invoices?page=-4');
    expect(r.rendered.element.querySelector('.page')!.textContent).toBe('page 1');
    expect(r.rendered.element.querySelectorAll('li')).toHaveLength(3);
    r.rendered.destroy();
  });

  it('[KS-03] taper dans le filtre met à jour l’URL et la liste sans remonter la page — kitchen-sink « Link search={…} »', async () => {
    const r = await open('/invoices');
    await r.go('/invoices');
    const field = r.rendered.element.querySelector<HTMLInputElement>('input')!;
    field.focus();
    field.value = 'gam';
    field.dispatchEvent(new InputEvent('input', { bubbles: true }));
    await settleRouter(r.rendered.flush);
    expect(r.location()).toContain('filter=gam');
    expect(r.rendered.element.querySelectorAll('li')).toHaveLength(1);
    expect(r.rendered.element.querySelector('input')).toBe(field);
    r.rendered.destroy();
  });
});

describe('[KS] kitchen-sink — deferred-data + pending (detail d’une facture)', () => {
  it('[KS-04] pending pendant le loader, puis détail ; l’activité différée affiche d’abord un squelette', async () => {
    vi.useFakeTimers();
    let resolveActivity!: (value: string) => void;
    activityGate.reset(new Promise<string>((resolve) => (resolveActivity = resolve)));
    const r = await open('/invoices');
    await vi.advanceTimersByTimeAsync(10);
    const nav = r.router.navigateByUrl('/invoices/2');
    await vi.advanceTimersByTimeAsync(150);
    await r.rendered.flush();
    expect(page(r)).toBe('pending');
    await vi.advanceTimersByTimeAsync(600);
    await nav;
    await r.rendered.flush();
    expect(page(r)).toBe('invoice');
    expect(r.rendered.element.querySelector('h2')!.textContent).toBe('Invoice beta');
    expect(r.rendered.element.querySelector('.activity-skeleton')).not.toBeNull();
    resolveActivity('3 events');
    await vi.advanceTimersByTimeAsync(10);
    await r.rendered.flush();
    expect(r.rendered.element.querySelector('.activity')!.textContent).toBe('3 events');
    r.rendered.destroy();
  });
});

describe('[KS] kitchen-sink — authenticated-routes', () => {
  it('[KS-05] sans session, /secret redirige vers /login', async () => {
    const r = await open('/');
    await r.go('/secret');
    expect(page(r)).toBe('login');
    r.rendered.destroy();
  });

  it('[KS-06] avec session, /secret s’affiche', async () => {
    session.set({ user: 'ada' });
    const r = await open('/');
    await r.go('/secret');
    expect(page(r)).toBe('secret');
    r.rendered.destroy();
  });

  it('[KS-07] après connexion, retour à l’URL initialement demandée — authenticated-routes « redirect: location.href »', async () => {
    const r = await open('/');
    await r.go('/secret');
    expect(page(r)).toBe('login');
    const redirect = new URLSearchParams(window.location.search).get('redirect');
    expect(redirect).toBe('/secret');
    session.set({ user: 'ada' });
    await r.go(redirect!);
    expect(page(r)).toBe('secret');
    r.rendered.destroy();
  });
});
