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
  withComponentProviders,
  type Input,
} from '@craft-ts/component';
import {
  craftExpose,
  craftService,
  state,
  type CraftServiceInput,
} from '@craft-ts/core';
import { buttonUi } from '@craft-ts/ui/style';
import { example } from '../shared/example.style';

export const { LabelledCounterView, provideLabelledCounterView } = craftService(
  { name: 'labelledCounterView', providedIn: 'toProvide' },
  function* (inputs: {
    readonly $provided: { readonly label: CraftServiceInput<string> };
  }) {
    yield* craftExpose('label', yield* inputs.$provided.label());
    yield* state('count', 0, ({ update }) => ({
      decrement: () => update((count) => count - 1),
      increment: () => update((count) => count + 1),
    }));
  },
);

// What the parent passes in is the component's input; the count stays private
// to each instance.
const LabelledCounter = craftComponent(
  'LabelledCounter',
  {},
  (_inputs: { readonly label: Input<string> }) =>
    div({ class: example.row }, [
      span({ class: example.label }, LabelledCounterView.label),
      button(
        'labelled-decrement',
        {
          type: 'button',
          class: buttonUi.root,
          'aria-label': 'Decrement',
          click: LabelledCounterView.count.decrement,
        },
        '−',
      ),
      span({ class: example.mono }, LabelledCounterView.count),
      button(
        'labelled-increment',
        {
          type: 'button',
          class: buttonUi.root,
          'aria-label': 'Increment',
          click: LabelledCounterView.count.increment,
        },
        '+',
      ),
    ]),
).pipe(
  withComponentProviders(({ label }) => [provideLabelledCounterView({ label })]),
);

export const { EffectCompositionView, provideEffectCompositionView } =
  craftService(
    { name: 'effectCompositionView', providedIn: 'toProvide' },
    function* () {
      yield* state('isCounterShown', true, ({ update }) => ({
        toggle: () => update((isShown) => !isShown),
      }));
    },
  );

const EffectComposition = craftComponent(
  'EffectComposition',
  { providers: [provideEffectCompositionView()] },
  () =>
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
        LabelledCounter({
          label: function* () {
            return 'Likes';
          },
        }),
      ),
    ]),
);

export default EffectComposition;
