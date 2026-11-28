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
  withComponentProviders,
  type Input,
} from '@craft-ts/component';
import {
  craftExpose,
  craftMethod,
  craftService,
  state,
  type CraftServiceInput,
} from '@craft-ts/core';
import { buttonUi } from '@craft-ts/ui/style';
import { example } from '../shared/example.style';

export const { EffectCountersView, provideEffectCountersView } = craftService(
  { name: 'effectCountersView', providedIn: 'toProvide' },
  function* () {
    const nextCounterId = yield* state('nextCounterId', 4, ({ update }) => ({
      advance: () => update((id) => id + 1),
    }));

    yield* state('counterIds', [1, 2, 3], ({ update }) => ({
      add: function* () {
        const id = yield* nextCounterId();
        yield* nextCounterId.advance();
        yield* update((ids) => [...ids, id]);
      },
      remove: (id: number) =>
        update((ids) => ids.filter((counterId) => counterId !== id)),
    }));
  },
);

export const { EffectCounterRowView, provideEffectCounterRowView } =
  craftService(
    { name: 'effectCounterRowView', providedIn: 'toProvide' },
    function* (inputs: {
      readonly $provided: { readonly counterId: CraftServiceInput<number> };
    }) {
      const counterId = yield* inputs.$provided.counterId();
      yield* craftExpose('counterId', counterId);
      yield* craftMethod('remove', function* () {
        yield* EffectCountersView.counterIds.remove(counterId);
      });
      yield* state('count', 0, ({ update }) => ({
        decrement: () => update((count) => count - 1),
        increment: () => update((count) => count + 1),
      }));
    },
  );

const CounterRow = craftComponent(
  'CounterRow',
  {},
  (_inputs: { readonly counterId: Input<number> }) =>
    div({ class: example.row }, [
      span({ class: example.label }, function* () {
        return `Counter ${(yield* EffectCounterRowView()).counterId}`;
      }),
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
          click: EffectCounterRowView.remove,
        },
        'Remove',
      ),
    ]),
).pipe(
  withComponentProviders(({ counterId }) => [
    provideEffectCounterRowView({ counterId }),
  ]),
);

const EffectCounters = craftComponent(
  'EffectCounters',
  { providers: [provideEffectCountersView()] },
  () =>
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
          (counterId) => CounterRow({ counterId }),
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
);

export default EffectCounters;
