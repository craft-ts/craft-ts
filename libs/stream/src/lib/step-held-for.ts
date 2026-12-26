import {
  craftUntracked as untracked,
  type CraftStepHeldRequest,
  type RuntimeTemporalAwaitRequest,
} from '@craft-ts/core';
import {
  ɵinjectCraftPlatform,
  ɵrequireMachineScope,
} from '@craft-ts/core/internal';
import { createCraftStream, type CraftStream } from './craft-stream';
import { switchMap } from './operators/flatten';
import { filter, map } from './operators/transform';
import { never } from './sources-extra';
import { timer } from './sources-timed';

/**
 * Emits once when the machine has stayed on `step` for `ms` milliseconds.
 * Leaving the step cancels the delay, and entering it again starts it over —
 * unlike `delay(ms)`, which fires whatever the machine did in the meantime.
 *
 * ```ts
 * reading: transitionStep(function* () {
 *   yield* on$(stepHeldFor('saved', 2_000), () => transit());
 * }),
 * ```
 *
 * Only usable inside a `transitionStep(...)`; `craftStateMachine` checks that it
 * declares `step`. It never starts on the server.
 */
export function stepHeldFor<const Step extends string>(
  step: Step,
  ms: number,
): CraftStream<void, CraftStepHeldRequest<Step> | RuntimeTemporalAwaitRequest> {
  const { runtime } = ɵrequireMachineScope('stepHeldFor(...)');
  if (!Number.isFinite(ms) || ms < 0) {
    throw new RangeError(
      `stepHeldFor(...) needs a finite, non-negative delay; received ${ms}.`,
    );
  }

  const onServer = ɵinjectCraftPlatform()?.kind === 'server';
  const isHeld = () => untracked(() => runtime.currentStep()) === step;
  const publications = createCraftStream<void>((_context, sink) => {
    const publish = () => sink.next();
    runtime.stepListeners.add(publish);
    publish();
    return { unsubscribe: () => runtime.stepListeners.delete(publish) };
  });

  return publications.pipe(
    switchMap(() => (!onServer && isHeld() ? timer(ms) : never())),
    // The timer is cancelled on leave; checked again before the callback.
    filter(isHeld),
    map(() => undefined),
  );
}
