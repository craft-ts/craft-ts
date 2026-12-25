// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { hydrateCraft, renderCraft } from '@craft-ts/component';
import { provideComponentRegister, runInCraftContext } from '@craft-ts/core';
import { ɵinjectCraftPrimitiveRegistry } from '@craft-ts/core/internal';
import { appConfig } from './app/app.config';
import { DEMO_SECURITY_POLICY } from './app/security-policy';

describe('CraftTS SSR hydration and lazy routes', () => {
  it('claims the SSR DOM for a lazy route', async () => {
    window.history.replaceState({}, '', '/data');
    const rendered = await renderCraft({
      config: appConfig,
      url: '/data',
      // L'hydratation sans rechargement suppose que la query voyage : le
      // transfert est fermé par défaut, la page l'autorise par adresse.
      securityPolicy: DEMO_SECURITY_POLICY,
    });
    document.body.innerHTML = rendered.html;

    const host = document.querySelector('craft-root');
    expect(host).not.toBeNull();
    const hydrated = hydrateCraft({
      config: appConfig,
      host: host ?? undefined,
    });

    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(hydrated.mismatches).toEqual([]);
    expect(host?.querySelector('h1')?.textContent).toContain('Query résolue');

    hydrated.destroy();
  });

  it('keeps the overview list the server rendered, without loading it again', async () => {
    window.history.replaceState({}, '', '/');
    const rendered = await renderCraft({
      config: appConfig,
      url: '/',
      securityPolicy: DEMO_SECURITY_POLICY,
    });
    document.body.innerHTML = rendered.html;
    const host = document.querySelector('craft-root');
    const serverItems = [...document.querySelectorAll('#main li')];
    const added: string[] = [];
    const observer = new MutationObserver((records) => {
      for (const { addedNodes } of records)
        for (const node of addedNodes) added.push(node.textContent ?? '');
    });
    observer.observe(document.body, { childList: true, subtree: true });

    const hydrated = hydrateCraft({
      config: appConfig,
      host: host ?? undefined,
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    observer.disconnect();

    expect(hydrated.mismatches).toEqual([]);
    expect(added.join('\n')).not.toContain('Chargement des produits');
    expect([...document.querySelectorAll('#main li')]).toEqual(serverItems);
    expect(host?.textContent).toContain('Produits rendus : 3');

    hydrated.destroy();
  });

  it('keeps the fallback cards the server rendered and only adds the deferred message', async () => {
    const message = 'Le bloc différé est arrivé après le premier rendu';
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ message })),
    );
    window.history.replaceState({}, '', '/fallback');
    const rendered = await renderCraft({
      config: appConfig,
      url: '/fallback',
      securityPolicy: DEMO_SECURITY_POLICY,
    });
    document.body.innerHTML = rendered.html;
    const host = document.querySelector('craft-root');
    const serverCards = [...document.querySelectorAll('#main article')];
    expect(serverCards).toHaveLength(2);
    expect(host?.textContent).not.toContain(message);

    const hydrated = hydrateCraft({
      config: appConfig,
      host: host ?? undefined,
    });
    await vi.waitFor(() => expect(host?.textContent).toContain(message));

    expect(hydrated.mismatches).toEqual([]);
    // The very nodes of the server, not equal copies.
    const cards = [...document.querySelectorAll('#main article')];
    expect(cards).toHaveLength(2);
    cards.forEach((card, index) => expect(card).toBe(serverCards[index]));
    expect(serverCards[0].textContent).toContain(message);

    hydrated.destroy();
    vi.unstubAllGlobals();
  });

  // Stands for anything that draws an ordinal ahead of the page: a primitive
  // added to the router chain, another runtime environment, a new host.
  it('keeps transferring when server and client draw other ordinals', async () => {
    window.history.replaceState({}, '', '/data');
    const rendered = await renderCraft({
      config: drawingOrdinals(appConfig, 3),
      url: '/data',
      securityPolicy: DEMO_SECURITY_POLICY,
    });
    const transferred = Object.entries(rendered.snapshot.queries);
    expect(transferred).toEqual([
      [
        expect.stringContaining('query:ssrData'),
        {
          status: 'resolved',
          value: expect.objectContaining({ visitors: 1284 }),
        },
      ],
    ]);
    const [serverAddress, serverQuery] = transferred[0];

    document.body.innerHTML = rendered.html;
    const hydrated = hydrateCraft({
      config: drawingOrdinals(appConfig, 7),
      host: document.querySelector('craft-root') ?? undefined,
    });
    await new Promise((resolve) => setTimeout(resolve, 50));

    const client = runInCraftContext(hydrated.injector, () =>
      ɵinjectCraftPrimitiveRegistry(),
    )
      .list()
      .find((entry) => entry.name === 'ssrData');
    expect(client?.address).not.toBe(serverAddress);
    expect(client?.read()).toEqual(serverQuery.value);
    expect(hydrated.mismatches).toEqual([]);

    hydrated.destroy();
  });
});

function drawingOrdinals(
  config: { readonly providers: readonly unknown[] },
  stride: number,
) {
  let ordinal = 0;
  return {
    providers: [
      ...config.providers,
      provideComponentRegister({ next: () => (ordinal += stride) }),
    ],
  };
}
