// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  craftEffect,
  abstract,
  craftException,
  craftExpose,
  craftService,
  craftSignal,
  DestroyRef,
  query,
  withProviders,
} from '@craft-ts/core';
import { ɵinject as inject } from '@craft-ts/core/internal';
import { catchNode, craftComponent, p } from '../index';
import { renderCraftComponent } from './testing';

describe('what a component body creates belongs to one run of it', () => {
  it('runs an onDestroy callback when the next run replaces its own', async () => {
    const tick = craftSignal(0);
    const released: number[] = [];
    const Probe = craftComponent('BodyDestroy', function* () {
      const run = tick();
      inject(DestroyRef).onDestroy(() => released.push(run));
      return p(String(run));
    });
    const view = await renderCraftComponent(Probe);

    tick.set(1);
    tick.set(2);
    expect(view.nativeElement.textContent).toBe('2');
    expect(released).toEqual([0, 1]);

    view.destroy();
    expect(released).toEqual([0, 1, 2]);
  });

  it('keeps one live effect and one live query, however often it runs', async () => {
    const tick = craftSignal(0);
    const ping = craftSignal(0);
    let effects = 0;
    let loads = 0;
    const Probe = craftComponent('BodyPrimitives', function* () {
      const run = tick();
      yield* craftEffect('bodyEffect', () => {
        ping();
        effects += 1;
      });
      yield* query('bodyQuery', {
        params: () => ({ ping: ping() }),
        loader: async () => {
          loads += 1;
          return { loads };
        },
      });
      return p(String(run));
    });
    const view = await renderCraftComponent(Probe);
    for (const next of [1, 2, 3, 4]) tick.set(next);
    await view.flush();

    effects = 0;
    loads = 0;
    ping.set(1);
    await view.flush();
    expect({ effects, loads }).toEqual({ effects: 1, loads: 1 });
    view.destroy();
  });

  it('does the same for a component composed with catchNode', async () => {
    const tick = craftSignal(0);
    const released: number[] = [];
    // A provider that may fail is what gives the component a code to catch.
    const negative = craftException({ _tag: 'NEGATIVE' });
    const { provideBodySign } = craftService(
      { name: 'bodySign', providedIn: 'abstract' },
      abstract<string | typeof negative>(),
    );
    const Probe = craftComponent('BodyComposed', function* () {
      const run = tick();
      inject(DestroyRef).onDestroy(() => released.push(run));
      return p(String(run));
    })
      .pipe(withProviders(() => [provideBodySign(() => 'positive')]))
      .pipe(catchNode.exhaustive({ NEGATIVE: () => p('negative') }));
    const view = await renderCraftComponent(Probe);
    tick.set(1);
    expect(view.nativeElement.textContent).toBe('1');
    expect(released).toEqual([0]);
    view.destroy();
    expect(released).toEqual([0, 1]);
  });

  it('keeps the services the body yields from one run to the next', async () => {
    const tick = craftSignal(0);
    let built = 0;
    let destroyed = 0;
    const { BodyView, provideBodyView } = craftService(
      { name: 'bodyView', providedIn: 'toProvide' },
      function* () {
        built += 1;
        inject(DestroyRef).onDestroy(() => {
          destroyed += 1;
        });
        yield* craftExpose('ready', true);
      },
    );
    const Probe = craftComponent('BodyService', function* () {
      yield* BodyView();
      return p(String(tick()));
    }).pipe(withProviders(() => [provideBodyView()]));
    const view = await renderCraftComponent(Probe);
    tick.set(1);
    tick.set(2);
    expect({ built, destroyed }).toEqual({ built: 1, destroyed: 0 });
    view.destroy();
    expect({ built, destroyed }).toEqual({ built: 1, destroyed: 1 });
  });

  it('releases a run that failed once the next one succeeds', async () => {
    const tick = craftSignal(0);
    const released: number[] = [];
    const Probe = craftComponent('BodyFailure', function* () {
      const run = tick();
      inject(DestroyRef).onDestroy(() => released.push(run));
      if (run === 1) throw new Error('boom');
      return p(String(run));
    });
    const view = await renderCraftComponent(Probe);
    try {
      tick.set(1);
    } catch {
      // The failure surfaces where the signal was written.
    }
    expect(view.nativeElement.textContent).toBe('0');
    expect(released).toEqual([]);
    tick.set(2);
    expect(view.nativeElement.textContent).toBe('2');
    expect(released).toEqual([0, 1]);
    view.destroy();
  });
});
