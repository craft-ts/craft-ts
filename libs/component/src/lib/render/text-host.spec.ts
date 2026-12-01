// @vitest-environment node
import {
  craftComputed,
  craftService,
  CraftHostElementError,
  state,
  craftMethod,
} from '@craft-ts/core';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { ɵcreateCraftApplicationInjector } from '../bootstrap';
import { mountCraftComponentOnHost } from '../bridge';
import { craftComponent } from '../component';
import { forNode } from '../for-node';
import { div } from '../hyperscript';
import type { ComponentTags } from '../template-contract';
import { renderCraftComponentOnTestHost } from '../testing';
import { createCraftTextHost, textUi, ɵcraftTextCellWidth } from './text-host';

const { box, row, text } = textUi;

describe('text host', () => {
  it('draws a service-driven component as text and reacts to keys', async () => {
    const { TaskView, provideTaskView } = craftService(
      { name: 'taskView', providedIn: 'toProvide' },
      function* () {
        const tasks = yield* state(
          'tasks',
          ['Wire the host', 'Ship it'],
          function* () {
            // An insertion exposing nothing.
          },
        );
        const selected = yield* state('selected', 0, function* ({ update }) {
          yield* craftMethod('down', () =>
            update((index) => Math.min(index + 1, 1)),
          );
          yield* craftMethod('up', () =>
            update((index) => Math.max(index - 1, 0)),
          );
        });
        // One line per task, with whether it is the selected one.
        yield* craftComputed('taskLines', function* () {
          const current = yield* selected();
          return (yield* tasks()).map((label, index) => ({
            label,
            selected: index === current,
          }));
        });
      },
    );
    const board = craftComponent(
      'TaskBoard',
      { providers: [provideTaskView()] },
      () =>
        box(
          {
            border: true,
            title: 'Tasks',
            // As for any handler, Craft runs the action the handler returns.
            keydown: (event) =>
              event.key === 'ArrowDown'
                ? TaskView.selected.down()
                : event.key === 'ArrowUp'
                  ? TaskView.selected.up()
                  : undefined,
          },
          [
            forNode(
              TaskView.taskLines,
              { track: (task) => task.label },
              (task) =>
                text(
                  {
                    inverse: function* () {
                      return (yield* task()).selected;
                    },
                  },
                  function* () {
                    return (yield* task()).label;
                  },
                ),
            ),
            row([text('↑↓: move'), text('q: quit')]),
          ],
        ),
    );
    // The tags come from the template's type, the list items' included.
    expectTypeOf<ComponentTags<typeof board>>().toEqualTypeOf<
      'box' | 'row' | 'text'
    >();
    const host = createCraftTextHost();
    const { root, flush, destroy } = await renderCraftComponentOnTestHost(
      board,
      { host },
    );

    expect(host.frame(root)).toEqual([
      '┌ Tasks ───────────┐',
      '│ [Wire the host]  │',
      '│ Ship it          │',
      '│ ↑↓: move q: quit │',
      '└──────────────────┘',
    ]);

    host.press(root, 'ArrowDown');
    await flush();
    expect(host.frame(root).slice(1, 3)).toEqual([
      '│ Wire the host    │',
      '│ [Ship it]        │',
    ]);
    destroy();
  });

  it('refuses an HTML element: the host only shows its own vocabulary', async () => {
    const page = craftComponent('HtmlPage', {}, () => div('Hello'));
    await expect(
      // @ts-expect-error a text host does not show <div>
      renderCraftComponentOnTestHost(page, { host: createCraftTextHost() }),
    ).rejects.toThrow(CraftHostElementError);
    await expect(
      // @ts-expect-error a text host does not show <div>
      renderCraftComponentOnTestHost(page, { host: createCraftTextHost() }),
    ).rejects.toThrow(/cannot show <div>: it shows <box>, <row>, <text>/);
  });

  it('refuses at compile time an HTML child component, and accepts it on a host that shows every tag', async () => {
    const badge = craftComponent('HtmlBadge', {}, () => div('New'));
    const panel = craftComponent('TextPanel', {}, () =>
      box({ title: 'Panel' }, [text('Hello'), badge()]),
    );
    expectTypeOf<ComponentTags<typeof panel>>().toEqualTypeOf<
      'box' | 'text' | 'div'
    >();
    await expect(
      // @ts-expect-error the child component renders a <div>
      renderCraftComponentOnTestHost(panel, { host: createCraftTextHost() }),
    ).rejects.toThrow(/cannot show <div>/);
    // The default test host shows every tag: no vocabulary to check against.
    const { destroy } = await renderCraftComponentOnTestHost(panel);
    destroy();
  });

  it('mounts an app on the host, with the same compile-time check', () => {
    const injector = ɵcreateCraftApplicationInjector({ providers: [] });
    const host = createCraftTextHost();
    const root = host.createRoot();
    const greeting = craftComponent('TextGreeting', {}, () =>
      box({ border: true, title: 'Hi' }, [text('Hello')]),
    );
    const mounted = mountCraftComponentOnHost(greeting, host, root, injector);
    expect(host.frame(root)).toEqual(['┌ Hi ───┐', '│ Hello │', '└───────┘']);
    mounted.destroy();
    expect(host.frame(root)).toEqual([]);

    const page = craftComponent('HtmlAppPage', {}, () => div('Hello'));
    expect(() =>
      // @ts-expect-error a text host does not show <div>
      mountCraftComponentOnHost(page, host, host.createRoot(), injector),
    ).toThrow(CraftHostElementError);
  });

  it('lays out in a given width: a filled box takes it, a long line is cut', async () => {
    const card = craftComponent('WidthCard', {}, () =>
      box({ border: true, fill: true, title: 'Notes' }, [
        text('short'),
        text({ inverse: true }, 'a line far too long for the room'),
        row([text('left'), text('and a long right column')]),
      ]),
    );
    const host = createCraftTextHost();
    const { root, destroy } = await renderCraftComponentOnTestHost(card, {
      host,
    });
    expect(host.frame(root, { columns: 24 })).toEqual([
      '┌ Notes ───────────────┐',
      '│ short                │',
      '│ [a line far too lo…] │',
      '│ left and a long rig… │',
      '└──────────────────────┘',
    ]);
    // Without a width, as wide as the content.
    expect(host.frame(root)[0]).toBe(`┌ Notes ${'─'.repeat(29)}┐`);
    destroy();
  });

  it('counts wide characters as two cells and cuts them whole', async () => {
    expect(['a', '日', '🚀', '\u0301', '✔'].map(ɵcraftTextCellWidth)).toEqual([
      1, 2, 2, 0, 1,
    ]);
    const card = craftComponent('WideCard', {}, () =>
      box({ border: true }, [text('日本語のテキスト'), text('🚀 go')]),
    );
    const host = createCraftTextHost();
    const { root, destroy } = await renderCraftComponentOnTestHost(card, {
      host,
    });
    // 16 cells of text: the box is 16 wide, and lines line up.
    expect(host.frame(root)).toEqual([
      `┌${'─'.repeat(18)}┐`,
      '│ 日本語のテキスト │',
      '│ 🚀 go            │',
      `└${'─'.repeat(18)}┘`,
    ]);
    // In 11 cells, 4 wide characters and `…`: a fifth would straddle the edge.
    expect(host.frame(root, { columns: 11 })[1]).toBe('│ 日本語… │');
    destroy();
  });

  it('scrolls a box with a height only as far as the highlighted line needs', async () => {
    const { ScrollList, provideScrollList } = craftService(
      { name: 'scrollList', providedIn: 'toProvide' },
      function* () {
        yield* state('selected', 4, function* ({ update }) {
          yield* craftMethod('up', () =>
            update((index) => Math.max(index - 1, 0)),
          );
        });
        yield* craftComputed('items', function* () {
          return ['one', 'two', 'three', 'four', 'five', 'six'];
        });
      },
    );
    const list = craftComponent(
      'ScrollingList',
      { providers: [provideScrollList()] },
      function* () {
        const view = yield* ScrollList();
        const selected = yield* view.selected();
        const items = yield* view.items();
        return box(
          {
            border: true,
            height: 3,
            keydown: (event) =>
              event.key === 'ArrowUp' ? ScrollList.selected.up() : undefined,
          },
          [
            forNode(ScrollList.items, { track: (item) => item }, (item) =>
              text(
                {
                  inverse: function* () {
                    return items.indexOf(yield* item()) === selected;
                  },
                },
                function* () {
                  return yield* item();
                },
              ),
            ),
          ],
        );
      },
    );
    const host = createCraftTextHost();
    const { root, flush, destroy } = await renderCraftComponentOnTestHost(
      list,
      { host },
    );
    // `five` starts out of view: scrolled just enough, to the bottom row.
    expect(host.frame(root)).toEqual([
      '┌────────┐',
      '│ three  │',
      '│ four   │',
      '│ [five] │',
      '└─ 3-5/6 ┘',
    ]);
    // Moving inside the view does not scroll it.
    host.press(root, 'ArrowUp');
    await flush();
    host.press(root, 'ArrowUp');
    await flush();
    expect(host.frame(root).slice(1, 4)).toEqual([
      '│ [three] │',
      '│ four    │',
      '│ five    │',
    ]);
    // Past its top edge: one line, not back to the top.
    host.press(root, 'ArrowUp');
    await flush();
    // The box is as wide as what it shows now.
    expect(host.frame(root)).toEqual([
      '┌───────┐',
      '│ [two] │',
      '│ three │',
      '│ four  │',
      '└ 2-4/6 ┘',
    ]);
    destroy();
  });
});
