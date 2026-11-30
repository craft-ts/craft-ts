import { craftComputed, craftService, state, craftExpose, craftMethod } from '@craft-ts/core';

type Units = 'metric' | 'imperial';

export const { ControlRoomView, provideControlRoomView } = craftService(
  { name: 'controlRoomView', providedIn: 'toProvide' },
  function* () {
    yield* state('activity', 0, function* ({ state: read, update }) {
      const record = () => update((count) => count + 1);
      yield* craftExpose('gaugeDecremented', record);
      yield* craftExpose('gaugeIncremented', record);
      yield* craftExpose('gaugeReset', record);
      yield* craftExpose('switchToggled', record);
      yield* craftExpose('sliderMoved', record);
      yield* craftExpose('textEdited', record);
      yield* craftExpose('ratingChanged', record);
      yield* craftExpose('disclosureToggled', record);
      yield* craftExpose('tabSelected', record);
      yield* craftExpose('stepperMovedBack', record);
      yield* craftExpose('stepperAdvanced', record);
      yield* craftExpose('colorChosen', record);
      yield* craftExpose('checklistToggled', record);
      yield* craftComputed('label', function* () {
        const count = yield* read();
        return count === 0 ? 'No interaction yet' : `${count} interaction${count > 1 ? 's' : ''}`;
      });
    });
    yield* state('compact', false, function* ({ state: read, update }) {
      yield* craftMethod('toggle', () => update((value) => !value));
      yield* craftComputed('density', function* () {
        return (yield* read()) ? 'compact' : 'comfortable';
      });
    });
    const initialUnits = (): Units => 'metric';
    yield* state('units', initialUnits(), function* ({ set }) {
      yield* craftMethod('chooseMetric', () => set('metric'));
      yield* craftMethod('chooseImperial', () => set('imperial'));
    });
  },
);
