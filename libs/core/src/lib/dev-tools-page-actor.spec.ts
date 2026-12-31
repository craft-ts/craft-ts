// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  applyCraftPageActions,
  collectCraftPageControls,
  collectCraftPageNotices,
} from './dev-tools-page-actor';

function page(html: string): HTMLElement {
  const root = document.createElement('div');
  root.innerHTML = html;
  document.body.replaceChildren(root);
  return root;
}

describe('page actor', () => {
  it('reads named controls and hides the value of sensitive ones', () => {
    const root = page(`
      <label for="email">E-mail</label>
      <input id="email" data-craft-name="sign-in-email" value="camille@shop.test">
      <input type="password" data-craft-name="sign-in-password" value="hunter2">
      <input data-craft-name="sms-code" autocomplete="one-time-code" value="123456">
      <button data-craft-name="sign-in-submit">Se connecter</button>
    `);

    const controls = collectCraftPageControls(root);

    expect(controls).toEqual([
      expect.objectContaining({
        id: 'sign-in-email',
        name: 'E-mail',
        value: 'camille@shop.test',
      }),
      expect.objectContaining({ id: 'sign-in-password', sensitive: true }),
      expect.objectContaining({ id: 'sms-code', sensitive: true }),
      expect.objectContaining({
        id: 'sign-in-submit',
        role: 'button',
        name: 'Se connecter',
      }),
    ]);
    expect(JSON.stringify(controls)).not.toContain('hunter2');
    expect(JSON.stringify(controls)).not.toContain('123456');
  });

  it('fills and clicks, but leaves a sensitive field to the person', async () => {
    const root = page(`
      <input data-craft-name="name">
      <input type="password" data-craft-name="password">
      <button data-craft-name="save">Enregistrer</button>
    `);
    let clicks = 0;
    root.querySelector('button')!.addEventListener('click', () => clicks++);

    await expect(
      applyCraftPageActions(
        root,
        [{ id: 'name', fill: 'Flat white' }, { id: 'save' }],
        async () => undefined,
      ),
    ).resolves.toEqual({});
    expect(
      root.querySelector<HTMLInputElement>('[data-craft-name=name]')!.value,
    ).toBe('Flat white');
    expect(clicks).toBe(1);

    const refused = await applyCraftPageActions(
      root,
      [{ id: 'password', fill: 'x' }],
      async () => undefined,
    );
    expect(refused.error).toContain('sensitive');
    expect(
      root.querySelector<HTMLInputElement>('[data-craft-name=password]')!.value,
    ).toBe('');
  });

  it('navigates inside the app for goto and stops at the first failure', async () => {
    const root = page(
      '<button data-craft-name="a">A</button><button data-craft-name="a">A</button>',
    );
    const visited: string[] = [];

    const result = await applyCraftPageActions(
      root,
      [
        { goto: 'http://localhost:4300/admin?tab=products' },
        { id: 'a' },
        { goto: '/never' },
      ],
      async (url) => visited.push(url),
    );

    expect(visited).toEqual(['/admin?tab=products']);
    expect(result.error).toContain('ambiguous');
  });

  it('does not wait for ever on the answer of a goto', async () => {
    const root = page('<button data-craft-name="a">A</button>');
    const result = await applyCraftPageActions(
      root,
      [{ goto: '/held' }, { id: 'a' }],
      () => new Promise(() => undefined),
      { timeoutMs: 100 },
    );
    expect(result).toEqual({});
  });

  it('reads the visible notices: alerts, status, live regions, error and notice texts', () => {
    const root = page(`
      <div role="alert">  Paiement   refusé  </div>
      <p role="status">3 articles</p>
      <span aria-live="assertive">Session expirée</span>
      <div class="form-error"><span class="error-message">E-mail invalide</span></div>
      <div class="notice-banner">${'Livraison offerte '.repeat(20)}</div>
      <div role="alert"></div>
      <div role="alert" hidden>Caché</div>
      <div role="status" style="display: none">Masqué</div>
      <div class="error-summary"><input data-craft-name="email"> Champ requis</div>
      <div data-craft-sensitive><p role="alert">Code 123456 envoyé</p></div>
      <div data-craft-guided-resume-chat><p role="status">Agent : je continue</p></div>
      <div data-craft-guided-resume-handoff role="alert">À vous</div>
      <div data-craft-resume-checkpoint-notice role="status">Point de reprise</div>
    `);

    const notices = collectCraftPageNotices(root);

    expect(notices.slice(0, 4)).toEqual([
      { role: 'alert', text: 'Paiement refusé' },
      { role: 'status', text: '3 articles' },
      { role: 'alert', text: 'Session expirée' },
      { role: 'error', text: 'E-mail invalide' },
    ]);
    expect(notices[4]?.role).toBe('notice');
    expect(notices[4]?.text.length).toBeLessThanOrEqual(200);
    expect(notices).toHaveLength(5);
  });

  it('leaves the sensitive and hidden parts of a notice out of its text', () => {
    const root = page(`
      <p role="status">
        Code envoyé au
        <span data-craft-sensitive>06 12 34 56 78</span>
        <span hidden>123456</span>
        <span aria-hidden="true">🔒</span>
        <span style="display: none">jeton-xyz</span>
        — vérifiez vos SMS
      </p>
    `);

    expect(collectCraftPageNotices(root)).toEqual([
      { role: 'status', text: 'Code envoyé au — vérifiez vos SMS' },
    ]);
  });

  it('clicks the row a track names even when it has a single instance there', async () => {
    const root = page(`
      <!--craft-for:croissant:start--><div><button data-craft-name="add">Ajouter</button></div><!--craft-for:croissant:end-->
      <!--craft-for:pause-cafe:start--><div><button data-craft-name="add">Ajouter</button></div><!--craft-for:pause-cafe:end-->
    `);
    const clicked: string[] = [];
    root
      .querySelectorAll('button')
      .forEach((button, index) =>
        button.addEventListener('click', () =>
          clicked.push(['croissant', 'pause-cafe'][index]!),
        ),
      );

    await expect(
      applyCraftPageActions(
        root,
        [{ id: 'add', match: { track: 'pause-cafe', index: 1 } }],
        async () => undefined,
      ),
    ).resolves.toEqual({});
    await expect(
      applyCraftPageActions(
        root,
        [{ id: 'add', match: { index: 0 } }],
        async () => undefined,
      ),
    ).resolves.toEqual({});

    expect(clicked).toEqual(['pause-cafe', 'croissant']);
  });

  it('keeps at most ten notices', () => {
    const root = page(
      Array.from(
        { length: 15 },
        (_, index) => `<p role="status">Message ${index}</p>`,
      ).join(''),
    );
    expect(collectCraftPageNotices(root)).toHaveLength(10);
  });
});
