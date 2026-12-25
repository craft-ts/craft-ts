import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Equal, Expect } from 'test-type';
import {
  activateCraftTemporalRuntime,
  createServerPlatform,
  craftExpose,
  craftService,
  craftStateMachine,
  craftUse,
  initStateMachine,
  on$,
  provideCraftPlatform,
  provideCraftTemporalRuntime,
  provideStorageService,
  SessionStorageService,
  source$,
  transitionGuard,
  transitionsSetup,
  transitionStep,
  VirtualCraftTemporalRuntime,
  withBackNavigation,
  withStateMachineHistory,
  type GetServiceDependencies,
} from '@craft-ts/core';
import { CraftTestBed } from '@craft-ts/core/testing';
import { delay, stepHeldFor, tap } from '../index';

/** What the machine history of the restoration tests needs. */
const storage = () => [
  provideStorageService(function* () {
    return yield* SessionStorageService();
  }),
];

/**
 * `reading / editing / saved`: `saved` is reached by `saved$` or `undo$` and
 * goes back to `reading` once it has been held for `ms`.
 */
function createEditor(ms = 2_000) {
  return craftUse(
    craftStateMachine(
      'editor',
      function* () {
        yield* source$<void, 'edit$'>('edit$');
        yield* source$<void, 'saved$'>('saved$');
        yield* source$<void, 'undo$'>('undo$');
      },
      function* (context, transit) {
        return {
          reading: transitionStep(function* () {
            yield* initStateMachine(() => transit());
            yield* on$(stepHeldFor('saved', ms), () => transit());
          }),
          editing: transitionStep(function* () {
            yield* on$(context.edit$, () => transit());
          }),
          saved: transitionStep(function* () {
            yield* on$(context.saved$, () => transit());
            yield* on$(context.undo$, () => transit());
          }),
        };
      },
      function* () {
        return {};
      },
      withStateMachineHistory(withBackNavigation()),
    ),
  );
}

describe('stepHeldFor', () => {
  let clock: VirtualCraftTemporalRuntime;

  beforeEach(() => {
    CraftTestBed.resetTestingModule();
    clock = new VirtualCraftTemporalRuntime();
    CraftTestBed.configureTestingModule({
      providers: [provideCraftTemporalRuntime(clock), ...storage()],
    });
  });

  afterEach(() => CraftTestBed.resetTestingModule());

  function setup(ms?: number) {
    return CraftTestBed.runInCraftContext(() => {
      const machine = createEditor(ms);
      const step = () =>
        CraftTestBed.runInCraftContext(() => craftUse(machine.currentStep()));
      return {
        machine,
        step,
        edit: craftUse(machine.context.edit$),
        saved: craftUse(machine.context.saved$),
        undo: craftUse(machine.context.undo$),
      };
    });
  }

  it('leaves the step once it has been held for the delay', async () => {
    const editor = setup();
    editor.saved.emit();

    await clock.advanceBy(1_999);
    expect(editor.step()).toBe('saved');
    await clock.advanceBy(1);
    expect(editor.step()).toBe('reading');
  });

  it('does nothing when the machine leaves the step before the delay', async () => {
    const editor = setup();
    editor.saved.emit();
    await clock.advanceBy(500);
    editor.edit.emit();

    expect(clock.pendingTasks()).toEqual([]);
    await clock.advanceBy(10_000);
    expect(editor.step()).toBe('editing');
  });

  it('starts over when the step is entered again by the same event', async () => {
    const editor = setup();
    editor.saved.emit();
    await clock.advanceBy(1_500);
    editor.edit.emit();
    editor.saved.emit();

    await clock.advanceBy(1_999);
    expect(editor.step()).toBe('saved');
    await clock.advanceBy(1);
    expect(editor.step()).toBe('reading');
  });

  it('starts over when the step is entered again by another event', async () => {
    const editor = setup();
    editor.saved.emit();
    await clock.advanceBy(500);
    editor.edit.emit();
    await clock.advanceBy(1_000);
    editor.undo.emit();

    await clock.advanceBy(1_999);
    expect(editor.step()).toBe('saved');
    await clock.advanceBy(1);
    expect(editor.step()).toBe('reading');
  });

  it('keeps the running delay when a transition targets the current step', async () => {
    const editor = setup();
    editor.saved.emit();
    await clock.advanceBy(1_500);
    editor.undo.emit();

    await clock.advanceBy(500);
    expect(editor.step()).toBe('reading');
  });

  it('accepts a zero delay, which still runs after the transition', async () => {
    const editor = setup(0);
    editor.saved.emit();
    expect(editor.step()).toBe('saved');

    await clock.advanceBy(0);
    expect(editor.step()).toBe('reading');
  });

  it('runs two delays held on the same step', async () => {
    const seen: string[] = [];
    const step = CraftTestBed.runInCraftContext(() => {
      const machine = craftUse(
        craftStateMachine(
          function* () {
            yield* source$<void, 'open$'>('open$');
          },
          function* (context, transit) {
            return {
              closed: transitionStep(function* () {
                yield* initStateMachine(() => transit());
                yield* on$(stepHeldFor('open', 3_000), () => transit());
              }),
              open: transitionStep(function* () {
                yield* on$(context.open$, () => transit());
                yield* on$(stepHeldFor('open', 1_000), () => {
                  seen.push('warned');
                });
              }),
            };
          },
          function* () {
            return {};
          },
        ),
      );
      craftUse(machine.context.open$).emit();
      return () =>
        CraftTestBed.runInCraftContext(() => craftUse(machine.currentStep()));
    });

    await clock.advanceBy(1_000);
    expect(seen).toEqual(['warned']);
    expect(step()).toBe('open');
    await clock.advanceBy(2_000);
    expect(step()).toBe('closed');
  });

  it('does not fire again for the same entry when a guard refuses the move', async () => {
    let attempts = 0;
    const step = CraftTestBed.runInCraftContext(() => {
      const machine = craftUse(
        craftStateMachine(
          function* () {
            yield* source$<void, 'lock$'>('lock$');
          },
          function* (context, transit) {
            return {
              open: transitionStep(function* () {
                yield* on$(stepHeldFor('locked', 1_000), () =>
                  transit().pipe(
                    transitionGuard(() => {
                      attempts++;
                      return false;
                    }),
                  ),
                );
                yield* initStateMachine(() => transit());
              }),
              locked: transitionStep(function* () {
                yield* on$(context.lock$, () => transit());
              }),
            };
          },
          function* () {
            return {};
          },
        ),
      );
      // The initial transition is guarded by nothing: only the delayed one is.
      craftUse(machine.context.lock$).emit();
      return () =>
        CraftTestBed.runInCraftContext(() => craftUse(machine.currentStep()));
    });

    await clock.advanceBy(10_000);
    expect(attempts).toBe(1);
    expect(step()).toBe('locked');
  });

  it('starts the full delay again after a restoration', async () => {
    const editor = setup();
    editor.saved.emit();
    await clock.advanceBy(500);
    editor.edit.emit();

    CraftTestBed.runInCraftContext(() => craftUse(editor.machine.back()));
    expect(editor.step()).toBe('saved');
    await clock.advanceBy(1_999);
    expect(editor.step()).toBe('saved');
    await clock.advanceBy(1);
    expect(editor.step()).toBe('reading');
  });

  it('cancels the delay when a restoration leaves the step', async () => {
    const editor = setup();
    editor.saved.emit();

    CraftTestBed.runInCraftContext(() => craftUse(editor.machine.back()));
    expect(editor.step()).toBe('reading');
    expect(clock.pendingTasks()).toEqual([]);
  });

  it('waits for the replay clock', async () => {
    const replayClock = new VirtualCraftTemporalRuntime();
    const release = activateCraftTemporalRuntime(replayClock);
    try {
      const editor = setup();
      editor.saved.emit();

      await clock.advanceBy(10_000);
      expect(editor.step()).toBe('saved');
      await replayClock.advanceBy(2_000);
      expect(editor.step()).toBe('reading');
    } finally {
      release();
    }
  });

  it('leaves no timer once its host is destroyed', () => {
    const editor = setup();
    editor.saved.emit();
    expect(clock.pendingTasks()).toHaveLength(1);

    CraftTestBed.resetTestingModule();
    expect(clock.pendingTasks()).toEqual([]);
  });

  it('does not start on the server', () => {
    CraftTestBed.resetTestingModule();
    CraftTestBed.configureTestingModule({
      providers: [
        provideCraftTemporalRuntime(clock),
        provideCraftPlatform(createServerPlatform()) as never,
        ...storage(),
      ],
    });
    const editor = setup();
    editor.saved.emit();

    expect(editor.step()).toBe('saved');
    expect(clock.pendingTasks()).toEqual([]);
  });

  it('refuses a delay that is not a finite, non-negative number', () => {
    for (const ms of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => setup(ms)).toThrow('finite, non-negative');
    }
  });

  it('refuses to be used outside a transitionStep', () => {
    expect(() => stepHeldFor('saved', 1)).toThrow(
      'stepHeldFor(...) can only be used inside a transitionStep(...) of a craftStateMachine.',
    );
  });

  it('shows why delay(...) does not do the same: it survives the step', async () => {
    const step = CraftTestBed.runInCraftContext(() => {
      const machine = craftUse(
        craftStateMachine(
          function* () {
            yield* source$<void, 'saved$'>('saved$');
            yield* source$<void, 'edit$'>('edit$');
          },
          function* (context, transit) {
            return {
              reading: transitionStep(function* () {
                yield* initStateMachine(() => transit());
                yield* on$(context.saved$.pipe(delay(2_000)), () => transit());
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
        ),
      );
      craftUse(machine.context.saved$).emit();
      craftUse(machine.context.edit$).emit();
      return () =>
        CraftTestBed.runInCraftContext(() => craftUse(machine.currentStep()));
    });

    await clock.advanceBy(2_000);
    expect(step()).toBe('reading');
  });
});

describe('stepHeldFor typing', () => {
  const { DelayPolicy } = craftService(
    { name: 'DelayPolicy', providedIn: 'global' },
    function* () {
      yield* craftExpose('allowed', () => true);
    },
  );

  it('keeps the steps a closed union and the service dependencies', () => {
    CraftTestBed.runInCraftContext(() => {
      const machine = craftUse(
        craftStateMachine(
          function* () {
            yield* source$<void, 'open$'>('open$');
          },
          function* (context, transit) {
            return {
              closed: transitionStep(function* () {
                yield* initStateMachine(() => transit());
                yield* on$(stepHeldFor('open', 1), function* () {
                  const policy = yield* DelayPolicy();
                  return yield* transit().pipe(
                    transitionGuard(() => policy.allowed()),
                  );
                });
              }),
              open: transitionStep(function* () {
                yield* on$(context.open$, () => transit());
              }),
            };
          },
          function* () {
            return {};
          },
        ),
      );
      type Step = ReturnType<typeof machine.currentStep>;
      type _Step = Expect<Equal<Step, 'closed' | 'open'>>;
      expect(machine).toBeDefined();
    });

    const { Host: _Host } = craftService(
      { name: 'Host', providedIn: 'function' },
      function* () {
        yield* craftStateMachine(
          function* () {
            return {};
          },
          function* (_context, transit) {
            return {
              closed: transitionStep(function* () {
                yield* initStateMachine(() => transit());
                yield* on$(stepHeldFor('closed', 1), function* () {
                  const policy = yield* DelayPolicy();
                  return yield* transit().pipe(
                    transitionGuard(() => policy.allowed()),
                  );
                });
              }),
            };
          },
          function* () {
            return {};
          },
        );
      },
    );
    // A service yielded behind stepHeldFor still joins the machine graph.
    type Deps = GetServiceDependencies<typeof _Host>;
    type _Policy = Expect<
      Equal<
        'DelayPolicy' extends keyof NonNullable<
          Deps extends { dependencies: infer Children } ? Children : Deps
        >
          ? true
          : false,
        true
      >
    >;
  });

  it('refuses a step the machine does not declare', () => {
    CraftTestBed.runInCraftContext(() => {
      craftStateMachine(
        function* () {
          yield* source$<void, 'open$'>('open$');
        },
        // @ts-expect-error stepHeldFor: no step named 'opne' in this machine.
        function* (context, transit) {
          return {
            open: transitionStep(function* () {
              yield* initStateMachine(() => transit());
              yield* on$(context.open$, () => transit());
              yield* on$(stepHeldFor('opne', 1), () => transit());
            }),
          };
        },
        function* () {
          return {};
        },
      );
    });
    expect(true).toBe(true);
  });

  it('refuses it through pipe(...), with a standalone setup and a plain callback', () => {
    const setup = transitionsSetup(function* (_context: object, transit) {
      return {
        only: transitionStep(function* () {
          yield* initStateMachine(() => transit());
          yield* on$(stepHeldFor('other', 1).pipe(tap(() => 1)), () => {
            /* no transition */
          });
        }),
      };
    });
    CraftTestBed.runInCraftContext(() => {
      craftStateMachine(
        function* () {
          return {};
        },
        // @ts-expect-error stepHeldFor: no step named 'other' in this machine.
        setup,
        function* () {
          return {};
        },
      );
    });
    expect(true).toBe(true);
  });

  it('accepts a machine with a single step', () => {
    CraftTestBed.runInCraftContext(() => {
      const machine = craftUse(
        craftStateMachine(
          function* () {
            return {};
          },
          function* (_context, transit) {
            return {
              only: transitionStep(function* () {
                yield* initStateMachine(() => transit());
                yield* on$(stepHeldFor('only', 1), () => transit());
              }),
            };
          },
          function* () {
            return {};
          },
        ),
      );
      expect(machine).toBeDefined();
    });
  });
});
