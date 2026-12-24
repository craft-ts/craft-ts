// @vitest-environment jsdom
import { DEBUG_SESSION_EXPORT_VERSION } from './send-context-session';
import type {
  SendContextEvent,
  SendContextReplayExport,
} from './send-context-session';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import {
  createComponentRegister,
  createCraftInjector,
  provideComponentRegister,
  provideCraftRuntimeMode,
  runInCraftContext,
} from '@craft-ts/core';
import {
  ɵCRAFT_APP_START,
  ɵcreateCraftChildInjector,
  ɵgetCraftRootDefaultProviders,
} from '@craft-ts/core/internal';
import {
  DEBUG_APP_SNAPSHOT_FORMAT,
  type DebugAppSnapshot,
} from './debug-session-app-snapshot';
import {
  diffWithPoint,
  participantArchive,
  provideCraftGuidedResume,
  ɵguidedResumeRequestId,
  ɵguidedResumeWriteJournal,
  ɵreadGuidedResumeState,
  ɵinstallGuidedResumeWriteBarrier,
  ɵreadGuidedResumeWrites,
} from './guided-resume';
import { setGuidedResumeNetwork } from './guided-resume-network';

function snapshot(
  route: string,
  primitives: Record<string, unknown>,
): DebugAppSnapshot {
  return {
    format: DEBUG_APP_SNAPSHOT_FORMAT,
    version: 1,
    route,
    primitives,
    storage: [],
    warnings: [],
  };
}

const registry = (values: Record<string, unknown>) => ({
  capture: () => values,
});

describe('guided resume', () => {
  it('reports what the live tab lacks to be at the point', () => {
    history.replaceState(
      null,
      '',
      '/admin/products/flat-white?craft-resume=s1',
    );
    const diff = diffWithPoint(
      snapshot('/admin/products/flat-white', {
        'service:session / query:currentUser#1': {
          id: 'craft-ref:ab12',
          role: 'admin',
        },
        'component:ProductEditor#3 / state:draft': {
          name: 'Flat white',
          price: 4.5,
        },
        'component:Toast / state:open': false,
      }),
      {
        registry: registry({
          'service:session / query:currentUser#4': {
            id: 'u-17',
            role: 'admin',
          },
          'component:ProductEditor#9 / state:draft': {
            name: 'Flat white',
            price: 4,
          },
          'component:Footer / state:year': 2026,
        }),
      } as never,
    );

    expect(diff).toMatchObject({
      route: { equal: true },
      equal: 1,
      differences: [
        {
          address: 'component:ProductEditor / state:draft',
          status: 'different',
          expected: { price: 4.5 },
          actual: { price: 4 },
        },
        { address: 'component:Toast / state:open', status: 'missing' },
      ],
      extra: ['component:Footer / state:year'],
    });
  });

  it('ignores the dashboard request marker when comparing the recorded route', () => {
    history.replaceState(
      null,
      '',
      '/admin?craft-resume-request=00000000-0000-4000-8000-000000000006&craft-resume=session',
    );
    const diff = diffWithPoint(snapshot('/admin', {}), {
      registry: registry({}),
    } as never);

    expect(diff).toMatchObject({
      route: { expected: '/admin', actual: '/admin', equal: true },
    });
  });

  it('keeps the dedicated tab tied to its request after in-app navigation and a reload', () => {
    const request = '00000000-0000-4000-8000-000000000007';
    history.replaceState(null, '', `/paiement?craft-resume-request=${request}`);
    expect(ɵguidedResumeRequestId()).toBe(request);

    history.replaceState(null, '', '/catalogue');
    expect(ɵguidedResumeRequestId()).toBe(request);
    expect(
      new URL(location.href).searchParams.get('craft-resume-request'),
    ).toBe(request);
    expect(location.pathname).toBe('/catalogue');
    sessionStorage.clear();
  });

  it('reads the live state and the replayable methods the recipe runner sees', () => {
    history.replaceState(null, '', '/paiement');
    const state = ɵreadGuidedResumeState(
      {
        registry: registry({
          'service:cart / state:cartLines#2 / state:cartLines': [
            { productId: 'croissant', quantity: 2 },
          ],
          'route:paiement#4 / query:placeOrderProcess': {
            payload: { message: 'Stock insuffisant' },
          },
        }),
        methods: {
          addresses: () => [
            'service:cart / state:cartLines#2 / method:add',
            'service:session / state:currentSession / method:open',
          ],
        },
      } as never,
      { address: 'cart', path: '0.quantity' },
    );

    expect(state).toEqual({
      route: '/paiement',
      primitives: { 'service:cart / state:cartLines / state:cartLines': 2 },
      methods: ['service:cart / state:cartLines / method:add'],
    });
  });

  it('withholds secrets, private primitives and exception payloads from what the agent reads', () => {
    history.replaceState(null, '', '/compte');
    const token = 'eyJhbGciOiJIUzI1NiJ9.fake-session-token-7f1a9c';
    const session = {
      user: 'ana',
      token,
      apiKey: 'key-123',
      credentials: { login: 'ana', pin: '1234' },
    };
    const live = {
      'service:session#1 / state:currentSession': session,
      'service:vault#1 / state:history': ['note privée'],
      'route:paiement#4 / query:placeOrderProcess': {
        $craftException: 'StoreError',
        scope: 'loader',
        payload: {
          message: 'Refusé pour ana@example.com',
          card: '4111 1111 1111 1111',
        },
      },
    };
    const options = {
      registry: {
        capture: () => live,
        list: () => [
          { address: 'service:vault#1 / state:history', transfer: false },
        ],
      },
      methods: { addresses: () => [] },
    } as never;

    const whole = ɵreadGuidedResumeState(options, {}) as {
      primitives: Record<string, unknown>;
    };
    const byPath = ɵreadGuidedResumeState(options, {
      address: 'session',
      path: 'token',
    });

    expect(JSON.stringify(whole)).not.toContain(token);
    expect(whole.primitives).toEqual({
      'service:session / state:currentSession': {
        user: 'ana',
        token: '[REDACTED]',
        apiKey: '[REDACTED]',
        credentials: '[REDACTED]',
      },
      'service:vault / state:history': '[REDACTED]',
      'route:paiement / query:placeOrderProcess': {
        $craftException: 'StoreError',
        scope: 'loader',
        payload: { message: 'Refusé pour [REDACTED_EMAIL]' },
      },
    });
    expect(byPath).toMatchObject({
      primitives: { 'service:session / state:currentSession': '[REDACTED]' },
    });
    // The app and the local recipe conditions still read the real value.
    expect(session.token).toBe(token);
    const diff = diffWithPoint(
      snapshot('/compte', {
        'service:session / state:currentSession': {
          user: 'ana',
          token: 'craft-ref:0123456789abcdef',
        },
      }),
      options,
    );
    expect(JSON.stringify(diff)).not.toContain(token);
  });

  it('follows the tab that acted last before the point', () => {
    const event = (
      sequence: number,
      participantId: string,
    ): SendContextEvent => ({
      id: `e${sequence}`,
      sequence,
      timestamp: sequence,
      elapsedMs: sequence,
      kind: 'dom',
      phase: 'emitted',
      participantId,
    });
    const participant = (id: string, startUrl: string) => ({
      id,
      title: id,
      startUrl,
      state: 'visible' as const,
      status: 'completed' as const,
      createdAt: '2026-10-26T10:00:00.000Z',
      updatedAt: '2026-10-26T10:00:00.000Z',
    });
    const archive: SendContextReplayExport = {
      format: 'craft-debug-session',
      version: DEBUG_SESSION_EXPORT_VERSION,
      startUrl: 'http://localhost:4300/',
      exportedAt: 0,
      truncated: false,
      events: [event(1, 'shop'), event(2, 'admin'), event(3, 'shop')],
      clips: [],
      participants: [
        participant('shop', 'http://localhost:4300/'),
        participant('admin', 'http://localhost:4300/admin'),
      ],
    };

    const admin = participantArchive(archive, { beforeSequence: 3 });
    expect(admin.startUrl).toBe('http://localhost:4300/admin');
    expect(admin.events.map((item) => item.sequence)).toEqual([2]);
    expect(
      participantArchive(archive, { participantId: 'shop' }).events,
    ).toHaveLength(2);
  });

  describe('write barrier', () => {
    const nativeFetch = globalThis.fetch;
    const nativeSend = XMLHttpRequest.prototype.send;
    const sent: string[] = [];
    // Stands for the browser's native submission, which fires no event.
    const nativeSubmit = HTMLFormElement.prototype.submit;
    HTMLFormElement.prototype.submit = function (this: HTMLFormElement) {
      sent.push(`form.submit ${this.action}`);
    };
    afterAll(() => {
      globalThis.fetch = nativeFetch;
      XMLHttpRequest.prototype.send = nativeSend;
      HTMLFormElement.prototype.submit = nativeSubmit;
    });

    it('holds writes to another origin, by fetch or XHR, and journals only writes', async () => {
      globalThis.fetch = async (input, init) => {
        sent.push(
          `fetch ${init?.method ?? 'GET'} ${new URL(String(input), location.href).href}`,
        );
        return new Response('{}');
      };
      XMLHttpRequest.prototype.send = function () {
        sent.push('xhr sent');
      };
      ɵinstallGuidedResumeWriteBarrier('http://127.0.0.1:4319');

      await fetch('/api/admin/overview');
      await fetch('/api/products/espresso', { method: 'PUT', body: '{}' });
      await fetch('/api/products', { method: 'POST', body: '{}' });
      await fetch('https://payments.example.com/charges');
      await expect(
        fetch('https://payments.example.com/charges', {
          method: 'POST',
          body: '{}',
        }),
      ).rejects.toThrow('retenue');
      await fetch('http://127.0.0.1:4319/logs', { method: 'POST', body: '{}' });

      const allowed = new XMLHttpRequest();
      allowed.open('POST', '/api/auth/login');
      allowed.send('{}');
      const held = new XMLHttpRequest();
      const failed = new Promise<string>((resolve) =>
        held.addEventListener('error', () => resolve('error')),
      );
      held.open('PUT', 'https://mail.example.com/messages');
      held.send('{}');
      await expect(failed).resolves.toBe('error');

      expect(sent).toEqual([
        `fetch GET ${location.origin}/api/admin/overview`,
        `fetch PUT ${location.origin}/api/products/espresso`,
        `fetch POST ${location.origin}/api/products`,
        'fetch GET https://payments.example.com/charges',
        'fetch POST http://127.0.0.1:4319/logs',
        'xhr sent',
      ]);
      expect(
        ɵreadGuidedResumeWrites().map((write) => [
          write.transport,
          write.method,
          write.url,
          write.status,
        ]),
      ).toEqual([
        ['fetch', 'PUT', `${location.origin}/api/products/espresso`, 'allowed'],
        ['fetch', 'POST', `${location.origin}/api/products`, 'allowed'],
        ['fetch', 'POST', 'https://payments.example.com/charges', 'held'],
        ['xhr', 'POST', `${location.origin}/api/auth/login`, 'allowed'],
        ['xhr', 'PUT', 'https://mail.example.com/messages', 'held'],
      ]);
    });

    it('blocks app fetches under the mocked network but still lets the tab read its scenario catalog', async () => {
      // Runs after the barrier test: the barrier is installed once per tab.
      sent.length = 0;
      setGuidedResumeNetwork({ mode: 'mocked', mocks: [] });
      try {
        await expect(fetch('/api/products')).rejects.toThrow(
          'non-Craft bloqué',
        );
        await fetch(
          '/__craft/scenarios?operationId=shop.checkout&scenarioId=paid',
        );
      } finally {
        setGuidedResumeNetwork(undefined);
      }
      expect(sent).toEqual([
        `fetch GET ${location.origin}/__craft/scenarios?operationId=shop.checkout&scenarioId=paid`,
      ]);
    });

    it('journals native form posts, holds them under the mocked network, and leaves GET and app-handled forms', () => {
      // Runs after the barrier test: the barrier is installed once per tab.
      sessionStorage.removeItem('craft-ts.guided-resume.writes');
      sent.length = 0;
      const form = (method: string, action: string, handled = false) => {
        const element = document.createElement('form');
        element.method = method;
        element.action = action;
        if (handled)
          element.addEventListener('submit', (event) => event.preventDefault());
        document.body.append(element);
        return element;
      };
      /** Whether the browser would submit natively once every handler ran. */
      const submits = (element: HTMLFormElement, submitter?: HTMLElement) => {
        let submitted: Event | undefined;
        element.addEventListener('submit', (event) => (submitted = event), {
          once: true,
        });
        element.requestSubmit(submitter);
        return submitted !== undefined && !submitted.defaultPrevented;
      };
      const getWithPostButton = form('get', '/recherche');
      const postButton = document.createElement('button');
      postButton.setAttribute('formmethod', 'post');
      getWithPostButton.append(postButton);

      try {
        expect(submits(form('post', '/commande'))).toBe(true);
        expect(
          submits(form('post', 'https://payments.example.com/charges')),
        ).toBe(false);
        expect(submits(form('get', '/recherche'))).toBe(true);
        // A single-page app handles its own submit: nothing leaves natively.
        expect(submits(form('post', '/commande', true))).toBe(false);
        expect(submits(getWithPostButton, postButton)).toBe(true);
        form('post', '/profil').submit();

        setGuidedResumeNetwork({ mode: 'mocked', mocks: [] });
        try {
          expect(submits(form('post', '/commande'))).toBe(false);
          form('post', '/profil').submit();
        } finally {
          setGuidedResumeNetwork(undefined);
        }
      } finally {
        document
          .querySelectorAll('form')
          .forEach((element) => element.remove());
      }

      expect(sent).toEqual([`form.submit ${location.origin}/profil`]);
      expect(
        ɵreadGuidedResumeWrites().map((write) => [
          write.transport,
          write.method,
          write.url,
          write.status,
        ]),
      ).toEqual([
        ['form', 'POST', `${location.origin}/commande`, 'allowed'],
        ['form', 'POST', 'https://payments.example.com/charges', 'held'],
        ['form', 'POST', `${location.origin}/recherche`, 'allowed'],
        ['form', 'POST', `${location.origin}/profil`, 'allowed'],
        ['form', 'POST', `${location.origin}/commande`, 'held'],
        ['form', 'POST', `${location.origin}/profil`, 'held'],
      ]);
    });

    it('lets a recipe run put the journal back when the tab left guided mode', () => {
      // Runs after the barrier test: the barrier is installed once per tab.
      const journal = ɵguidedResumeWriteJournal('http://127.0.0.1:4319');
      sessionStorage.removeItem('craft-ts.guided-resume.mode');
      expect(journal.isActive()).toBe(false);

      journal.activate();

      expect(journal.isActive()).toBe(true);
      expect(sessionStorage.getItem('craft-ts.guided-resume.mode')).toBe(
        'true',
      );
    });
  });
});

describe('guided resume at application start', () => {
  const nativeFetch = globalThis.fetch;
  const nativeSend = XMLHttpRequest.prototype.send;
  const nativeSubmit = HTMLFormElement.prototype.submit;
  const nativeUrl = location.href;
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    for (const cleanup of cleanups.splice(0).reverse()) cleanup();
    globalThis.fetch = nativeFetch;
    XMLHttpRequest.prototype.send = nativeSend;
    HTMLFormElement.prototype.submit = nativeSubmit;
    sessionStorage.clear();
    history.replaceState(null, '', nativeUrl);
    vi.useRealTimers();
  });

  /** Runs the start function of the provider, as `bootstrapCraft` does. */
  function start(): unknown {
    const injector = ɵcreateCraftChildInjector(
      [
        ...ɵgetCraftRootDefaultProviders(),
        provideCraftRuntimeMode('production'),
        provideComponentRegister(createComponentRegister()),
        ...provideCraftGuidedResume(),
      ],
      createCraftInjector([]),
      'CraftApp',
    );
    cleanups.push(() => injector.destroy());
    const [initializer] = injector.get(ɵCRAFT_APP_START, []);
    return runInCraftContext(injector, initializer as () => unknown);
  }

  it('does not hold the first render without a resume link', () => {
    history.replaceState(null, '', '/');

    expect(start()).toBeUndefined();
  });

  it('stops holding the first render when the log server never answers', async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    cleanups.push(() => warn.mockRestore());
    history.replaceState(null, '', '/?craft-resume=s1');
    globalThis.fetch = () => new Promise<Response>(() => undefined);

    let settled = false;
    void Promise.resolve(start()).then(() => {
      settled = true;
    });

    await vi.advanceTimersByTimeAsync(9_999);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toBe(true);
    expect(warn).toHaveBeenCalledOnce();
  });
});
