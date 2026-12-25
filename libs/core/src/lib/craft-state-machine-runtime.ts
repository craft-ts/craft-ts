import {
  DestroyRef,
  effect,
  inject,
  CraftInjector,
  runInCraftContext,
  untracked,
  type Signal,
} from './host/craft-compat';
import {
  isGenerator,
  runCraftGenerator,
  SERVICE_TRACKED_DEPS_REQUEST_MARKER,
} from './craft-generator-runtime';
import type { CraftWritableSignal } from './host/craft-signal';

/**
 * Runtime core of `craftStateMachine`, kept in its own module so `on$` can
 * register machine callbacks without importing the
 * public state-machine surface (which imports them back for its own typing).
 */

const MACHINE_INVALID_YIELD_ERROR_MESSAGE =
  'craftStateMachine generators can only yield craftService dependencies or exposed dependency helpers.';
const MACHINE_APP_START_ERROR_MESSAGE =
  'craftStateMachine generators do not support onAppStart(...).';

/** A guard as the machine stores it: any transition in, truthiness out. */
export type RuntimeTransitionGuard = (transition: {
  readonly from: string | undefined;
  readonly to: string;
  readonly context: unknown;
  readonly event: unknown;
}) => unknown;

/** What an accepted or refused `transit(...)` reports to its observers. */
export type MachineTransitionRecord = Readonly<{
  from: string | undefined;
  to: string;
  event: unknown;
  accepted: boolean;
}>;

export type MachineTransitionObserver = (
  record: MachineTransitionRecord,
) => void;

export type MachineRuntime = {
  readonly context: unknown;
  readonly currentStep: CraftWritableSignal<string | undefined>;
  readonly globalGuards: readonly RuntimeTransitionGuard[];
  readonly stepGuards: Map<string, readonly RuntimeTransitionGuard[]>;
  readonly injector: CraftInjector;
  readonly initRegistrations: Array<() => void>;
  readonly observers: Set<MachineTransitionObserver>;
  /**
   * Told synchronously that a step was published, whether by a transition or by
   * a restoration: what follows the current step (`stepHeldFor`) must see a
   * leave and a return made within the same tick.
   */
  readonly stepListeners: Set<() => void>;
  /**
   * While suspended, the machine's registrations do not run. Restoring a
   * captured value would otherwise re-fire the very reactions that produced
   * the transition being replayed, and the machine would fight the replay.
   */
  suspended: boolean;
};

/**
 * The step currently being installed (or the step a registered callback was
 * declared under). `transit(...)` reads it to know its target, which is why the
 * registration helpers restore it around every deferred callback.
 */
export type MachineScope = {
  readonly runtime: MachineRuntime;
  readonly target: string;
};

declare const HELD_STEP: unique symbol;

/**
 * Type-only: what a `stepHeldFor(step, ms)` stream advertises in its yielded
 * union, so `craftStateMachine` can check the step name against its own steps.
 */
export interface CraftStepHeldRequest<Step extends string = string> {
  readonly [HELD_STEP]: Step;
}

/** The held-step requests of a stream's yielded union; `any` carries none. */
export type ɵHeldStepRequests<Yielded> = 0 extends 1 & Yielded
  ? never
  : Extract<Yielded, CraftStepHeldRequest>;

let activeScope: MachineScope | undefined;

export function ɵactiveMachineScope(): MachineScope | undefined {
  return activeScope;
}

export function ɵrequireMachineScope(helper: string): MachineScope {
  if (!activeScope) {
    throw new Error(
      `${helper} can only be used inside a transitionStep(...) of a craftStateMachine.`,
    );
  }
  return activeScope;
}

export function ɵwithMachineScope<Result>(
  scope: MachineScope,
  run: () => Result,
): Result {
  const previous = activeScope;
  activeScope = scope;
  try {
    return run();
  } finally {
    activeScope = previous;
  }
}

/**
 * Drives a generator produced inside a machine (a step installation, a
 * registered callback, one of the machine factories) through the synchronous
 * craft runtime, so `yield* SomeService()` resolves against the machine's
 * injector.
 */
export function ɵdriveMachineGenerator(
  value: unknown,
  injector: CraftInjector,
  contextExposures?: Parameters<typeof runCraftGenerator>[0]['collectExposed'],
): unknown {
  if (!isGenerator(value)) {
    return value;
  }

  return runCraftGenerator({
    iterator: value,
    injector,
    hostScope: 'function',
    collectExposed: contextExposures,
    invalidYieldErrorMessage: MACHINE_INVALID_YIELD_ERROR_MESSAGE,
    multipleAppStartErrorMessage: MACHINE_APP_START_ERROR_MESSAGE,
    onAppStartNotSupportedErrorMessage: MACHINE_APP_START_ERROR_MESSAGE,
  }).value;
}

/**
 * Runs a deferred machine callback: the declaring step is restored so
 * `transit(...)` resolves to the right target, reads stay untracked (a callback
 * driven from an effect must not subscribe the effect to whatever its guards
 * read), and the returned generator — typically `transit(event).pipe(...)` — is
 * driven through the craft runtime.
 */
export function ɵrunMachineCallback(
  scope: MachineScope,
  run: () => unknown,
): unknown {
  if (scope.runtime.suspended) {
    return undefined;
  }

  return untracked(() =>
    ɵwithMachineScope(scope, () =>
      runInCraftContext(scope.runtime.injector, () =>
        ɵdriveMachineGenerator(run(), scope.runtime.injector),
      ),
    ),
  );
}

/**
 * The value `yield* on$(...)` / `yield* initStateMachine(...)` resolve to. It yields one tracked-deps request
 * (a no-op the craft runtime already understands) so the registration is a
 * regular member of the step generator's yield chain.
 */
export function ɵmachineRegistration(): Generator<unknown, void, unknown> {
  return (function* () {
    yield {
      [SERVICE_TRACKED_DEPS_REQUEST_MARKER]: true,
      providedIn: 'global',
      resolve: () => undefined,
    };
  })();
}

/** Registration behind `on$(source, callback)` inside a transitionStep. */
export function ɵregisterMachineSource(
  source: {
    subscribe: (callback: (value: never) => void) => { unsubscribe(): void };
  },
  callback: (value: never) => unknown,
): Generator<unknown, void, unknown> {
  const scope = ɵrequireMachineScope('on$(...)');
  const subscription = source.subscribe((value) => {
    ɵrunMachineCallback(scope, () => callback(value));
  });
  inject(DestroyRef).onDestroy(() => subscription.unsubscribe());
  return ɵmachineRegistration();
}

/** Registration behind `initStateMachine(callback)` inside a step. */
export function ɵregisterMachineInit(
  callback: () => unknown,
): Generator<unknown, void, unknown> {
  const scope = ɵrequireMachineScope('initStateMachine(...)');
  scope.runtime.initRegistrations.push(() => {
    ɵrunMachineCallback(scope, callback);
  });
  return ɵmachineRegistration();
}

/**
 * Evaluates a transition attempt: global guards, then the target step's guards,
 * then the guards attached to this very `transit(...)` call. A transition to the
 * current step is a no-op, and the accepted attempt simply publishes the new
 * step — the last accepted `transit()` wins, with no queue and no priority.
 */
export function ɵrunTransition(
  scope: MachineScope,
  event: unknown,
  localGuards: readonly RuntimeTransitionGuard[],
): Generator<unknown, boolean, unknown> {
  return (function* () {
    const { runtime, target } = scope;
    const from = untracked(() => runtime.currentStep());

    if (from === target) {
      return false;
    }

    const report = (accepted: boolean): boolean => {
      for (const observer of runtime.observers) {
        observer({ from, to: target, event, accepted });
      }
      return accepted;
    };

    const transition = {
      from,
      to: target,
      context: runtime.context,
      event,
    };

    const guards = [
      ...runtime.globalGuards,
      ...(runtime.stepGuards.get(target) ?? []),
      ...localGuards,
    ];

    for (const guard of guards) {
      const result = guard(transition);
      const resolved = isGenerator(result)
        ? yield* result as Generator<unknown, unknown, unknown>
        : result;

      if (!resolved) {
        return report(false);
      }
    }

    publishStep(runtime, target);
    return report(true);
  })();
}

/** Moves the machine to `step` without consulting any guard. */
export function ɵrestoreMachineStep(
  runtime: MachineRuntime,
  step: string,
): void {
  publishStep(runtime, step);
}

function publishStep(runtime: MachineRuntime, step: string): void {
  runtime.currentStep.set(step);
  for (const listener of runtime.stepListeners) listener();
}

/** Runs `restore` with the machine's registrations muted. */
export function ɵwithSuspendedMachine<Result>(
  runtime: MachineRuntime,
  restore: () => Result,
): Result {
  const previous = runtime.suspended;
  runtime.suspended = true;
  try {
    return restore();
  } finally {
    runtime.suspended = previous;
  }
}
