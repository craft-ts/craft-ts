import {
  button,
  craftComponent,
  div,
  heading,
  ifNode,
  p,
  section,
  span,
} from '@craft-ts/component';
import {
  afterRecomputation,
  craftMethod,
  craftService,
  on$,
  source$,
  state,
  craftExpose,
} from '@craft-ts/core';
import {
  fromSource,
  interval,
  map,
  never,
  streamSignal,
  switchMap,
  timer,
} from '@craft-ts/stream';
import { buttonUi } from '@craft-ts/ui/style';
import { example } from '../../shared/example.style';

const { CounterView, provideCounterView } = craftService(
  { name: 'counterView', providedIn: 'toProvide' },
  function* () {
    const resetRequested$ = yield* source$<void>('resetRequested$');
    const autoCountToggled$ = yield* source$<void>('autoCountToggled$');

    const isAutoCounting = yield* state(
      'isAutoCounting',
      false,
      function* ({ update }) {
        yield* on$(autoCountToggled$, () => update((enabled) => !enabled));
      },
    );

    const resetCompletion = yield* streamSignal(
      'resetCompletion',
      fromSource(resetRequested$).pipe(
        switchMap(() => timer(1000)),
        map(() => ({})),
      ),
    );
    const autoTicks = yield* streamSignal(
      'autoTicks',
      fromSource(autoCountToggled$).pipe(
        switchMap(function* () {
          return (yield* isAutoCounting()) ? interval(1000) : never();
        }),
        map(() => ({})),
      ),
    );

    yield* state('count', 0, function* ({ set, update }) {
      yield* craftMethod('addOne', () => update((value) => value + 1));
      yield* craftMethod('subtractOne', () => update((value) => value - 1));
      yield* craftExpose(
        'incrementOnTick',
        afterRecomputation(autoTicks.value, () => update((value) => value + 1)),
      );
      yield* craftExpose(
        'resetOnCompletion',
        afterRecomputation(resetCompletion.value, () => set(0)),
      );
    });
    yield* state('isResetting', false, function* ({ set }) {
      yield* on$(resetRequested$, () => set(true));
      yield* craftExpose(
        'finishOnCompletion',
        afterRecomputation(resetCompletion.value, () => set(false)),
      );
    });

    yield* craftMethod('resetAfterDelay', function* () {
      resetRequested$.emit();
    });
    yield* craftMethod('toggleAutoCount', function* () {
      autoCountToggled$.emit();
    });
  },
);

const Counter = craftComponent(
  'Counter',
  { providers: [provideCounterView()] },
  () =>
    section({ class: example.page, 'data-testid': 'counter-page' }, [
      heading({ class: example.title }, 'Counter'),
      p({ class: example.text }, 'State, methods, and a timed event source.'),
      div({ class: example.card }, [
        span({ 'data-testid': 'counter-value' }, function* () {
          return String(yield* CounterView.count());
        }),
        div({ class: example.toolbar }, [
          button(
            'counter-subtract',
            {
              type: 'button',
              class: buttonUi.root,
              click: CounterView.count.subtractOne,
            },
            '−1',
          ),
          button(
            'counter-add',
            {
              type: 'button',
              class: buttonUi.root,
              click: CounterView.count.addOne,
            },
            '+1',
          ),
          button(
            'counter-reset',
            {
              type: 'button',
              class: buttonUi.root,
              disabled: CounterView.isResetting,
              click: CounterView.resetAfterDelay,
            },
            ifNode(
              CounterView.isResetting,
              () => 'Resetting…',
              () => 'Reset in 1 second',
            ),
          ),
          button(
            'counter-auto-count',
            {
              type: 'button',
              class: buttonUi.root,
              click: CounterView.toggleAutoCount,
            },
            ifNode(
              CounterView.isAutoCounting,
              () => 'Stop',
              () => 'Auto-count',
            ),
          ),
        ]),
      ]),
    ]),
);

export default Counter;
