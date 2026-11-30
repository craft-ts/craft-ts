/**
 * Effect UI "Counter", the Craft way.
 *
 * Effect UI writes a Model, a union of Messages, one `update` handler per
 * Message, a `DelayReset` Command and a `tick` Subscription that sends a
 * Message each second. Craft writes none of the Messages:
 *
 * - each button is bound to a transition declared next to the state;
 * - the delayed reset is an `asyncProcess` that only waits. Its `isLoading` is
 *   `h.isRunning(DelayReset)`, so no `isResetting` flag exists; `count` itself
 *   declares that it goes back to 0 when that wait ends;
 * - auto-counting is a stream that `count` reacts to: while `isAutoCounting`
 *   is true it is an interval, otherwise nothing. Nothing outside `count`
 *   writes the count.
 *
 * Source: https://github.com/Effect-TS/ui/tree/main/examples/counter
 */
import {
  button,
  craftComponent,
  div,
  heading,
  ifNode,
  p,
  section,
} from '@craft-ts/component';
import {
  afterRecomputation,
  asyncProcess,
  craftService,
  craftSleep,
  on$,
  state,
} from '@craft-ts/core';
import { interval, never, switchMap, toStream } from '@craft-ts/stream';
import { buttonUi } from '@craft-ts/ui/style';
import { example } from '../shared/example.style';

const RESET_DELAY_MS = 1000;
const TICK_MS = 1000;

export const { DirectCounterView, provideDirectCounterView } = craftService(
  { name: 'directCounterView', providedIn: 'toProvide' },
  function* () {
    const isAutoCounting = yield* state('isAutoCounting', false, ({ update }) => ({
      toggle: () => update((enabled) => !enabled),
    }));

    // `DelayReset`: the wait alone. Pressing again while it runs replaces it.
    const delayedReset = yield* asyncProcess('delayedReset', {
      method: (_press: MouseEvent) => ({}),
      loader: function* () {
        yield* craftSleep(RESET_DELAY_MS, { owner: 'counter-delayed-reset' });
        return {};
      },
    });

    yield* state('count', 0, ({ set, update }) => ({
      decrement: () => update((count) => count - 1),
      increment: () => update((count) => count + 1),
      resetWhenDelayEnds: afterRecomputation(delayedReset.value, () => set(0)),
      // The `tick` Subscription: an interval while auto-counting is on. The
      // first tick comes after one period, like `Stream.tick` minus its first.
      countWhileAuto: on$(
        toStream(isAutoCounting).pipe(
          switchMap((enabled) => (enabled ? interval(TICK_MS) : never())),
        ),
        () => update((count) => count + 1),
      ),
    }));
  },
);

const DirectCounter = craftComponent(
  'DirectCounter',
  { providers: [provideDirectCounterView()] },
  () =>
    section({ class: example.page, 'data-testid': 'direct-counter' }, [
      heading({ class: example.title }, 'Counter'),
      p(
        { class: example.text, 'data-exampleText': 'muted' },
        'Named transitions, a delayed reset and an auto-count, with no Message.',
      ),
      div({ class: example.centered }, [
        p({ class: example.bigValue, role: 'status' }, DirectCounterView.count),
        div({ class: example.row }, [
          button('direct-decrement',
            {
              type: 'button',
              class: buttonUi.root,
              click: DirectCounterView.count.decrement,
            },
            '−1',
          ),
          button('direct-increment',
            {
              type: 'button',
              class: buttonUi.root,
              click: DirectCounterView.count.increment,
            },
            '+1',
          ),
          button('direct-reset-after-delay',
            {
              type: 'button',
              class: buttonUi.root,
              'data-variant': 'secondary',
              disabled: DirectCounterView.delayedReset.isLoading,
              click: DirectCounterView.delayedReset.method,
            },
            ifNode(
              DirectCounterView.delayedReset.isLoading,
              () => 'Resetting',
              () => 'Reset in 1 second',
            ),
          ),
          button('direct-auto-count',
            {
              type: 'button',
              class: buttonUi.root,
              'data-variant': 'secondary',
              click: DirectCounterView.isAutoCounting.toggle,
            },
            ifNode(
              DirectCounterView.isAutoCounting,
              () => 'Stop',
              () => 'Auto-count',
            ),
          ),
        ]),
      ]),
    ]),
);

export default DirectCounter;
