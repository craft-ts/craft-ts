import {
  button,
  craftComponent,
  div,
  p,
  type Input,
  heading,
} from '@craft-ts/component';
import {
  withProviders,
  craftExpose,
  craftService,
  state,
  type CraftServiceInput,
  craftMethod,
  craftComputed,
} from '@craft-ts/core';
import { buttonUi } from '@craft-ts/ui/style';
import { sendContext } from './demo-send-context.style';

export const { SendContextCounterView, provideSendContextCounterView } =
  craftService(
    { name: 'sendContextCounterView', providedIn: 'toProvide' },
    function* (inputs: {
      readonly $provided: { readonly initialValue: CraftServiceInput<number> };
    }) {
      const { initialValue } = inputs.$provided;

      yield* state(
        'counter',
        yield* initialValue(),
        function* ({ state: count, update }) {
          yield* craftComputed('valueLabel', function* () {
            return `Value: ${yield* count()}`;
          });
          yield* craftMethod('increment', () => update((value) => value + 1));
          yield* craftMethod('decrement', () => update((value) => value - 1));
        },
      );
      yield* craftExpose('initialValue', initialValue);
    },
  );

export const SendContextCounterComponent = craftComponent(
  'SendContextCounterComponent',
  (_inputs: { readonly initialValue: Input<number> }) =>
    div({ class: sendContext.card }, [
      heading('Counter'),
      p(
        { class: sendContext.value },
        SendContextCounterView.counter.valueLabel,
      ),
      div({ class: sendContext.buttons }, [
        button(
          'increment',
          {
            class: buttonUi.root,
            'data-variant': 'secondary',
            type: 'button',
            click: function* () {
              yield* (yield* SendContextCounterView()).counter.increment();
            },
          },
          'Increment',
        ),
        button(
          'decrement',
          {
            class: buttonUi.root,
            'data-variant': 'secondary',
            type: 'button',
            click: function* () {
              yield* (yield* SendContextCounterView()).counter.decrement();
            },
          },
          'Decrement',
        ),
      ]),
    ]),
).pipe(
  withProviders(({ initialValue }) => [
    provideSendContextCounterView({ initialValue }),
  ]),
);

export type SendContextCounterComponent = typeof SendContextCounterComponent;
