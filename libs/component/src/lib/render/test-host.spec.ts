// @vitest-environment node
import {
  craftService,
  markYieldableValue,
  provideCraftHost,
  state,
  type CraftHost,
  craftMethod,
} from '@craft-ts/core';
import { ɵcraftTestProviders } from '@craft-ts/core/internal';
import { describe, expect, expectTypeOf, it, vi } from 'vitest';
import { craftComponent } from '../component';
import { deferNode } from '../defer-node';
import { forNode } from '../for-node';
import {
  createCraftChildInjector,
  CraftInjector,
  signal,
  ɵEffectScheduler,
  ɵCRAFT_INJECTOR_SCOPE,
} from '../host-runtime';
import { button, dialog, div, li, p, span, ul } from '../hyperscript';
import { ifNode } from '../if-node';
import { portalNode } from '../portal-node';
import { renderCraftComponentOnTestHost } from '../testing';
import { mountInterpretedComponentTemplate } from './interpreter';
import type { Input } from '../types';
import {
  createCraftTestHost,
  craftTestFind,
  craftTestFindAll,
  craftTestMarkup,
  craftTestText,
} from './test-host';

describe('test host', () => {
  it('runs without a DOM', () => {
    expect(typeof document).toBe('undefined');
    expect(typeof window).toBe('undefined');
  });

  it('renders elements, attributes and reactive text as plain objects', async () => {
    const name = signal('Ada');
    const greeting = craftComponent('Greeting', {}, () =>
      div({ class: 'greeting', title: 'hello' }, [p(() => `Hello ${name()}`)]),
    );
    const { root, flush, destroy } =
      await renderCraftComponentOnTestHost(greeting);

    const paragraph = craftTestFind(root, 'p');
    expect(craftTestText(root)).toBe('Hello Ada');
    expect(craftTestFind(root, 'div')?.attributes.get('title')).toBe('hello');

    name.set('Grace');
    await flush();

    expect(craftTestText(root)).toBe('Hello Grace');
    // A reactive text patches its node: the paragraph is the same object.
    expect(craftTestFind(root, 'p')).toBe(paragraph);
    destroy();
    expect(craftTestText(root)).toBe('');
  });

  it('dispatches events through the host and patches only the text', async () => {
    const count = signal(0);
    const counter = craftComponent('Counter', {}, () =>
      div([
        span(() => String(count())),
        button({ click: () => count.update((value) => value + 1) }, '+'),
      ]),
    );
    const { root, host, flush, destroy } =
      await renderCraftComponentOnTestHost(counter);

    host.operations.clear();
    const plus = craftTestFind(root, 'button')!;
    host.fire(plus, 'click');
    await flush();

    expect(craftTestText(craftTestFind(root, 'span')!)).toBe('1');
    // Nothing was created or moved: the click only rewrote one text node.
    expect(Object.fromEntries(host.operations)).toEqual({ setText: 1 });
    destroy();
  });

  it('bubbles events to the parents and honours stopPropagation', async () => {
    const seen: string[] = [];
    const nested = craftComponent('Nested', {}, () =>
      div({ click: () => seen.push('outer') }, [
        button({ click: () => seen.push('inner') }, 'bubble'),
        button(
          {
            click: (event: Event) => {
              event.stopPropagation();
              seen.push('stopped');
            },
          },
          'stop',
        ),
      ]),
    );
    const { root, host, destroy } =
      await renderCraftComponentOnTestHost(nested);
    const [bubble, stop] = craftTestFindAll(root, 'button');

    host.fire(bubble!, 'click');
    host.fire(stop!, 'click');

    expect(seen).toEqual(['inner', 'outer', 'stopped']);
    destroy();
  });

  it('shows and hides an ifNode branch between anchors', async () => {
    const open = signal(false);
    const isOpen = markYieldableValue(() => open(), 'isOpen');
    const panel = craftComponent('Panel', {}, () =>
      div([ifNode(isOpen, () => p('content'))]),
    );
    const { root, flush, destroy } =
      await renderCraftComponentOnTestHost(panel);

    expect(craftTestMarkup(root)).toBe(
      '<craft-root><div data-craft-root="Panel"></div></craft-root>',
    );

    open.set(true);
    await flush();
    expect(craftTestMarkup(root)).toBe(
      '<craft-root><div data-craft-root="Panel"><p>content</p></div></craft-root>',
    );

    open.set(false);
    await flush();
    expect(craftTestMarkup(root)).toBe(
      '<craft-root><div data-craft-root="Panel"></div></craft-root>',
    );
    destroy();
  });

  it('reorders a keyed forNode by moving the same nodes', async () => {
    const items = signal([
      { id: 'a', label: 'A' },
      { id: 'b', label: 'B' },
      { id: 'c', label: 'C' },
    ]);
    const list = craftComponent('List', {}, () =>
      ul(
        forNode(items, { track: (item) => item.id }, (item) =>
          li(function* () {
            return (yield* item()).label;
          }),
        ),
      ),
    );
    const { root, host, flush, destroy } =
      await renderCraftComponentOnTestHost(list);
    const [a, b, c] = craftTestFindAll(root, 'li');
    expect(craftTestText(root)).toBe('ABC');

    host.operations.clear();
    items.set([...items()].reverse());
    await flush();

    expect(craftTestText(root)).toBe('CBA');
    expect(craftTestFindAll(root, 'li')).toEqual([c, b, a]);
    expect(host.operations.get('createElement') ?? 0).toBe(0);

    items.set([{ id: 'b', label: 'B' }]);
    await flush();
    expect(craftTestFindAll(root, 'li')).toEqual([b]);
    destroy();
  });

  it('mounts a child component with its props', async () => {
    const badge = craftComponent(
      'Badge',
      {},
      function* (inputs: { readonly label: Input<string> }) {
        return span({ class: 'badge' }, function* () {
          return yield* inputs.label();
        });
      },
    );
    const label = signal('new');
    const card = craftComponent('Card', {}, () =>
      div([
        badge({
          label: function* () {
            return label();
          },
        }),
      ]),
    );
    const { root, flush, destroy } = await renderCraftComponentOnTestHost(card);
    expect(craftTestMarkup(root)).toBe(
      '<craft-root><div data-craft-root="Card">' +
        '<span class="badge" data-craft-root="Badge">new</span>' +
        '</div></craft-root>',
    );

    label.set('old');
    await flush();
    expect(craftTestText(root)).toBe('old');
    destroy();
  });

  it('runs a service-driven component: state, shortcuts, ifNode and bound props', async () => {
    const { CounterView, provideCounterView } = craftService(
      { name: 'counterView', providedIn: 'toProvide' },
      function* () {
        yield* state('count', 0, function* ({ update }) {
          yield* craftMethod('addOne', () => update((value) => value + 1));
        });
        yield* state('isLocked', false, function* ({ set }) {
          yield* craftMethod('lock', () => set(true));
        });
      },
    );
    const counter = craftComponent(
      'ServiceCounter',
      { providers: [provideCounterView()] },
      () =>
        div([
          span(function* () {
            return String(yield* CounterView.count());
          }),
          button(
            'add',
            { disabled: CounterView.isLocked, click: CounterView.count.addOne },
            '+1',
          ),
          button('lock', { click: CounterView.isLocked.lock }, [
            ifNode(
              CounterView.isLocked,
              () => 'Locked',
              () => 'Lock',
            ),
          ]),
        ]),
    );
    const { root, host, flush, destroy } =
      await renderCraftComponentOnTestHost(counter);
    const [add, lock] = craftTestFindAll(root, 'button');

    host.fire(add!, 'click');
    host.fire(add!, 'click');
    await flush();
    expect(craftTestText(craftTestFind(root, 'span')!)).toBe('2');
    expect(add!.properties.get('disabled')).toBeFalsy();

    host.fire(lock!, 'click');
    await flush();
    expect(craftTestText(lock!)).toBe('Locked');
    expect(
      add!.properties.get('disabled') ?? add!.attributes.has('disabled'),
    ).toBeTruthy();
    destroy();
  });

  describe('capabilities', () => {
    it.each(['idle', 'viewport'] as const)(
      'loads a deferNode on %s when the test says so, not before',
      async (trigger) => {
        const loader = vi.fn(async () => 'Loaded');
        const lazy = craftComponent(`Lazy_${trigger}`, {}, () =>
          div([
            deferNode(loader, {
              trigger,
              resolve: (value) => p({ class: 'loaded' }, value),
              placeholder: () => span({ class: 'placeholder' }, 'Later'),
            }),
          ]),
        );
        const { root, host, flush, destroy } =
          await renderCraftComponentOnTestHost(lazy);

        expect(craftTestText(root)).toBe('Later');
        expect(loader).not.toHaveBeenCalled();

        if (trigger === 'idle') host.idle();
        else host.reveal(craftTestFind(root, 'span')!);
        await vi.waitFor(async () => {
          await flush();
          expect(craftTestText(root)).toBe('Loaded');
        });
        expect(loader).toHaveBeenCalledTimes(1);
        destroy();
      },
    );

    it('loads a deferNode on interaction through the host events', async () => {
      const loader = vi.fn(async () => 'Opened');
      const lazy = craftComponent('LazyInteraction', {}, () =>
        div([
          deferNode(loader, {
            trigger: 'interaction',
            resolve: (value) => p(value),
            placeholder: () => span('Open'),
          }),
        ]),
      );
      const { root, host, flush, destroy } =
        await renderCraftComponentOnTestHost(lazy);
      const placeholder = craftTestFind(root, 'span')!;
      // A non-interactive placeholder is made reachable by keyboard.
      expect(placeholder.attributes.get('tabindex')).toBe('0');
      expect(placeholder.attributes.get('role')).toBe('button');

      host.fire(placeholder, 'keydown', { key: 'a' });
      expect(loader).not.toHaveBeenCalled();
      host.fire(placeholder, 'keydown', { key: 'Enter' });
      await vi.waitFor(async () => {
        await flush();
        expect(craftTestText(root)).toBe('Opened');
      });
      destroy();
    });

    it('renders a portal into the host body and takes it back on destroy', async () => {
      const open = signal(true);
      const isOpen = markYieldableValue(() => open(), 'isOpen');
      const menu = craftComponent('PortalMenu', {}, () =>
        div({ class: 'anchor' }, [
          ifNode(isOpen, () => portalNode('body', ul([li('First')]))),
        ]),
      );
      const { root, host, flush, destroy } =
        await renderCraftComponentOnTestHost(menu);

      expect(craftTestText(root)).toBe('');
      expect(craftTestMarkup(host.body)).toBe(
        '<body><ul><li>First</li></ul></body>',
      );

      open.set(false);
      await flush();
      expect(craftTestMarkup(host.body)).toBe('<body></body>');
      destroy();
    });

    it('writes inline styles through the host and removes a cleared one', async () => {
      const color = signal<string | null>('red');
      const swatch = craftComponent('Swatch', {}, () =>
        div({ style: () => ({ color: color(), '--gap': '4px' }) }, 'swatch'),
      );
      const { root, flush, destroy } =
        await renderCraftComponentOnTestHost(swatch);
      const box = craftTestFind(root, 'div')!;
      expect(Object.fromEntries(box.styles)).toEqual({
        color: 'red',
        '--gap': '4px',
      });

      color.set(null);
      await flush();
      expect(Object.fromEntries(box.styles)).toEqual({ '--gap': '4px' });
      destroy();
    });

    it('opens a dialog modally and closes it on cancel, calling onClose once', async () => {
      const closes: string[] = [];
      const open = signal(true);
      const modal = craftComponent('TestModal', {}, () =>
        dialog(
          {
            open: () => open(),
            label: 'Search',
            onClose: (event: Event) => closes.push(event.type),
          },
          [p('Inside')],
        ),
      );
      const { root, host, flush, destroy } =
        await renderCraftComponentOnTestHost(modal);
      const node = craftTestFind(root, 'dialog')!;

      expect(host.dialog!.isModal(node)).toBe(true);
      expect(node.attributes.get('role')).toBe('dialog');
      expect(node.attributes.get('aria-modal')).toBe('true');
      expect(node.attributes.get('aria-label')).toBe('Search');

      // Escape: the host fires `cancel`, Craft closes the dialog, which fires
      // `close`: `onClose` runs once, for the closing.
      const { defaultPrevented } = host.fire(node, 'cancel');
      expect(defaultPrevented).toBe(true);
      expect(host.dialog!.isOpen(node)).toBe(false);
      expect(closes).toEqual(['close']);

      await flush();
      destroy();
    });
  });

  it('finds a template locator by walking the host tree', () => {
    const host = createCraftTestHost();
    const injector = createCraftChildInjector(
      [
        { provide: ɵCRAFT_INJECTOR_SCOPE, useValue: 'root' },
        ...ɵcraftTestProviders(),
        provideCraftHost(host),
      ],
      CraftInjector.NULL as CraftInjector,
      'TestHostLocator',
    );
    const toolbar = craftComponent('LocatorToolbar', {}, () =>
      div([
        button({ class: 'action primary', 'data-id': 'save' }, 'Save'),
        button({ class: 'action', 'data-id': 'cancel' }, 'Cancel'),
      ]),
    );
    const root = host.createRoot();
    const mounted = mountInterpretedComponentTemplate(
      toolbar,
      root as unknown as Element,
      injector,
      {},
    );
    injector.get(ɵEffectScheduler).flush();

    const save = mounted.locator('button', { class: 'primary' });
    expect(craftTestText(save as never)).toBe('Save');
    expect(mounted.locator('button', { 'data-id': 'cancel' })).toBe(
      craftTestFindAll(root, 'button')[1],
    );
    expect(() => mounted.locator('button', { class: 'action' })).toThrow(
      /expected exactly one matching element, found 2/,
    );
    mounted.destroy();
    injector.destroy();
  });
});

describe('the host contract', () => {
  it('takes objects as nodes, not ids', () => {
    // The interpreter keys what it remembers about a node in `WeakMap`s.
    // @ts-expect-error -- a number is not an object.
    type _NumberHost = CraftHost<number>;
    // @ts-expect-error -- nor is a string.
    type _StringHost = CraftHost<string>;
    type ObjectHost = CraftHost<{ readonly id: number }>;
    expectTypeOf<ObjectHost['createText']>().toBeFunction();
  });
});
