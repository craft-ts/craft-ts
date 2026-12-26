// @vitest-environment jsdom
import { mountCraftComponent } from '@craft-ts/component';
import {
  provideCraftRouter,
  provideServerFunctionTransport,
  CraftInjector,
  runInCraftContext,
  type ServerFunctionTransport,
} from '@craft-ts/core';
import { ɵinjectCraftRouterRuntime } from '@craft-ts/core/internal';
import { CraftTestBed } from '@craft-ts/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './app';
import { ssrRoutes } from './app.routes';

/** Each page of the lab, opened in the browser the way a visitor reaches it. */
describe('SSR lab pages', () => {
  let element: HTMLElement;
  let mounted: { destroy(): void };

  const transport = vi.fn<ServerFunctionTransport>(async () => ({
    storedAs: 'stored.png',
    size: 3,
    caption: '',
  }));

  beforeEach(() => {
    CraftTestBed.resetTestingModule();
    document.body.replaceChildren();
    CraftTestBed.configureTestingModule({
      providers: [
        provideCraftRouter(ssrRoutes.toRoutes()),
        provideServerFunctionTransport(transport),
      ],
    });
    element = document.createElement('div');
    document.body.append(element);
    mounted = mountCraftComponent(
      App,
      element,
      CraftTestBed.inject(CraftInjector),
    );
    CraftTestBed.tick();
  });

  afterEach(() => {
    mounted.destroy();
    CraftTestBed.resetTestingModule();
  });

  const open = (url: string) => {
    const router = runInCraftContext(CraftTestBed.inject(CraftInjector), () =>
      ɵinjectCraftRouterRuntime(),
    );
    if (!router) throw new Error('Craft router was not provided');
    void router.navigateByUrl(url);
    CraftTestBed.tick();
  };

  it.each([
    ['/', 'Comprendre SSR par l’expérience'],
    ['/static', 'HTML statique rendu par le serveur'],
    ['/request?visitor=Ada', 'Personnalisation par URL'],
    ['/data', 'Query résolue avant la réponse'],
    ['/fallback', 'Shell serveur, contenu différé'],
    ['/client-only', 'Contenu réservé au navigateur'],
    ['/upload', 'Envoi de fichier vers une fonction serveur'],
    ['/form-without-js', 'Ajouter un animal'],
    ['/nowhere', 'Page non trouvée'],
  ])('opens %s', async (url, title) => {
    open(url);
    await vi.waitFor(() =>
      expect(element.querySelector('h1')?.textContent).toContain(title),
    );
  });

  it('sends the chosen file to the server function and shows the stored name', async () => {
    open('/upload');
    await vi.waitFor(() =>
      expect(element.querySelector('#photo')).not.toBeNull(),
    );
    const photo = new File(['png'], 'cat.png', { type: 'image/png' });
    const picker = element.querySelector<HTMLInputElement>('#photo');
    // jsdom cannot build a FileList: the input is given the chosen file.
    Object.defineProperty(picker, 'files', {
      value: { item: () => photo },
    });
    picker?.dispatchEvent(new Event('change'));
    element
      .querySelector('form')
      ?.dispatchEvent(new Event('submit', { cancelable: true }));

    await vi.waitFor(() =>
      expect(element.textContent).toContain('Enregistré sous stored.png'),
    );
    expect(element.textContent).toContain('depuis cette page : 1');
    expect(transport.mock.calls[0]?.[0]).toMatchObject({
      id: 'demo.upload-avatar',
      input: { photo },
    });
  });

  it('adds an animal through the same server function once hydrated', async () => {
    open('/form-without-js');
    await vi.waitFor(() =>
      expect(element.querySelector('#photo')).not.toBeNull(),
    );
    const photo = new File(['png'], 'cat.png', { type: 'image/png' });
    const picker = element.querySelector<HTMLInputElement>('#photo');
    Object.defineProperty(picker, 'files', {
      value: { item: () => photo },
    });
    picker?.dispatchEvent(new Event('change'));
    element
      .querySelector('form')
      ?.dispatchEvent(new Event('submit', { cancelable: true }));

    await vi.waitFor(() =>
      expect(element.textContent).toContain('Animaux ajoutés ici : 1'),
    );
    expect(transport.mock.lastCall?.[0]).toMatchObject({
      id: 'demo.add-animal',
      input: { photo },
    });
  });

  it('lists the local products on the overview', async () => {
    open('/');
    await vi.waitFor(() => {
      expect(element.textContent).toContain('Produits rendus : 3');
      expect(element.textContent).toContain('Premier produit : Craft Starter');
    });
  });

  it('sends the former address to the static page', async () => {
    open('/');
    element.querySelector<HTMLAnchorElement>('footer a')?.click();
    await vi.waitFor(() => {
      expect(location.pathname).toBe('/static');
      expect(element.querySelector('h1')?.textContent).toContain(
        'HTML statique rendu par le serveur',
      );
    });
  });
});
