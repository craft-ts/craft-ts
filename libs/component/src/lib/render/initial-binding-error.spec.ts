// @vitest-environment jsdom
import {
  createBrowserDomAdapter,
  provideCraftProduction,
} from '@craft-ts/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { craftComponent } from '../component';
import {
  createCraftChildInjector,
  CraftInjector,
  signal,
  ɵCRAFT_INJECTOR_SCOPE,
  ɵEffectScheduler,
} from '../host-runtime';
import { div } from '../hyperscript';
import { mountInterpretedComponentWithOptions } from './interpreter';

const injectors: CraftInjector[] = [];

function rootInjector(name: string): CraftInjector {
  const injector = createCraftChildInjector(
    [
      { provide: ɵCRAFT_INJECTOR_SCOPE, useValue: 'root' },
      provideCraftProduction(),
    ],
    CraftInjector.NULL,
    name,
  );
  injectors.push(injector);
  return injector;
}

function mount(component: ReturnType<typeof craftComponent>, host: Element) {
  const injector = rootInjector(`initial-binding-${injectors.length}`);
  const view = mountInterpretedComponentWithOptions(
    component,
    host,
    injector,
    {},
    { renderer: createBrowserDomAdapter(document) },
  );
  return { view, injector };
}

describe('a binding whose first evaluation throws', () => {
  afterEach(() => {
    for (const injector of injectors.splice(0)) injector.destroy();
  });

  it.each(['attribute', 'style'] as const)(
    'stops a %s binding whose first run throws',
    (kind) => {
      const value = signal(1);
      const failure = new Error('initial binding failed');
      const read = vi.fn(() => {
        value();
        throw failure;
      });
      const App = craftComponent(`InitialBindingFailure${kind}`, () =>
        div(
          kind === 'style'
            ? { style: () => ({ width: read() }) }
            : { title: () => read() },
          'row',
        ),
      );
      const injector = rootInjector(`initial-binding-${kind}`);

      let caught: unknown;
      try {
        mountInterpretedComponentWithOptions(
          App,
          document.createElement('div'),
          injector,
          {},
          { renderer: createBrowserDomAdapter(document) },
        );
      } catch (error) {
        caught = error;
      }

      expect(caught).toBe(failure);
      expect(read).toHaveBeenCalledOnce();
      read.mockClear();
      expect(() => {
        value.set(2);
        injector.get(ɵEffectScheduler).flush();
      }).not.toThrow();
      expect(read).not.toHaveBeenCalled();
    },
  );

  it('stops a component render whose first run throws', () => {
    const value = signal(1);
    const failure = new Error('initial component render failed');
    const read = vi.fn(() => {
      value();
      throw failure;
    });
    const App = craftComponent('InitialComponentRenderFailure', () => {
      read();
      return div('row');
    });
    const injector = rootInjector('initial-component-render');

    expect(() =>
      mountInterpretedComponentWithOptions(
        App,
        document.createElement('div'),
        injector,
        {},
        { renderer: createBrowserDomAdapter(document) },
      ),
    ).toThrow(failure);
    expect(read).toHaveBeenCalledOnce();
    read.mockClear();
    expect(() => {
      value.set(2);
      injector.get(ɵEffectScheduler).flush();
    }).not.toThrow();
    expect(read).not.toHaveBeenCalled();
  });

  it('still propagates later binding failures and stops on destruction', () => {
    const value = signal(1);
    const failure = new Error('later binding failed');
    const read = vi.fn(() => {
      const current = value();
      if (current === 2) throw failure;
      return String(current);
    });
    const App = craftComponent('SubsequentBindingFailure', () =>
      div({ title: () => read() }, 'row'),
    );
    const host = document.createElement('div');
    const { view, injector } = mount(App, host);
    const flush = () => injector.get(ɵEffectScheduler).flush();

    expect(host.firstElementChild?.getAttribute('title')).toBe('1');
    expect(() => {
      value.set(2);
      flush();
    }).toThrow(failure);
    view.destroy();
    read.mockClear();
    value.set(3);
    flush();
    expect(read).not.toHaveBeenCalled();
  });
});
