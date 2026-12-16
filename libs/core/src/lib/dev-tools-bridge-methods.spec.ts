// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import {
  ɵanswerCraftBridgeRequest,
  ɵregisterCraftMcpBridgeMethod,
} from './dev-tools-bridge-methods';

describe('MCP bridge requests', () => {
  afterEach(() => document.body.replaceChildren());

  it('answers page with the surface the broker reads: url, title, controls', async () => {
    document.title = 'Atelier';
    document.body.innerHTML =
      '<button data-craft-name="save">Enregistrer</button>';

    const answer = await ɵanswerCraftBridgeRequest(
      'page',
      {},
      async () => undefined,
    );

    expect(answer).toEqual({
      url: location.href,
      title: 'Atelier',
      status: 'ready',
      controls: [expect.objectContaining({ id: 'save', role: 'button' })],
    });
  });

  it('relays other methods to what a library registered, and only those', async () => {
    const unregister = ɵregisterCraftMcpBridgeMethod('app/ping', (params) => ({
      pong: params['n'],
    }));
    await expect(
      ɵanswerCraftBridgeRequest('app/ping', { n: 2 }, async () => undefined),
    ).resolves.toEqual({ pong: 2 });
    unregister();
    await expect(
      ɵanswerCraftBridgeRequest('app/ping', {}, async () => undefined),
    ).rejects.toThrow('does not answer app/ping');
  });

  it('answers the notices the page shows', async () => {
    document.body.innerHTML =
      '<button data-craft-name="pay">Payer</button><p role="alert">Carte refusée</p>';
    const answer = await ɵanswerCraftBridgeRequest(
      'page',
      {},
      async () => undefined,
    );
    expect(answer).toMatchObject({
      notices: [{ role: 'alert', text: 'Carte refusée' }],
    });
  });

  it('answers goto once the new route has rendered, not the previous page', async () => {
    history.replaceState(null, '', '/');
    document.body.innerHTML =
      '<main><button data-craft-name="old">Ancienne</button></main>';
    const navigate = async (path: string) => {
      history.pushState(null, '', path);
      // Like the router outlet: keep the previous page, show a loader, then swap.
      setTimeout(() => {
        document.querySelector('main')!.innerHTML =
          '<p aria-busy="true">Chargement…</p>';
      }, 120);
      setTimeout(() => {
        document.querySelector('main')!.innerHTML =
          '<input data-craft-name="search"><button data-craft-name="go">Chercher</button>';
      }, 350);
    };

    const answer = await ɵanswerCraftBridgeRequest(
      'page',
      { act: [{ goto: '/catalogue' }] },
      navigate,
    );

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
    document.body.innerHTML =
      '<main><a data-craft-name="cart" href="/panier">Panier</a></main>';
    document.querySelector('a')!.addEventListener('click', (event) => {
      event.preventDefault();
      queueMicrotask(() => history.pushState(null, '', '/panier'));
      setTimeout(() => {
        document.querySelector('main')!.innerHTML =
          '<button data-craft-name="checkout">Commander</button>';
      }, 200);
    });

    const answer = await ɵanswerCraftBridgeRequest(
      'page',
      { act: [{ id: 'cart' }] },
      async () => undefined,
    );

    expect(answer).toMatchObject({
      url: expect.stringContaining('/panier'),
      controls: [expect.objectContaining({ id: 'checkout' })],
    });
  });

  it('waits after goto for the control the next action needs', async () => {
    history.replaceState(null, '', '/');
    document.body.innerHTML = '<main></main>';
    let clicked = false;
    const navigate = async (path: string) => {
      history.pushState(null, '', path);
      setTimeout(() => {
        document.querySelector('main')!.innerHTML =
          '<button data-craft-name="order">Commander</button>';
        document
          .querySelector('button')!
          .addEventListener('click', () => (clicked = true));
      }, 100);
    };

    const answer = await ɵanswerCraftBridgeRequest(
      'page',
      { act: [{ goto: '/panier' }, { id: 'order' }] },
      navigate,
    );

    expect(answer).not.toHaveProperty('error');
    expect(clicked).toBe(true);
  });

  it('waits for a control that renders after an action, within the timeout', async () => {
    document.body.innerHTML =
      '<main><button data-craft-name="open">Ouvrir</button></main>';
    document.querySelector('button')!.addEventListener('click', () =>
      setTimeout(() => {
        document
          .querySelector('main')!
          .insertAdjacentHTML('beforeend', '<input data-craft-name="note">');
      }, 600),
    );

    const answer = await ɵanswerCraftBridgeRequest(
      'page',
      { act: [{ id: 'open' }, { id: 'note', fill: 'Sans sucre' }] },
      async () => undefined,
    );

    expect(answer).not.toHaveProperty('error');
    expect(
      document.querySelector<HTMLInputElement>('[data-craft-name=note]')!.value,
    ).toBe('Sans sucre');
  });

  it('answers a goto to the route already shown without waiting for the timeout', async () => {
    history.replaceState(null, '', '/catalogue');
    document.body.innerHTML =
      '<main><button data-craft-name="go">Chercher</button></main>';
    const started = Date.now();

    const answer = await ɵanswerCraftBridgeRequest(
      'page',
      { act: [{ goto: '/catalogue' }] },
      async (path) => history.pushState(null, '', path),
    );

    expect(Date.now() - started).toBeLessThan(1_000);
    expect(answer).toMatchObject({
      controls: [expect.objectContaining({ id: 'go' })],
    });
  });

  it('answers a goto the router renders synchronously without waiting for the timeout', async () => {
    history.replaceState(null, '', '/');
    document.body.innerHTML =
      '<main><button data-craft-name="old">Ancienne</button></main>';
    const started = Date.now();

    const answer = await ɵanswerCraftBridgeRequest(
      'page',
      { act: [{ goto: '/compte' }] },
      async (path) => {
        history.pushState(null, '', path);
        document.querySelector('main')!.innerHTML =
          '<button data-craft-name="logout">Déconnexion</button>';
      },
    );

    expect(Date.now() - started).toBeLessThan(1_000);
    expect(answer).toMatchObject({
      controls: [expect.objectContaining({ id: 'logout' })],
    });
  });

  it('gives up settling at timeoutMs and answers what is there', async () => {
    history.replaceState(null, '', '/');
    document.body.innerHTML =
      '<main><button data-craft-name="old">Ancienne</button></main>';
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
    expect(answer).toMatchObject({
      controls: [expect.objectContaining({ id: 'old' })],
    });
  });
});
