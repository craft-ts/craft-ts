// @vitest-environment jsdom
import { craftRoutes, pathParams, provideCraftRouter } from '@craft-ts/core';
import { ɵinjectCraftRouterRuntime } from '@craft-ts/core/internal';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  button,
  craftComponent,
  CraftRouterOutlet,
  div,
  p,
  provideCraftRootComponent,
  renderCraft,
} from '../index';
import { runInCraftContext } from './host-runtime';
import { renderCraftComponent } from './testing';

const name = pathParams('name');

const Person = craftComponent('EncodingPerson', function* () {
  const person = yield* name();
  return div([
    p(person.value),
    button(
      'rename',
      { type: 'button', click: () => person.set('é / ?#%') },
      'rename',
    ),
  ]);
});
const Menu = craftComponent('EncodingMenu', () => p('menu'));

function routes() {
  const { encodingRoutes } = craftRoutes('encoding', [
    { path: '', component: Menu },
    { path: 'café', component: Menu },
    { path: 'people/:name', component: Person, pathParams: { name } },
    { path: 'old/:name', redirectTo: '/people/:name' },
  ]);
  return encodingRoutes.toRoutes();
}

let destroy: (() => void) | undefined;
beforeEach(() => window.history.replaceState(null, '', '/'));
afterEach(() => {
  destroy?.();
  destroy = undefined;
});

async function open(url: string) {
  window.history.replaceState(null, '', url);
  const view = await renderCraftComponent(CraftRouterOutlet as never, {
    providers: provideCraftRouter(routes() as never) as never,
  });
  destroy = () => view.destroy();
  const router = runInCraftContext(
    view.injector,
    () => ɵinjectCraftRouterRuntime()!,
  ) as unknown as {
    url: string;
    navigate(input: object): Promise<unknown>;
    navigateByUrl(url: string): Promise<unknown>;
    createUrlTree(input: object): { toString(): string };
    isActive(tree: unknown): boolean;
  };
  const settle = async () => {
    await new Promise((resolve) => setTimeout(resolve, 10));
    await view.flush();
  };
  await settle();
  return {
    router,
    settle,
    text: () => view.element.querySelector('p')?.textContent,
    rename: () => view.element.querySelector('button')!.click(),
  };
}

const value = 'a b/c?d#e%20é';
const written = '/people/' + 'a%20b%2Fc%3Fd%23e%2520%C3%A9';

describe('path parameters in the address', () => {
  it('are encoded when written and decoded once when read', async () => {
    const app = await open('/');
    await app.router.navigate({ to: 'people/:name', params: { name: value } });
    await app.settle();
    expect(app.router.url).toBe(written);
    expect(window.location.pathname).toBe(written);
    expect(app.text()).toBe(value);
  });

  it('are decoded from the address the browser opens', async () => {
    const app = await open('/people/caf%C3%A9%2Fbar');
    expect(app.text()).toBe('café/bar');
  });

  it('are encoded by pathParams.set', async () => {
    const app = await open('/people/x');
    app.rename();
    await app.settle();
    expect(window.location.pathname).toBe('/people/%C3%A9%20%2F%20%3F%23%25');
    expect(app.text()).toBe('é / ?#%');
  });

  it('are encoded once through a redirection', async () => {
    const app = await open('/old/a%20b%2Fc');
    expect(app.router.url).toBe('/people/a%20b%2Fc');
    expect(app.text()).toBe('a b/c');
  });

  it('keeps a malformed escape as written', async () => {
    const app = await open('/people/100%');
    expect(app.text()).toBe('100%');
  });
});

describe('a static segment with a non ASCII character', () => {
  it('matches the address as the browser encodes it', async () => {
    const app = await open('/caf%C3%A9');
    expect(app.text()).toBe('menu');
    expect(app.router.isActive(app.router.createUrlTree({ to: 'café' }))).toBe(
      true,
    );
  });

  it('is written encoded, and active under both spellings', async () => {
    const app = await open('/');
    await app.router.navigate({ to: 'café' });
    await app.settle();
    expect(app.router.url).toBe('/caf%C3%A9');
    await app.router.navigateByUrl('/café');
    await app.settle();
    expect(app.text()).toBe('menu');
    expect(app.router.isActive(app.router.createUrlTree({ to: 'café' }))).toBe(
      true,
    );
  });
});

describe('server rendering', () => {
  it('reads the decoded parameter of the request', async () => {
    const App = craftComponent('EncodingApp', () => div([CraftRouterOutlet()]));
    const { rootHtml } = await renderCraft({
      config: {
        providers: [
          provideCraftRootComponent(App),
          provideCraftRouter(routes() as never),
        ],
      },
      url: '/people/ren%C3%A9%20x',
    });
    expect(rootHtml).toContain('rené x');
  });
});
