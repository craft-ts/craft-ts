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
import { craftService, state } from '@craft-ts/core';
import { buttonUi } from '@craft-ts/ui/style';
import { example } from '../shared/example.style';

// The service owns what the component owns: the count. The label is the
// parent's, so the template reads it from the input, not through the service.
export const { DirectLabelledCounterView, provideDirectLabelledCounterView } = craftService(
  { name: 'directLabelledCounterView', providedIn: 'toProvide' },
  function* () {
    yield* state('count', 0, ({ update }) => ({
      decrement: () => update((count) => count - 1),
      increment: () => update((count) => count + 1),
    }));
  },
);

// What the parent passes in is the component's input; the count stays private
// to each instance.
const DirectLabelledCounter = craftComponent(
  'DirectLabelledCounter',
  { providers: [provideDirectLabelledCounterView()] },
  (inputs: { readonly label: Input<string> }) =>
    div({ class: example.row }, [
      span({ class: example.label }, inputs.label),
      button('direct-labelled-decrement',
        {
          type: 'button',
          class: buttonUi.root,
          'aria-label': 'Decrement',
          click: DirectLabelledCounterView.count.decrement,
        },
        '−',
      ),
      span({ class: example.mono }, DirectLabelledCounterView.count),
      button('direct-labelled-increment',
        {
          type: 'button',
          class: buttonUi.root,
          'aria-label': 'Increment',
          click: DirectLabelledCounterView.count.increment,
        },
        '+',
      ),
    ]),
);

export const { DirectCompositionView, provideDirectCompositionView } =
  craftService(
    { name: 'directCompositionView', providedIn: 'toProvide' },
    function* () {
      yield* state('isCounterShown', true, ({ update }) => ({
        toggle: () => update((isShown) => !isShown),
      }));
    },
  );

const DirectComposition = craftComponent(
  'DirectComposition',
  { providers: [provideDirectCompositionView()] },
  () =>
    section({ class: example.page, 'data-testid': 'direct-composition' }, [
      heading({ class: example.title }, 'Composing components'),
      p(
        { class: example.text, 'data-exampleText': 'muted' },
        'The counter is rendered by calling it. Hide it and its count is gone: the state lives as long as the component does.',
      ),
      button('direct-toggle-counter',
        {
          type: 'button',
          class: buttonUi.root,
          'data-variant': 'secondary',
          click: DirectCompositionView.isCounterShown.toggle,
        },
        ifNode(
          DirectCompositionView.isCounterShown,
          () => 'Hide counter',
          () => 'Show counter',
        ),
      ),
      ifNode('counterShown', DirectCompositionView.isCounterShown, () =>
        DirectLabelledCounter({
          label: function* () {
            return 'Likes';
          },
        }),
      ),
    ]),
);

export default DirectComposition;
