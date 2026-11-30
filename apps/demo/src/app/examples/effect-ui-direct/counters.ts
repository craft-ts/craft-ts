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
import { craftService, state } from '@craft-ts/core';
import { buttonUi } from '@craft-ts/ui/style';
import { example } from '../shared/example.style';

/** The next id is one past the largest: the list is all the state there is. */
const nextId = (ids: readonly number[]) => Math.max(0, ...ids) + 1;

export const { DirectCountersView, provideDirectCountersView } = craftService(
  { name: 'directCountersView', providedIn: 'toProvide' },
  function* () {
    yield* state('counterIds', [1, 2, 3], ({ update }) => ({
      add: () => update((ids) => [...ids, nextId(ids)]),
      remove: (id: number) =>
        update((ids) => ids.filter((counterId) => counterId !== id)),
    }));
  },
);

// A row owns its count and nothing else: its id is the parent's input.
export const { DirectCounterRowView, provideDirectCounterRowView } =
  craftService(
    { name: 'directCounterRowView', providedIn: 'toProvide' },
    function* () {
      yield* state('count', 0, ({ update }) => ({
        decrement: () => update((count) => count - 1),
        increment: () => update((count) => count + 1),
      }));
    },
  );

const DirectCounterRow = craftComponent(
  'DirectCounterRow',
  { providers: [provideDirectCounterRowView()] },
  (inputs: { readonly counterId: Input<number> }) =>
    div({ class: example.row }, [
      span({ class: example.label }, ['Counter ', inputs.counterId]),
      button('direct-row-decrement',
        {
          type: 'button',
          class: buttonUi.root,
          'aria-label': 'Decrement',
          click: DirectCounterRowView.count.decrement,
        },
        '−',
      ),
      span({ class: example.mono }, DirectCounterRowView.count),
      button('direct-row-increment',
        {
          type: 'button',
          class: buttonUi.root,
          'aria-label': 'Increment',
          click: DirectCounterRowView.count.increment,
        },
        '+',
      ),
      button('direct-row-remove',
        {
          type: 'button',
          class: buttonUi.root,
          'data-variant': 'secondary',
          *click() {
            yield* DirectCountersView.counterIds.remove(
              yield* inputs.counterId(),
            );
          },
        },
        'Remove',
      ),
    ]),
);

const DirectCounters = craftComponent(
  'DirectCounters',
  { providers: [provideDirectCountersView()] },
  () =>
    section({ class: example.page, 'data-testid': 'direct-counters' }, [
      heading({ class: example.title }, 'Counters'),
      p(
        { class: example.text, 'data-exampleText': 'muted' },
        'The page owns the list of ids. Each row provides its own count, so adding, changing or removing one leaves the others as they were.',
      ),
      div({ class: example.stack }, [
        forNode(
          DirectCountersView.counterIds,
          { track: (counterId) => counterId },
          (counterId) => DirectCounterRow({ counterId }),
        ),
      ]),
      button('direct-add-counter',
        {
          type: 'button',
          class: buttonUi.root,
          'data-variant': 'primary',
          click: DirectCountersView.counterIds.add,
        },
        '+ Add Counter',
      ),
    ]),
);

export default DirectCounters;
