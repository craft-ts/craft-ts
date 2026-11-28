/**
 * Effect UI "Counter", the Craft way.
 *
 * Effect UI writes a Model, a union of Messages and one `update` function that
 * maps one to the other. Craft has no Message type: the state is named, its
 * transitions are the methods declared next to it, and the template binds the
 * methods directly.
 *
 * Source: https://github.com/Effect-TS/ui/tree/main/examples/counter
 */
import {
  button,
  craftComponent,
  div,
  heading,
  p,
  section,
} from '@craft-ts/component';
import { craftService, state } from '@craft-ts/core';
import { buttonUi } from '@craft-ts/ui/style';
import { example } from '../shared/example.style';

export const { EffectCounterView, provideEffectCounterView } = craftService(
  { name: 'effectCounterView', providedIn: 'toProvide' },
  function* () {
    yield* state('count', 0, ({ set, update }) => ({
      decrement: () => update((count) => count - 1),
      increment: () => update((count) => count + 1),
      reset: () => set(0),
    }));
  },
);

const EffectCounter = craftComponent(
  'EffectCounter',
  { providers: [provideEffectCounterView()] },
  () =>
    section({ class: example.page, 'data-testid': 'effect-counter' }, [
      heading({ class: example.title }, 'Counter'),
      p(
        { class: example.text, 'data-exampleText': 'muted' },
        'One named state and the three transitions that change it.',
      ),
      div({ class: example.centered }, [
        p({ class: example.bigValue }, EffectCounterView.count),
        div({ class: example.row }, [
          button(
            'decrement',
            {
              type: 'button',
              class: buttonUi.root,
              click: EffectCounterView.count.decrement,
            },
            '−',
          ),
          button(
            'reset',
            {
              type: 'button',
              class: buttonUi.root,
              'data-variant': 'secondary',
              click: EffectCounterView.count.reset,
            },
            'Reset',
          ),
          button(
            'increment',
            {
              type: 'button',
              class: buttonUi.root,
              click: EffectCounterView.count.increment,
            },
            '+',
          ),
        ]),
      ]),
    ]),
);

export default EffectCounter;
