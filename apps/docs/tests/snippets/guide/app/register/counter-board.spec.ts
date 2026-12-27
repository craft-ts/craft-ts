// @vitest-environment jsdom
import { renderCraftComponent } from '@craft-ts/component';
import { describe, expect, it } from 'vitest';
import { useSnippetHarness } from '../../../snippet-harness';

// #region counter-board
import {
  button,
  craftComponent,
  div,
  forNode,
  p,
  section,
} from '@craft-ts/component';
import {
  craftComputed,
  craftMethod,
  craftRegisterFor,
  craftService,
  state,
  withProviders,
} from '@craft-ts/core';

const { Counter, provideCounter } = craftService(
  { name: 'Counter', providedIn: 'toProvide' },
  function* () {
    yield* state('counter', 0, function* ({ update }) {
      yield* craftMethod('increment', () => update((value) => value + 1));
      yield* craftMethod('decrement', () => update((value) => value - 1));
    });
  },
);

const CounterChild = craftComponent('CounterChild', () =>
  div(Counter.counter),
).pipe(withProviders(() => [provideCounter()]));

const { RegisterForCounter, provideRegisterForCounter } = craftRegisterFor(
  'Counter',
  Counter,
);

const { CounterBoardView, provideCounterBoardView } = craftService(
  { name: 'counterBoardView', providedIn: 'toProvide' },
  function* () {
    const counters = yield* RegisterForCounter();

    yield* state('childIds', [1, 2, 3], function* ({ update }) {
      yield* craftMethod('removeLast', () => update((ids) => ids.slice(0, -1)));
    });
    yield* craftComputed('childCountLabel', function* () {
      return `Active children: ${counters()?.length ?? 0}`;
    });
    yield* craftMethod('incrementAll', function* () {
      for (const { ref } of counters() ?? []) {
        yield* ref.counter.increment();
      }
    });
  },
);

export const CounterBoard = craftComponent('CounterBoard', () =>
  section([
    button(
      'incrementAll',
      { type: 'button', click: CounterBoardView.incrementAll },
      'Increment every child',
    ),
    button(
      'removeLast',
      { type: 'button', click: CounterBoardView.childIds.removeLast },
      'Remove a child',
    ),
    p(CounterBoardView.childCountLabel),
    forNode(CounterBoardView.childIds, { track: (id) => id }, () =>
      CounterChild({}),
    ),
  ]),
).pipe(
  withProviders(() => [provideCounterBoardView(), provideRegisterForCounter()]),
);
// #endregion counter-board

useSnippetHarness();

describe('guide/app/register.md #counter-board', () => {
  it('drives every child and follows the ones that leave', async () => {
    const rendered = await renderCraftComponent(CounterBoard);
    const [incrementAll, removeLast] =
      rendered.element.querySelectorAll('button');
    const label = () => rendered.element.querySelector('p')?.textContent;
    const values = () =>
      [...rendered.element.querySelectorAll('div')].map(
        (child) => child.textContent,
      );

    await expect.poll(label).toBe('Active children: 3');
    expect(values()).toEqual(['0', '0', '0']);

    incrementAll?.click();
    await expect.poll(values).toEqual(['1', '1', '1']);

    removeLast?.click();
    await expect.poll(label).toBe('Active children: 2');
    expect(values()).toEqual(['1', '1']);
    rendered.destroy();
  });
});
