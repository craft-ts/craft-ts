/**
 * Effect UI "Counters": a list of independent child components.
 *
 * In Effect UI the parent keeps a list of ids and each `Counter` child is keyed
 * by its id, so adding, updating or removing one leaves the others as they
 * were. In Craft the same shape falls out of two scopes: the page service owns
 * the list of ids, and every row provides its own `count`.
 *
 * Source: https://github.com/Effect-TS/ui/tree/main/examples/counters
 */
import {
  button,
  craftComponent,
  div,
  forNode,
  heading,
  p,
  section,
  span,
  type Input,
} from '@craft-ts/component';
import {
  withProviders,
  craftService,
  state,
  craftMethod,
} from '@craft-ts/core';
import { buttonUi } from '@craft-ts/ui/style';
import { example } from '../shared/example.style';

/** The next id is one past the largest: the list is all the state there is. */
const nextId = (ids: readonly number[]) => Math.max(0, ...ids) + 1;

export const { EffectCountersView, provideEffectCountersView } = craftService(
  { name: 'effectCountersView', providedIn: 'toProvide' },
  function* () {
    yield* state('counterIds', [1, 2, 3], function* ({ update }) {
      yield* craftMethod('add', () => update((ids) => [...ids, nextId(ids)]));
      yield* craftMethod('remove', (id: number) =>
        update((ids) => ids.filter((counterId) => counterId !== id)),
      );
    });
  },
);

// A row owns its count and nothing else: its id is the parent's input.
export const { EffectCounterRowView, provideEffectCounterRowView } =
  craftService(
    { name: 'effectCounterRowView', providedIn: 'toProvide' },
    function* () {
      yield* state('count', 0, function* ({ update }) {
        yield* craftMethod('decrement', () => update((count) => count - 1));
        yield* craftMethod('increment', () => update((count) => count + 1));
      });
    },
  );

const EffectCounterRow = craftComponent(
  'EffectCounterRow',
  (inputs: { readonly counterId: Input<number> }) =>
    div({ class: example.row }, [
      span({ class: example.label }, ['Counter ', inputs.counterId]),
      button(
        'row-decrement',
        {
          type: 'button',
          class: buttonUi.root,
          'aria-label': 'Decrement',
          click: EffectCounterRowView.count.decrement,
        },
        '−',
      ),
      span({ class: example.mono }, EffectCounterRowView.count),
      button(
        'row-increment',
        {
          type: 'button',
          class: buttonUi.root,
          'aria-label': 'Increment',
          click: EffectCounterRowView.count.increment,
        },
        '+',
      ),
      button(
        'row-remove',
        {
          type: 'button',
          class: buttonUi.root,
          'data-variant': 'secondary',
          *click() {
            yield* EffectCountersView.counterIds.remove(
              yield* inputs.counterId(),
            );
          },
        },
        'Remove',
      ),
    ]),
).pipe(withProviders(() => [provideEffectCounterRowView()]));

const EffectCounters = craftComponent('EffectCounters', () =>
  section({ class: example.page, 'data-testid': 'effect-counters' }, [
    heading({ class: example.title }, 'Counters'),
    p(
      { class: example.text, 'data-exampleText': 'muted' },
      'The page owns the list of ids. Each row provides its own count, so adding, changing or removing one leaves the others as they were.',
    ),
    div({ class: example.stack }, [
      forNode(
        EffectCountersView.counterIds,
        { track: (counterId) => counterId },
        (counterId) => EffectCounterRow({ counterId }),
      ),
    ]),
    button(
      'add-counter',
      {
        type: 'button',
        class: buttonUi.root,
        'data-variant': 'primary',
        click: EffectCountersView.counterIds.add,
      },
      '+ Add Counter',
    ),
  ]),
).pipe(withProviders(() => [provideEffectCountersView()]));

export default EffectCounters;
