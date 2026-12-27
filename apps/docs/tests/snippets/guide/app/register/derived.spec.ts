// @vitest-environment jsdom
import {
  button,
  craftComponent,
  div,
  renderCraftComponent,
  section,
  span,
} from '@craft-ts/component';
import {
  craftComputed,
  craftExpose,
  craftMethod,
  craftRegisterFor,
  craftService,
  craftUse,
  state,
  withProviders,
} from '@craft-ts/core';
import { describe, expect, it } from 'vitest';
import { useSnippetHarness } from '../../../snippet-harness';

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

// #region derived
const { RegisterForCounter, provideRegisterForCounter } = craftRegisterFor(
  'Counter',
  [Counter, CounterChild],
  ({ Counter, CounterChild }) => ({
    totalChildren: craftUse(
      craftComputed('totalChildren', function* () {
        return CounterChild()?.length ?? 0;
      }),
    ),
    incrementAll: function* () {
      for (const { ref } of Counter() ?? []) {
        yield* ref.counter.increment();
      }
    },
  }),
);
// #endregion derived

const { BoardView, provideBoardView } = craftService(
  { name: 'boardView', providedIn: 'toProvide' },
  function* () {
    // #region derived-use
    const totalChildren = yield* RegisterForCounter.totalChildren();
    const incrementAll = yield* RegisterForCounter.incrementAll();

    yield* craftComputed('childrenLabel', function* () {
      return `Children: ${yield* totalChildren()}`;
    });
    yield* craftMethod('incrementEveryChild', function* () {
      yield* incrementAll();
    });
    // #endregion derived-use

    // #region single
    const counters = yield* RegisterForCounter();

    yield* craftComputed('summary', function* () {
      const entries = counters();
      return `${entries?.length ?? 0} counters, ${yield* counters.totalChildren()} children`;
    });
    // #endregion single

    // #region partial
    const board = yield* RegisterForCounter(undefined, ({ $self }) => ({
      total: craftUse(
        craftComputed('total', function* () {
          return $self()?.length ?? 0;
        }),
      ),
      decrementAll: function* () {
        for (const { ref } of $self() ?? []) {
          yield* ref.counter.decrement();
        }
      },
    }));
    // #endregion partial
    yield* craftExpose('board', board);
    yield* craftComputed('partialLabel', function* () {
      return `Total: ${yield* board.total()}`;
    });
  },
);

const Board = craftComponent('Board', () =>
  section([
    // #region derived-template
    button(
      'incrementAll',
      { type: 'button', click: BoardView.incrementEveryChild },
      'Increment all',
    ),
    span(BoardView.childrenLabel),
    // #endregion derived-template
    button(
      'decrementAll',
      { type: 'button', click: BoardView.board.decrementAll },
      'Down',
    ),
    span(BoardView.summary),
    span(BoardView.partialLabel),
    CounterChild({}),
    CounterChild({}),
  ]),
).pipe(withProviders(() => [provideBoardView(), provideRegisterForCounter()]));

useSnippetHarness();

describe('guide/app/register.md #derived', () => {
  it('shares the derived properties of the registry', async () => {
    const rendered = await renderCraftComponent(Board);
    const [up, down] = rendered.element.querySelectorAll('button');
    const texts = (tag: string) =>
      [...rendered.element.querySelectorAll(tag)].map(
        (node) => node.textContent,
      );

    await expect
      .poll(() => texts('span'))
      .toEqual(['Children: 2', '2 counters, 2 children', 'Total: 2']);
    up?.click();
    await expect.poll(() => texts('div')).toEqual(['1', '1']);
    down?.click();
    await expect.poll(() => texts('div')).toEqual(['0', '0']);
    rendered.destroy();
  });
});
