// @vitest-environment jsdom
import { DestroyRef, provideAppStart, subject } from '@craft-ts/core';
import { ɵinject as inject } from '@craft-ts/core/internal';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  bootstrapCraft,
  bootstrapCraftOnHost,
  type CraftAppRef,
} from './bootstrap';
import { craftComponent } from './component';
import { provideCraftRootComponent } from './bridge';
import { hydrateCraft } from './hydrate';
import { button, p } from './hyperscript';
import { createCraftTextHost, textUi } from './render/text-host';
import { renderCraft } from './server-render';
import { startCraft } from './start';

function deferred() {
  let resolve!: () => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<void>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

let apps = 0;

/** A root component showing what the start work left in `value`. */
function appShowing(value: () => string, ...start: (() => unknown)[]) {
  const App = craftComponent(`StartWaitApp${++apps}`, () => p(value()));
  return {
    providers: [
      provideCraftRootComponent(App),
      ...start.map(provideAppStart),
    ] as const,
  };
}

const hostText = () => document.querySelector('craft-root')!.textContent;

describe('waiting for the start work before the first render', () => {
  let app: CraftAppRef | undefined;

  beforeEach(() => {
    document.body.innerHTML = '<craft-root></craft-root>';
  });

  afterEach(() => {
    app?.destroy();
    app = undefined;
    vi.useRealTimers();
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('mounts once the promise of a start function resolves', async () => {
    const work = deferred();
    let value = 'not seeded';

    app = bootstrapCraft({
      config: appShowing(
        () => value,
        () =>
          work.promise.then(() => {
            value = 'seeded';
          }),
      ),
    });

    expect(hostText()).toBe('');
    work.resolve();
    await app.ready;
    expect(hostText()).toBe('seeded');
  });

  it('mounts only once a returned stream completes', async () => {
    const stream = subject<number>();

    app = bootstrapCraft({
      config: appShowing(
        () => 'ready',
        () => stream,
      ),
    });

    stream.next(1);
    await Promise.resolve();
    expect(hostText()).toBe('');
    stream.complete();
    await app.ready;
    expect(hostText()).toBe('ready');
  });

  it('waits for every start function', async () => {
    const first = deferred();
    const second = deferred();

    app = bootstrapCraft({
      config: appShowing(
        () => 'ready',
        () => first.promise,
        () => second.promise,
      ),
    });

    first.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(hostText()).toBe('');
    second.resolve();
    await app.ready;
    expect(hostText()).toBe('ready');
  });

  it('mounts nothing and cleans up when the start work rejects', async () => {
    const work = deferred();
    const cleaned = vi.fn();
    const failure = new Error('configuration unavailable');

    app = bootstrapCraft({
      config: appShowing(
        () => 'ready',
        () => {
          inject(DestroyRef).onDestroy(cleaned);
          return work.promise;
        },
      ),
    });

    work.reject(failure);
    await expect(app.ready).rejects.toBe(failure);
    expect(hostText()).toBe('');
    expect(cleaned).toHaveBeenCalledOnce();
  });

  it('rejects and cleans up when the mount that follows the wait throws', async () => {
    const work = deferred();
    const cleaned = vi.fn();
    const failure = new Error('render failed');

    app = bootstrapCraft({
      config: appShowing(
        () => {
          throw failure;
        },
        () => {
          inject(DestroyRef).onDestroy(cleaned);
          return work.promise;
        },
      ),
    });

    work.resolve();
    await expect(app.ready).rejects.toBe(failure);
    expect(cleaned).toHaveBeenCalledOnce();
  });

  it('never mounts after destroy, and cleans up once', async () => {
    const work = deferred();
    const cleaned = vi.fn();
    app = bootstrapCraft({
      config: appShowing(
        () => 'ready',
        () => {
          inject(DestroyRef).onDestroy(cleaned);
          return work.promise;
        },
      ),
    });

    app.destroy();
    expect(cleaned).toHaveBeenCalledOnce();
    work.resolve();
    await app.ready;
    app.destroy();
    expect(hostText()).toBe('');
    expect(cleaned).toHaveBeenCalledOnce();
  });

  it('ignores a rejection that comes after destroy', async () => {
    const work = deferred();
    app = bootstrapCraft({
      config: appShowing(
        () => 'ready',
        () => work.promise,
      ),
    });

    app.destroy();
    work.reject(new Error('too late'));
    await expect(app.ready).resolves.toBeUndefined();
    expect(hostText()).toBe('');
  });

  it('resolves ready on destroy even when the start work never ends', async () => {
    app = bootstrapCraft({
      config: appShowing(
        () => 'ready',
        () => new Promise<void>(() => undefined),
      ),
    });

    app.destroy();
    await expect(app.ready).resolves.toBeUndefined();
  });

  it('mounts synchronously when nothing is pending', () => {
    app = bootstrapCraft({
      config: appShowing(
        () => 'ready',
        () => undefined,
        () => () => undefined,
      ),
    });

    expect(hostText()).toBe('ready');
  });

  it('throws synchronously the error of a start function', () => {
    const failure = new Error('broken start');

    expect(() =>
      bootstrapCraft({
        config: appShowing(
          () => 'ready',
          () => {
            throw failure;
          },
        ),
      }),
    ).toThrow(failure);
    expect(hostText()).toBe('');
  });

  it('keeps the server DOM inert during the wait, then hydrates it', async () => {
    const clicked = vi.fn();
    const App = craftComponent('StartWaitHydration', () =>
      button({ click: () => clicked() }, 'go'),
    );
    const rendered = await renderCraft({
      config: { providers: [provideCraftRootComponent(App)] as const },
    });
    document.body.innerHTML = rendered.html;
    const serverButton = document.querySelector('button')!;
    const work = deferred();

    const hydrated = hydrateCraft({
      config: {
        providers: [
          provideCraftRootComponent(App),
          provideAppStart(() => work.promise),
        ] as const,
      },
    });
    app = hydrated;

    expect(document.querySelector('button')).toBe(serverButton);
    serverButton.click();
    expect(clicked).not.toHaveBeenCalled();
    work.resolve();
    await hydrated.ready;
    expect(document.querySelector('button')).toBe(serverButton);
    serverButton.click();
    expect(clicked).toHaveBeenCalledOnce();
    expect(hydrated.mismatches).toEqual([]);
  });

  it('startCraft waits on a fresh render', async () => {
    const work = deferred();

    app = startCraft({
      config: appShowing(
        () => 'ready',
        () => work.promise,
      ),
    });

    expect(hostText()).toBe('');
    work.resolve();
    await app.ready;
    expect(hostText()).toBe('ready');
  });

  it('startCraft waits before hydrating', async () => {
    const clicked = vi.fn();
    const App = craftComponent('StartWaitStartHydration', () =>
      button({ click: () => clicked() }, 'go'),
    );
    const rendered = await renderCraft({
      config: { providers: [provideCraftRootComponent(App)] as const },
    });
    document.body.innerHTML = rendered.html;
    const work = deferred();

    app = startCraft({
      config: {
        providers: [
          provideCraftRootComponent(App),
          provideAppStart(() => work.promise),
        ] as const,
      },
    });

    document.querySelector('button')!.click();
    expect(clicked).not.toHaveBeenCalled();
    work.resolve();
    await app.ready;
    document.querySelector('button')!.click();
    expect(clicked).toHaveBeenCalledOnce();
  });

  it('waits on a custom host too', async () => {
    const host = createCraftTextHost();
    const root = host.createRoot('box');
    const work = deferred();

    const label = craftComponent('StartWaitOnHost', () => textUi.text('ready'));

    app = bootstrapCraftOnHost(label, {
      host,
      root,
      providers: [provideAppStart(() => work.promise)],
    });

    expect(root.children).toHaveLength(0);
    work.resolve();
    await app.ready;
    expect(root.children).not.toHaveLength(0);
  });

  describe('development warning', () => {
    const start = (work: Promise<void>) =>
      bootstrapCraft({
        config: appShowing(
          () => 'ready',
          () => work,
        ),
      });

    beforeEach(() => {
      vi.useFakeTimers();
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    });

    it('says after 10 s that the app is still waiting', async () => {
      app = start(new Promise<void>(() => undefined));

      await vi.advanceTimersByTimeAsync(9_999);
      expect(console.warn).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(console.warn).toHaveBeenCalledOnce();
      expect(console.warn).toHaveBeenCalledWith(
        expect.stringContaining('still waiting for its start work after 10 s'),
      );
    });

    it('stays silent when the wait ends in time', async () => {
      const work = deferred();
      app = start(work.promise);

      work.resolve();
      await app.ready;
      await vi.advanceTimersByTimeAsync(20_000);
      expect(console.warn).not.toHaveBeenCalled();
    });

    it('stays silent when the app is destroyed first', async () => {
      app = start(new Promise<void>(() => undefined));

      app.destroy();
      await vi.advanceTimersByTimeAsync(20_000);
      expect(console.warn).not.toHaveBeenCalled();
    });
  });

  describe('server render', () => {
    it('renders what a stream that completes later has seeded', async () => {
      const stream = subject<number>();
      let value = 'not seeded';

      const rendering = renderCraft({
        config: appShowing(
          () => value,
          () => stream,
        ),
      });
      setTimeout(() => {
        value = 'seeded';
        stream.complete();
      }, 0);

      expect((await rendering).rootHtml).toContain('>seeded<');
    });

    it('counts the start work in the SSR timeout', async () => {
      const cleaned = vi.fn();

      await expect(
        renderCraft({
          config: appShowing(
            () => 'ready',
            () => {
              inject(DestroyRef).onDestroy(cleaned);
              return new Promise<void>(() => undefined);
            },
          ),
          timeoutMs: 20,
        }),
      ).rejects.toThrow('Craft SSR timed out after 20ms.');
      expect(cleaned).toHaveBeenCalledOnce();
    });

    it('stops waiting for the start work when the caller aborts', async () => {
      const caller = new AbortController();
      const reason = new Error('request closed');

      const rendering = renderCraft({
        config: appShowing(
          () => 'ready',
          () => new Promise<void>(() => undefined),
        ),
        signal: caller.signal,
      });
      caller.abort(reason);

      await expect(rendering).rejects.toBe(reason);
    });
  });
});
