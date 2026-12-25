import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  craftUse,
  provideCraftTemporalRuntime,
  VirtualCraftTemporalRuntime,
} from '@craft-ts/core';
import { CraftTestBed } from '@craft-ts/core/testing';

// #region machine
import {
  craftStateMachine,
  initStateMachine,
  on$,
  source$,
  transitionStep,
} from '@craft-ts/core';
import { stepHeldFor } from '@craft-ts/stream';

const createProfileEditor = () =>
  craftStateMachine(
    'profileEditor',
    function* () {
      yield* source$<void, 'edit$'>('edit$');
      yield* source$<void, 'saved$'>('saved$');
    },
    function* (context, transit) {
      return {
        reading: transitionStep(function* () {
          yield* initStateMachine(() => transit());
          // Back to reading once "saved" has been shown for 2 seconds.
          yield* on$(stepHeldFor('saved', 2_000), () => transit());
        }),
        editing: transitionStep(function* () {
          yield* on$(context.edit$, () => transit());
        }),
        saved: transitionStep(function* () {
          yield* on$(context.saved$, () => transit());
        }),
      };
    },
    function* () {
      return {};
    },
  );
// #endregion machine

describe('leaving a step after a delay', () => {
  let clock: VirtualCraftTemporalRuntime;

  beforeEach(() => {
    CraftTestBed.resetTestingModule();
    clock = new VirtualCraftTemporalRuntime();
    CraftTestBed.configureTestingModule({
      providers: [provideCraftTemporalRuntime(clock)],
    });
  });
  afterEach(() => CraftTestBed.resetTestingModule());

  const setup = () =>
    CraftTestBed.runInCraftContext(() => craftUse(createProfileEditor()));

  it('goes back to reading after the delay', async () => {
    const machine = setup();
    machine.context.saved$.emit();

    await clock.advanceBy(1_999);
    expect(craftUse(machine.currentStep())).toBe('saved');
    await clock.advanceBy(1);
    expect(craftUse(machine.currentStep())).toBe('reading');
  });

  it('does not close the form the user has opened again', async () => {
    const machine = setup();
    machine.context.saved$.emit();
    await clock.advanceBy(500);
    machine.context.edit$.emit();

    await clock.advanceBy(5_000);
    expect(craftUse(machine.currentStep())).toBe('editing');
  });
});
