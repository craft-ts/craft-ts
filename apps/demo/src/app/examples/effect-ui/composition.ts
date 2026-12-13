/**
 * Effect UI "Composing Components": a page that shows or hides a Counter.
 *
 * Effect UI renders a child by calling it in the parent's `view`, and the
 * runtime holds the child's Model until the view stops rendering it. A Craft
 * component works the same way: the service it provides lives exactly as long
 * as the component is mounted, so hiding the counter forgets its count.
 *
 * Source: https://ui.effect.website/ ("Composing Components")
 */
import {
  button,
  craftComponent,
  div,
  heading,
  ifNode,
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

// The service owns what the component owns: the count. The label is the
// parent's, so the template reads it from the input, not through the service.
export const { EffectLabelledCounterView, provideEffectLabelledCounterView } =
  craftService(
    { name: 'effectLabelledCounterView', providedIn: 'toProvide' },
    function* () {
      yield* state('count', 0, function* ({ update }) {
        yield* craftMethod('decrement', () => update((count) => count - 1));
        yield* craftMethod('increment', () => update((count) => count + 1));
      });
    },
  );

// What the parent passes in is the component's input; the count stays private
// to each instance.
const EffectLabelledCounter = craftComponent(
  'EffectLabelledCounter',
  (inputs: { readonly label: Input<string> }) =>
    div({ class: example.row }, [
      span({ class: example.label }, inputs.label),
      button(
        'labelled-decrement',
        {
          type: 'button',
          class: buttonUi.root,
          'aria-label': 'Decrement',
          click: EffectLabelledCounterView.count.decrement,
        },
        '−',
      ),
      span({ class: example.mono }, EffectLabelledCounterView.count),
      button(
        'labelled-increment',
        {
          type: 'button',
          class: buttonUi.root,
          'aria-label': 'Increment',
          click: EffectLabelledCounterView.count.increment,
        },
        '+',
      ),
    ]),
).pipe(withProviders(() => [provideEffectLabelledCounterView()]));

export const { EffectCompositionView, provideEffectCompositionView } =
  craftService(
    { name: 'effectCompositionView', providedIn: 'toProvide' },
    function* () {
      yield* state('isCounterShown', true, function* ({ update }) {
        yield* craftMethod('toggle', () => update((isShown) => !isShown));
      });
    },
  );

const EffectComposition = craftComponent('EffectComposition', () =>
  section({ class: example.page, 'data-testid': 'effect-composition' }, [
    heading({ class: example.title }, 'Composing components'),
    p(
      { class: example.text, 'data-exampleText': 'muted' },
      'The counter is rendered by calling it. Hide it and its count is gone: the state lives as long as the component does.',
    ),
    button(
      'toggle-counter',
      {
        type: 'button',
        class: buttonUi.root,
        'data-variant': 'secondary',
        click: EffectCompositionView.isCounterShown.toggle,
      },
      ifNode(
        EffectCompositionView.isCounterShown,
        () => 'Hide counter',
        () => 'Show counter',
      ),
    ),
    ifNode('counterShown', EffectCompositionView.isCounterShown, () =>
      EffectLabelledCounter({
        label: function* () {
          return 'Likes';
        },
      }),
    ),
  ]),
).pipe(withProviders(() => [provideEffectCompositionView()]));

export default EffectComposition;
