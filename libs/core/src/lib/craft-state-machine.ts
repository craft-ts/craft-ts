import {
  assertInCraftContext,
  inject,
  CraftInjector,
  isSignal,
  runInCraftContext,
  untracked,
} from './host/craft-compat';
import {
  craftComputed as createCraftComputed,
  craftSignal,
} from './host/craft-signal';
import { injectFnWrapper } from './fn-wrapper';
import { ɵcreateHostTaggedInjector, ɵHOST_TAG_LIST } from './craft-service';
import { isGenerator, runCraftGenerator } from './craft-generator-runtime';
import { ɵregisterCraftReplayMethod } from './craft-method-replay-registry';
import type {
  CompleteServiceDependencyMapFromYielded,
  ServiceHelperDependencies,
} from './craft-service';
import {
  createNamedPrimitiveGen,
  type InsertionOutputs,
  type NamedCraftPrimitiveGen,
} from './craft-primitive-gen';
import { isSource } from './util/util';
import { ɵexecuteInsertion } from './insertion-runtime';
import {
  createYieldableInsertionMethod,
  isCraftMethod,
  isNonYieldableInsertionMethod,
  isYieldableMethod,
  type BrandReactiveProperties,
  type YieldableInsertionMethods,
} from './yieldable';
import {
  createYieldableReactiveValue,
  isYieldableReactiveValue,
  nameInsertedReactiveValue,
  type YieldableReactiveValue,
} from './reactive-read';
import type { MergeObject } from './util/types/util.type';
import {
  ɵdriveMachineGenerator,
  ɵregisterMachineInit,
  ɵrestoreMachineStep,
  ɵrunTransition,
  ɵwithMachineScope,
  ɵwithSuspendedMachine,
  ɵrequireMachineScope,
  type MachineRuntime,
  type MachineTransitionObserver,
  type RuntimeTransitionGuard,
  type CraftStepHeldRequest,
  type ɵHeldStepRequests,
} from './craft-state-machine-runtime';

// ---------------------------------------------------------------------------
// Markers
// ---------------------------------------------------------------------------

const TRANSITION_STEP_MARKER = Symbol('craft-transition-step');
const TRANSITIONS_SETUP_MARKER = Symbol('craft-transitions-setup');
const TRANSITION_GUARD_MARKER = Symbol('craft-transition-guard');

/** Type-only carriers. None of these exist at runtime. */
declare const TRANSITION_STEP_YIELDED: unique symbol;
declare const TRANSITIONS_SETUP_CONTEXT: unique symbol;
declare const TRANSITIONS_SETUP_STEPS: unique symbol;
declare const TRANSITIONS_SETUP_YIELDED: unique symbol;
declare const MISSING_INIT_STATE_MACHINE: unique symbol;
declare const UNKNOWN_HELD_STEP: unique symbol;

/**
 * Phantom request advertised by `initStateMachine(...)`. It is never yielded at
 * runtime; `craftStateMachine` reads it off the transitions' `Yielded` to reject
 * a machine that declares no way to reach its first step.
 */
export declare const CRAFT_MACHINE_INIT_REQUEST: unique symbol;

export interface CraftMachineInitRequest {
  readonly [CRAFT_MACHINE_INIT_REQUEST]: true;
}

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

/**
 * What a guard sees. `from` is `undefined` for the very first transition — the
 * one that gives the machine its initial step.
 */
export type CraftTransition<
  Context = unknown,
  Steps extends string = string,
  Event = unknown,
> = {
  readonly from: Steps | undefined;
  readonly to: Steps;
  readonly context: Context;
  readonly event: Event;
};

/**
 * A guard, built by {@link transitionGuard}. It answers a single transition
 * attempt; a generator guard may `yield*` craft dependencies, which the machine
 * folds into its own dependency graph.
 */
export type CraftTransitionGuard<
  Transition = CraftTransition<any, string, any>,
  Yielded = never,
> = ((
  transition: Transition,
) => boolean | Generator<Yielded, boolean, unknown>) & {
  readonly [TRANSITION_GUARD_MARKER]: true;
};

/** A transition attempt: `yield*` it to run it, `.pipe(...)` to guard it. */
export type CraftTransitionAttempt<Context, Event, Yielded = never> = Generator<
  Yielded,
  boolean,
  unknown
> & {
  readonly pipe: CraftTransitionAttemptPipe<Context, Event, Yielded>;
};

type AttemptGuard<Context, Event, Yielded> = CraftTransitionGuard<
  CraftTransition<Context, string, Event>,
  Yielded
>;

export interface CraftTransitionAttemptPipe<Context, Event, Yielded> {
  <Y1>(
    guard1: AttemptGuard<Context, Event, Y1>,
  ): CraftTransitionAttempt<Context, Event, Yielded | Y1>;
  <Y1, Y2>(
    guard1: AttemptGuard<Context, Event, Y1>,
    guard2: AttemptGuard<Context, Event, Y2>,
  ): CraftTransitionAttempt<Context, Event, Yielded | Y1 | Y2>;
  <Y1, Y2, Y3>(
    guard1: AttemptGuard<Context, Event, Y1>,
    guard2: AttemptGuard<Context, Event, Y2>,
    guard3: AttemptGuard<Context, Event, Y3>,
  ): CraftTransitionAttempt<Context, Event, Yielded | Y1 | Y2 | Y3>;
  <Y1, Y2, Y3, Y4>(
    guard1: AttemptGuard<Context, Event, Y1>,
    guard2: AttemptGuard<Context, Event, Y2>,
    guard3: AttemptGuard<Context, Event, Y3>,
    guard4: AttemptGuard<Context, Event, Y4>,
  ): CraftTransitionAttempt<Context, Event, Yielded | Y1 | Y2 | Y3 | Y4>;
}

/**
 * The `transit` handed to the transitions setup. Called inside a
 * `transitionStep('x', ...)` registration, it targets that very step: the step
 * a machine can move to is the step whose block declared the attempt.
 */
export interface CraftTransit<Context> {
  (): CraftTransitionAttempt<Context, void>;
  <Event>(event: Event): CraftTransitionAttempt<Context, Event>;
}

type StepGuard<Yielded> = CraftTransitionGuard<
  CraftTransition<any, string, any>,
  Yielded
>;

export interface CraftTransitionStepPipe<Yielded> {
  <Y1>(guard1: StepGuard<Y1>): CraftTransitionStep<Yielded | Y1>;
  <Y1, Y2>(
    guard1: StepGuard<Y1>,
    guard2: StepGuard<Y2>,
  ): CraftTransitionStep<Yielded | Y1 | Y2>;
  <Y1, Y2, Y3>(
    guard1: StepGuard<Y1>,
    guard2: StepGuard<Y2>,
    guard3: StepGuard<Y3>,
  ): CraftTransitionStep<Yielded | Y1 | Y2 | Y3>;
  <Y1, Y2, Y3, Y4>(
    guard1: StepGuard<Y1>,
    guard2: StepGuard<Y2>,
    guard3: StepGuard<Y3>,
    guard4: StepGuard<Y4>,
  ): CraftTransitionStep<Yielded | Y1 | Y2 | Y3 | Y4>;
}

/** One entry of the transitions record: how the machine enters that step. */
export interface CraftTransitionStep<Yielded = never> {
  readonly [TRANSITION_STEP_MARKER]: true;
  readonly [TRANSITION_STEP_YIELDED]?: Yielded;
  readonly pipe: CraftTransitionStepPipe<Yielded>;
}

type AnyStepsRecord = Record<string, CraftTransitionStep<any>>;

type StepYielded<Step> = typeof TRANSITION_STEP_YIELDED extends keyof Step
  ? Step extends { readonly [TRANSITION_STEP_YIELDED]?: infer Yielded }
    ? Yielded
    : never
  : never;

type StepsRecordYielded<Steps extends AnyStepsRecord> = {
  [Key in keyof Steps]: StepYielded<Steps[Key]>;
}[keyof Steps];

type SetupGuard<Context, Steps extends string, Yielded> = CraftTransitionGuard<
  CraftTransition<Context, Steps, unknown>,
  Yielded
>;

/** The step names a transitions record declares. */
type MachineSteps<StepsRecord> = Extract<keyof StepsRecord, string>;

export interface CraftTransitionsSetupPipe<
  Context,
  StepsRecord extends AnyStepsRecord,
  Yielded,
> {
  <Y1>(
    guard1: SetupGuard<Context, MachineSteps<StepsRecord>, Y1>,
  ): CraftTransitionsSetup<Context, StepsRecord, Yielded | Y1>;
  <Y1, Y2>(
    guard1: SetupGuard<Context, MachineSteps<StepsRecord>, Y1>,
    guard2: SetupGuard<Context, MachineSteps<StepsRecord>, Y2>,
  ): CraftTransitionsSetup<Context, StepsRecord, Yielded | Y1 | Y2>;
  <Y1, Y2, Y3>(
    guard1: SetupGuard<Context, MachineSteps<StepsRecord>, Y1>,
    guard2: SetupGuard<Context, MachineSteps<StepsRecord>, Y2>,
    guard3: SetupGuard<Context, MachineSteps<StepsRecord>, Y3>,
  ): CraftTransitionsSetup<Context, StepsRecord, Yielded | Y1 | Y2 | Y3>;
  <Y1, Y2, Y3, Y4>(
    guard1: SetupGuard<Context, MachineSteps<StepsRecord>, Y1>,
    guard2: SetupGuard<Context, MachineSteps<StepsRecord>, Y2>,
    guard3: SetupGuard<Context, MachineSteps<StepsRecord>, Y3>,
    guard4: SetupGuard<Context, MachineSteps<StepsRecord>, Y4>,
  ): CraftTransitionsSetup<Context, StepsRecord, Yielded | Y1 | Y2 | Y3 | Y4>;
}

/**
 * The setup generator itself: the form `craftStateMachine` takes when the
 * transitions carry no machine-wide guard. `Context` is contextually typed by
 * the machine, so the parameter needs no annotation here.
 */
export type CraftTransitionsSetupFn<
  Context,
  StepsRecord extends AnyStepsRecord,
  Yielded,
> = (
  context: Context,
  transit: CraftTransit<Context>,
) => Generator<Yielded, StepsRecord, unknown>;

/**
 * The transitions once {@link transitionsSetup} has wrapped them, which is what
 * carries `.pipe(...)`. `Context` travels contravariantly so `craftStateMachine`
 * accepts a setup whose annotated context is satisfied by the machine's actual
 * context, and refuses one that asks for more.
 */
export interface CraftTransitionsSetup<
  Context,
  StepsRecord extends AnyStepsRecord,
  Yielded = never,
> {
  readonly [TRANSITIONS_SETUP_MARKER]: true;
  readonly [TRANSITIONS_SETUP_CONTEXT]?: (context: Context) => void;
  readonly [TRANSITIONS_SETUP_STEPS]?: StepsRecord;
  readonly [TRANSITIONS_SETUP_YIELDED]?: Yielded;
  readonly pipe: CraftTransitionsSetupPipe<Context, StepsRecord, Yielded>;
}

/**
 * What `craftStateMachine` accepts as its transitions: the bare setup
 * generator, or the same generator wrapped in {@link transitionsSetup} when a
 * machine-wide guard has to be piped onto it.
 */
export type CraftTransitionsInput<
  Context,
  StepsRecord extends AnyStepsRecord,
  Yielded,
> =
  | CraftTransitionsSetupFn<Context, StepsRecord, Yielded>
  | CraftTransitionsSetup<Context, StepsRecord, Yielded>;

/**
 * `yield* initStateMachine(...)` is not optional: without it nothing would ever
 * give the machine its first step. The obligation is enforced here, by making
 * the transitions argument unassignable until the marker shows up.
 */
export type CraftMachineInitRequirement<Yielded> = [
  Extract<Yielded, CraftMachineInitRequest>,
] extends [never]
  ? {
      readonly [MISSING_INIT_STATE_MACHINE]: 'This state machine never initialises: add `yield* initStateMachine(() => transit())` to one of its transitionStep(...) blocks.';
    }
  : unknown;

/** The step names the machine's `stepHeldFor(...)` sources ask for. */
type HeldStepNames<Yielded> =
  Yielded extends CraftStepHeldRequest<infer Step> ? Step : never;

/**
 * `stepHeldFor('savde', ms)` would silently never fire: the transitions argument
 * becomes unassignable, with a message naming the step.
 */
export type CraftMachineHeldStepRequirement<Yielded, Steps extends string> = [
  Exclude<HeldStepNames<ɵHeldStepRequests<Yielded>>, Steps>,
] extends [never]
  ? unknown
  : {
      readonly [UNKNOWN_HELD_STEP]: `stepHeldFor: no step named '${Exclude<HeldStepNames<ɵHeldStepRequests<Yielded>>, Steps>}' in this machine.`;
    };

/** The registration value the machine-scoped helpers resolve to. */
export type CraftMachineRegistration<Yielded = never> = Generator<
  Yielded,
  void,
  unknown
>;

/** Reads the context type a `craftStateMachine` context factory produces. */
export type CraftMachineContext<ContextFactory> = ContextFactory extends (
  ...args: any[]
) => Generator<infer Yielded, infer Context, any>
  ? ResolvedMachineContext<Yielded, Context>
  : ContextFactory extends (...args: any[]) => infer Context
    ? Context
    : never;

type CurrentStepWithContextForStep<
  StepContexts,
  Step extends string,
> = Step extends keyof StepContexts
  ? StepContexts[Step] extends object
    ? { readonly step: Step } & StepContexts[Step]
    : { readonly step: Step; readonly context: StepContexts[Step] }
  : { readonly step: Step };

type CurrentStepWithContextValue<
  StepContexts,
  Steps extends string,
> = Steps extends string
  ? CurrentStepWithContextForStep<StepContexts, Steps>
  : never;

/** One decided transition attempt, as an insertion observes it. */
export type CraftMachineTransition<Steps extends string = string> = Readonly<{
  from: Steps | undefined;
  to: Steps;
  event: unknown;
  accepted: boolean;
}>;

/**
 * The machine's own controls, handed to its insertion. This is what a feature
 * built on top of the machine — a history, a replay — needs and the machine
 * core deliberately does not provide itself.
 */
export type CraftMachineControls<Steps extends string = string> = Readonly<{
  /** Host chain of the machine, to scope a registry capture to what it owns. */
  hostTags: readonly string[];
  /** Observes every decided attempt, accepted or refused. Returns a release. */
  onTransition(
    observer: (transition: CraftMachineTransition<Steps>) => void,
  ): () => void;
  /** Moves to a step without consulting any guard. */
  restoreStep(step: Steps): void;
  /** Runs `restore` with the machine's registrations muted. */
  suspended<Result>(restore: () => Result): Result;
}>;

export type CraftMachineInsertionContext<
  Context,
  Steps extends string,
  StepContexts,
> = {
  readonly context: Context;
  readonly currentStep: YieldableReactiveValue<Steps, 'currentStep'>;
  readonly currentStepWithContext: YieldableReactiveValue<
    CurrentStepWithContextValue<StepContexts, Steps>,
    'currentStepWithContext'
  >;
  readonly machine: CraftMachineControls<Steps>;
};

export type CraftStateMachineOutput<
  Context,
  Steps extends string,
  StepContexts,
  Insertions,
  Dependencies = {},
> = MergeObject<
  {
    readonly currentStep: YieldableReactiveValue<Steps, 'currentStep'>;
    readonly currentStepWithContext: YieldableReactiveValue<
      CurrentStepWithContextValue<StepContexts, Steps>,
      'currentStepWithContext'
    >;
    readonly context: Context;
  },
  MergeObject<
    BrandReactiveProperties<YieldableInsertionMethods<Insertions>>,
    ServiceHelperDependencies<Dependencies>
  >
>;

// ---------------------------------------------------------------------------
// Authoring surface
// ---------------------------------------------------------------------------

/**
 * Wraps a predicate into a transition guard. Accepts a plain lambda or a
 * generator; a generator guard resolves craft dependencies with `yield*`, and
 * those dependencies join the machine's dependency graph.
 *
 * ```ts
 * transitionGuard(({ context }) => context.form.isValid());
 *
 * transitionGuard(function* ({ context, from, to, event }) {
 *   const policy = yield* PolicyService();
 *   return policy.canTransition({ from, to, event });
 * });
 * ```
 */
export function transitionGuard<
  Transition extends CraftTransition<any, any, any>,
  Yielded = never,
>(
  guard: (
    transition: Transition,
  ) => boolean | Generator<Yielded, boolean, unknown>,
): CraftTransitionGuard<Transition, Yielded> {
  return Object.assign(guard, {
    [TRANSITION_GUARD_MARKER]: true as const,
  }) as CraftTransitionGuard<Transition, Yielded>;
}

/**
 * Declares how a machine enters one step. The generator runs once, at machine
 * creation, and registers the reactions that may move the machine here
 * (`on$`, `initStateMachine`).
 *
 * `transitionStep(...).pipe(transitionGuard(...))` guards every transition
 * declared in that step.
 */
export function transitionStep<Yielded = never>(
  setup: () => Generator<Yielded, unknown, unknown> | void,
): CraftTransitionStep<Yielded> {
  return createTransitionStep(setup as () => unknown, []);
}

/**
 * Builds every transition of a machine. The setup generator receives the
 * machine `context` and `transit`, and returns one {@link transitionStep} per
 * step; the record's keys ARE the machine's steps.
 *
 * `transitionsSetup(...).pipe(transitionGuard(...))` guards every transition of
 * every step.
 *
 * Declared standalone, the setup's `context` parameter has to be annotated —
 * typically with `CraftMachineContext<typeof contextFactory>`; `craftStateMachine`
 * then checks the machine's real context against that annotation.
 */
export function transitionsSetup<
  Context,
  StepsRecord extends AnyStepsRecord,
  SetupYielded = never,
>(
  setup: CraftTransitionsSetupFn<Context, StepsRecord, SetupYielded>,
): CraftTransitionsSetup<Context, StepsRecord, SetupYielded> {
  return createTransitionsSetup(
    setup as unknown as (context: unknown, transit: unknown) => unknown,
    [],
  ) as unknown as CraftTransitionsSetup<Context, StepsRecord, SetupYielded>;
}

/**
 * Registers the callback that gives the machine its initial step. Registrations
 * run after every step has been installed, in declaration order, and the first
 * accepted `transit()` wins — later init registrations are skipped.
 *
 * ```ts
 * yield* initStateMachine(() => transit());
 * ```
 */
export function initStateMachine<Yielded = never>(
  callback: () => Generator<Yielded, unknown, unknown> | void,
): CraftMachineRegistration<Yielded | CraftMachineInitRequest> {
  return ɵregisterMachineInit(
    callback as () => unknown,
  ) as CraftMachineRegistration<Yielded | CraftMachineInitRequest>;
}

// ---------------------------------------------------------------------------
// craftStateMachine
// ---------------------------------------------------------------------------

type ResolvedMachineContext<Yielded, Context> = Context extends void
  ? InsertionOutputs<Yielded>
  : Context;

type ContextFactory<Yielded, Context> = () => Generator<
  Yielded,
  Context,
  unknown
>;

type CurrentStepWithContextFactory<Context, Yielded, StepContexts> = (
  context: Context,
) => Generator<Yielded, StepContexts, unknown>;

/**
 * The machine's insertion: a generator function of its controls whose API is
 * the named primitives it yields (`craftMethod`, `craftComputed`, …).
 */
type MachineInsertion<Context, Steps extends string, StepContexts, Yielded> = (
  context: CraftMachineInsertionContext<Context, Steps, StepContexts>,
) => Generator<Yielded, void, unknown>;

/** Everything the transitions advertise: the setup's yields plus each step's. */
type MachineYielded<SetupYielded, StepsRecord extends AnyStepsRecord> =
  | SetupYielded
  | StepsRecordYielded<StepsRecord>;

type MachineDependencies<
  ContextYielded,
  TransitionsYielded,
  StepContextYielded,
  InsertionYielded,
> = CompleteServiceDependencyMapFromYielded<
  ContextYielded | TransitionsYielded | StepContextYielded | InsertionYielded
>;

// Overload order matters for error messages: when a call fails, TypeScript 7
// reports only the last overload of matching arity. Four arguments match both the
// unnamed form with an insertion and the named form without one; the latter is the
// common case, so it is declared after. Keep it that way.
export function craftStateMachine<
  Name extends string,
  ContextYielded,
  Context extends object | void,
  StepsRecord extends AnyStepsRecord,
  SetupYielded,
  StepContextYielded,
  StepContexts extends Partial<Record<MachineSteps<StepsRecord>, unknown>>,
  InsertionYielded,
>(
  name: Name,
  contextFactory: ContextFactory<ContextYielded, Context>,
  transitions: CraftTransitionsInput<
    NoInfer<ResolvedMachineContext<ContextYielded, Context>>,
    StepsRecord,
    SetupYielded
  > &
    CraftMachineInitRequirement<MachineYielded<SetupYielded, StepsRecord>> &
    CraftMachineHeldStepRequirement<
      MachineYielded<SetupYielded, StepsRecord>,
      MachineSteps<StepsRecord>
    >,
  currentStepWithContextFactory: CurrentStepWithContextFactory<
    NoInfer<ResolvedMachineContext<ContextYielded, Context>>,
    StepContextYielded,
    StepContexts
  >,
  insertion: MachineInsertion<
    NoInfer<ResolvedMachineContext<ContextYielded, Context>>,
    NoInfer<MachineSteps<StepsRecord>>,
    NoInfer<StepContexts>,
    InsertionYielded
  >,
): NamedCraftPrimitiveGen<
  Name,
  CraftStateMachineOutput<
    ResolvedMachineContext<ContextYielded, Context>,
    MachineSteps<StepsRecord>,
    StepContexts,
    InsertionOutputs<InsertionYielded>,
    MachineDependencies<
      ContextYielded,
      MachineYielded<SetupYielded, StepsRecord>,
      StepContextYielded,
      InsertionYielded
    >
  >
>;
export function craftStateMachine<
  ContextYielded,
  Context extends object | void,
  StepsRecord extends AnyStepsRecord,
  SetupYielded,
  StepContextYielded,
  StepContexts extends Partial<Record<MachineSteps<StepsRecord>, unknown>>,
  InsertionYielded,
>(
  contextFactory: ContextFactory<ContextYielded, Context>,
  transitions: CraftTransitionsInput<
    NoInfer<ResolvedMachineContext<ContextYielded, Context>>,
    StepsRecord,
    SetupYielded
  > &
    CraftMachineInitRequirement<MachineYielded<SetupYielded, StepsRecord>> &
    CraftMachineHeldStepRequirement<
      MachineYielded<SetupYielded, StepsRecord>,
      MachineSteps<StepsRecord>
    >,
  currentStepWithContextFactory: CurrentStepWithContextFactory<
    NoInfer<ResolvedMachineContext<ContextYielded, Context>>,
    StepContextYielded,
    StepContexts
  >,
  insertion: MachineInsertion<
    NoInfer<ResolvedMachineContext<ContextYielded, Context>>,
    NoInfer<MachineSteps<StepsRecord>>,
    NoInfer<StepContexts>,
    InsertionYielded
  >,
): NamedCraftPrimitiveGen<
  'stateMachine',
  CraftStateMachineOutput<
    ResolvedMachineContext<ContextYielded, Context>,
    MachineSteps<StepsRecord>,
    StepContexts,
    InsertionOutputs<InsertionYielded>,
    MachineDependencies<
      ContextYielded,
      MachineYielded<SetupYielded, StepsRecord>,
      StepContextYielded,
      InsertionYielded
    >
  >
>;
export function craftStateMachine<
  Name extends string,
  ContextYielded,
  Context extends object | void,
  StepsRecord extends AnyStepsRecord,
  SetupYielded,
  StepContextYielded,
  StepContexts extends Partial<Record<MachineSteps<StepsRecord>, unknown>>,
>(
  name: Name,
  contextFactory: ContextFactory<ContextYielded, Context>,
  transitions: CraftTransitionsInput<
    NoInfer<ResolvedMachineContext<ContextYielded, Context>>,
    StepsRecord,
    SetupYielded
  > &
    CraftMachineInitRequirement<MachineYielded<SetupYielded, StepsRecord>> &
    CraftMachineHeldStepRequirement<
      MachineYielded<SetupYielded, StepsRecord>,
      MachineSteps<StepsRecord>
    >,
  currentStepWithContextFactory: CurrentStepWithContextFactory<
    NoInfer<ResolvedMachineContext<ContextYielded, Context>>,
    StepContextYielded,
    StepContexts
  >,
): NamedCraftPrimitiveGen<
  Name,
  CraftStateMachineOutput<
    ResolvedMachineContext<ContextYielded, Context>,
    MachineSteps<StepsRecord>,
    StepContexts,
    {},
    MachineDependencies<
      ContextYielded,
      MachineYielded<SetupYielded, StepsRecord>,
      StepContextYielded,
      never
    >
  >
>;
export function craftStateMachine<
  ContextYielded,
  Context extends object | void,
  StepsRecord extends AnyStepsRecord,
  SetupYielded,
  StepContextYielded,
  StepContexts extends Partial<Record<MachineSteps<StepsRecord>, unknown>>,
>(
  contextFactory: ContextFactory<ContextYielded, Context>,
  transitions: CraftTransitionsInput<
    NoInfer<ResolvedMachineContext<ContextYielded, Context>>,
    StepsRecord,
    SetupYielded
  > &
    CraftMachineInitRequirement<MachineYielded<SetupYielded, StepsRecord>> &
    CraftMachineHeldStepRequirement<
      MachineYielded<SetupYielded, StepsRecord>,
      MachineSteps<StepsRecord>
    >,
  currentStepWithContextFactory: CurrentStepWithContextFactory<
    NoInfer<ResolvedMachineContext<ContextYielded, Context>>,
    StepContextYielded,
    StepContexts
  >,
): NamedCraftPrimitiveGen<
  'stateMachine',
  CraftStateMachineOutput<
    ResolvedMachineContext<ContextYielded, Context>,
    MachineSteps<StepsRecord>,
    StepContexts,
    {},
    MachineDependencies<
      ContextYielded,
      MachineYielded<SetupYielded, StepsRecord>,
      StepContextYielded,
      never
    >
  >
>;
export function craftStateMachine(
  // oxlint-disable-next-line @typescript-eslint/no-explicit-any
  nameOrContextFactory: any,
  // oxlint-disable-next-line @typescript-eslint/no-explicit-any
  contextFactoryOrTransitions?: any,
  // oxlint-disable-next-line @typescript-eslint/no-explicit-any
  transitionsOrCurrentStepWithContextFactory?: any,
  // oxlint-disable-next-line @typescript-eslint/no-explicit-any
  currentStepWithContextFactoryOrInsertion?: any,
  // oxlint-disable-next-line @typescript-eslint/no-explicit-any
  maybeInsertion?: any,
  // oxlint-disable-next-line @typescript-eslint/no-explicit-any
): any {
  const isNamed = typeof nameOrContextFactory === 'string';
  const name = isNamed ? nameOrContextFactory : 'stateMachine';
  const contextFactory = isNamed
    ? contextFactoryOrTransitions
    : nameOrContextFactory;
  const transitions = isNamed
    ? transitionsOrCurrentStepWithContextFactory
    : contextFactoryOrTransitions;
  const currentStepWithContextFactory = isNamed
    ? currentStepWithContextFactoryOrInsertion
    : transitionsOrCurrentStepWithContextFactory;
  const insertion = isNamed
    ? maybeInsertion
    : currentStepWithContextFactoryOrInsertion;

  // Untracked: creating a primitive never subscribes whoever creates it.
  const ref = untracked(() =>
    createStateMachineRef(
      name,
      contextFactory,
      transitions,
      currentStepWithContextFactory,
      insertion,
    ),
  );

  return createNamedPrimitiveGen(name, ref);
}

// ---------------------------------------------------------------------------
// Runtime
// ---------------------------------------------------------------------------

type RuntimeTransitionStep = {
  readonly [TRANSITION_STEP_MARKER]: true;
  readonly setup: () => unknown;
  readonly guards: readonly RuntimeTransitionGuard[];
  readonly pipe: (...guards: RuntimeTransitionGuard[]) => RuntimeTransitionStep;
};

type RuntimeTransitionsSetup = {
  readonly [TRANSITIONS_SETUP_MARKER]: true;
  readonly setup: (context: unknown, transit: unknown) => unknown;
  readonly guards: readonly RuntimeTransitionGuard[];
  readonly pipe: (
    ...guards: RuntimeTransitionGuard[]
  ) => RuntimeTransitionsSetup;
};

function createTransitionStep(
  setup: () => unknown,
  guards: readonly RuntimeTransitionGuard[],
): RuntimeTransitionStep & CraftTransitionStep<any> {
  const step = {
    [TRANSITION_STEP_MARKER]: true as const,
    setup,
    guards,
    pipe: (...extraGuards: RuntimeTransitionGuard[]) =>
      createTransitionStep(setup, [...guards, ...extraGuards]),
  };

  return step as RuntimeTransitionStep & CraftTransitionStep<any>;
}

function createTransitionsSetup(
  setup: (context: unknown, transit: unknown) => unknown,
  guards: readonly RuntimeTransitionGuard[],
): RuntimeTransitionsSetup {
  return {
    [TRANSITIONS_SETUP_MARKER]: true as const,
    setup,
    guards,
    pipe: (...extraGuards: RuntimeTransitionGuard[]) =>
      createTransitionsSetup(setup, [...guards, ...extraGuards]),
  };
}

function createTransitionAttempt(
  event: unknown,
  localGuards: readonly RuntimeTransitionGuard[],
): Generator<unknown, boolean, unknown> {
  // The scope is captured at CREATION time: `transit(...)` is called from inside
  // a registration callback, which the machine runs with its declaring step
  // restored. Reading it lazily would resolve the wrong target.
  const scope = ɵrequireMachineScope('transit(...)');
  const attempt = ɵrunTransition(scope, event, localGuards);

  return Object.assign(attempt, {
    pipe: (...guards: RuntimeTransitionGuard[]) =>
      ɵwithMachineScope(scope, () =>
        createTransitionAttempt(event, [...localGuards, ...guards]),
      ),
  });
}

function createTransit(): (event?: unknown) => unknown {
  return (event?: unknown) => createTransitionAttempt(event, []);
}

function isStepsRecord(
  value: unknown,
): value is Record<string, RuntimeTransitionStep> {
  return typeof value === 'object' && value !== null;
}

function driveFactory(
  factory: (...args: never[]) => unknown,
  injector: CraftInjector,
  ...args: unknown[]
): unknown {
  const wrapped = runInCraftContext(injector, () =>
    injectFnWrapper()(factory as (...values: unknown[]) => unknown),
  );

  return runInCraftContext(injector, () =>
    ɵdriveMachineGenerator(wrapped(...args), injector),
  );
}

const MACHINE_INSERTION_INVALID_YIELD_ERROR_MESSAGE =
  'craftStateMachine insertion method generators can only yield craftService dependencies or exposed dependency helpers.';
const MACHINE_INSERTION_MULTIPLE_APP_START_ERROR_MESSAGE =
  'craftStateMachine insertion methods do not support multiple onAppStart(...) declarations.';
const MACHINE_INSERTION_APP_START_ERROR_MESSAGE =
  'craftStateMachine insertion methods do not support onAppStart(...).';

function exposeInsertionOutput(
  output: Record<string, unknown>,
  injector: CraftInjector,
): Record<string, unknown> {
  return Object.entries(output).reduce(
    (exposed, [key, value]) => {
      if (isYieldableReactiveValue(value)) {
        exposed[key] = nameInsertedReactiveValue(
          value,
          key,
          'craftStateMachine',
          `craftStateMachine.${key}`,
        );
        return exposed;
      }

      if (isCraftMethod(value)) {
        // A craftMethod yielded by the insertion already owns its
        // `method:<name>` injector and replay registration; only its result
        // becomes a yieldable invocation.
        exposed[key] = createYieldableInsertionMethod(
          value as (...args: unknown[]) => unknown,
          {
            injector,
            invalidYieldErrorMessage:
              MACHINE_INSERTION_INVALID_YIELD_ERROR_MESSAGE,
            multipleAppStartErrorMessage:
              MACHINE_INSERTION_MULTIPLE_APP_START_ERROR_MESSAGE,
            onAppStartNotSupportedErrorMessage:
              MACHINE_INSERTION_APP_START_ERROR_MESSAGE,
          },
        );
        return exposed;
      }

      if (isSource(value) || isSignal(value) || isYieldableMethod(value)) {
        exposed[key] = value;
        return exposed;
      }

      if (
        typeof value === 'function' &&
        !isNonYieldableInsertionMethod(value)
      ) {
        const methodInjector = ɵcreateHostTaggedInjector(
          injector,
          `method:${key}`,
        );
        const wrappedFn = runInCraftContext(methodInjector, () =>
          injectFnWrapper()(value as (...args: unknown[]) => unknown),
        );
        const exposedMethod = createYieldableInsertionMethod(wrappedFn, {
          injector: methodInjector,
          invalidYieldErrorMessage:
            MACHINE_INSERTION_INVALID_YIELD_ERROR_MESSAGE,
          multipleAppStartErrorMessage:
            MACHINE_INSERTION_MULTIPLE_APP_START_ERROR_MESSAGE,
          onAppStartNotSupportedErrorMessage:
            MACHINE_INSERTION_APP_START_ERROR_MESSAGE,
        });
        ɵregisterCraftReplayMethod(methodInjector, (_receiver, args) => {
          const result = runInCraftContext(methodInjector, () =>
            exposedMethod(...args),
          );
          return isGenerator(result)
            ? runCraftGenerator({
                iterator: result,
                injector: methodInjector,
                hostScope: 'function',
                invalidYieldErrorMessage:
                  MACHINE_INSERTION_INVALID_YIELD_ERROR_MESSAGE,
                multipleAppStartErrorMessage:
                  MACHINE_INSERTION_MULTIPLE_APP_START_ERROR_MESSAGE,
                onAppStartNotSupportedErrorMessage:
                  MACHINE_INSERTION_APP_START_ERROR_MESSAGE,
              }).value
            : result;
        });
        exposed[key] = exposedMethod;
        return exposed;
      }

      exposed[key] = value;
      return exposed;
    },
    {} as Record<string, unknown>,
  );
}

/**
 * Normalises the two accepted forms: a bare setup generator carries no
 * machine-wide guard, so it becomes a setup with an empty guard list.
 */
function toRuntimeTransitionsSetup(
  transitions: RuntimeTransitionsSetup | ((...args: never[]) => unknown),
): RuntimeTransitionsSetup {
  return typeof transitions === 'function'
    ? createTransitionsSetup(
        transitions as unknown as (
          context: unknown,
          transit: unknown,
        ) => unknown,
        [],
      )
    : transitions;
}

function createStateMachineRef(
  name: string,
  contextFactory: () => unknown,
  transitionsInput: RuntimeTransitionsSetup | ((...args: never[]) => unknown),
  currentStepWithContextFactory?: (context: unknown) => unknown,
  insertion?: (context: unknown) => unknown,
): Record<string, unknown> {
  assertInCraftContext(craftStateMachine);
  const transitions = toRuntimeTransitionsSetup(transitionsInput);
  const injector = ɵcreateHostTaggedInjector(
    inject(CraftInjector),
    `stateMachine:${name}`,
  );

  return runInCraftContext(injector, () => {
    const exposedContext: Record<string, unknown> = {};
    const owner = `craftStateMachine("${name}") context`;
    let duplicate: string | undefined;
    const wrappedContextFactory = injectFnWrapper()(contextFactory);
    const returnedContext = ɵdriveMachineGenerator(
      wrappedContextFactory(),
      injector,
      {
        record: exposedContext,
        owner,
        onDuplicate: (key) => {
          duplicate ??= key;
        },
      },
    );
    if (returnedContext === undefined && duplicate !== undefined) {
      throw new Error(
        `${owner} exposes "${duplicate}" twice. Rename one exposure or keep it internal with craftPrivate(...).`,
      );
    }
    const context = (returnedContext ?? exposedContext) as Record<
      string,
      unknown
    >;

    const stepContexts = (
      currentStepWithContextFactory
        ? driveFactory(
            currentStepWithContextFactory as (...args: never[]) => unknown,
            injector,
            context,
          )
        : {}
    ) as Record<string, unknown>;

    const currentStep = craftSignal<string | undefined>(undefined);
    const runtime: MachineRuntime = {
      context,
      currentStep,
      globalGuards: transitions.guards,
      stepGuards: new Map(),
      injector,
      initRegistrations: [],
      observers: new Set(),
      stepListeners: new Set(),
      suspended: false,
    };

    const stepsRecord = driveFactory(
      transitions.setup as (...args: never[]) => unknown,
      injector,
      context,
      createTransit(),
    );

    if (!isStepsRecord(stepsRecord)) {
      throw new Error(
        'transitionsSetup(...) must return a record of transitionStep(...) entries.',
      );
    }

    for (const [step, definition] of Object.entries(stepsRecord)) {
      runtime.stepGuards.set(step, definition.guards ?? []);
    }

    for (const [step, definition] of Object.entries(stepsRecord)) {
      ɵwithMachineScope({ runtime, target: step }, () =>
        runInCraftContext(injector, () =>
          ɵdriveMachineGenerator(definition.setup(), injector),
        ),
      );
    }

    // Installation is over: the machine can now take its initial step. The
    // first accepted transit wins, so a later registration is not even run.
    for (const registration of runtime.initRegistrations) {
      if (currentStep() !== undefined) {
        break;
      }
      registration();
    }

    if (currentStep() === undefined) {
      throw new Error(
        `craftStateMachine "${name}" did not initialise: its initial transition was rejected by a guard.`,
      );
    }

    const currentStepReader = createYieldableReactiveValue(
      currentStep.asReadonly(),
      'currentStep',
    );
    const currentStepWithContextReader = createYieldableReactiveValue(
      createCraftComputed(() => {
        const step = currentStep();
        if (step === undefined) return undefined;
        return Object.assign({}, stepContexts[step] as object, { step });
      }),
      'currentStepWithContext',
    );

    const ref: Record<string, unknown> = {
      currentStep: currentStepReader,
      currentStepWithContext: currentStepWithContextReader,
      context,
    };

    if (insertion) {
      const controls = {
        hostTags: injector.get(ɵHOST_TAG_LIST, []) as readonly string[],
        onTransition: (observer: MachineTransitionObserver) => {
          runtime.observers.add(observer);
          return () => runtime.observers.delete(observer);
        },
        restoreStep: (step: string) => {
          if (step === undefined) {
            throw new Error(
              `craftStateMachine "${name}" cannot restore an undefined step.`,
            );
          }
          ɵrestoreMachineStep(runtime, step);
        },
        suspended: <Result>(restore: () => Result) =>
          ɵwithSuspendedMachine(runtime, restore),
      };

      const output = ɵexecuteInsertion(
        insertion,
        [
          {
            context,
            currentStep: currentStepReader,
            currentStepWithContext: currentStepWithContextReader,
            machine: controls,
          },
        ],
        injector,
        {
          owner: `craftStateMachine("${name}")`,
          invalidYieldErrorMessage:
            MACHINE_INSERTION_INVALID_YIELD_ERROR_MESSAGE,
          multipleAppStartErrorMessage:
            MACHINE_INSERTION_MULTIPLE_APP_START_ERROR_MESSAGE,
          onAppStartNotSupportedErrorMessage:
            MACHINE_INSERTION_APP_START_ERROR_MESSAGE,
        },
      );

      Object.assign(ref, exposeInsertionOutput(output, injector));
    }

    return ref;
  });
}
