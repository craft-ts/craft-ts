// @vitest-environment jsdom
import { startCraft, provideCraftRootComponent } from '@craft-ts/component';
import { provideCraftBrowser } from '@craft-ts/browser';
import { createFakeElementBrowser } from '@craft-ts/browser/testing';
import { describe, expect, it, onTestFinished, vi } from 'vitest';

// #region handler
import { elementSize, type CraftElementSize } from '@craft-ts/browser/element';
import { craftComponent, div, p } from '@craft-ts/component';
import {
  catchTag,
  craftComputed,
  craftException,
  craftGen,
  craftMethod,
  craftService,
  state,
  withProviders,
} from '@craft-ts/core';

// A synchronous program that can fail.
const checkWidth = craftGen(function* ({ width }: CraftElementSize) {
  return width < 200 ? craftException({ _tag: 'TOO_NARROW' }) : width;
});

const { Chart, provideChart } = craftService(
  { name: 'chart', providedIn: 'toProvide' },
  function* () {
    yield* state('narrow', false, function* ({ state, set }) {
      yield* craftMethod('measure', (size: CraftElementSize) =>
        // Handled here: a `catchNode` above would not receive it.
        checkWidth(size).pipe(catchTag('TOO_NARROW', () => set(true))),
      );
      yield* craftComputed('message', function* () {
        return (yield* state()) ? 'Too narrow for the chart' : 'Chart';
      });
    });
  },
);

export const ChartPanel = craftComponent('ChartPanel', () =>
  div({ id: 'chart' }, [p(Chart.narrow.message)]).pipe(
    elementSize({ onElementSize: Chart.narrow.measure }),
  ),
).pipe(withProviders(() => [provideChart()]));
// #endregion handler

describe('a failure raised in a directive handler', () => {
  it('is handled by the handler', async () => {
    document.body.replaceChildren(document.createElement('craft-root'));
    const browser = createFakeElementBrowser();
    const app = startCraft({
      config: {
        providers: [
          provideCraftRootComponent(ChartPanel),
          ...provideCraftBrowser({ environment: browser.environment }),
        ],
      },
    });
    onTestFinished(() => app.destroy());
    const chart = () => document.getElementById('chart')!;
    await vi.waitFor(() =>
      expect(browser.resizeObserverCount(chart())).toBe(1),
    );

    browser.resize(chart(), { width: 100, height: 100 });

    await vi.waitFor(() =>
      expect(chart().textContent).toBe('Too narrow for the chart'),
    );
  });
});
