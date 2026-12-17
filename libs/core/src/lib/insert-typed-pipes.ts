/* eslint-disable @typescript-eslint/no-explicit-any */
import { craftPipe } from './craft-pipe';
import type {
  InsertionsQueryParamsFactory,
  InsertionsResourcesFactory,
  InsertionsStateFactory,
  IdentifierQueryInsertionContext,
  IdentifierQueryInsertionFactory,
  IdentifierQueryInsertionOutput,
  ResourceExceptionConstraints,
} from './query.core';
import {
  ɵIDENTIFIER_QUERY_INSERTION,
  ɵidentifierQueryInsertionRequest,
} from './query.core';
import type { CraftMachineInsertionContext } from './craft-state-machine';
import {
  DEEP_YIELDABLE_INSERTION,
  DEEP_YIELDABLE_PROPERTY_INSERTION,
  DEEP_YIELDABLE_VALUE_INSERTION,
} from './reactive-read';
import type { YieldableInsertionMethods } from './yieldable';
import type {
  CraftInsertionMarkerRequest,
  InsertionOutputs,
} from './craft-primitive-gen';

type QueryPipeFactory<
  GroupIdentifier,
  ResourceState extends object | undefined,
  ResourceParams,
  Exceptions extends ResourceExceptionConstraints,
  InsertionsOutputs,
  PreviousInsertionsOutputs = {},
  Yielded = never,
> = InsertionsResourcesFactory<
  GroupIdentifier,
  ResourceState,
  ResourceParams,
  Exceptions,
  InsertionsOutputs,
  PreviousInsertionsOutputs,
  Yielded
>;

type AnyInsertionFactory = (context: any) => any;

function createTypedInsertionPipe(...members: AnyInsertionFactory[]) {
  // The public overloads cap the member count at seven. The implementation
  // delegates to craftPipe so all runtime wrapping and generator handling
  // stays in one place. craftPipe relays every non-exposure yield, so an
  // `insertByIdentifierQuery(...)` member's factories request reaches the
  // query like any other member's dependencies.
  const pipe = (context: any) => (craftPipe as any)(context, ...members);
  if (
    members.some(
      (member) =>
        typeof member === 'function' && DEEP_YIELDABLE_INSERTION in member,
    )
  ) {
    Object.defineProperty(pipe, DEEP_YIELDABLE_INSERTION, { value: true });
  }
  const deepProperty = members.find(
    (member) =>
      typeof member === 'function' &&
      DEEP_YIELDABLE_PROPERTY_INSERTION in member,
  );
  if (deepProperty) {
    Object.defineProperty(pipe, DEEP_YIELDABLE_PROPERTY_INSERTION, {
      value: Reflect.get(deepProperty, DEEP_YIELDABLE_PROPERTY_INSERTION),
    });
  }
  if (
    members.some(
      (member) =>
        typeof member === 'function' &&
        DEEP_YIELDABLE_VALUE_INSERTION in member,
    )
  ) {
    Object.defineProperty(pipe, DEEP_YIELDABLE_VALUE_INSERTION, {
      value: true,
    });
  }
  return pipe;
}

/**
 * Adds methods and derived values to each selected query resource independently.
 * The generator runs once for each resource instance, with that instance's
 * `id`, current `params` signal, and `resource`. What it yields
 * (`craftMethod`, `craftComputed`, `craftExpose`, …) is available on
 * `query.select(id)` and `query.selectOrCreate(id)`, and is not added to the
 * query root.
 *
 * Use only with a query configured with `identifier`. Methods using
 * `resource.cancelLoading()` cancel only this identifier's active load. To type
 * the context with concrete resource types, annotate the generator parameter:
 * `function* ({ id, resource }: IdentifierQueryInsertionContext<string, State, Params>)`.
 */
export function insertByIdentifierQuery<
  Yielded = never,
  GroupIdentifier extends string = string,
  ResourceState extends object | undefined = any,
  ResourceParams = any,
>(
  factory: (
    context: IdentifierQueryInsertionContext<
      GroupIdentifier,
      ResourceState,
      ResourceParams
    >,
  ) => Generator<Yielded, void, unknown>,
): IdentifierQueryInsertionFactory<
  GroupIdentifier,
  ResourceState,
  ResourceParams,
  InsertionOutputs<Yielded>
> {
  const factories = [factory] as const;
  // At the query root, the insertion only yields its factories: the query
  // collects them from that request (see ɵidentifierQueryInsertionRequest),
  // so it works passed directly, delegated with `yield*`, or in any pipe.
  // Typed, the request is the per-identifier outputs marker.
  const insertion = function* () {
    yield ɵidentifierQueryInsertionRequest(
      factories,
    ) as CraftInsertionMarkerRequest<
      IdentifierQueryInsertionOutput<InsertionOutputs<Yielded>>
    >;
  } as unknown as IdentifierQueryInsertionFactory<
    GroupIdentifier,
    ResourceState,
    ResourceParams,
    InsertionOutputs<Yielded>
  >;
  // Carried for the identifier overloads' type inference only (see
  // IdentifierQueryInsertionFactory); the query never reads it.
  Object.defineProperty(insertion, ɵIDENTIFIER_QUERY_INSERTION, {
    value: { factories },
  });
  return insertion;
}

/**
 * Composes several state insertions without requiring an explicit context.
 * For the universal/context-explicit form, use {@link craftPipe}.
 */
export function insertStatePipe<
  State,
  Insertion1Yielded = never,
  Insertion2Yielded = never,
>(
  insertion1: InsertionsStateFactory<
    State,
    InsertionOutputs<Insertion1Yielded>,
    {},
    Insertion1Yielded
  >,
  insertion2: InsertionsStateFactory<
    State,
    InsertionOutputs<Insertion2Yielded>,
    InsertionOutputs<Insertion1Yielded>,
    Insertion2Yielded
  >,
): InsertionsStateFactory<
  State,
  InsertionOutputs<Insertion1Yielded | Insertion2Yielded>,
  {},
  Insertion1Yielded | Insertion2Yielded
>;
export function insertStatePipe<
  State,
  Insertion1Yielded = never,
  Insertion2Yielded = never,
  Insertion3Yielded = never,
>(
  insertion1: InsertionsStateFactory<
    State,
    InsertionOutputs<Insertion1Yielded>,
    {},
    Insertion1Yielded
  >,
  insertion2: InsertionsStateFactory<
    State,
    InsertionOutputs<Insertion2Yielded>,
    InsertionOutputs<Insertion1Yielded>,
    Insertion2Yielded
  >,
  insertion3: InsertionsStateFactory<
    State,
    InsertionOutputs<Insertion3Yielded>,
    InsertionOutputs<Insertion1Yielded | Insertion2Yielded>,
    Insertion3Yielded
  >,
): InsertionsStateFactory<
  State,
  InsertionOutputs<Insertion1Yielded | Insertion2Yielded | Insertion3Yielded>,
  {},
  Insertion1Yielded | Insertion2Yielded | Insertion3Yielded
>;
export function insertStatePipe<
  State,
  Insertion1Yielded = never,
  Insertion2Yielded = never,
  Insertion3Yielded = never,
  Insertion4Yielded = never,
>(
  insertion1: InsertionsStateFactory<
    State,
    InsertionOutputs<Insertion1Yielded>,
    {},
    Insertion1Yielded
  >,
  insertion2: InsertionsStateFactory<
    State,
    InsertionOutputs<Insertion2Yielded>,
    InsertionOutputs<Insertion1Yielded>,
    Insertion2Yielded
  >,
  insertion3: InsertionsStateFactory<
    State,
    InsertionOutputs<Insertion3Yielded>,
    InsertionOutputs<Insertion1Yielded | Insertion2Yielded>,
    Insertion3Yielded
  >,
  insertion4: InsertionsStateFactory<
    State,
    InsertionOutputs<Insertion4Yielded>,
    InsertionOutputs<Insertion1Yielded | Insertion2Yielded | Insertion3Yielded>,
    Insertion4Yielded
  >,
): InsertionsStateFactory<
  State,
  InsertionOutputs<
    | Insertion1Yielded
    | Insertion2Yielded
    | Insertion3Yielded
    | Insertion4Yielded
  >,
  {},
  Insertion1Yielded | Insertion2Yielded | Insertion3Yielded | Insertion4Yielded
>;
export function insertStatePipe<
  State,
  Insertion1Yielded = never,
  Insertion2Yielded = never,
  Insertion3Yielded = never,
  Insertion4Yielded = never,
  Insertion5Yielded = never,
>(
  insertion1: InsertionsStateFactory<
    State,
    InsertionOutputs<Insertion1Yielded>,
    {},
    Insertion1Yielded
  >,
  insertion2: InsertionsStateFactory<
    State,
    InsertionOutputs<Insertion2Yielded>,
    InsertionOutputs<Insertion1Yielded>,
    Insertion2Yielded
  >,
  insertion3: InsertionsStateFactory<
    State,
    InsertionOutputs<Insertion3Yielded>,
    InsertionOutputs<Insertion1Yielded | Insertion2Yielded>,
    Insertion3Yielded
  >,
  insertion4: InsertionsStateFactory<
    State,
    InsertionOutputs<Insertion4Yielded>,
    InsertionOutputs<Insertion1Yielded | Insertion2Yielded | Insertion3Yielded>,
    Insertion4Yielded
  >,
  insertion5: InsertionsStateFactory<
    State,
    InsertionOutputs<Insertion5Yielded>,
    InsertionOutputs<
      | Insertion1Yielded
      | Insertion2Yielded
      | Insertion3Yielded
      | Insertion4Yielded
    >,
    Insertion5Yielded
  >,
): InsertionsStateFactory<
  State,
  InsertionOutputs<
    | Insertion1Yielded
    | Insertion2Yielded
    | Insertion3Yielded
    | Insertion4Yielded
    | Insertion5Yielded
  >,
  {},
  | Insertion1Yielded
  | Insertion2Yielded
  | Insertion3Yielded
  | Insertion4Yielded
  | Insertion5Yielded
>;
export function insertStatePipe<
  State,
  Insertion1Yielded = never,
  Insertion2Yielded = never,
  Insertion3Yielded = never,
  Insertion4Yielded = never,
  Insertion5Yielded = never,
  Insertion6Yielded = never,
>(
  insertion1: InsertionsStateFactory<
    State,
    InsertionOutputs<Insertion1Yielded>,
    {},
    Insertion1Yielded
  >,
  insertion2: InsertionsStateFactory<
    State,
    InsertionOutputs<Insertion2Yielded>,
    InsertionOutputs<Insertion1Yielded>,
    Insertion2Yielded
  >,
  insertion3: InsertionsStateFactory<
    State,
    InsertionOutputs<Insertion3Yielded>,
    InsertionOutputs<Insertion1Yielded | Insertion2Yielded>,
    Insertion3Yielded
  >,
  insertion4: InsertionsStateFactory<
    State,
    InsertionOutputs<Insertion4Yielded>,
    InsertionOutputs<Insertion1Yielded | Insertion2Yielded | Insertion3Yielded>,
    Insertion4Yielded
  >,
  insertion5: InsertionsStateFactory<
    State,
    InsertionOutputs<Insertion5Yielded>,
    InsertionOutputs<
      | Insertion1Yielded
      | Insertion2Yielded
      | Insertion3Yielded
      | Insertion4Yielded
    >,
    Insertion5Yielded
  >,
  insertion6: InsertionsStateFactory<
    State,
    InsertionOutputs<Insertion6Yielded>,
    InsertionOutputs<
      | Insertion1Yielded
      | Insertion2Yielded
      | Insertion3Yielded
      | Insertion4Yielded
      | Insertion5Yielded
    >,
    Insertion6Yielded
  >,
): InsertionsStateFactory<
  State,
  InsertionOutputs<
    | Insertion1Yielded
    | Insertion2Yielded
    | Insertion3Yielded
    | Insertion4Yielded
    | Insertion5Yielded
    | Insertion6Yielded
  >,
  {},
  | Insertion1Yielded
  | Insertion2Yielded
  | Insertion3Yielded
  | Insertion4Yielded
  | Insertion5Yielded
  | Insertion6Yielded
>;
export function insertStatePipe<
  State,
  Insertion1Yielded = never,
  Insertion2Yielded = never,
  Insertion3Yielded = never,
  Insertion4Yielded = never,
  Insertion5Yielded = never,
  Insertion6Yielded = never,
  Insertion7Yielded = never,
>(
  insertion1: InsertionsStateFactory<
    State,
    InsertionOutputs<Insertion1Yielded>,
    {},
    Insertion1Yielded
  >,
  insertion2: InsertionsStateFactory<
    State,
    InsertionOutputs<Insertion2Yielded>,
    InsertionOutputs<Insertion1Yielded>,
    Insertion2Yielded
  >,
  insertion3: InsertionsStateFactory<
    State,
    InsertionOutputs<Insertion3Yielded>,
    InsertionOutputs<Insertion1Yielded | Insertion2Yielded>,
    Insertion3Yielded
  >,
  insertion4: InsertionsStateFactory<
    State,
    InsertionOutputs<Insertion4Yielded>,
    InsertionOutputs<Insertion1Yielded | Insertion2Yielded | Insertion3Yielded>,
    Insertion4Yielded
  >,
  insertion5: InsertionsStateFactory<
    State,
    InsertionOutputs<Insertion5Yielded>,
    InsertionOutputs<
      | Insertion1Yielded
      | Insertion2Yielded
      | Insertion3Yielded
      | Insertion4Yielded
    >,
    Insertion5Yielded
  >,
  insertion6: InsertionsStateFactory<
    State,
    InsertionOutputs<Insertion6Yielded>,
    InsertionOutputs<
      | Insertion1Yielded
      | Insertion2Yielded
      | Insertion3Yielded
      | Insertion4Yielded
      | Insertion5Yielded
    >,
    Insertion6Yielded
  >,
  insertion7: InsertionsStateFactory<
    State,
    InsertionOutputs<Insertion7Yielded>,
    InsertionOutputs<
      | Insertion1Yielded
      | Insertion2Yielded
      | Insertion3Yielded
      | Insertion4Yielded
      | Insertion5Yielded
      | Insertion6Yielded
    >,
    Insertion7Yielded
  >,
): InsertionsStateFactory<
  State,
  InsertionOutputs<
    | Insertion1Yielded
    | Insertion2Yielded
    | Insertion3Yielded
    | Insertion4Yielded
    | Insertion5Yielded
    | Insertion6Yielded
    | Insertion7Yielded
  >,
  {},
  | Insertion1Yielded
  | Insertion2Yielded
  | Insertion3Yielded
  | Insertion4Yielded
  | Insertion5Yielded
  | Insertion6Yielded
  | Insertion7Yielded
>;
export function insertStatePipe(...members: any[]): any {
  return createTypedInsertionPipe(...members);
}

type StateMachinePipeContext<
  Context,
  Steps extends string,
  StepContexts,
  PreviousInsertions,
> = CraftMachineInsertionContext<Context, Steps, StepContexts> & {
  readonly insertions: keyof PreviousInsertions extends string
    ? YieldableInsertionMethods<PreviousInsertions>
    : never;
};

type StateMachinePipeFactory<
  Context,
  Steps extends string,
  StepContexts,
  Insertions,
  PreviousInsertions = {},
  Yielded = never,
> = (
  context: StateMachinePipeContext<
    Context,
    Steps,
    StepContexts,
    PreviousInsertions
  >,
) => Generator<Yielded, void, unknown>;

type StateMachinePipeReturn<
  Context,
  Steps extends string,
  StepContexts,
  Insertions,
  Yielded,
> = (
  context: CraftMachineInsertionContext<Context, Steps, StepContexts>,
) => Generator<Yielded, void, unknown>;

/**
 * Composes several `craftStateMachine` insertions without requiring an
 * explicit context. Each member sees the outputs of the members before it
 * through `insertions`, just like the typed pipes for the other primitives.
 */
export function insertStateMachinePipe<
  Context,
  Steps extends string,
  StepContexts,
  Insertion1Yielded = never,
  Insertion2Yielded = never,
>(
  insertion1: StateMachinePipeFactory<
    Context,
    Steps,
    StepContexts,
    InsertionOutputs<Insertion1Yielded>,
    {},
    Insertion1Yielded
  >,
  insertion2: StateMachinePipeFactory<
    Context,
    Steps,
    StepContexts,
    InsertionOutputs<Insertion2Yielded>,
    InsertionOutputs<Insertion1Yielded>,
    Insertion2Yielded
  >,
): StateMachinePipeReturn<
  Context,
  Steps,
  StepContexts,
  InsertionOutputs<Insertion1Yielded | Insertion2Yielded>,
  Insertion1Yielded | Insertion2Yielded
>;
export function insertStateMachinePipe<
  Context,
  Steps extends string,
  StepContexts,
  Insertion1Yielded = never,
  Insertion2Yielded = never,
  Insertion3Yielded = never,
>(
  insertion1: StateMachinePipeFactory<
    Context,
    Steps,
    StepContexts,
    InsertionOutputs<Insertion1Yielded>,
    {},
    Insertion1Yielded
  >,
  insertion2: StateMachinePipeFactory<
    Context,
    Steps,
    StepContexts,
    InsertionOutputs<Insertion2Yielded>,
    InsertionOutputs<Insertion1Yielded>,
    Insertion2Yielded
  >,
  insertion3: StateMachinePipeFactory<
    Context,
    Steps,
    StepContexts,
    InsertionOutputs<Insertion3Yielded>,
    InsertionOutputs<Insertion1Yielded | Insertion2Yielded>,
    Insertion3Yielded
  >,
): StateMachinePipeReturn<
  Context,
  Steps,
  StepContexts,
  InsertionOutputs<Insertion1Yielded | Insertion2Yielded | Insertion3Yielded>,
  Insertion1Yielded | Insertion2Yielded | Insertion3Yielded
>;
export function insertStateMachinePipe<
  Context,
  Steps extends string,
  StepContexts,
  Insertion1Yielded = never,
  Insertion2Yielded = never,
  Insertion3Yielded = never,
  Insertion4Yielded = never,
>(
  insertion1: StateMachinePipeFactory<
    Context,
    Steps,
    StepContexts,
    InsertionOutputs<Insertion1Yielded>,
    {},
    Insertion1Yielded
  >,
  insertion2: StateMachinePipeFactory<
    Context,
    Steps,
    StepContexts,
    InsertionOutputs<Insertion2Yielded>,
    InsertionOutputs<Insertion1Yielded>,
    Insertion2Yielded
  >,
  insertion3: StateMachinePipeFactory<
    Context,
    Steps,
    StepContexts,
    InsertionOutputs<Insertion3Yielded>,
    InsertionOutputs<Insertion1Yielded | Insertion2Yielded>,
    Insertion3Yielded
  >,
  insertion4: StateMachinePipeFactory<
    Context,
    Steps,
    StepContexts,
    InsertionOutputs<Insertion4Yielded>,
    InsertionOutputs<Insertion1Yielded | Insertion2Yielded | Insertion3Yielded>,
    Insertion4Yielded
  >,
): StateMachinePipeReturn<
  Context,
  Steps,
  StepContexts,
  InsertionOutputs<
    | Insertion1Yielded
    | Insertion2Yielded
    | Insertion3Yielded
    | Insertion4Yielded
  >,
  Insertion1Yielded | Insertion2Yielded | Insertion3Yielded | Insertion4Yielded
>;
export function insertStateMachinePipe<
  Context,
  Steps extends string,
  StepContexts,
  Insertion1Yielded = never,
  Insertion2Yielded = never,
  Insertion3Yielded = never,
  Insertion4Yielded = never,
  Insertion5Yielded = never,
>(
  insertion1: StateMachinePipeFactory<
    Context,
    Steps,
    StepContexts,
    InsertionOutputs<Insertion1Yielded>,
    {},
    Insertion1Yielded
  >,
  insertion2: StateMachinePipeFactory<
    Context,
    Steps,
    StepContexts,
    InsertionOutputs<Insertion2Yielded>,
    InsertionOutputs<Insertion1Yielded>,
    Insertion2Yielded
  >,
  insertion3: StateMachinePipeFactory<
    Context,
    Steps,
    StepContexts,
    InsertionOutputs<Insertion3Yielded>,
    InsertionOutputs<Insertion1Yielded | Insertion2Yielded>,
    Insertion3Yielded
  >,
  insertion4: StateMachinePipeFactory<
    Context,
    Steps,
    StepContexts,
    InsertionOutputs<Insertion4Yielded>,
    InsertionOutputs<Insertion1Yielded | Insertion2Yielded | Insertion3Yielded>,
    Insertion4Yielded
  >,
  insertion5: StateMachinePipeFactory<
    Context,
    Steps,
    StepContexts,
    InsertionOutputs<Insertion5Yielded>,
    InsertionOutputs<
      | Insertion1Yielded
      | Insertion2Yielded
      | Insertion3Yielded
      | Insertion4Yielded
    >,
    Insertion5Yielded
  >,
): StateMachinePipeReturn<
  Context,
  Steps,
  StepContexts,
  InsertionOutputs<
    | Insertion1Yielded
    | Insertion2Yielded
    | Insertion3Yielded
    | Insertion4Yielded
    | Insertion5Yielded
  >,
  | Insertion1Yielded
  | Insertion2Yielded
  | Insertion3Yielded
  | Insertion4Yielded
  | Insertion5Yielded
>;
export function insertStateMachinePipe<
  Context,
  Steps extends string,
  StepContexts,
  Insertion1Yielded = never,
  Insertion2Yielded = never,
  Insertion3Yielded = never,
  Insertion4Yielded = never,
  Insertion5Yielded = never,
  Insertion6Yielded = never,
>(
  insertion1: StateMachinePipeFactory<
    Context,
    Steps,
    StepContexts,
    InsertionOutputs<Insertion1Yielded>,
    {},
    Insertion1Yielded
  >,
  insertion2: StateMachinePipeFactory<
    Context,
    Steps,
    StepContexts,
    InsertionOutputs<Insertion2Yielded>,
    InsertionOutputs<Insertion1Yielded>,
    Insertion2Yielded
  >,
  insertion3: StateMachinePipeFactory<
    Context,
    Steps,
    StepContexts,
    InsertionOutputs<Insertion3Yielded>,
    InsertionOutputs<Insertion1Yielded | Insertion2Yielded>,
    Insertion3Yielded
  >,
  insertion4: StateMachinePipeFactory<
    Context,
    Steps,
    StepContexts,
    InsertionOutputs<Insertion4Yielded>,
    InsertionOutputs<Insertion1Yielded | Insertion2Yielded | Insertion3Yielded>,
    Insertion4Yielded
  >,
  insertion5: StateMachinePipeFactory<
    Context,
    Steps,
    StepContexts,
    InsertionOutputs<Insertion5Yielded>,
    InsertionOutputs<
      | Insertion1Yielded
      | Insertion2Yielded
      | Insertion3Yielded
      | Insertion4Yielded
    >,
    Insertion5Yielded
  >,
  insertion6: StateMachinePipeFactory<
    Context,
    Steps,
    StepContexts,
    InsertionOutputs<Insertion6Yielded>,
    InsertionOutputs<
      | Insertion1Yielded
      | Insertion2Yielded
      | Insertion3Yielded
      | Insertion4Yielded
      | Insertion5Yielded
    >,
    Insertion6Yielded
  >,
): StateMachinePipeReturn<
  Context,
  Steps,
  StepContexts,
  InsertionOutputs<
    | Insertion1Yielded
    | Insertion2Yielded
    | Insertion3Yielded
    | Insertion4Yielded
    | Insertion5Yielded
    | Insertion6Yielded
  >,
  | Insertion1Yielded
  | Insertion2Yielded
  | Insertion3Yielded
  | Insertion4Yielded
  | Insertion5Yielded
  | Insertion6Yielded
>;
export function insertStateMachinePipe<
  Context,
  Steps extends string,
  StepContexts,
  Insertion1Yielded = never,
  Insertion2Yielded = never,
  Insertion3Yielded = never,
  Insertion4Yielded = never,
  Insertion5Yielded = never,
  Insertion6Yielded = never,
  Insertion7Yielded = never,
>(
  insertion1: StateMachinePipeFactory<
    Context,
    Steps,
    StepContexts,
    InsertionOutputs<Insertion1Yielded>,
    {},
    Insertion1Yielded
  >,
  insertion2: StateMachinePipeFactory<
    Context,
    Steps,
    StepContexts,
    InsertionOutputs<Insertion2Yielded>,
    InsertionOutputs<Insertion1Yielded>,
    Insertion2Yielded
  >,
  insertion3: StateMachinePipeFactory<
    Context,
    Steps,
    StepContexts,
    InsertionOutputs<Insertion3Yielded>,
    InsertionOutputs<Insertion1Yielded | Insertion2Yielded>,
    Insertion3Yielded
  >,
  insertion4: StateMachinePipeFactory<
    Context,
    Steps,
    StepContexts,
    InsertionOutputs<Insertion4Yielded>,
    InsertionOutputs<Insertion1Yielded | Insertion2Yielded | Insertion3Yielded>,
    Insertion4Yielded
  >,
  insertion5: StateMachinePipeFactory<
    Context,
    Steps,
    StepContexts,
    InsertionOutputs<Insertion5Yielded>,
    InsertionOutputs<
      | Insertion1Yielded
      | Insertion2Yielded
      | Insertion3Yielded
      | Insertion4Yielded
    >,
    Insertion5Yielded
  >,
  insertion6: StateMachinePipeFactory<
    Context,
    Steps,
    StepContexts,
    InsertionOutputs<Insertion6Yielded>,
    InsertionOutputs<
      | Insertion1Yielded
      | Insertion2Yielded
      | Insertion3Yielded
      | Insertion4Yielded
      | Insertion5Yielded
    >,
    Insertion6Yielded
  >,
  insertion7: StateMachinePipeFactory<
    Context,
    Steps,
    StepContexts,
    InsertionOutputs<Insertion7Yielded>,
    InsertionOutputs<
      | Insertion1Yielded
      | Insertion2Yielded
      | Insertion3Yielded
      | Insertion4Yielded
      | Insertion5Yielded
      | Insertion6Yielded
    >,
    Insertion7Yielded
  >,
): StateMachinePipeReturn<
  Context,
  Steps,
  StepContexts,
  InsertionOutputs<
    | Insertion1Yielded
    | Insertion2Yielded
    | Insertion3Yielded
    | Insertion4Yielded
    | Insertion5Yielded
    | Insertion6Yielded
    | Insertion7Yielded
  >,
  | Insertion1Yielded
  | Insertion2Yielded
  | Insertion3Yielded
  | Insertion4Yielded
  | Insertion5Yielded
  | Insertion6Yielded
  | Insertion7Yielded
>;
export function insertStateMachinePipe(...members: any[]): any {
  return createTypedInsertionPipe(...members);
}

type QueryPipeArgs<
  GroupIdentifier,
  ResourceState extends object | undefined,
  ResourceParams,
  Exceptions extends ResourceExceptionConstraints,
  Insertion,
  PreviousInsertions = {},
  Yielded = never,
> = QueryPipeFactory<
  GroupIdentifier,
  NoInfer<ResourceState>,
  NoInfer<ResourceParams>,
  NoInfer<Exceptions>,
  Insertion,
  PreviousInsertions,
  Yielded
>;

// Keep this a plain alias of the factory type. `query`, `mutation` and
// `asyncProcess` infer the resource state and params of the pipe members through
// it; intersecting it, or loosening its context to `any`, loses that inference.
type QueryPipeReturn<
  GroupIdentifier,
  ResourceState extends object | undefined,
  ResourceParams,
  Exceptions extends ResourceExceptionConstraints,
  Insertions,
  Yielded,
> = QueryPipeFactory<
  GroupIdentifier,
  ResourceState,
  ResourceParams,
  Exceptions,
  Insertions,
  {},
  Yielded
>;

/**
 * Composes several query, mutation, or asyncProcess insertions without an
 * explicit context. For the universal/context-explicit form, use
 * {@link craftPipe}.
 */
export function insertQueryPipe<
  ResourceState extends object | undefined,
  ResourceParams,
  Exceptions extends ResourceExceptionConstraints,
  Insertion1Yielded = never,
  Insertion2Yielded = never,
  Insertion3Yielded = never,
  Insertion4Yielded = never,
  Insertion5Yielded = never,
  Insertion6Yielded = never,
  Insertion7Yielded = never,
>(
  insertion1: QueryPipeArgs<
    unknown,
    ResourceState,
    ResourceParams,
    Exceptions,
    InsertionOutputs<Insertion1Yielded>,
    {},
    Insertion1Yielded
  >,
  insertion2: QueryPipeArgs<
    unknown,
    ResourceState,
    ResourceParams,
    Exceptions,
    InsertionOutputs<Insertion2Yielded>,
    InsertionOutputs<Insertion1Yielded>,
    Insertion2Yielded
  >,
  insertion3?: QueryPipeArgs<
    unknown,
    ResourceState,
    ResourceParams,
    Exceptions,
    InsertionOutputs<Insertion3Yielded>,
    InsertionOutputs<Insertion1Yielded | Insertion2Yielded>,
    Insertion3Yielded
  >,
  insertion4?: QueryPipeArgs<
    unknown,
    ResourceState,
    ResourceParams,
    Exceptions,
    InsertionOutputs<Insertion4Yielded>,
    InsertionOutputs<Insertion1Yielded | Insertion2Yielded | Insertion3Yielded>,
    Insertion4Yielded
  >,
  insertion5?: QueryPipeArgs<
    unknown,
    ResourceState,
    ResourceParams,
    Exceptions,
    InsertionOutputs<Insertion5Yielded>,
    InsertionOutputs<
      | Insertion1Yielded
      | Insertion2Yielded
      | Insertion3Yielded
      | Insertion4Yielded
    >,
    Insertion5Yielded
  >,
  insertion6?: QueryPipeArgs<
    unknown,
    ResourceState,
    ResourceParams,
    Exceptions,
    InsertionOutputs<Insertion6Yielded>,
    InsertionOutputs<
      | Insertion1Yielded
      | Insertion2Yielded
      | Insertion3Yielded
      | Insertion4Yielded
      | Insertion5Yielded
    >,
    Insertion6Yielded
  >,
  insertion7?: QueryPipeArgs<
    unknown,
    ResourceState,
    ResourceParams,
    Exceptions,
    InsertionOutputs<Insertion7Yielded>,
    InsertionOutputs<
      | Insertion1Yielded
      | Insertion2Yielded
      | Insertion3Yielded
      | Insertion4Yielded
      | Insertion5Yielded
      | Insertion6Yielded
    >,
    Insertion7Yielded
  >,
): QueryPipeReturn<
  unknown,
  ResourceState,
  ResourceParams,
  Exceptions,
  InsertionOutputs<
    | Insertion1Yielded
    | Insertion2Yielded
    | Insertion3Yielded
    | Insertion4Yielded
    | Insertion5Yielded
    | Insertion6Yielded
    | Insertion7Yielded
  >,
  | Insertion1Yielded
  | Insertion2Yielded
  | Insertion3Yielded
  | Insertion4Yielded
  | Insertion5Yielded
  | Insertion6Yielded
  | Insertion7Yielded
>;
export function insertQueryPipe<
  ResourceState extends object | undefined,
  ResourceParams,
  Exceptions extends ResourceExceptionConstraints,
  Insertion1Yielded = never,
  Insertion2Yielded = never,
>(
  insertion1: QueryPipeArgs<
    string,
    ResourceState,
    ResourceParams,
    Exceptions,
    InsertionOutputs<Insertion1Yielded>,
    {},
    Insertion1Yielded
  >,
  insertion2: QueryPipeArgs<
    string,
    ResourceState,
    ResourceParams,
    Exceptions,
    InsertionOutputs<Insertion2Yielded>,
    InsertionOutputs<Insertion1Yielded>,
    Insertion2Yielded
  >,
): QueryPipeReturn<
  string,
  ResourceState,
  ResourceParams,
  Exceptions,
  InsertionOutputs<Insertion1Yielded | Insertion2Yielded>,
  Insertion1Yielded | Insertion2Yielded
>;
export function insertQueryPipe<
  ResourceState extends object | undefined,
  ResourceParams,
  Exceptions extends ResourceExceptionConstraints,
  Insertion1Yielded = never,
  Insertion2Yielded = never,
  Insertion3Yielded = never,
>(
  insertion1: QueryPipeArgs<
    string,
    ResourceState,
    ResourceParams,
    Exceptions,
    InsertionOutputs<Insertion1Yielded>,
    {},
    Insertion1Yielded
  >,
  insertion2: QueryPipeArgs<
    string,
    ResourceState,
    ResourceParams,
    Exceptions,
    InsertionOutputs<Insertion2Yielded>,
    InsertionOutputs<Insertion1Yielded>,
    Insertion2Yielded
  >,
  insertion3: QueryPipeArgs<
    string,
    ResourceState,
    ResourceParams,
    Exceptions,
    InsertionOutputs<Insertion3Yielded>,
    InsertionOutputs<Insertion1Yielded | Insertion2Yielded>,
    Insertion3Yielded
  >,
): QueryPipeReturn<
  string,
  ResourceState,
  ResourceParams,
  Exceptions,
  InsertionOutputs<Insertion1Yielded | Insertion2Yielded | Insertion3Yielded>,
  Insertion1Yielded | Insertion2Yielded | Insertion3Yielded
>;
export function insertQueryPipe<
  ResourceState extends object | undefined,
  ResourceParams,
  Exceptions extends ResourceExceptionConstraints,
  Insertion1Yielded = never,
  Insertion2Yielded = never,
  Insertion3Yielded = never,
  Insertion4Yielded = never,
>(
  insertion1: QueryPipeArgs<
    string,
    ResourceState,
    ResourceParams,
    Exceptions,
    InsertionOutputs<Insertion1Yielded>,
    {},
    Insertion1Yielded
  >,
  insertion2: QueryPipeArgs<
    string,
    ResourceState,
    ResourceParams,
    Exceptions,
    InsertionOutputs<Insertion2Yielded>,
    InsertionOutputs<Insertion1Yielded>,
    Insertion2Yielded
  >,
  insertion3: QueryPipeArgs<
    string,
    ResourceState,
    ResourceParams,
    Exceptions,
    InsertionOutputs<Insertion3Yielded>,
    InsertionOutputs<Insertion1Yielded | Insertion2Yielded>,
    Insertion3Yielded
  >,
  insertion4: QueryPipeArgs<
    string,
    ResourceState,
    ResourceParams,
    Exceptions,
    InsertionOutputs<Insertion4Yielded>,
    InsertionOutputs<Insertion1Yielded | Insertion2Yielded | Insertion3Yielded>,
    Insertion4Yielded
  >,
): QueryPipeReturn<
  string,
  ResourceState,
  ResourceParams,
  Exceptions,
  InsertionOutputs<
    | Insertion1Yielded
    | Insertion2Yielded
    | Insertion3Yielded
    | Insertion4Yielded
  >,
  Insertion1Yielded | Insertion2Yielded | Insertion3Yielded | Insertion4Yielded
>;
export function insertQueryPipe<
  ResourceState extends object | undefined,
  ResourceParams,
  Exceptions extends ResourceExceptionConstraints,
  Insertion1Yielded = never,
  Insertion2Yielded = never,
  Insertion3Yielded = never,
  Insertion4Yielded = never,
  Insertion5Yielded = never,
>(
  insertion1: QueryPipeArgs<
    string,
    ResourceState,
    ResourceParams,
    Exceptions,
    InsertionOutputs<Insertion1Yielded>,
    {},
    Insertion1Yielded
  >,
  insertion2: QueryPipeArgs<
    string,
    ResourceState,
    ResourceParams,
    Exceptions,
    InsertionOutputs<Insertion2Yielded>,
    InsertionOutputs<Insertion1Yielded>,
    Insertion2Yielded
  >,
  insertion3: QueryPipeArgs<
    string,
    ResourceState,
    ResourceParams,
    Exceptions,
    InsertionOutputs<Insertion3Yielded>,
    InsertionOutputs<Insertion1Yielded | Insertion2Yielded>,
    Insertion3Yielded
  >,
  insertion4: QueryPipeArgs<
    string,
    ResourceState,
    ResourceParams,
    Exceptions,
    InsertionOutputs<Insertion4Yielded>,
    InsertionOutputs<Insertion1Yielded | Insertion2Yielded | Insertion3Yielded>,
    Insertion4Yielded
  >,
  insertion5: QueryPipeArgs<
    string,
    ResourceState,
    ResourceParams,
    Exceptions,
    InsertionOutputs<Insertion5Yielded>,
    InsertionOutputs<
      | Insertion1Yielded
      | Insertion2Yielded
      | Insertion3Yielded
      | Insertion4Yielded
    >,
    Insertion5Yielded
  >,
): QueryPipeReturn<
  string,
  ResourceState,
  ResourceParams,
  Exceptions,
  InsertionOutputs<
    | Insertion1Yielded
    | Insertion2Yielded
    | Insertion3Yielded
    | Insertion4Yielded
    | Insertion5Yielded
  >,
  | Insertion1Yielded
  | Insertion2Yielded
  | Insertion3Yielded
  | Insertion4Yielded
  | Insertion5Yielded
>;
export function insertQueryPipe<
  ResourceState extends object | undefined,
  ResourceParams,
  Exceptions extends ResourceExceptionConstraints,
  Insertion1Yielded = never,
  Insertion2Yielded = never,
  Insertion3Yielded = never,
  Insertion4Yielded = never,
  Insertion5Yielded = never,
  Insertion6Yielded = never,
>(
  insertion1: QueryPipeArgs<
    string,
    ResourceState,
    ResourceParams,
    Exceptions,
    InsertionOutputs<Insertion1Yielded>,
    {},
    Insertion1Yielded
  >,
  insertion2: QueryPipeArgs<
    string,
    ResourceState,
    ResourceParams,
    Exceptions,
    InsertionOutputs<Insertion2Yielded>,
    InsertionOutputs<Insertion1Yielded>,
    Insertion2Yielded
  >,
  insertion3: QueryPipeArgs<
    string,
    ResourceState,
    ResourceParams,
    Exceptions,
    InsertionOutputs<Insertion3Yielded>,
    InsertionOutputs<Insertion1Yielded | Insertion2Yielded>,
    Insertion3Yielded
  >,
  insertion4: QueryPipeArgs<
    string,
    ResourceState,
    ResourceParams,
    Exceptions,
    InsertionOutputs<Insertion4Yielded>,
    InsertionOutputs<Insertion1Yielded | Insertion2Yielded | Insertion3Yielded>,
    Insertion4Yielded
  >,
  insertion5: QueryPipeArgs<
    string,
    ResourceState,
    ResourceParams,
    Exceptions,
    InsertionOutputs<Insertion5Yielded>,
    InsertionOutputs<
      | Insertion1Yielded
      | Insertion2Yielded
      | Insertion3Yielded
      | Insertion4Yielded
    >,
    Insertion5Yielded
  >,
  insertion6: QueryPipeArgs<
    string,
    ResourceState,
    ResourceParams,
    Exceptions,
    InsertionOutputs<Insertion6Yielded>,
    InsertionOutputs<
      | Insertion1Yielded
      | Insertion2Yielded
      | Insertion3Yielded
      | Insertion4Yielded
      | Insertion5Yielded
    >,
    Insertion6Yielded
  >,
): QueryPipeReturn<
  string,
  ResourceState,
  ResourceParams,
  Exceptions,
  InsertionOutputs<
    | Insertion1Yielded
    | Insertion2Yielded
    | Insertion3Yielded
    | Insertion4Yielded
    | Insertion5Yielded
    | Insertion6Yielded
  >,
  | Insertion1Yielded
  | Insertion2Yielded
  | Insertion3Yielded
  | Insertion4Yielded
  | Insertion5Yielded
  | Insertion6Yielded
>;
export function insertQueryPipe<
  ResourceState extends object | undefined,
  ResourceParams,
  Exceptions extends ResourceExceptionConstraints,
  Insertion1Yielded = never,
  Insertion2Yielded = never,
  Insertion3Yielded = never,
  Insertion4Yielded = never,
  Insertion5Yielded = never,
  Insertion6Yielded = never,
  Insertion7Yielded = never,
>(
  insertion1: QueryPipeArgs<
    string,
    ResourceState,
    ResourceParams,
    Exceptions,
    InsertionOutputs<Insertion1Yielded>,
    {},
    Insertion1Yielded
  >,
  insertion2: QueryPipeArgs<
    string,
    ResourceState,
    ResourceParams,
    Exceptions,
    InsertionOutputs<Insertion2Yielded>,
    InsertionOutputs<Insertion1Yielded>,
    Insertion2Yielded
  >,
  insertion3: QueryPipeArgs<
    string,
    ResourceState,
    ResourceParams,
    Exceptions,
    InsertionOutputs<Insertion3Yielded>,
    InsertionOutputs<Insertion1Yielded | Insertion2Yielded>,
    Insertion3Yielded
  >,
  insertion4: QueryPipeArgs<
    string,
    ResourceState,
    ResourceParams,
    Exceptions,
    InsertionOutputs<Insertion4Yielded>,
    InsertionOutputs<Insertion1Yielded | Insertion2Yielded | Insertion3Yielded>,
    Insertion4Yielded
  >,
  insertion5: QueryPipeArgs<
    string,
    ResourceState,
    ResourceParams,
    Exceptions,
    InsertionOutputs<Insertion5Yielded>,
    InsertionOutputs<
      | Insertion1Yielded
      | Insertion2Yielded
      | Insertion3Yielded
      | Insertion4Yielded
    >,
    Insertion5Yielded
  >,
  insertion6: QueryPipeArgs<
    string,
    ResourceState,
    ResourceParams,
    Exceptions,
    InsertionOutputs<Insertion6Yielded>,
    InsertionOutputs<
      | Insertion1Yielded
      | Insertion2Yielded
      | Insertion3Yielded
      | Insertion4Yielded
      | Insertion5Yielded
    >,
    Insertion6Yielded
  >,
  insertion7: QueryPipeArgs<
    string,
    ResourceState,
    ResourceParams,
    Exceptions,
    InsertionOutputs<Insertion7Yielded>,
    InsertionOutputs<
      | Insertion1Yielded
      | Insertion2Yielded
      | Insertion3Yielded
      | Insertion4Yielded
      | Insertion5Yielded
      | Insertion6Yielded
    >,
    Insertion7Yielded
  >,
): QueryPipeReturn<
  string,
  ResourceState,
  ResourceParams,
  Exceptions,
  InsertionOutputs<
    | Insertion1Yielded
    | Insertion2Yielded
    | Insertion3Yielded
    | Insertion4Yielded
    | Insertion5Yielded
    | Insertion6Yielded
    | Insertion7Yielded
  >,
  | Insertion1Yielded
  | Insertion2Yielded
  | Insertion3Yielded
  | Insertion4Yielded
  | Insertion5Yielded
  | Insertion6Yielded
  | Insertion7Yielded
>;
export function insertQueryPipe<
  GroupIdentifier,
  ResourceState extends object | undefined,
  ResourceParams,
  Exceptions extends ResourceExceptionConstraints,
  Insertion1Yielded = never,
  Insertion2Yielded = never,
>(
  insertion1: QueryPipeArgs<
    GroupIdentifier,
    ResourceState,
    ResourceParams,
    Exceptions,
    InsertionOutputs<Insertion1Yielded>,
    {},
    Insertion1Yielded
  >,
  insertion2: QueryPipeArgs<
    GroupIdentifier,
    ResourceState,
    ResourceParams,
    Exceptions,
    InsertionOutputs<Insertion2Yielded>,
    InsertionOutputs<Insertion1Yielded>,
    Insertion2Yielded
  >,
): QueryPipeReturn<
  GroupIdentifier,
  ResourceState,
  ResourceParams,
  Exceptions,
  InsertionOutputs<Insertion1Yielded | Insertion2Yielded>,
  Insertion1Yielded | Insertion2Yielded
>;
export function insertQueryPipe<
  GroupIdentifier,
  ResourceState extends object | undefined,
  ResourceParams,
  Exceptions extends ResourceExceptionConstraints,
  Insertion1Yielded = never,
  Insertion2Yielded = never,
  Insertion3Yielded = never,
>(
  insertion1: QueryPipeArgs<
    GroupIdentifier,
    ResourceState,
    ResourceParams,
    Exceptions,
    InsertionOutputs<Insertion1Yielded>,
    {},
    Insertion1Yielded
  >,
  insertion2: QueryPipeArgs<
    GroupIdentifier,
    ResourceState,
    ResourceParams,
    Exceptions,
    InsertionOutputs<Insertion2Yielded>,
    InsertionOutputs<Insertion1Yielded>,
    Insertion2Yielded
  >,
  insertion3: QueryPipeArgs<
    GroupIdentifier,
    ResourceState,
    ResourceParams,
    Exceptions,
    InsertionOutputs<Insertion3Yielded>,
    InsertionOutputs<Insertion1Yielded | Insertion2Yielded>,
    Insertion3Yielded
  >,
): QueryPipeReturn<
  GroupIdentifier,
  ResourceState,
  ResourceParams,
  Exceptions,
  InsertionOutputs<Insertion1Yielded | Insertion2Yielded | Insertion3Yielded>,
  Insertion1Yielded | Insertion2Yielded | Insertion3Yielded
>;
export function insertQueryPipe<
  GroupIdentifier,
  ResourceState extends object | undefined,
  ResourceParams,
  Exceptions extends ResourceExceptionConstraints,
  Insertion1Yielded = never,
  Insertion2Yielded = never,
  Insertion3Yielded = never,
  Insertion4Yielded = never,
>(
  insertion1: QueryPipeArgs<
    GroupIdentifier,
    ResourceState,
    ResourceParams,
    Exceptions,
    InsertionOutputs<Insertion1Yielded>,
    {},
    Insertion1Yielded
  >,
  insertion2: QueryPipeArgs<
    GroupIdentifier,
    ResourceState,
    ResourceParams,
    Exceptions,
    InsertionOutputs<Insertion2Yielded>,
    InsertionOutputs<Insertion1Yielded>,
    Insertion2Yielded
  >,
  insertion3: QueryPipeArgs<
    GroupIdentifier,
    ResourceState,
    ResourceParams,
    Exceptions,
    InsertionOutputs<Insertion3Yielded>,
    InsertionOutputs<Insertion1Yielded | Insertion2Yielded>,
    Insertion3Yielded
  >,
  insertion4: QueryPipeArgs<
    GroupIdentifier,
    ResourceState,
    ResourceParams,
    Exceptions,
    InsertionOutputs<Insertion4Yielded>,
    InsertionOutputs<Insertion1Yielded | Insertion2Yielded | Insertion3Yielded>,
    Insertion4Yielded
  >,
): QueryPipeReturn<
  GroupIdentifier,
  ResourceState,
  ResourceParams,
  Exceptions,
  InsertionOutputs<
    | Insertion1Yielded
    | Insertion2Yielded
    | Insertion3Yielded
    | Insertion4Yielded
  >,
  Insertion1Yielded | Insertion2Yielded | Insertion3Yielded | Insertion4Yielded
>;
export function insertQueryPipe<
  GroupIdentifier,
  ResourceState extends object | undefined,
  ResourceParams,
  Exceptions extends ResourceExceptionConstraints,
  Insertion1Yielded = never,
  Insertion2Yielded = never,
  Insertion3Yielded = never,
  Insertion4Yielded = never,
  Insertion5Yielded = never,
>(
  insertion1: QueryPipeArgs<
    GroupIdentifier,
    ResourceState,
    ResourceParams,
    Exceptions,
    InsertionOutputs<Insertion1Yielded>,
    {},
    Insertion1Yielded
  >,
  insertion2: QueryPipeArgs<
    GroupIdentifier,
    ResourceState,
    ResourceParams,
    Exceptions,
    InsertionOutputs<Insertion2Yielded>,
    InsertionOutputs<Insertion1Yielded>,
    Insertion2Yielded
  >,
  insertion3: QueryPipeArgs<
    GroupIdentifier,
    ResourceState,
    ResourceParams,
    Exceptions,
    InsertionOutputs<Insertion3Yielded>,
    InsertionOutputs<Insertion1Yielded | Insertion2Yielded>,
    Insertion3Yielded
  >,
  insertion4: QueryPipeArgs<
    GroupIdentifier,
    ResourceState,
    ResourceParams,
    Exceptions,
    InsertionOutputs<Insertion4Yielded>,
    InsertionOutputs<Insertion1Yielded | Insertion2Yielded | Insertion3Yielded>,
    Insertion4Yielded
  >,
  insertion5: QueryPipeArgs<
    GroupIdentifier,
    ResourceState,
    ResourceParams,
    Exceptions,
    InsertionOutputs<Insertion5Yielded>,
    InsertionOutputs<
      | Insertion1Yielded
      | Insertion2Yielded
      | Insertion3Yielded
      | Insertion4Yielded
    >,
    Insertion5Yielded
  >,
): QueryPipeReturn<
  GroupIdentifier,
  ResourceState,
  ResourceParams,
  Exceptions,
  InsertionOutputs<
    | Insertion1Yielded
    | Insertion2Yielded
    | Insertion3Yielded
    | Insertion4Yielded
    | Insertion5Yielded
  >,
  | Insertion1Yielded
  | Insertion2Yielded
  | Insertion3Yielded
  | Insertion4Yielded
  | Insertion5Yielded
>;
export function insertQueryPipe<
  GroupIdentifier,
  ResourceState extends object | undefined,
  ResourceParams,
  Exceptions extends ResourceExceptionConstraints,
  Insertion1Yielded = never,
  Insertion2Yielded = never,
  Insertion3Yielded = never,
  Insertion4Yielded = never,
  Insertion5Yielded = never,
  Insertion6Yielded = never,
>(
  insertion1: QueryPipeArgs<
    GroupIdentifier,
    ResourceState,
    ResourceParams,
    Exceptions,
    InsertionOutputs<Insertion1Yielded>,
    {},
    Insertion1Yielded
  >,
  insertion2: QueryPipeArgs<
    GroupIdentifier,
    ResourceState,
    ResourceParams,
    Exceptions,
    InsertionOutputs<Insertion2Yielded>,
    InsertionOutputs<Insertion1Yielded>,
    Insertion2Yielded
  >,
  insertion3: QueryPipeArgs<
    GroupIdentifier,
    ResourceState,
    ResourceParams,
    Exceptions,
    InsertionOutputs<Insertion3Yielded>,
    InsertionOutputs<Insertion1Yielded | Insertion2Yielded>,
    Insertion3Yielded
  >,
  insertion4: QueryPipeArgs<
    GroupIdentifier,
    ResourceState,
    ResourceParams,
    Exceptions,
    InsertionOutputs<Insertion4Yielded>,
    InsertionOutputs<Insertion1Yielded | Insertion2Yielded | Insertion3Yielded>,
    Insertion4Yielded
  >,
  insertion5: QueryPipeArgs<
    GroupIdentifier,
    ResourceState,
    ResourceParams,
    Exceptions,
    InsertionOutputs<Insertion5Yielded>,
    InsertionOutputs<
      | Insertion1Yielded
      | Insertion2Yielded
      | Insertion3Yielded
      | Insertion4Yielded
    >,
    Insertion5Yielded
  >,
  insertion6: QueryPipeArgs<
    GroupIdentifier,
    ResourceState,
    ResourceParams,
    Exceptions,
    InsertionOutputs<Insertion6Yielded>,
    InsertionOutputs<
      | Insertion1Yielded
      | Insertion2Yielded
      | Insertion3Yielded
      | Insertion4Yielded
      | Insertion5Yielded
    >,
    Insertion6Yielded
  >,
): QueryPipeReturn<
  GroupIdentifier,
  ResourceState,
  ResourceParams,
  Exceptions,
  InsertionOutputs<
    | Insertion1Yielded
    | Insertion2Yielded
    | Insertion3Yielded
    | Insertion4Yielded
    | Insertion5Yielded
    | Insertion6Yielded
  >,
  | Insertion1Yielded
  | Insertion2Yielded
  | Insertion3Yielded
  | Insertion4Yielded
  | Insertion5Yielded
  | Insertion6Yielded
>;
export function insertQueryPipe<
  GroupIdentifier,
  ResourceState extends object | undefined,
  ResourceParams,
  Exceptions extends ResourceExceptionConstraints,
  Insertion1Yielded = never,
  Insertion2Yielded = never,
  Insertion3Yielded = never,
  Insertion4Yielded = never,
  Insertion5Yielded = never,
  Insertion6Yielded = never,
  Insertion7Yielded = never,
>(
  insertion1: QueryPipeArgs<
    GroupIdentifier,
    ResourceState,
    ResourceParams,
    Exceptions,
    InsertionOutputs<Insertion1Yielded>,
    {},
    Insertion1Yielded
  >,
  insertion2: QueryPipeArgs<
    GroupIdentifier,
    ResourceState,
    ResourceParams,
    Exceptions,
    InsertionOutputs<Insertion2Yielded>,
    InsertionOutputs<Insertion1Yielded>,
    Insertion2Yielded
  >,
  insertion3: QueryPipeArgs<
    GroupIdentifier,
    ResourceState,
    ResourceParams,
    Exceptions,
    InsertionOutputs<Insertion3Yielded>,
    InsertionOutputs<Insertion1Yielded | Insertion2Yielded>,
    Insertion3Yielded
  >,
  insertion4: QueryPipeArgs<
    GroupIdentifier,
    ResourceState,
    ResourceParams,
    Exceptions,
    InsertionOutputs<Insertion4Yielded>,
    InsertionOutputs<Insertion1Yielded | Insertion2Yielded | Insertion3Yielded>,
    Insertion4Yielded
  >,
  insertion5: QueryPipeArgs<
    GroupIdentifier,
    ResourceState,
    ResourceParams,
    Exceptions,
    InsertionOutputs<Insertion5Yielded>,
    InsertionOutputs<
      | Insertion1Yielded
      | Insertion2Yielded
      | Insertion3Yielded
      | Insertion4Yielded
    >,
    Insertion5Yielded
  >,
  insertion6: QueryPipeArgs<
    GroupIdentifier,
    ResourceState,
    ResourceParams,
    Exceptions,
    InsertionOutputs<Insertion6Yielded>,
    InsertionOutputs<
      | Insertion1Yielded
      | Insertion2Yielded
      | Insertion3Yielded
      | Insertion4Yielded
      | Insertion5Yielded
    >,
    Insertion6Yielded
  >,
  insertion7: QueryPipeArgs<
    GroupIdentifier,
    ResourceState,
    ResourceParams,
    Exceptions,
    InsertionOutputs<Insertion7Yielded>,
    InsertionOutputs<
      | Insertion1Yielded
      | Insertion2Yielded
      | Insertion3Yielded
      | Insertion4Yielded
      | Insertion5Yielded
      | Insertion6Yielded
    >,
    Insertion7Yielded
  >,
): QueryPipeReturn<
  GroupIdentifier,
  ResourceState,
  ResourceParams,
  Exceptions,
  InsertionOutputs<
    | Insertion1Yielded
    | Insertion2Yielded
    | Insertion3Yielded
    | Insertion4Yielded
    | Insertion5Yielded
    | Insertion6Yielded
    | Insertion7Yielded
  >,
  | Insertion1Yielded
  | Insertion2Yielded
  | Insertion3Yielded
  | Insertion4Yielded
  | Insertion5Yielded
  | Insertion6Yielded
  | Insertion7Yielded
>;
// The identifier overloads must stay after the generic ones: declared first, they
// become the contextual type of every pipe member, and a mutation reaction in an
// ordinary pipe then matches no overload at all.
/** Composes one per-identifier factory with one query-wide insertion. */
export function insertQueryPipe<
  ResourceState extends object | undefined,
  ResourceParams,
  Exceptions extends ResourceExceptionConstraints,
  GroupIdentifier extends string,
  IdentifierOutputs extends Record<string, unknown>,
  GlobalYielded = never,
>(
  identifierInsertion: IdentifierQueryInsertionFactory<
    GroupIdentifier,
    ResourceState,
    ResourceParams,
    IdentifierOutputs
  >,
  globalInsertion: QueryPipeFactory<
    unknown,
    ResourceState,
    ResourceParams,
    Exceptions,
    InsertionOutputs<GlobalYielded>,
    {},
    GlobalYielded
  >,
): QueryPipeReturn<
  GroupIdentifier,
  ResourceState,
  ResourceParams,
  Exceptions,
  IdentifierQueryInsertionOutput<IdentifierOutputs> &
    InsertionOutputs<GlobalYielded>,
  | CraftInsertionMarkerRequest<
      IdentifierQueryInsertionOutput<IdentifierOutputs>
    >
  | GlobalYielded
>;
/** Composes one query-wide insertion before a per-identifier factory. */
export function insertQueryPipe<
  ResourceState extends object | undefined,
  ResourceParams,
  Exceptions extends ResourceExceptionConstraints,
  GroupIdentifier extends string,
  IdentifierOutputs extends Record<string, unknown>,
  GlobalYielded = never,
>(
  globalInsertion: QueryPipeFactory<
    unknown,
    ResourceState,
    ResourceParams,
    Exceptions,
    InsertionOutputs<GlobalYielded>,
    {},
    GlobalYielded
  >,
  identifierInsertion: IdentifierQueryInsertionFactory<
    GroupIdentifier,
    ResourceState,
    ResourceParams,
    IdentifierOutputs
  >,
): QueryPipeReturn<
  GroupIdentifier,
  ResourceState,
  ResourceParams,
  Exceptions,
  IdentifierQueryInsertionOutput<IdentifierOutputs> &
    InsertionOutputs<GlobalYielded>,
  | CraftInsertionMarkerRequest<
      IdentifierQueryInsertionOutput<IdentifierOutputs>
    >
  | GlobalYielded
>;
export function insertQueryPipe(...members: any[]): any {
  return createTypedInsertionPipe(...members);
}

type QueryParamsPipeFactory<
  QueryParamsType,
  InsertionsOutputs,
  PreviousInsertionsOutputs = {},
  Yielded = never,
> = InsertionsQueryParamsFactory<
  QueryParamsType,
  InsertionsOutputs,
  PreviousInsertionsOutputs,
  Yielded
>;

/** Composes several queryParams insertions without an explicit context. */
export function insertQueryParamsPipe<
  QueryParamsType,
  Insertion1Yielded = never,
  Insertion2Yielded = never,
>(
  insertion1: QueryParamsPipeFactory<
    QueryParamsType,
    InsertionOutputs<Insertion1Yielded>,
    {},
    Insertion1Yielded
  >,
  insertion2: QueryParamsPipeFactory<
    QueryParamsType,
    InsertionOutputs<Insertion2Yielded>,
    InsertionOutputs<Insertion1Yielded>,
    Insertion2Yielded
  >,
): QueryParamsPipeFactory<
  QueryParamsType,
  InsertionOutputs<Insertion1Yielded | Insertion2Yielded>,
  {},
  Insertion1Yielded | Insertion2Yielded
>;
export function insertQueryParamsPipe<
  QueryParamsType,
  Insertion1Yielded = never,
  Insertion2Yielded = never,
  Insertion3Yielded = never,
>(
  insertion1: QueryParamsPipeFactory<
    QueryParamsType,
    InsertionOutputs<Insertion1Yielded>,
    {},
    Insertion1Yielded
  >,
  insertion2: QueryParamsPipeFactory<
    QueryParamsType,
    InsertionOutputs<Insertion2Yielded>,
    InsertionOutputs<Insertion1Yielded>,
    Insertion2Yielded
  >,
  insertion3: QueryParamsPipeFactory<
    QueryParamsType,
    InsertionOutputs<Insertion3Yielded>,
    InsertionOutputs<Insertion1Yielded | Insertion2Yielded>,
    Insertion3Yielded
  >,
): QueryParamsPipeFactory<
  QueryParamsType,
  InsertionOutputs<Insertion1Yielded | Insertion2Yielded | Insertion3Yielded>,
  {},
  Insertion1Yielded | Insertion2Yielded | Insertion3Yielded
>;
export function insertQueryParamsPipe<
  QueryParamsType,
  Insertion1Yielded = never,
  Insertion2Yielded = never,
  Insertion3Yielded = never,
  Insertion4Yielded = never,
>(
  insertion1: QueryParamsPipeFactory<
    QueryParamsType,
    InsertionOutputs<Insertion1Yielded>,
    {},
    Insertion1Yielded
  >,
  insertion2: QueryParamsPipeFactory<
    QueryParamsType,
    InsertionOutputs<Insertion2Yielded>,
    InsertionOutputs<Insertion1Yielded>,
    Insertion2Yielded
  >,
  insertion3: QueryParamsPipeFactory<
    QueryParamsType,
    InsertionOutputs<Insertion3Yielded>,
    InsertionOutputs<Insertion1Yielded | Insertion2Yielded>,
    Insertion3Yielded
  >,
  insertion4: QueryParamsPipeFactory<
    QueryParamsType,
    InsertionOutputs<Insertion4Yielded>,
    InsertionOutputs<Insertion1Yielded | Insertion2Yielded | Insertion3Yielded>,
    Insertion4Yielded
  >,
): QueryParamsPipeFactory<
  QueryParamsType,
  InsertionOutputs<
    | Insertion1Yielded
    | Insertion2Yielded
    | Insertion3Yielded
    | Insertion4Yielded
  >,
  {},
  Insertion1Yielded | Insertion2Yielded | Insertion3Yielded | Insertion4Yielded
>;
export function insertQueryParamsPipe<
  QueryParamsType,
  Insertion1Yielded = never,
  Insertion2Yielded = never,
  Insertion3Yielded = never,
  Insertion4Yielded = never,
  Insertion5Yielded = never,
>(
  insertion1: QueryParamsPipeFactory<
    QueryParamsType,
    InsertionOutputs<Insertion1Yielded>,
    {},
    Insertion1Yielded
  >,
  insertion2: QueryParamsPipeFactory<
    QueryParamsType,
    InsertionOutputs<Insertion2Yielded>,
    InsertionOutputs<Insertion1Yielded>,
    Insertion2Yielded
  >,
  insertion3: QueryParamsPipeFactory<
    QueryParamsType,
    InsertionOutputs<Insertion3Yielded>,
    InsertionOutputs<Insertion1Yielded | Insertion2Yielded>,
    Insertion3Yielded
  >,
  insertion4: QueryParamsPipeFactory<
    QueryParamsType,
    InsertionOutputs<Insertion4Yielded>,
    InsertionOutputs<Insertion1Yielded | Insertion2Yielded | Insertion3Yielded>,
    Insertion4Yielded
  >,
  insertion5: QueryParamsPipeFactory<
    QueryParamsType,
    InsertionOutputs<Insertion5Yielded>,
    InsertionOutputs<
      | Insertion1Yielded
      | Insertion2Yielded
      | Insertion3Yielded
      | Insertion4Yielded
    >,
    Insertion5Yielded
  >,
): QueryParamsPipeFactory<
  QueryParamsType,
  InsertionOutputs<
    | Insertion1Yielded
    | Insertion2Yielded
    | Insertion3Yielded
    | Insertion4Yielded
    | Insertion5Yielded
  >,
  {},
  | Insertion1Yielded
  | Insertion2Yielded
  | Insertion3Yielded
  | Insertion4Yielded
  | Insertion5Yielded
>;
export function insertQueryParamsPipe<
  QueryParamsType,
  Insertion1Yielded = never,
  Insertion2Yielded = never,
  Insertion3Yielded = never,
  Insertion4Yielded = never,
  Insertion5Yielded = never,
  Insertion6Yielded = never,
>(
  insertion1: QueryParamsPipeFactory<
    QueryParamsType,
    InsertionOutputs<Insertion1Yielded>,
    {},
    Insertion1Yielded
  >,
  insertion2: QueryParamsPipeFactory<
    QueryParamsType,
    InsertionOutputs<Insertion2Yielded>,
    InsertionOutputs<Insertion1Yielded>,
    Insertion2Yielded
  >,
  insertion3: QueryParamsPipeFactory<
    QueryParamsType,
    InsertionOutputs<Insertion3Yielded>,
    InsertionOutputs<Insertion1Yielded | Insertion2Yielded>,
    Insertion3Yielded
  >,
  insertion4: QueryParamsPipeFactory<
    QueryParamsType,
    InsertionOutputs<Insertion4Yielded>,
    InsertionOutputs<Insertion1Yielded | Insertion2Yielded | Insertion3Yielded>,
    Insertion4Yielded
  >,
  insertion5: QueryParamsPipeFactory<
    QueryParamsType,
    InsertionOutputs<Insertion5Yielded>,
    InsertionOutputs<
      | Insertion1Yielded
      | Insertion2Yielded
      | Insertion3Yielded
      | Insertion4Yielded
    >,
    Insertion5Yielded
  >,
  insertion6: QueryParamsPipeFactory<
    QueryParamsType,
    InsertionOutputs<Insertion6Yielded>,
    InsertionOutputs<
      | Insertion1Yielded
      | Insertion2Yielded
      | Insertion3Yielded
      | Insertion4Yielded
      | Insertion5Yielded
    >,
    Insertion6Yielded
  >,
): QueryParamsPipeFactory<
  QueryParamsType,
  InsertionOutputs<
    | Insertion1Yielded
    | Insertion2Yielded
    | Insertion3Yielded
    | Insertion4Yielded
    | Insertion5Yielded
    | Insertion6Yielded
  >,
  {},
  | Insertion1Yielded
  | Insertion2Yielded
  | Insertion3Yielded
  | Insertion4Yielded
  | Insertion5Yielded
  | Insertion6Yielded
>;
export function insertQueryParamsPipe<
  QueryParamsType,
  Insertion1Yielded = never,
  Insertion2Yielded = never,
  Insertion3Yielded = never,
  Insertion4Yielded = never,
  Insertion5Yielded = never,
  Insertion6Yielded = never,
  Insertion7Yielded = never,
>(
  insertion1: QueryParamsPipeFactory<
    QueryParamsType,
    InsertionOutputs<Insertion1Yielded>,
    {},
    Insertion1Yielded
  >,
  insertion2: QueryParamsPipeFactory<
    QueryParamsType,
    InsertionOutputs<Insertion2Yielded>,
    InsertionOutputs<Insertion1Yielded>,
    Insertion2Yielded
  >,
  insertion3: QueryParamsPipeFactory<
    QueryParamsType,
    InsertionOutputs<Insertion3Yielded>,
    InsertionOutputs<Insertion1Yielded | Insertion2Yielded>,
    Insertion3Yielded
  >,
  insertion4: QueryParamsPipeFactory<
    QueryParamsType,
    InsertionOutputs<Insertion4Yielded>,
    InsertionOutputs<Insertion1Yielded | Insertion2Yielded | Insertion3Yielded>,
    Insertion4Yielded
  >,
  insertion5: QueryParamsPipeFactory<
    QueryParamsType,
    InsertionOutputs<Insertion5Yielded>,
    InsertionOutputs<
      | Insertion1Yielded
      | Insertion2Yielded
      | Insertion3Yielded
      | Insertion4Yielded
    >,
    Insertion5Yielded
  >,
  insertion6: QueryParamsPipeFactory<
    QueryParamsType,
    InsertionOutputs<Insertion6Yielded>,
    InsertionOutputs<
      | Insertion1Yielded
      | Insertion2Yielded
      | Insertion3Yielded
      | Insertion4Yielded
      | Insertion5Yielded
    >,
    Insertion6Yielded
  >,
  insertion7: QueryParamsPipeFactory<
    QueryParamsType,
    InsertionOutputs<Insertion7Yielded>,
    InsertionOutputs<
      | Insertion1Yielded
      | Insertion2Yielded
      | Insertion3Yielded
      | Insertion4Yielded
      | Insertion5Yielded
      | Insertion6Yielded
    >,
    Insertion7Yielded
  >,
): QueryParamsPipeFactory<
  QueryParamsType,
  InsertionOutputs<
    | Insertion1Yielded
    | Insertion2Yielded
    | Insertion3Yielded
    | Insertion4Yielded
    | Insertion5Yielded
    | Insertion6Yielded
    | Insertion7Yielded
  >,
  {},
  | Insertion1Yielded
  | Insertion2Yielded
  | Insertion3Yielded
  | Insertion4Yielded
  | Insertion5Yielded
  | Insertion6Yielded
  | Insertion7Yielded
>;
export function insertQueryParamsPipe(...members: any[]): any {
  return createTypedInsertionPipe(...members);
}

/** Composes several mutation insertions without requiring an explicit context. */
export const insertMutationPipe = insertQueryPipe;

/** Composes several asyncProcess insertions without requiring an explicit context. */
export const insertAsyncProcessPipe = insertQueryPipe;
