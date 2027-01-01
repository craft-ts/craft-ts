// @vitest-environment jsdom
import {
  craftException,
  craftExceptionHandler,
  craftRoutes,
  craftUse,
  provideCraftRouter,
} from '@craft-ts/core';
import {
  ɵCraftErrorHandler,
  ɵinjectCraftRouterRuntime,
} from '@craft-ts/core/internal';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { craftComponent, CraftRouterOutlet, div, p } from '../index';
import { DestroyRef, inject, runInCraftContext, signal } from './host-runtime';
import { renderCraftComponent } from './testing';

/**
 * An error handler of the application that throws changes nothing of what
 * follows an error, and what it threw is still reported.
 */

let count = 0;
function compile(...routes: object[]) {
  const name = `th${count++}`;
  const compiled = craftRoutes(name, routes as never) as unknown as Record<
    string,
    { toRoutes(): object[] }
  >;
  return compiled[`${name}Routes`]!.toRoutes();
}
const page = (text: string) =>
  craftComponent(`Th${count++}`, function* () {
    return p(text);
  });
/** A page whose cleanup fails. */
const failing = () =>
  craftComponent(`ThBad${count++}`, function* () {
    inject(DestroyRef).onDestroy(() => {
      throw new Error('cleanup broke');
    });
    return p('BAD');
  });

let end: (() => void) | undefined;
afterEach(() => {
  end?.();
  end = undefined;
});

/** Renders with a handler that throws, and collects what reaches the page. */
async function render(component: unknown, providers: unknown[] = []) {
  const handled = vi.fn((_error: unknown) => {
    throw new Error('handler broke');
  });
  const reported = vi.fn();
  vi.stubGlobal('reportError', reported);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const rendered = await renderCraftComponent(component as never, {
    providers: [
      ...providers,
      { provide: ɵCraftErrorHandler, useValue: { handleError: handled } },
    ] as never,
  });
  end = () => {
    rendered.destroy();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  };
  const settle = async () => {
    for (let turn = 0; turn < 60; turn++) {
      await new Promise((resolve) => setTimeout(resolve));
      await rendered.flush();
    }
  };
  await settle();
  return {
    rendered,
    handled,
    settle,
    reported: () => reported.mock.calls.map(([error]) => error.message),
  };
}

async function mount(...routes: object[]) {
  window.history.replaceState(null, '', '/start');
  const app = await render(CraftRouterOutlet, [
    provideCraftRouter(
      compile({ path: 'start', component: page('START') }, ...routes) as never,
    ),
  ]);
  const router = runInCraftContext(
    app.rendered.injector,
    () => ɵinjectCraftRouterRuntime()!,
  );
  return {
    ...app,
    async go(url: string) {
      let answer: boolean | undefined;
      void router.navigateByUrl(url).then((value) => (answer = value));
      await app.settle();
      return answer;
    },
    screen: () => app.rendered.element.textContent,
  };
}

const redirecting = (path: string, to: string) => ({
  path,
  component: page('HOP'),
  canActivate: function* () {
    return craftException({ _tag: 'Denied' as const });
  },
  handleExceptions: {
    Denied: craftExceptionHandler(function* ({ redirectUrl }) {
      return redirectUrl(to);
    }),
  },
});

describe('an error handler that throws', () => {
  it('after a guard that threw, the navigation fails and the screen is empty', async () => {
    const app = await mount({
      path: 'boom',
      component: page('BOOM'),
      canActivate: function* () {
        throw new Error('guard broke');
      },
    });
    expect(await app.go('/boom')).toBe(false);
    expect(app.screen()).toBe('');
    expect(app.reported()).toEqual(['handler broke']);
  });

  it('after a redirect loop, the navigation fails', async () => {
    const app = await mount(redirecting('x', '/y'), redirecting('y', '/x'));
    expect(await app.go('/x')).toBe(false);
    expect(app.screen()).toBe('');
    expect(app.reported()).toEqual(['handler broke']);
  });

  it.each([
    ['judging again throws', false],
    ['the cleanup of a judgement fails', true],
  ] as const)(
    'does not throw on whoever writes what a live guard reads, when %s',
    async (_, cleanup) => {
      const allowed = signal(true);
      let runs = 0;
      const app = await mount({
        path: 'live',
        component: page('LIVE'),
        canActivate: function* () {
          const run = ++runs;
          inject(DestroyRef).onDestroy(() => {
            if (cleanup && run === 2) throw new Error('cleanup broke');
          });
          if (allowed() || cleanup) return true;
          throw new Error('guard broke');
        },
      });
      await app.go('/live');
      const write = async (value: boolean) => {
        allowed.set(value);
        await app.settle();
      };
      await write(false);
      if (cleanup) await write(true);
      expect(app.handled).toHaveBeenCalled();
      expect(app.reported()).toContain('handler broke');
    },
  );

  it('does not throw on whoever removes what fails to clean up', async () => {
    const on = signal(true);
    const Bad = failing();
    const Host = craftComponent(`ThHost${count++}`, function* () {
      const shown = craftUse(on());
      return div([shown ? Bad({} as never) : p('off'), p(' tail')]);
    } as never);
    const app = await render(Host);
    on.set(false);
    await app.settle();
    expect(app.rendered.element.textContent).toBe('off tail');
    expect(app.handled).toHaveBeenCalledTimes(1);
    expect(app.reported()).toEqual(['handler broke']);
  });
});
