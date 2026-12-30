// @vitest-environment jsdom
import { startCraft, provideCraftRootComponent } from '@craft-ts/component';
import { provideCraftBrowser } from '@craft-ts/browser';
import { createFakeElementBrowser } from '@craft-ts/browser/testing';
import { describe, expect, it, onTestFinished, vi } from 'vitest';

// #region elements
import {
  dismissable,
  elementSize,
  elementVisibility,
  focusOnMount,
  reachEnd,
  type CraftElementSize,
  type CraftElementVisibility,
} from '@craft-ts/browser/element';
import {
  craftComputed,
  craftMethod,
  craftService,
  state,
  withProviders,
} from '@craft-ts/core';
import { button, craftComponent, div, input, p } from '@craft-ts/component';

const { PanelView, providePanelView } = craftService(
  { name: 'panelView', providedIn: 'toProvide' },
  function* () {
    const width = yield* state('width', 0, function* ({ set }) {
      yield* craftMethod('measure', (size: CraftElementSize) =>
        set(size.width),
      );
    });
    const seen = yield* state('seen', false, function* ({ set }) {
      yield* craftMethod('watch', ({ isVisible }: CraftElementVisibility) =>
        set(isVisible),
      );
    });
    yield* state('rows', 20, function* ({ state, update }) {
      yield* craftMethod('loadMore', () => update((count) => count + 20));
      yield* craftComputed('more', function* () {
        return (yield* state()) < 100;
      });
      yield* craftComputed('label', function* () {
        return `${yield* state()} rows`;
      });
    });
    yield* state('open', true, function* ({ set }) {
      yield* craftMethod('close', () => set(false));
    });
    yield* craftComputed('summary', function* () {
      return `${yield* width()}px, ${(yield* seen()) ? 'in view' : 'hidden'}`;
    });
    yield* craftComputed('menuLabel', () => 'Menu');
  },
);

export const Panel = craftComponent('Panel', () =>
  div([
    input('search', { type: 'search' }).pipe(focusOnMount),
    p({ id: 'summary' }, PanelView.summary)
      .pipe(elementSize({ onElementSize: PanelView.width.measure }))
      .pipe(elementVisibility({ onElementVisibility: PanelView.seen.watch })),
    p({ id: 'rows' }, PanelView.rows.label),
    div({ id: 'end' }).pipe(
      reachEnd({
        reachEndEnabled: PanelView.rows.more,
        onReachEnd: PanelView.rows.loadMore,
      }),
    ),
    div([button('menu', { type: 'button' }, PanelView.menuLabel)]).pipe(
      dismissable({
        dismissEnabled: PanelView.open,
        onDismiss: PanelView.open.close,
      }),
    ),
  ]),
).pipe(withProviders(() => [providePanelView()]));
// #endregion elements

const byId = (id: string) => document.getElementById(id)!;

describe('the element directives example', () => {
  it('follows the size, the visibility and the end of the list', async () => {
    document.body.replaceChildren(document.createElement('craft-root'));
    const browser = createFakeElementBrowser();
    const app = startCraft({
      config: {
        providers: [
          provideCraftRootComponent(Panel),
          ...provideCraftBrowser({ environment: browser.environment }),
        ],
      },
    });
    onTestFinished(() => app.destroy());
    await vi.waitFor(() =>
      expect(browser.resizeObserverCount(byId('summary'))).toBe(1),
    );

    browser.resize(byId('summary'), { width: 320, height: 40 });
    browser.intersect(byId('summary'), true);
    browser.intersect(byId('end'), true);

    await vi.waitFor(() => {
      expect(byId('summary').textContent).toBe('320px, in view');
      expect(byId('rows').textContent).toBe('40 rows');
    });
  });
});
