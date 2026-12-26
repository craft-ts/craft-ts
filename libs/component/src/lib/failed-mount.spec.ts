// @vitest-environment jsdom
import {
  createBrowserDomAdapter,
  craftSignal,
  provideCraftProduction,
} from '@craft-ts/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  craftComponent,
  div,
  forNode,
  ifNode,
  mountCraftComponent,
  p,
  provideCraftRootComponent,
  span,
} from '../index';
import { bootstrapCraft } from './bootstrap';
import {
  createCraftChildInjector,
  CraftInjector,
  DestroyRef,
  inject,
  ɵCRAFT_INJECTOR_SCOPE,
} from './host-runtime';
import { mountInterpretedComponentWithOptions } from './render/interpreter';

/** A mount that throws takes back what it inserted and releases what it built. */
let released: string[] = [];
const injectors: CraftInjector[] = [];

afterEach(() => {
  released = [];
  for (const injector of injectors.splice(0)) injector.destroy();
  document.body.innerHTML = '';
});

function rootInjector(): CraftInjector {
  const injector = createCraftChildInjector(
    [
      { provide: ɵCRAFT_INJECTOR_SCOPE, useValue: 'root' },
      provideCraftProduction(),
    ],
    CraftInjector.NULL,
    'failed-mount',
  );
  injectors.push(injector);
  return injector;
}

/** A host that already shows something of its own. */
function hostElement(): Element {
  const host = document.createElement('section');
  host.innerHTML = '<i>kept</i>';
  document.body.append(host);
  return host;
}

function mountFailing(component: ReturnType<typeof craftComponent>) {
  const host = hostElement();
  expect(() =>
    mountCraftComponent(component as never, host, rootInjector()),
  ).toThrow('boom');
  return host;
}

const Failing = craftComponent('FailedMountFailing', () => {
  throw new Error('boom');
});
const Sibling = craftComponent('FailedMountSibling', () => {
  inject(DestroyRef).onDestroy(() => released.push('Sibling'));
  return p('sibling');
});

describe('a mount that throws', () => {
  it('leaves only what the host already had', () => {
    const host = mountFailing(Failing);
    expect(host.innerHTML).toBe('<i>kept</i>');
  });

  it('takes back the elements around a nested child', () => {
    const App = craftComponent('FailedMountNested', () =>
      div([p('header'), div([Sibling({}), Failing({})]), p('footer')]),
    );
    const host = mountFailing(App);
    expect(host.innerHTML).toBe('<i>kept</i>');
    expect(released).toEqual(['Sibling']);
  });

  it('takes back every root of a fragment', () => {
    const App = craftComponent('FailedMountFragment', () => [
      p('first'),
      Sibling({}),
      Failing({}),
    ]);
    const host = mountFailing(App);
    expect(host.innerHTML).toBe('<i>kept</i>');
    expect(released).toEqual(['Sibling']);
  });

  it('takes back the items of a list', () => {
    let rows = 0;
    const App = craftComponent('FailedMountList', () =>
      div([
        forNode([1, 2, 3], { track: (id) => id }, () =>
          ++rows === 3 ? [Failing({})] : [Sibling({})],
        ),
      ]),
    );
    const host = mountFailing(App);
    expect(host.innerHTML).toBe('<i>kept</i>');
    expect(released).toEqual(['Sibling', 'Sibling']);
  });

  it('takes back the branch of a condition', () => {
    const App = craftComponent('FailedMountCondition', () =>
      ifNode(
        'shown',
        function* () {
          return true;
        },
        () => [p('yes'), Failing({})],
      ),
    );
    const host = mountFailing(App);
    expect(host.innerHTML).toBe('<i>kept</i>');
  });

  it('takes back a text whose first read throws', () => {
    const App = craftComponent('FailedMountText', () =>
      div([
        span('before'),
        p(() => {
          throw new Error('boom');
        }),
      ]),
    );
    const host = mountFailing(App);
    expect(host.innerHTML).toBe('<i>kept</i>');
  });

  it('stops the bindings and the listeners already installed', () => {
    const tick = craftSignal(0);
    let reads = 0;
    let clicks = 0;
    let button: Element | undefined;
    const App = craftComponent('FailedMountBindings', () =>
      div(
        {
          'data-tick': () => {
            reads++;
            return String(tick());
          },
          onClick: () => clicks++,
        },
        [
          span({
            'data-probe': () => {
              button = document.querySelector('[data-tick]') ?? undefined;
              return 'x';
            },
          }),
          Failing({}),
        ],
      ),
    );
    mountFailing(App);
    const before = reads;
    tick.set(1);
    button?.dispatchEvent(new MouseEvent('click'));
    expect(reads).toBe(before);
    expect(clicks).toBe(0);
  });

  it('keeps the error of the mount when a release throws too', () => {
    const BadRelease = craftComponent('FailedMountBadRelease', () => {
      inject(DestroyRef).onDestroy(() => {
        throw new Error('release failed');
      });
      return p('bad');
    });
    const App = craftComponent('FailedMountBadReleaseApp', () =>
      div([BadRelease({}), Failing({})]),
    );
    const reported = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    const host = mountFailing(App);
    expect(host.innerHTML).toBe('<i>kept</i>');
    expect(reported.mock.calls.flat().map(String)).toEqual([
      'Error: release failed',
    ]);
    reported.mockRestore();
  });

  it('cleans the host of bootstrapCraft', () => {
    const host = hostElement();
    const App = craftComponent('FailedMountBootstrap', () => [
      p('header'),
      Failing({}),
    ]);
    expect(() =>
      bootstrapCraft({
        config: { providers: [provideCraftRootComponent(App)] },
        host,
      }),
    ).toThrow('boom');
    expect(host.innerHTML).toBe('<i>kept</i>');
  });

  it('cleans the host of a mount with options', () => {
    const host = hostElement();
    const App = craftComponent('FailedMountOptions', () =>
      div([p('header'), Failing({})]),
    );
    expect(() =>
      mountInterpretedComponentWithOptions(
        App,
        host,
        rootInjector(),
        {},
        { renderer: createBrowserDomAdapter(document) },
      ),
    ).toThrow('boom');
    expect(host.innerHTML).toBe('<i>kept</i>');
  });
});
