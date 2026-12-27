// @vitest-environment jsdom
/**
 * What the renderer has removed can be collected. Objects are counted through
 * WeakRefs, never bytes, and each count has a bound rather than zero: the last
 * pass may still be referenced.
 */
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import {
  craftExpose,
  craftService,
  craftSignal,
  withProviders,
} from '@craft-ts/core';
import { describe, expect, it } from 'vitest';
import { craftComponent } from './component';
import { forNode } from './for-node';
import { button, div, li, p, ul } from './hyperscript';
import { ifNode } from './if-node';
import { renderCraftComponent } from './testing';

setFlagsFromString('--expose-gc');
const gc: () => void = runInNewContext('gc');

const nextTurn = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

const alive = (refs: readonly WeakRef<object>[]) =>
  refs.filter((ref) => ref.deref()).length;

const collect = async () => {
  for (let attempt = 0; attempt < 6; attempt++) {
    await nextTurn();
    gc();
  }
};

/** Weak references to the elements matching a selector right now. */
const track = (root: Element, selector: string) =>
  Array.from(root.querySelectorAll(selector), (node) => new WeakRef(node));

describe('memory released by the renderer', () => {
  // Without it, a gc that collects nothing or everything would pass unseen.
  it('witness: a held object survives, a dropped one goes', async () => {
    const held = { id: 0 };
    const refs = [
      new WeakRef(held),
      ...Array.from({ length: 5 }, () => new WeakRef({ id: 1 })),
    ];
    await collect();
    expect(alive(refs)).toBe(1);
    expect(held.id).toBe(0);
  });

  it('frees the elements and services of destroyed components', async () => {
    const services: WeakRef<object>[] = [];
    const elements: WeakRef<object>[] = [];
    const { Counter, provideCounter } = craftService(
      { name: 'Counter', providedIn: 'toProvide' },
      function* () {
        const count = craftSignal(0);
        services.push(new WeakRef(count));
        yield* craftExpose('count', count);
      },
    );
    const View = craftComponent('memoryCounter', function* () {
      const counter = yield* Counter();
      return div([button({ click: () => undefined }, 'x'), p(counter.count)]);
    }).pipe(withProviders(() => [provideCounter()]));

    const cycle = async () => {
      const view = await renderCraftComponent(View);
      elements.push(...track(view.element, 'button,p'));
      view.destroy();
    };
    for (let i = 0; i < 30; i++) await cycle();
    await collect();

    expect(elements).toHaveLength(60);
    expect(services).toHaveLength(30);
    expect(alive(elements)).toBeLessThanOrEqual(2);
    expect(alive(services)).toBeLessThanOrEqual(1);
  });

  it('frees removed rows, their items and closed branches', async () => {
    const items = craftSignal<{ id: number }[]>([]);
    const open = craftSignal(false);
    const View = craftComponent('memoryRows', function* () {
      return div([
        ul(
          forNode(items, { track: (item: { id: number }) => item.id }, (row) =>
            li(function* () {
              return (yield* row()).id;
            }),
          ),
        ),
        ifNode(
          'open',
          function* () {
            return open();
          },
          () => p('open'),
        ),
      ]);
    });
    const view = await renderCraftComponent(View);
    const rows: WeakRef<object>[] = [];
    const data: WeakRef<object>[] = [];
    const branches: WeakRef<object>[] = [];

    const step = async (turn: number) => {
      const next = Array.from({ length: 10 }, (_, k) => ({
        id: turn * 100 + k,
      }));
      items.set(next);
      open.set(true);
      await view.flush();
      data.push(...next.map((item) => new WeakRef(item)));
      rows.push(...track(view.element, 'li'));
      branches.push(...track(view.element, 'p'));
      open.set(false);
      await view.flush();
    };
    for (let turn = 1; turn <= 20; turn++) await step(turn);
    items.set([]);
    await view.flush();
    await collect();

    expect(rows).toHaveLength(200);
    expect(branches).toHaveLength(20);
    expect(alive(rows)).toBeLessThanOrEqual(10);
    expect(alive(data)).toBeLessThanOrEqual(10);
    expect(alive(branches)).toBeLessThanOrEqual(1);
    view.destroy();
  });

  it('is not retained by a signal that outlives it', async () => {
    const lasting = craftSignal(0);
    const elements: WeakRef<object>[] = [];
    let reads = 0;
    const View = craftComponent('memoryReader', function* () {
      return p(function* () {
        reads++;
        return lasting();
      });
    });

    const cycle = async () => {
      const view = await renderCraftComponent(View);
      elements.push(...track(view.element, 'p'));
      view.destroy();
    };
    for (let i = 0; i < 30; i++) await cycle();
    await collect();
    const before = reads;
    lasting.set(1);
    await nextTurn();

    expect(elements).toHaveLength(30);
    expect(reads).toBe(before);
    expect(alive(elements)).toBeLessThanOrEqual(1);
  });
});
