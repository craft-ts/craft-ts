import { craftComponent, div, span, type Input } from '@craft-ts/component';
import { assign, unit } from '@craft-ts/style';
import { meter, meterVars } from './css-vars.style';
import {
  craftComputed,
  craftService,
  withProviders,
  type CraftServiceInput,
} from '@craft-ts/core';

const { AssignedMeterView, provideAssignedMeterView } = craftService(
  { name: 'assignedMeterView', providedIn: 'toProvide' },
  function* (inputs: {
    readonly $provided: { readonly value: CraftServiceInput<number> };
  }) {
    yield* craftComputed('valueLabel', function* () {
      return `Assigned value: ${yield* inputs.$provided.value()}%`;
    });
  },
);

/** Reads the registered `<percentage>` and never writes it: 35%, its initial value. */
export const RegisteredMeter = craftComponent('RegisteredMeter', () =>
  div({ class: meter.root }, [
    span('Initial value: 35%'),
    div({ class: meter.track }, div({ class: meter.fill })),
  ]),
);

/**
 * The same meter with the value assigned at runtime. The variable is typed, so
 * the browser interpolates it and the width transition runs on every change.
 */
export const AssignedMeter = craftComponent(
  'AssignedMeter',
  (input: { readonly value: Input<number> }) =>
    div({ class: meter.root }, [
      span(AssignedMeterView.valueLabel),
      div(
        { class: meter.track },
        div({
          class: meter.fill,
          style: function* () {
            return assign(meterVars.value, unit.pct(yield* input.value()));
          },
        }),
      ),
    ]),
).pipe(withProviders(({ value }) => [provideAssignedMeterView({ value })]));
