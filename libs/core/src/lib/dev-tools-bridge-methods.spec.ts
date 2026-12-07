import { afterEach, describe, expect, it } from 'vitest';
import {
  ɵanswerCraftBridgeRequest,
  ɵregisterCraftMcpBridgeMethod,
} from './dev-tools-bridge-methods';

describe('MCP bridge requests', () => {
  afterEach(() => document.body.replaceChildren());

  it('answers page with the surface the broker reads: url, title, controls', async () => {
    document.title = 'Atelier';
    document.body.innerHTML = '<button data-craft-name="save">Enregistrer</button>';

    const answer = await ɵanswerCraftBridgeRequest('page', {}, async () => undefined);

    expect(answer).toEqual({
      url: location.href,
      title: 'Atelier',
      status: 'ready',
      controls: [expect.objectContaining({ id: 'save', role: 'button' })],
    });
  });

  it('relays other methods to what a library registered, and only those', async () => {
    const unregister = ɵregisterCraftMcpBridgeMethod('app/ping', (params) => ({ pong: params['n'] }));
    await expect(ɵanswerCraftBridgeRequest('app/ping', { n: 2 }, async () => undefined)).resolves.toEqual({ pong: 2 });
    unregister();
    await expect(ɵanswerCraftBridgeRequest('app/ping', {}, async () => undefined)).rejects.toThrow('does not answer app/ping');
  });

  it('answers the notices the page shows', async () => {
    document.body.innerHTML =
      '<button data-craft-name="pay">Payer</button><p role="alert">Carte refusée</p>';
    const answer = await ɵanswerCraftBridgeRequest('page', {}, async () => undefined);
    expect(answer).toMatchObject({ notices: [{ role: 'alert', text: 'Carte refusée' }] });
  });

  it('answers goto once the new route has rendered, not the previous page', async () => {
    history.replaceState(null, '', '/');
    document.body.innerHTML = '<main><button data-craft-name="old">Ancienne</button></main>';
    const navigate = async (path: string) => {
      history.pushState(null, '', path);
      // Like the router outlet: keep the previous page, show a loader, then swap.
      setTimeout(() => {
        document.querySelector('main')!.innerHTML = '<p aria-busy="true">Chargement…</p>';
      }, 120);
      setTimeout(() => {
        document.querySelector('main')!.innerHTML =
          '<input data-craft-name="search"><button data-craft-name="go">Chercher</button>';
      }, 350);
    };

    const answer = await ɵanswerCraftBridgeRequest('page', { act: [{ goto: '/catalogue' }] }, navigate);

    expect(answer).toMatchObject({
      url: expect.stringContaining('/catalogue'),
      controls: [
        expect.objectContaining({ id: 'search' }),
        expect.objectContaining({ id: 'go' }),
      ],
    });
  });

  it('settles after a click that navigates', async () => {
    history.replaceState(null, '', '/');
    document.body.innerHTML = '<main><a data-craft-name="cart" href="/panier">Panier</a></main>';
    document.querySelector('a')!.addEventListener('click', (event) => {
      event.preventDefault();
      queueMicrotask(() => history.pushState(null, '', '/panier'));
      setTimeout(() => {
        document.querySelector('main')!.innerHTML = '<button data-craft-name="checkout">Commander</button>';
      }, 200);
    });

    const answer = await ɵanswerCraftBridgeRequest('page', { act: [{ id: 'cart' }] }, async () => undefined);

    expect(answer).toMatchObject({
      url: expect.stringContaining('/panier'),
      controls: [expect.objectContaining({ id: 'checkout' })],
    });
  });

  it('gives up settling at timeoutMs and answers what is there', async () => {
    history.replaceState(null, '', '/');
    document.body.innerHTML = '<main><button data-craft-name="old">Ancienne</button></main>';
    const started = Date.now();
    const answer = await ɵanswerCraftBridgeRequest(
      'page',
      { act: [{ goto: '/lent' }], timeoutMs: 400 },
      async (path) => {
        history.pushState(null, '', path);
        document.querySelector('main')!.setAttribute('aria-busy', 'true');
      },
    );
    expect(Date.now() - started).toBeLessThan(1_000);
    expect(answer).toMatchObject({ controls: [expect.objectContaining({ id: 'old' })] });
  });
});
