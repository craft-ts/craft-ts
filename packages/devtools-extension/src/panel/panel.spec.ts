import { afterEach, describe, expect, it } from 'vitest';
import { startPageAgent } from '../page/page-agent';
import type { PanelInbound, PanelMessage } from '../shared/protocol';
import { readPageMessage } from '../shared/protocol';
import { cartPrimitives, createFakeHook } from '../testing/fake-hook';
import { createFakeWindow, settle } from '../testing/fakes';
import {
  buildTree,
  TIMELINE_LIMIT,
  reducePanel,
  initialPanelState,
} from './model';
import { startPanel, type PanelHandlers } from './panel';

/**
 * The panel over a fake bridge: a page agent reads a fake hook in a fake
 * window, and its messages reach the panel as the service worker would pass
 * them on.
 */
async function openPanel() {
  const own = createFakeWindow();
  const fake = createFakeHook(cartPrimitives(1, 'loading'));
  fake.installOn(own);
  const root = document.createElement('div');
  document.body.replaceChildren(root);
  let handlers: PanelHandlers | undefined;
  const sent: PanelMessage[] = [];
  const panel = startPanel(
    root,
    (given) => {
      handlers = given;
      given.onStatus('connected');
      return { send: (message) => sent.push(message), close: () => undefined };
    },
    (render) => render(),
  );
  own.addEventListener('message', (event) => {
    const message = readPageMessage((event as MessageEvent).data);
    if (message) handlers!.onMessage(message);
  });
  const stopAgent = startPageAgent(own, {
    pollMs: 60_000,
    debounceMs: 1,
    now: () => 0,
  });
  own.postMessage(
    { source: 'craft-ts-devtools-extension', type: 'connect' },
    '*',
  );
  await settle(10);

  const q = <E extends Element = HTMLElement>(selector: string) => [
    ...root.querySelectorAll<E>(selector),
  ];
  const row = (name: string) =>
    q('[data-role="tree-row"]').find(
      (element) => element.querySelector('.name')?.textContent === name,
    );
  return {
    root,
    fake,
    panel,
    sent,
    q,
    row,
    receive: (message: PanelInbound) => handlers!.onMessage(message),
    text: (role: string) =>
      root.querySelector(`[data-role="${role}"]`)?.textContent ?? '',
    stop: () => {
      stopAgent();
      panel.close();
    },
  };
}

describe('the CraftTS panel', () => {
  let current: Awaited<ReturnType<typeof openPanel>> | undefined;
  afterEach(() => {
    current?.stop();
    current = undefined;
  });

  it('shows services, components and their primitives with current values', async () => {
    current = await openPanel();
    const { row, q } = current;

    expect(
      q('[data-role="tree-row"]').map((element) => element.dataset['key']),
    ).toEqual([
      'component:Checkout#2',
      'component:Checkout#2 / mutation:pay',
      'component:Checkout#2 / query:products',
      'service:Cart#1',
      'service:Cart#1 / state:count',
      'service:Cart#1 / state:count / computed:isOdd',
      'service:Cart#1 / state:count / method:add',
    ]);
    expect(
      row('count')?.querySelector('[data-role="preview"]')?.textContent,
    ).toBe('1');
    expect(
      row('isOdd')?.querySelector('[data-role="preview"]')?.textContent,
    ).toBe('true');
    expect(
      row('products')?.querySelector('[data-role="status-pill"]')?.textContent,
    ).toBe('loading');
    // A method holds no value.
    expect(row('add')?.querySelector('[data-role="preview"]')).toBeNull();
    expect(current.text('status')).toBe('');
  });

  it('updates live and records the timeline', async () => {
    current = await openPanel();
    current.fake.set(cartPrimitives(2, 'resolved'));
    await settle(10);

    expect(
      current.row('count')?.querySelector('[data-role="preview"]')?.textContent,
    ).toBe('2');
    const events = current
      .q('[data-role="event"]')
      .map((element) => element.textContent);
    expect(
      events.some(
        (text) =>
          text.includes('products') && text.includes('loading → resolved'),
      ),
    ).toBe(true);
    expect(
      events.some((text) => text.includes('count') && text.includes('changed')),
    ).toBe(true);
  });

  it('details a selection: owners, value, owned primitives, resources and activity', async () => {
    current = await openPanel();
    current.row('count')!.click();
    expect(current.text('detail-title')).toContain('count');
    expect(current.text('owners')).toBe('service:Cart#1');
    expect(current.text('value')).toBe('1');
    expect(current.text('address')).toBe('service:Cart#1 / state:count#1');
    expect(current.text('owned')).toContain('isOdd');
    expect(current.text('owned')).toContain('add');

    current.fake.set(cartPrimitives(2, 'resolved'));
    await settle(10);
    // The value follows the page while the selection stays.
    expect(current.text('value')).toBe('2');
    expect(current.text('recent')).toContain('count changed 2');

    current.row('Checkout#2')!.click();
    expect(current.text('resources')).toContain('products');
    expect(current.text('resources')).toContain('resolved');
    expect(current.text('resources')).toContain('pay');
    expect(current.text('recent')).toContain('loading → resolved');

    // An owner link selects the owner.
    current.row('count')!.click();
    current.q<HTMLButtonElement>('[data-role="owners"] button')[0]!.click();
    expect(current.text('detail-title')).toContain('Cart#1');
  });

  it('renders values as text, never as markup', async () => {
    current = await openPanel();
    const primitives = cartPrimitives(1);
    primitives[0] = {
      ...primitives[0]!,
      name: '<img src=x onerror=alert(1)>',
      value: '<b>bold</b>',
    };
    current.fake.set(primitives);
    await settle(10);
    expect(current.root.querySelector('img')).toBeNull();
    expect(current.root.querySelector('b')).toBeNull();
    expect(current.root.textContent).toContain('"<b>bold</b>"');
  });

  it('filters, collapses and clears the timeline', async () => {
    current = await openPanel();
    const filter = current.root.querySelector<HTMLInputElement>(
      '[data-role="filter"]',
    )!;
    filter.value = 'odd';
    filter.dispatchEvent(new Event('input'));
    expect(
      current.q('[data-role="tree-row"]').map((row) => row.dataset['key']),
    ).toEqual([
      'service:Cart#1',
      'service:Cart#1 / state:count',
      'service:Cart#1 / state:count / computed:isOdd',
    ]);
    filter.value = '';
    filter.dispatchEvent(new Event('input'));

    current
      .row('Cart#1')!
      .querySelector<HTMLButtonElement>('[data-role="toggle"]')!
      .click();
    expect(current.row('count')).toBeUndefined();

    current.fake.set(cartPrimitives(3));
    await settle(10);
    expect(current.q('[data-role="event"]').length).toBeGreaterThan(0);
    current.root
      .querySelector<HTMLButtonElement>('[data-role="clear-timeline"]')!
      .click();
    expect(current.q('[data-role="event"]')).toEqual([]);
  });

  it('says when the page has no CraftTS application and when the page is gone', async () => {
    current = await openPanel();
    current.receive({
      type: 'hello',
      detected: false,
      url: 'http://localhost:4200/other',
    });
    expect(current.text('status')).toContain('provideCraftDevTools()');
    expect(current.q('[data-role="tree-row"]')).toEqual([]);

    current.receive({ type: 'content/disconnected' });
    expect(current.text('status')).toBe('Waiting for the page…');
  });
});

describe('the panel model', () => {
  it('keeps only the latest timeline events', () => {
    const event = (seq: number) => ({
      seq,
      at: 0,
      type: 'changed' as const,
      id: 'x',
      kind: 'state' as const,
      name: 'x',
    });
    let state = initialPanelState;
    for (let index = 0; index < 3; index += 1) {
      state = reducePanel(state, {
        type: 'inbound',
        message: {
          type: 'events',
          events: Array.from({ length: 200 }, (_, offset) =>
            event(index * 200 + offset),
          ),
        },
      });
    }
    expect(state.events).toHaveLength(TIMELINE_LIMIT);
    expect(state.events.at(-1)?.seq).toBe(599);
  });

  it('places primitives without an owner at the root', () => {
    const tree = buildTree([
      { id: 'state:theme#1', kind: 'state', name: 'theme', hostTags: [] },
    ]);
    expect(tree.map((node) => node.key)).toEqual(['state:theme']);
  });
});
