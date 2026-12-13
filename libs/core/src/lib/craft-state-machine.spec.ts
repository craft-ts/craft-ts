import { beforeEach, describe, expect, it } from 'vitest';
import type { Equal, Expect, PrettifyEqual } from 'test-type';
import { CraftTestBed } from './host/craft-test-bed';
import { craftUse } from './craft-use';
import { craftService, type GetServiceDependencies } from './craft-service';
import { craftComputed } from './craft-computed';
import { state } from './state';
import { source$ } from './source$';
import { on$ } from './on$';
import { afterRecomputation } from './after-recomputation';
import {
  craftStateMachine,
  initStateMachine,
  transitionsSetup,
  transitionGuard,
  transitionStep,
  type CraftMachineContext,
} from './craft-state-machine';
import { craftExpose } from './craft-primitive-gen';
import { craftMethod } from './craft-method';
import { ɵinjectCraftMethodReplayRegistry } from './craft-method-replay-registry';
import { checkCraftMachine, CraftMachineRandom } from './craft-machine-check';

it('checks a real state machine with a fresh injector and cleanup', () => {
  CraftTestBed.resetTestingModule();
  try {
    checkCraftMachine({
      seed: 1,
      runs: 1,
      steps: 2,
      initial: () =>
        CraftTestBed.runInCraftContext(() => {
          const machine = craftUse(
            craftStateMachine(
              'checkable',
              function* () {
                yield* source$<void, 'next$'>('next$');
              },
              function* (context, transit) {
                return {
                  ready: transitionStep(function* () {
                    yield* initStateMachine(() => transit());
                  }),
                  done: transitionStep(function* () {
                    yield* on$(context.next$, () => transit());
                  }),
                };
              },
              function* () {
                return {};
              },
            ),
          );
          return { machine, next$: craftUse(machine.context.next$) };
        }),
      generate: (_random: CraftMachineRandom) => 'advance' as const,
      transition: ({ machine, next$ }, command) => {
        if (command === 'advance') next$.emit();
        return { machine, next$ };
      },
      invariant: ({ machine }) => {
        const step = CraftTestBed.runInCraftContext(() =>
          craftUse(machine.currentStep()),
        );
        return step === 'done';
      },
    });
  } finally {
    CraftTestBed.resetTestingModule();
  }
});

it('derives named context and does not require each step to expose a view', () => {
  CraftTestBed.runInCraftContext(() => {
    const machine = craftUse(
      craftStateMachine(
        'submission',
        function* () {
          yield* state('count', 3);
          yield* source$<void, 'submit$'>('submit$');
        },
        function* (context, transit) {
          return {
            open: transitionStep(function* () {
              yield* initStateMachine(() => transit());
            }),
            pending: transitionStep(function* () {
              yield* on$(context.submit$, () => transit());
            }),
          };
        },
        function* (context) {
          return { open: { count: context.count, submit$: context.submit$ } };
        },
      ),
    );
    const initial = craftUse(machine.currentStepWithContext());
    expect(initial?.step).toBe('open');
    if (initial?.step !== 'open') throw new Error('Expected the open step');
    expect(craftUse(initial.count())).toBe(3);
    initial.submit$.emit();
    expect(craftUse(machine.currentStepWithContext())).toEqual({
      step: 'pending',
    });
  });
});

type ChildrenOf<Deps> = Deps extends { dependencies: infer Children }
  ? Children
  : never;
type HasDependency<
  Deps,
  Name extends string,
> = Name extends keyof ChildrenOf<Deps> ? true : false;

type TouchEvent = { readonly type: 'touch' | 'blur' };
type ValidateEvent = { readonly reason: string };
type SaveStatus = 'idle' | 'loading' | 'resolved';

const { SessionService } = craftService(
  { name: 'SessionService', providedIn: 'global' },
  function* () {
    yield* craftExpose('isAuthenticated', () => authenticated);
  },
);

const { PermissionsService } = craftService(
  { name: 'PermissionsService', providedIn: 'global' },
  function* () {
    yield* craftExpose('canEdit', () => editable);
  },
);

let authenticated = true;
let editable = true;

const contextFactory = function* () {
  const formValid = yield* state('formValid', true, function* ({ set }) {
    yield* craftMethod('deny', () => set(false));
  });
  const locked = yield* state('locked', false);
  const saveStatus = yield* state(
    'saveStatus',
    'idle' as SaveStatus,
    function* ({ set }) {
      yield* craftMethod('to', (status: SaveStatus) => set(status));
    },
  );
  const touchEvent = yield* source$<TouchEvent, 'touchEvent'>('touchEvent');
  const validateEvent = yield* source$<ValidateEvent, 'validateEvent'>(
    'validateEvent',
  );

  return { formValid, locked, saveStatus, touchEvent, validateEvent };
};

type MachineContext = CraftMachineContext<typeof contextFactory>;

const transitions = transitionsSetup(function* (
  context: MachineContext,
  transit,
) {
  return {
    reading: transitionStep(function* () {
      yield* initStateMachine(() => transit());

      yield* afterRecomputation(context.saveStatus, function* (status) {
        if (status === 'resolved') {
          yield* transit();
        }
      });
    }),

    editing: transitionStep(function* () {
      yield* on$(context.touchEvent, function* (event) {
        yield* transit(event).pipe(
          transitionGuard(function* ({
            context: machineContext,
            event: touch,
          }) {
            const permissions = yield* PermissionsService();

            return (
              (yield* machineContext.formValid()) &&
              touch.type === 'touch' &&
              permissions.canEdit()
            );
          }),
        );
      });
    }),

    saving: transitionStep(function* () {
      yield* on$(context.validateEvent, () => transit());
    }),
  };
}).pipe(
  transitionGuard(function* ({ context, to }) {
    const session = yield* SessionService();
    lastGlobalGuardTarget = to;

    return session.isAuthenticated() && !(yield* context.locked());
  }),
);

let lastGlobalGuardTarget: string | undefined;

function createMachine() {
  return craftUse(
    craftStateMachine(
      contextFactory,

      transitions,

      function* (context) {
        return {
          reading: { formValid: context.formValid },
          editing: { formValid: context.formValid },
          saving: { status: context.saveStatus },
        };
      },

      function* ({ context, currentStep, currentStepWithContext }) {
        yield* craftMethod('back', () =>
          context.validateEvent.emit({ reason: 'replay' }),
        );
        yield* craftComputed('isReading', function* () {
          return (yield* currentStep()) === 'reading';
        });
        yield* craftComputed('isSaving', function* () {
          return (yield* currentStep()) === 'saving';
        });
        yield* craftComputed('currentContext', function* () {
          return yield* currentStepWithContext();
        });
      },
    ),
  );
}

describe('craftStateMachine', () => {
  beforeEach(() => {
    CraftTestBed.resetTestingModule();
    authenticated = true;
    editable = true;
    lastGlobalGuardTarget = undefined;
  });

  it('takes its initial step from the first accepted initStateMachine transit', () => {
    const machine = CraftTestBed.runInCraftContext(createMachine);

    expect(craftUse(machine.currentStep())).toBe('reading');
    expect(craftUse(machine.isReading())).toBe(true);
    expect(craftUse(machine.isSaving())).toBe(false);
  });

  it('transitions when a registered source emits', () => {
    const machine = CraftTestBed.runInCraftContext(createMachine);

    machine.context.touchEvent.emit({ type: 'touch' });
    expect(craftUse(machine.currentStep())).toBe('editing');

    machine.context.validateEvent.emit({ reason: 'submit' });
    expect(craftUse(machine.currentStep())).toBe('saving');
  });

  it('registers insertion methods so replay can invoke them by address', () => {
    const machine = CraftTestBed.runInCraftContext(createMachine);
    const registry = CraftTestBed.runInCraftContext(
      ɵinjectCraftMethodReplayRegistry,
    );
    const address = registry
      .addresses()
      .find((candidate) => candidate.endsWith('method:back'));

    expect(address).toBeDefined();
    registry.invoke(address!, undefined, []);

    expect(craftUse(machine.currentStep())).toBe('saving');
  });

  it('reacts to a recomputation registered with afterRecomputation', () => {
    const machine = CraftTestBed.runInCraftContext(createMachine);

    machine.context.validateEvent.emit({ reason: 'submit' });
    expect(craftUse(machine.currentStep())).toBe('saving');

    craftUse(machine.context.saveStatus.to('resolved'));

    expect(craftUse(machine.currentStep())).toBe('reading');
  });

  it('refuses a transition rejected by a local guard', () => {
    const machine = CraftTestBed.runInCraftContext(createMachine);

    machine.context.touchEvent.emit({ type: 'blur' });

    expect(craftUse(machine.currentStep())).toBe('reading');
  });

  it('refuses every transition rejected by the global guard', () => {
    authenticated = false;
    expect(() => CraftTestBed.runInCraftContext(createMachine)).toThrow(
      'did not initialise',
    );
  });

  it('exposes the current step with its discriminant', () => {
    const machine = CraftTestBed.runInCraftContext(createMachine);

    expect(craftUse(machine.currentStepWithContext())).toEqual({
      step: 'reading',
      formValid: machine.context.formValid,
    });

    machine.context.validateEvent.emit({ reason: 'submit' });

    expect(craftUse(machine.currentStepWithContext())).toEqual({
      step: 'saving',
      status: machine.context.saveStatus,
    });
  });

  it('treats a transition to the current step as a no-op', () => {
    const machine = CraftTestBed.runInCraftContext(createMachine);

    machine.context.validateEvent.emit({ reason: 'submit' });
    expect(craftUse(machine.currentStep())).toBe('saving');

    lastGlobalGuardTarget = undefined;
    machine.context.validateEvent.emit({ reason: 'submit' });

    // The global guard never even runs for a transition that goes nowhere.
    expect(lastGlobalGuardTarget).toBeUndefined();
    expect(craftUse(machine.currentStep())).toBe('saving');
  });
});

describe('craftStateMachine typing', () => {
  it('carries dependencies yielded by the transitions second argument to the machine graph', () => {
    const { TransitionPolicy } = craftService(
      { name: 'TransitionPolicy', providedIn: 'toProvide' },
      function* () {
        yield* craftExpose('canEnter', () => true);
      },
    );

    const transitionsWithDependency = transitionsSetup(function* (
      _: MachineContext,
      transit,
    ) {
      const policy = yield* TransitionPolicy();

      return {
        reading: transitionStep(function* () {
          yield* initStateMachine(() =>
            transit().pipe(transitionGuard(() => policy.canEnter())),
          );
        }),
      };
    });

    const { StateMachineHost: _StateMachineHost } = craftService(
      { name: 'StateMachineHost', providedIn: 'function' },
      function* () {
        yield* craftStateMachine(
          'machine',
          contextFactory,
          transitionsWithDependency,
          function* () {
            return { reading: {} };
          },
        );
      },
    );

    type HostServiceDeps = GetServiceDependencies<typeof _StateMachineHost>;
    type _TransitionPolicyWasTracked = Expect<
      HasDependency<HostServiceDeps, 'TransitionPolicy'>
    >;
  });

  it('folds every guard, source and primitive dependency into the machine graph', () => {
    const { EditorMachine } = craftService(
      { name: 'EditorMachine', providedIn: 'function' },
      function* () {
        yield* craftStateMachine(
          'machine',
          contextFactory,
          transitions,
          function* (context) {
            return {
              reading: { formValid: context.formValid },
              editing: { formValid: context.formValid },
              saving: { status: context.saveStatus },
            };
          },
        );
      },
    );

    type Deps = GetServiceDependencies<typeof EditorMachine>;

    // A guard yielded on the setup pipe…
    type _Session = Expect<HasDependency<Deps, 'SessionService'>>;
    // …one yielded through `transit(event).pipe(transitionGuard(...))`, four
    // levels down (step → on$ → attempt → guard)…
    type _Permissions = Expect<HasDependency<Deps, 'PermissionsService'>>;
    // …and the sources the steps subscribe to.
    type _Touch = Expect<HasDependency<Deps, 'touchEvent'>>;
    type _Validate = Expect<HasDependency<Deps, 'validateEvent'>>;

    expect(typeof EditorMachine).toBe('function');
  });

  it('types currentStep and currentStepWithContext from the transitions record', () => {
    const machine = CraftTestBed.runInCraftContext(createMachine);

    type Step = ReturnType<typeof machine.currentStep>;
    type _Step = Expect<Equal<Step, 'reading' | 'editing' | 'saving'>>;

    type CurrentStepWithContext = ReturnType<
      typeof machine.currentStepWithContext
    >;
    // The machine intersects the step discriminant with its context object, so
    // compare the flattened shapes.
    type _CurrentStepWithContext = Expect<
      PrettifyEqual<
        CurrentStepWithContext,
        | { readonly step: 'reading'; formValid: MachineContext['formValid'] }
        | { readonly step: 'editing'; formValid: MachineContext['formValid'] }
        | { readonly step: 'saving'; status: MachineContext['saveStatus'] }
      >
    >;

    expect(craftUse(machine.currentStep())).toBe('reading');
  });

  it('exposes source emissions from insertions as yieldable actions', () => {
    const machine = CraftTestBed.runInCraftContext(() =>
      craftUse(
        craftStateMachine(
          contextFactory,
          transitions,
          function* (context) {
            return {
              reading: { formValid: context.formValid },
              editing: { formValid: context.formValid },
              saving: { status: context.saveStatus },
            };
          },
          function* ({ context }) {
            yield* craftExpose('touchEvent', context.touchEvent);
          },
        ),
      ),
    );

    type EmitResult = ReturnType<typeof machine.touchEvent.emit>;
    type _EmitResult = Expect<
      Equal<EmitResult, Generator<unknown, void, unknown>>
    >;

    expect(typeof machine.touchEvent.emit).toBe('function');
  });

  it('rejects a machine whose transitions never initialise', () => {
    const uninitialised = transitionsSetup(function* (
      context: MachineContext,
      transit,
    ) {
      return {
        idle: transitionStep(function* () {
          yield* on$(context.validateEvent, () => transit());
        }),
      };
    });

    CraftTestBed.runInCraftContext(() => {
      expect(() =>
        craftStateMachine(
          contextFactory,
          // @ts-expect-error `yield* initStateMachine(...)` is missing.
          uninitialised,
          function* () {
            return { idle: {} };
          },
        ),
      ).toThrow('did not initialise');
    });

    expect(true).toBe(true);
  });
});

describe('craftStateMachine guards', () => {
  const stepGuarded = transitionsSetup(function* (
    context: MachineContext,
    transit,
  ) {
    return {
      reading: transitionStep(function* () {
        yield* initStateMachine(() => transit());
      }),

      editing: transitionStep(function* () {
        yield* on$(context.touchEvent, () => transit());
      }).pipe(
        // A step guard only answers for the transitions declared in its own
        // block; a plain lambda is enough when nothing has to be resolved.
        transitionGuard(({ context: machineContext }) =>
          craftUse(machineContext.formValid()),
        ),
      ),

      saving: transitionStep(function* () {
        yield* on$(context.validateEvent, () => transit());
      }),
    };
  });

  function createStepGuardedMachine() {
    return craftUse(
      craftStateMachine(contextFactory, stepGuarded, function* (context) {
        return {
          reading: context.formValid,
          editing: context.formValid,
          saving: context.saveStatus,
        };
      }),
    );
  }

  beforeEach(() => {
    CraftTestBed.resetTestingModule();
  });

  it('applies a step guard only to the transitions of that step', () => {
    const machine = CraftTestBed.runInCraftContext(createStepGuardedMachine);

    craftUse(machine.context.formValid.deny());
    machine.context.touchEvent.emit({ type: 'touch' });
    expect(craftUse(machine.currentStep())).toBe('reading');

    // `saving` carries no step guard, so the same denied form does not block it.
    machine.context.validateEvent.emit({ reason: 'submit' });
    expect(craftUse(machine.currentStep())).toBe('saving');
  });

  it('lets the transition through once the step guard accepts', () => {
    const machine = CraftTestBed.runInCraftContext(createStepGuardedMachine);

    machine.context.touchEvent.emit({ type: 'touch' });

    expect(craftUse(machine.currentStep())).toBe('editing');
  });
});

describe('craftStateMachine naming', () => {
  beforeEach(() => {
    CraftTestBed.resetTestingModule();
    authenticated = true;
  });

  it('accepts a leading name, like every other craft primitive', () => {
    const machine = CraftTestBed.runInCraftContext(() =>
      craftUse(
        craftStateMachine(
          'editorMachine',
          contextFactory,
          transitions,
          function* (context) {
            return {
              reading: context.formValid,
              editing: context.formValid,
              saving: context.saveStatus,
            };
          },
        ),
      ),
    );

    expect(craftUse(machine.currentStep())).toBe('reading');
  });
});

describe('craftStateMachine bare transitions', () => {
  // No machine-wide guard here, so the setup generator is passed as-is:
  // `transitionsSetup(...)` is only needed to hang a `.pipe(...)` off it.
  function createBareMachine() {
    return craftUse(
      craftStateMachine(
        contextFactory,

        function* (context, transit) {
          return {
            reading: transitionStep(function* () {
              yield* initStateMachine(() => transit());
            }),

            saving: transitionStep(function* () {
              yield* on$(context.validateEvent, function* () {
                yield* transit().pipe(
                  transitionGuard(function* () {
                    const permissions = yield* PermissionsService();
                    return permissions.canEdit();
                  }),
                );
              });
            }),
          };
        },

        function* (context) {
          return {
            reading: { formValid: context.formValid },
            saving: { status: context.saveStatus },
          };
        },
      ),
    );
  }

  beforeEach(() => {
    CraftTestBed.resetTestingModule();
    editable = true;
  });

  it('accepts the setup generator without transitionsSetup', () => {
    const machine = CraftTestBed.runInCraftContext(createBareMachine);

    expect(craftUse(machine.currentStep())).toBe('reading');

    machine.context.validateEvent.emit({ reason: 'submit' });
    expect(craftUse(machine.currentStep())).toBe('saving');
  });

  it('types the setup context without an annotation', () => {
    const machine = CraftTestBed.runInCraftContext(createBareMachine);

    type Step = ReturnType<typeof machine.currentStep>;
    // No `| undefined`: `initStateMachine(...)` is required at the type level,
    // so a machine always has a step.
    type _Step = Expect<Equal<Step, 'reading' | 'saving'>>;

    expect(craftUse(machine.currentStep())).toBe('reading');
  });

  it('still folds a guard dependency into the machine graph', () => {
    const { BareMachine } = craftService(
      { name: 'BareMachine', providedIn: 'function' },
      function* () {
        yield* craftStateMachine(
          'machine',
          contextFactory,
          function* (context, transit) {
            return {
              reading: transitionStep(function* () {
                yield* initStateMachine(() => transit());
              }),
              saving: transitionStep(function* () {
                yield* on$(context.validateEvent, function* () {
                  yield* transit().pipe(
                    transitionGuard(function* () {
                      const permissions = yield* PermissionsService();
                      return permissions.canEdit();
                    }),
                  );
                });
              }),
            };
          },
          function* (context) {
            return {
              reading: { formValid: context.formValid },
              saving: { status: context.saveStatus },
            };
          },
        );
      },
    );

    type Deps = GetServiceDependencies<typeof BareMachine>;
    type _Permissions = Expect<HasDependency<Deps, 'PermissionsService'>>;
    type _Validate = Expect<HasDependency<Deps, 'validateEvent'>>;

    expect(typeof BareMachine).toBe('function');
  });

  it('still rejects bare transitions that never initialise', () => {
    CraftTestBed.runInCraftContext(() => {
      expect(() =>
        craftStateMachine(
          contextFactory,
          // @ts-expect-error `yield* initStateMachine(...)` is missing.
          function* (context, transit) {
            return {
              idle: transitionStep(function* () {
                yield* on$(context.validateEvent, () => transit());
              }),
            };
          },
          function* () {
            return { idle: {} };
          },
        ),
      ).toThrow('did not initialise');
    });

    expect(true).toBe(true);
  });
});
