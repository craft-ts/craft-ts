import {
  craftComponent,
  p,
  provideCraftRootComponent,
  renderCraft,
} from '@craft-ts/component';
import {
  craftStateMachine,
  initStateMachine,
  on$,
  provideCraftTemporalRuntime,
  transitionStep,
  VirtualCraftTemporalRuntime,
} from '@craft-ts/core';
import { describe, expect, it } from 'vitest';
import { stepHeldFor } from '../index';

// A whole server request: the machine starts on a step that leaves by itself.
describe('stepHeldFor in a server render', () => {
  it('answers with the step it started on and schedules nothing', async () => {
    const clock = new VirtualCraftTemporalRuntime();
    // Read while the page renders: the request destroys the app afterwards,
    // which would cancel any timer before the test could see it.
    const armed: number[] = [];
    const Saved = craftComponent('StepHeldSaved', function* () {
      const editor = yield* craftStateMachine(
        'editor',
        function* () {
          return {};
        },
        function* (_context, transit) {
          return {
            saved: transitionStep(function* () {
              yield* initStateMachine(() => transit());
              yield* on$(stepHeldFor('reading', 60_000), () => transit());
            }),
            reading: transitionStep(function* () {
              yield* on$(stepHeldFor('saved', 60_000), () => transit());
            }),
          };
        },
        function* () {
          return {};
        },
      );
      return p(() => {
        armed.push(clock.pendingTasks().length);
        return editor.currentStep();
      });
    });

    const { rootHtml } = await renderCraft({
      config: {
        providers: [
          provideCraftRootComponent(Saved),
          provideCraftTemporalRuntime(clock),
        ],
      },
      timeoutMs: 1_000,
    });

    expect(rootHtml).toContain('saved');
    expect(armed.length).toBeGreaterThan(0);
    expect(armed.every((count) => count === 0)).toBe(true);
  });
});
