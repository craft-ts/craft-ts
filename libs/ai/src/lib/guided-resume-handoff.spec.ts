// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  GUIDED_RESUME_OBSERVATION_EVENT,
  handoffConditionHolds,
  handOff,
  parseHandoffRequest,
} from './guided-resume-handoff';

describe('guided resume handoff', () => {
  afterEach(() => {
    vi.useRealTimers();
    document.body.replaceChildren();
  });

  it('reads the condition in the live state, whatever the ordinal', () => {
    const registry = (role: string | null) => ({
      capture: () => ({
        'service:session#7 / query:currentUser#2': role
          ? { user: { role } }
          : null,
      }),
    });
    const until = {
      address: 'service:session / query:currentUser',
      path: 'user.role',
      equals: 'product-manager',
    };

    expect(handoffConditionHolds(until, registry('admin'), '/')).toBe(false);
    expect(handoffConditionHolds(until, registry('product-manager'), '/')).toBe(
      true,
    );
    expect(
      handoffConditionHolds(
        { address: 'service:session / query:currentUser', exists: false },
        registry(null),
        '/',
      ),
    ).toBe(true);
    expect(
      handoffConditionHolds(
        { route: '/admin' },
        registry(null),
        '/admin/products',
      ),
    ).toBe(true);
    const token = (value: string) => ({
      capture: () => ({
        'service:session / query:signInProcess': { token: value },
      }),
    });
    const realToken = {
      address: 'service:session / query:signInProcess',
      path: 'token',
      matches: '^(?!craft-ref:)',
    };
    expect(handoffConditionHolds(realToken, token('craft-ref:ab12'), '/')).toBe(
      false,
    );
    expect(handoffConditionHolds(realToken, token('tok-123'), '/')).toBe(true);
    // Both masks a recording uses, as session.prerequisites proposes it.
    const signedIn = {
      address: 'service:session / query:signInProcess',
      path: 'token',
      unmasked: true,
    };
    expect(handoffConditionHolds(signedIn, token('[REDACTED]'), '/')).toBe(
      false,
    );
    expect(handoffConditionHolds(signedIn, token('craft-ref:ab12'), '/')).toBe(
      false,
    );
    expect(handoffConditionHolds(signedIn, token(''), '/')).toBe(false);
    expect(handoffConditionHolds(signedIn, token('0dca1b8a'), '/')).toBe(true);
  });

  it('shows the banner, highlights the field and returns once the person is signed in', async () => {
    vi.useFakeTimers();
    document.body.innerHTML =
      '<input type="password" data-craft-name="sign-in-password">';
    let role = 'client';
    const registry = {
      capture: () => ({ 'service:session / query:currentUser': { role } }),
    };

    const outcome = handOff(
      parseHandoffRequest({
        message: 'Connecte-toi avec le compte product-manager.',
        field: 'sign-in-password',
        until: {
          address: 'service:session / query:currentUser',
          path: 'role',
          equals: 'product-manager',
        },
        timeoutMs: 60_000,
      }),
      registry,
    );

    const banner = document.querySelector('[data-craft-guided-resume-handoff]');
    expect(banner?.textContent).toContain(
      'Connecte-toi avec le compte product-manager.',
    );
    expect(banner?.hasAttribute('data-craft-ai-overlay')).toBe(true);
    expect(
      document.querySelector<HTMLElement>('[data-craft-name=sign-in-password]')!
        .style.outline,
    ).not.toBe('');

    role = 'product-manager';
    await vi.advanceTimersByTimeAsync(300);

    await expect(outcome).resolves.toMatchObject({ outcome: 'condition' });
    expect(
      document.querySelector('[data-craft-guided-resume-handoff]'),
    ).toBeNull();
    expect(
      document.querySelector<HTMLElement>('[data-craft-name=sign-in-password]')!
        .style.outline,
    ).toBe('');
  });

  it('waits for a text the page shows, without reading the agent panels', async () => {
    vi.useFakeTimers();
    const registry = { capture: () => ({}) };
    const chat = document.createElement('aside');
    chat.setAttribute('data-craft-guided-resume-chat', '');
    chat.textContent = 'Attendu : « Stock insuffisant ».';
    const notice = document.createElement('p');
    document.body.append(chat, notice);
    const request = parseHandoffRequest({
      message: 'Valide la commande jusqu’à voir « Stock insuffisant ».',
      until: { text: 'Stock insuffisant' },
      timeoutMs: 60_000,
    });
    expect(request.until).toEqual({ text: 'Stock insuffisant' });
    expect(
      handoffConditionHolds({ text: 'Stock insuffisant' }, registry, '/'),
    ).toBe(false);

    const outcome = handOff(request, registry);
    await vi.advanceTimersByTimeAsync(300);
    expect(
      document.querySelector('[data-craft-guided-resume-handoff]'),
    ).not.toBeNull();

    notice.textContent = 'Stock insuffisant : Croissant pur beurre.';
    await vi.advanceTimersByTimeAsync(300);
    await expect(outcome).resolves.toMatchObject({ outcome: 'condition' });
  });

  it('announces when an observation hand-off starts and ends', async () => {
    const seen: unknown[] = [];
    const listener = (event: Event) => seen.push((event as CustomEvent).detail);
    document.addEventListener(GUIDED_RESUME_OBSERVATION_EVENT, listener);
    try {
      const registry = {
        capture: () => ({ 'service:session / state:ready': true }),
      };
      // A hand-off that waits for a condition is not an observation.
      await handOff(
        parseHandoffRequest({
          message: 'Connecte-toi.',
          until: { address: 'service:session / state:ready', equals: true },
        }),
        registry,
      );
      expect(seen).toEqual([]);

      const observed = handOff(
        parseHandoffRequest({ message: 'Observe la commande refusée.' }),
        registry,
      );
      expect(seen).toEqual([{ observing: true }]);
      expect(
        document
          .querySelector('[data-craft-guided-resume-handoff]')
          ?.getAttribute('data-craft-guided-resume-handoff'),
      ).toBe('observation');
      document
        .querySelector<HTMLButtonElement>(
          '[data-craft-guided-resume-handoff] button',
        )!
        .click();
      await observed;
      expect(seen).toEqual([{ observing: true }, { observing: false }]);
    } finally {
      document.removeEventListener(GUIDED_RESUME_OBSERVATION_EVENT, listener);
    }
  });

  it('lets the person confirm, decline, or the time run out', async () => {
    vi.useFakeTimers();
    const registry = { capture: () => ({}) };

    const confirmed = handOff(
      parseHandoffRequest({ message: 'Choisis le compte.' }),
      registry,
    );
    document
      .querySelector<HTMLButtonElement>(
        '[data-craft-guided-resume-handoff] button',
      )!
      .click();
    await expect(confirmed).resolves.toMatchObject({ outcome: 'confirmed' });

    const declined = handOff(
      parseHandoffRequest({ message: 'Saisis le code reçu.' }),
      registry,
    );
    document
      .querySelectorAll<HTMLButtonElement>(
        '[data-craft-guided-resume-handoff] button',
      )[1]!
      .click();
    await expect(declined).resolves.toMatchObject({ outcome: 'declined' });

    const timedOut = handOff(
      parseHandoffRequest({ message: 'Saisis le code.', timeoutMs: 10_000 }),
      registry,
    );
    await vi.advanceTimersByTimeAsync(9_100);
    await expect(timedOut).resolves.toMatchObject({ outcome: 'timeout' });
  });
});
