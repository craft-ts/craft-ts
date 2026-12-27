// @vitest-environment jsdom
import { CraftTestBed } from './host/craft-test-bed';
import { craftUse } from './craft-use';
import {
  BrowserCrypto,
  BrowserDocument,
  BrowserHistory,
  BrowserLocation,
  BrowserNavigator,
  BrowserPerformance,
  BrowserWindow,
  Console,
  ConsoleService,
  Cookies,
  LocalStorage,
  SessionStorage,
  BrowserLocationService,
  LocalStorageService,
  SessionStorageService,
} from './browser-boundaries';
import { craftService, getServiceMetaData } from './craft-service';
import { craftExpose } from './craft-primitive-gen';
import { createBrowserPlatform, provideCraftPlatform } from './craft-platform';

function clearCookies() {
  for (const cookie of document.cookie.split(';')) {
    const [name] = cookie.trim().split('=');

    if (!name) {
      continue;
    }

    document.cookie = `${name}=; Max-Age=0; Path=/`;
  }
}

describe('browser boundaries', () => {
  beforeEach(() => {
    CraftTestBed.resetTestingModule();
    CraftTestBed.runInCraftContext(() => {
      craftUse(LocalStorageService()).clear();
      craftUse(SessionStorageService()).clear();
    });
    clearCookies();
    document.title = 'Spec';
    window.history.replaceState(null, '', '/');
    vi.restoreAllMocks();
  });

  it('should expose browserBoundary metadata and support Console DSL plus derivation', () => {
    const consoleLogSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    const { BootLogger } = craftService(
      { name: 'BootLogger', providedIn: 'global' },
      function* () {
        yield* Console.log('boot', { ready: true });

        const consoleService = yield* ConsoleService(undefined, ({ log }) => ({
          log,
        }));

        yield* craftExpose('track', (message: string) =>
          consoleService.log(message),
        );
      },
    );

    expect(getServiceMetaData(ConsoleService).browserBoundary).toBe(true);
    expect(getServiceMetaData(BrowserLocationService).browserBoundary).toBe(
      true,
    );

    expectTypeOf(
      getServiceMetaData(ConsoleService).browserBoundary,
    ).toEqualTypeOf<boolean>();

    CraftTestBed.runInCraftContext(() => {
      const bootLogger = craftUse(BootLogger());

      bootLogger.track('runtime');
    });

    expect(consoleLogSpy).toHaveBeenNthCalledWith(
      1,
      'boot',
      { ready: true },
      expect.objectContaining({
        from: ['service:BootLogger'],
        trace: expect.any(String),
      }),
    );
    expect(consoleLogSpy).toHaveBeenNthCalledWith(2, 'runtime');
  });

  it('should support LocalStorage, SessionStorage, and Cookies through the DSL', () => {
    const { BrowserPersistence } = craftService(
      { name: 'BrowserPersistence', providedIn: 'global' },
      function* () {
        yield* LocalStorage.setItem('token', 'abc');
        yield* SessionStorage.setItem('active-tab', 'settings');
        yield* Cookies.set('session', 'xyz', {
          path: '/',
          sameSite: 'strict',
        });

        const token = yield* LocalStorage.getItem('token');
        const localLength = yield* LocalStorage.length();
        const tab = yield* SessionStorage.getItem('active-tab');
        const session = yield* Cookies.get('session');
        const hasSession = yield* Cookies.has('session');
        const cookieMap = yield* Cookies.getAll();

        yield* Cookies.remove('session', { path: '/' });

        yield* craftExpose('token', token);
        yield* craftExpose('localLength', localLength);
        yield* craftExpose('tab', tab);
        yield* craftExpose('session', session);
        yield* craftExpose('hasSession', hasSession);
        yield* craftExpose('cookieMap', cookieMap);
        yield* craftExpose('removedSession', yield* Cookies.get('session'));
      },
    );

    CraftTestBed.runInCraftContext(() => {
      expect(craftUse(BrowserPersistence())).toEqual({
        token: 'abc',
        localLength: 1,
        tab: 'settings',
        session: 'xyz',
        hasSession: true,
        cookieMap: {
          session: 'xyz',
        },
        removedSession: undefined,
      });
    });
  });

  it('should support location, history, document, window, and navigator boundaries', () => {
    const scrollToSpy = vi
      .spyOn(window, 'scrollTo')
      .mockImplementation(() => {});
    const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {});
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);

    const { BrowserSnapshot } = craftService(
      { name: 'BrowserSnapshot', providedIn: 'global' },
      function* () {
        yield* BrowserHistory.replaceState(
          { step: 2 },
          '',
          '/checkout?step=2#payment',
        );
        yield* BrowserDocument.setTitle('Checkout');
        yield* BrowserWindow.scrollTo(12, 34);
        yield* BrowserWindow.alert('Cache cleared! The page will reload.');
        const confirmed = yield* BrowserWindow.confirm(
          'Cache cleared! The page will reload.',
        );

        yield* craftExpose('href', yield* BrowserLocation.href());
        yield* craftExpose('pathname', yield* BrowserLocation.pathname());
        yield* craftExpose('search', yield* BrowserLocation.search());
        yield* craftExpose('hash', yield* BrowserLocation.hash());
        yield* craftExpose('historyState', yield* BrowserHistory.state());
        yield* craftExpose('title', yield* BrowserDocument.title());
        yield* craftExpose(
          'visibilityState',
          yield* BrowserDocument.visibilityState(),
        );
        yield* craftExpose('hasFocus', yield* BrowserDocument.hasFocus());
        yield* craftExpose('innerWidth', yield* BrowserWindow.innerWidth());
        yield* craftExpose('innerHeight', yield* BrowserWindow.innerHeight());
        yield* craftExpose('language', yield* BrowserNavigator.language());
        yield* craftExpose('languages', yield* BrowserNavigator.languages());
        yield* craftExpose(
          'cookieEnabled',
          yield* BrowserNavigator.cookieEnabled(),
        );
        yield* craftExpose('confirmed', confirmed);
      },
    );

    CraftTestBed.runInCraftContext(() => {
      expect(craftUse(BrowserSnapshot())).toEqual({
        href: window.location.href,
        pathname: '/checkout',
        search: '?step=2',
        hash: '#payment',
        historyState: {
          step: 2,
        },
        title: 'Checkout',
        visibilityState: document.visibilityState,
        hasFocus: document.hasFocus(),
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        language: navigator.language,
        languages: navigator.languages,
        cookieEnabled: navigator.cookieEnabled,
        confirmed: true,
      });
    });

    expect(scrollToSpy).toHaveBeenCalledWith(12, 34);
    expect(alertSpy).toHaveBeenCalledWith(
      'Cache cleared! The page will reload.',
    );
    expect(confirmSpy).toHaveBeenCalledWith(
      'Cache cleared! The page will reload.',
    );
  });

  it('reads and writes documentElement lang and dir', () => {
    document.documentElement.lang = 'en';
    document.documentElement.removeAttribute('dir');

    const { BrowserDocumentFlow } = craftService(
      { name: 'BrowserDocumentFlow', providedIn: 'global' },
      function* () {
        expect(yield* BrowserDocument.lang()).toBe('en');
        yield* BrowserDocument.setLang('fr');
        yield* BrowserDocument.setDir('rtl');
        expect(yield* BrowserDocument.lang()).toBe('fr');
        expect(yield* BrowserDocument.dir()).toBe('rtl');
        yield* BrowserDocument.setDir('');
      },
    );

    CraftTestBed.runInCraftContext(() => {
      craftUse(BrowserDocumentFlow());
    });

    expect(document.documentElement.lang).toBe('fr');
    expect(document.documentElement.hasAttribute('dir')).toBe(false);
  });

  it('should propagate false from BrowserWindow.confirm', () => {
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);

    const { LeavePageFlow } = craftService(
      { name: 'LeavePageFlow', providedIn: 'global' },
      function* () {
        yield* craftExpose(
          'confirmed',
          yield* BrowserWindow.confirm('Stay on page?'),
        );
      },
    );

    CraftTestBed.runInCraftContext(() => {
      expect(craftUse(LeavePageFlow()).confirmed).toBe(false);
    });

    expect(confirmSpy).toHaveBeenCalledWith('Stay on page?');
  });

  it('should support performance and crypto boundaries', async () => {
    const performanceNowSpy = vi
      .spyOn(performance, 'now')
      .mockReturnValue(42.5);
    const randomUuidSpy = vi
      .spyOn(crypto, 'randomUUID')
      .mockReturnValue('123e4567-e89b-12d3-a456-426614174000');
    const payload = new TextEncoder().encode('craft');

    const { BrowserDiagnostics } = craftService(
      { name: 'BrowserDiagnostics', providedIn: 'global' },
      function* () {
        const bytes = yield* BrowserCrypto.getRandomValues(new Uint8Array(8));

        yield* craftExpose('now', yield* BrowserPerformance.now());
        yield* craftExpose('uuid', yield* BrowserCrypto.randomUUID());
        yield* craftExpose(
          'digest',
          yield* BrowserCrypto.digest('SHA-256', payload),
        );
        yield* craftExpose('bytes', bytes);
      },
    );
    await CraftTestBed.runInCraftContext(async () => {
      const diagnostics = craftUse(BrowserDiagnostics());
      const digest = await diagnostics.digest;

      expect(diagnostics.now).toBe(42.5);
      expect(diagnostics.uuid).toBe('123e4567-e89b-12d3-a456-426614174000');
      expect(diagnostics.bytes).toBeInstanceOf(Uint8Array);
      expect(diagnostics.bytes.byteLength).toBe(8);
      const randomBytes = new Uint8Array(
        diagnostics.bytes.buffer,
        diagnostics.bytes.byteOffset,
        diagnostics.bytes.byteLength,
      );
      expect(Array.from(randomBytes).some((value) => value !== 0)).toBe(true);
      expect(digest).toBeTruthy();
      expect(digest.byteLength).toBe(32);
    });

    expect(performanceNowSpy).toHaveBeenCalledOnce();
    expect(randomUuidSpy).toHaveBeenCalledOnce();
  });
  it('gives the window as an event source through BrowserWindow.eventTarget', () => {
    const { KeyboardSource } = craftService(
      { name: 'KeyboardSource', providedIn: 'global' },
      function* () {
        yield* craftExpose('target', yield* BrowserWindow.eventTarget());
      },
    );

    CraftTestBed.runInCraftContext(() => {
      const { target } = craftUse(KeyboardSource());
      expect(target).toBe(window);
      const keys: string[] = [];
      const listener = (event: Event) =>
        keys.push((event as KeyboardEvent).key);
      target.addEventListener('keydown', listener);
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' }));
      target.removeEventListener('keydown', listener);
      expect(keys).toEqual(['ArrowUp']);
    });
  });

  it('gives the document as an event source through BrowserDocument.eventTarget', () => {
    const { VisibilitySource } = craftService(
      { name: 'VisibilitySource', providedIn: 'global' },
      function* () {
        yield* craftExpose('target', yield* BrowserDocument.eventTarget());
      },
    );

    CraftTestBed.runInCraftContext(() => {
      const { target } = craftUse(VisibilitySource());
      expect(target).toBe(document);
      const seen: string[] = [];
      const listener = (event: Event) => seen.push(event.type);
      target.addEventListener('visibilitychange', listener);
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('visibilitychange'));
      target.removeEventListener('visibilitychange', listener);
      expect(seen).toEqual(['visibilitychange']);
    });
  });

  it('reads BrowserDocument.eventTarget from the provided platform document', async () => {
    const real = document;
    const fake = document.implementation.createHTMLDocument('fake');
    // An own property: assigning `document` would go through the setter Vitest
    // puts on the jsdom global, and swap it for every test that follows.
    const win = Object.create(window, { document: { value: fake } });
    expect(document).toBe(real);
    await CraftTestBed.configureTestingModule({
      providers: [
        provideCraftPlatform({
          ...createBrowserPlatform(window),
          document: fake,
          window: win,
        }),
      ],
    }).compileComponents();
    const { PlatformDocSource } = craftService(
      { name: 'PlatformDocSource', providedIn: 'global' },
      function* () {
        yield* craftExpose('target', yield* BrowserDocument.eventTarget());
      },
    );
    CraftTestBed.runInCraftContext(() => {
      expect(craftUse(PlatformDocSource()).target).toBe(fake);
    });
  });
});
