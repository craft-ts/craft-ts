// @vitest-environment jsdom
import { CraftTestBed } from '@craft-ts/core/testing';
import { setupCraftComponentTemplateTest } from '@craft-ts/component';
import { beforeEach, describe, expect, it } from 'vitest';

// #region item-action
import { button, craftComponent, forNode, li, ul } from '@craft-ts/component';
import {
  craftComputed,
  craftMethod,
  craftService,
  deepYieldable,
  state,
  withProviders,
} from '@craft-ts/core';

const PAGES = [
  { id: 1, label: 'Page 1' },
  { id: 2, label: 'Page 2' },
];

const { PageList, providePageList } = craftService(
  { name: 'PageList', providedIn: 'toProvide' },
  function* () {
    yield* state('current', 1, function* ({ set, state: selected }) {
      // The action takes the id: no Event, no DOM.
      yield* craftMethod('select', (id: number) => set(id));
      yield* craftComputed('pages', function* () {
        const active = yield* selected();
        return PAGES.map((page) => ({ ...page, isActive: page.id === active }));
      });
    });
  },
);

const pages = deepYieldable(PageList.current.pages);

export const Pages = craftComponent('Pages', () =>
  ul(
    forNode(pages, { track: (page) => page.id }, (page) =>
      li(
        button(
          'goToPage',
          {
            type: 'button',
            'aria-current': page.isActive,
            // The item hands its own data to one action: read it, call once.
            *click() {
              yield* PageList.current.select(yield* page.id());
            },
          },
          page.label,
        ),
      ),
    ),
  ),
).pipe(withProviders(() => [providePageList()]));
// #endregion item-action

beforeEach(() => {
  CraftTestBed.resetTestingModule();
});

describe('guide/routing/oxlint-rules.md #item-action', () => {
  it('selects the page of the clicked item', async () => {
    const template = await setupCraftComponentTemplateTest(Pages, {
      inputs: {},
      register: {},
    });
    try {
      const buttons = [...template.nativeElement.querySelectorAll('button')];
      expect(buttons.map((entry) => entry.textContent)).toEqual([
        'Page 1',
        'Page 2',
      ]);
      expect(buttons.map((entry) => entry.ariaCurrent)).toEqual([
        'true',
        'false',
      ]);
      buttons[1]?.click();
      await Promise.resolve();
      expect(buttons.map((entry) => entry.ariaCurrent)).toEqual([
        'false',
        'true',
      ]);
    } finally {
      template.destroy();
    }
  });
});
