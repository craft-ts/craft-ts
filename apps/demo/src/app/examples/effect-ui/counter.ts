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
  asyncStateNode,
  button,
  craftComponent,
  div,
  heading,
  ifNode,
  noFeedback,
  p,
  section,
} from '@craft-ts/component';
import {
  withProviders,
  asyncProcess,
  craftService,
  craftSleep,
  on$,
  state,
  craftMethod,
} from '@craft-ts/core';
import {
  filter,
  interval,
  never,
  switchMap,
  toChanges,
  toStream,
} from '@craft-ts/stream';
import { buttonUi } from '@craft-ts/ui/style';
import { example } from '../shared/example.style';

const RESET_DELAY_MS = 1000;
const TICK_MS = 1000;

export const { EffectCounterView, provideEffectCounterView } = craftService(
  { name: 'effectCounterView', providedIn: 'toProvide' },
  function* () {
    const isAutoCounting = yield* state(
      'isAutoCounting',
      false,
      function* ({ update }) {
        yield* craftMethod('toggle', () => update((enabled) => !enabled));
      },
    );

    // `DelayReset`: the wait alone. Pressing again while it runs replaces it.
    const delayedReset = yield* asyncProcess('delayedReset', {
      method: (_press: MouseEvent) => ({}),
      loader: function* () {
        yield* craftSleep(RESET_DELAY_MS, { owner: 'counter-delayed-reset' });
        return {};
      },
    });

    yield* state('count', 0, function* ({ set, update }) {
      yield* craftMethod('decrement', () => update((count) => count - 1));
      yield* craftMethod('increment', () => update((count) => count + 1));
      // The delay ends when the process resolves. Its `value` is no signal of
      // that: it empties when a run starts, and reacting to that would send
      // the count back to 0 at the beginning of the delay instead of its end.
      yield* on$(
        toChanges(delayedReset.status).pipe(
          filter((status) => status === 'resolved'),
        ),
        () => set(0),
      );
      // The `tick` Subscription: an interval while auto-counting is on. The
      // first tick comes after one period, like `Stream.tick` minus its first.
      yield* on$(
        toStream(isAutoCounting).pipe(
          switchMap((enabled) => (enabled ? interval(TICK_MS) : never())),
        ),
        () => update((count) => count + 1),
      );
    });
  },
);

const EffectCounter = craftComponent('EffectCounter', () =>
  section({ class: example.page, 'data-testid': 'effect-counter' }, [
    asyncStateNode(EffectCounterView.delayedReset, {
      busy: noFeedback(
        'The reset button and its label are bound to isLoading.',
      ),
    }),
    heading({ class: example.title }, 'Counter'),
    p(
      { class: example.text, 'data-exampleText': 'muted' },
      'Named transitions, a delayed reset and an auto-count, with no Message.',
    ),
    div({ class: example.centered }, [
      p({ class: example.bigValue, role: 'status' }, EffectCounterView.count),
      div({ class: example.row }, [
        button(
          'decrement',
          {
            type: 'button',
            class: buttonUi.root,
            click: EffectCounterView.count.decrement,
          },
          '−1',
        ),
        button(
          'increment',
          {
            type: 'button',
            class: buttonUi.root,
            click: EffectCounterView.count.increment,
          },
          '+1',
        ),
        button(
          'reset-after-delay',
          {
            type: 'button',
            class: buttonUi.root,
            'data-variant': 'secondary',
            disabled: EffectCounterView.delayedReset.isLoading,
            click: EffectCounterView.delayedReset.method,
          },
          ifNode(
            EffectCounterView.delayedReset.isLoading,
            () => 'Resetting',
            () => 'Reset in 1 second',
          ),
        ),
        button(
          'auto-count',
          {
            type: 'button',
            class: buttonUi.root,
            'data-variant': 'secondary',
            click: EffectCounterView.isAutoCounting.toggle,
          },
          ifNode(
            EffectCounterView.isAutoCounting,
            () => 'Stop',
            () => 'Auto-count',
          ),
        ),
      ]),
    ]),
  ]),
).pipe(withProviders(() => [provideEffectCounterView()]));

export default EffectCounter;
