// @vitest-environment jsdom
import { ɵCraftErrorHandler } from '@craft-ts/core/internal';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { craftComponent, forNode, i, li, ul } from '../index';
import { DestroyRef, inject, signal } from './host-runtime';
import { renderCraftComponent } from './testing';

/**
 * A row that fails to end leaves the screen all the same: the list finishes its
 * update, the failure goes to the error handler and the write does not throw.
 */

let end: (() => void) | undefined;
afterEach(() => {
  end?.();
  end = undefined;
  vi.unstubAllGlobals();
});

let count = 0;

/** A list of `a`, `b`, `c` where the rows and the empty block in `failing` fail. */
async function mount(
  failing: readonly number[],
  options: { keepAlive?: number; initial?: string[] } = {},
  handle: (error: unknown) => void = () => undefined,
) {
  const handled = vi.fn(handle);
  let created = 0;
  const Row = craftComponent(`ForRow${count++}`, function* () {
    const instance = ++created;
    inject(DestroyRef).onDestroy(() => {
      if (failing.includes(instance)) {
        throw new Error(`row ${instance} broke`);
      }
    });
    return i('.');
  });
  const items = signal(options.initial ?? ['a', 'b', 'c']);
  const List = craftComponent(`ForList${count++}`, () =>
    ul(
      forNode(
        items,
        {
          track: (item) => item,
          ...(options.keepAlive
            ? { keepAlive: { max: options.keepAlive } }
            : {}),
          empty: () => li({ 'data-row': 'none' }, Row()),
        },
        (item) => li({ 'data-row': item }, Row()),
      ),
    ),
  );
  const rendered = await renderCraftComponent(List, {
    providers: [
      { provide: ɵCraftErrorHandler, useValue: { handleError: handled } },
    ],
  });
  end = () => rendered.destroy();
  await rendered.flush();
  return {
    async set(next: string[]) {
      items.set(next);
      await rendered.flush();
    },
    rows: () =>
      [...rendered.nativeElement.querySelectorAll('li')].map((row) =>
        row.getAttribute('data-row'),
      ),
    handled: () =>
      handled.mock.calls.map(([error]) => (error as Error).message),
  };
}

describe('a row of forNode that fails to end', () => {
  it.each([
    ['removed', ['a', 'c'], [2]],
    ['replaced', ['a', 'x', 'c'], [2]],
    ['cleared', [], [2]],
    ['removed by a reorder', ['c', 'a'], [2]],
    ['removed with another that fails', ['a'], [2, 3]],
    ['cleared with another that fails', [], [1, 2]],
  ])('%s', async (_, next, failing) => {
    const list = await mount(failing);

    await list.set(next);

    expect(list.rows()).toEqual(next.length ? next : ['none']);
    expect(list.handled().sort()).toEqual(
      failing.map((row) => `row ${row} broke`),
    );

    await list.set(['b', 'a']);
    expect(list.rows()).toEqual(['b', 'a']);
  });

  it('that is the empty block', async () => {
    const list = await mount([1], { initial: [] });

    await list.set(['a']);

    expect(list.rows()).toEqual(['a']);
    expect(list.handled()).toEqual(['row 1 broke']);
  });

  it.each([
    ['removed', ['a'], 1],
    ['cleared', [], 1],
  ])('evicted from the rows kept, %s', async (_, next, keepAlive) => {
    const list = await mount([2], { keepAlive });

    // `b` leaves for the reserve, which `c` then takes from it.
    await list.set(['a', 'c']);
    await list.set(next);

    expect(list.rows()).toEqual(next.length ? next : ['none']);
    expect(list.handled()).toEqual(['row 2 broke']);
  });

  it('reaches the page when the error handler throws', async () => {
    const reported = vi.fn();
    vi.stubGlobal('reportError', reported);
    const list = await mount([2, 3], {}, () => {
      throw new Error('handler broke');
    });

    await list.set(['a']);

    expect(list.rows()).toEqual(['a']);
    expect(reported.mock.calls.map(([error]) => error.message)).toEqual([
      'handler broke',
      'handler broke',
    ]);
  });
});
