import { CRAFT_DIRECTIVE, type CraftDirective } from './types';
import type { CraftNodeChildren } from './render/vnode';
import type { SsrMode } from '@craft-ts/core';

export const PENDING_NODE_DIRECTIVE = Symbol('craft-pending-node-directive');

/**
 * Where the fallback is inserted relative to the suspended subtree. The subtree
 * itself is kept mounted but **detached from the document** while it is
 * pending (its nodes live in a DocumentFragment — they are not `hidden` via
 * CSS), so its state survives the wait. Assistive tech is told via
 * `aria-busy` / `aria-live` on the fallback, not via the detached source.
 */
export type PendingPosition = 'before' | 'after';

export type PendingFallback = () => CraftNodeChildren;

/**
 * What to render for one source. A bare function covers the suspended case; the
 * object form adds `reloading`, rendered **next to the still-visible subtree**
 * when the source already has a value and is refetching.
 */
export type PendingHandler =
  | PendingFallback
  | {
      readonly pending: PendingFallback;
      readonly reloading?: PendingFallback;
      /** Rendered while the source has not started (no params yet, never triggered). */
      readonly idle?: PendingFallback;
    };

/** One handler per async source name, for the `.exhaustive` form. */
export type PendingHandlers = Readonly<Record<string, PendingHandler>>;

type HandlerChildrenOf<Handler> = Handler extends () => infer Children
  ? Children
  : Handler extends { readonly pending: () => infer Pending }
    ?
        | Pending
        | (Handler extends { readonly reloading: () => infer Reloading }
            ? Reloading
            : never)
        | (Handler extends { readonly idle: () => infer Idle } ? Idle : never)
    : never;

export type PendingHandlerChildren<Handler> = HandlerChildrenOf<Handler>;

/** Resolves the children a handler renders for one of its states. */
export function resolvePendingHandler(
  handler: PendingHandler,
  state: 'pending' | 'reloading' | 'idle',
): CraftNodeChildren {
  if (typeof handler === 'function') {
    return state === 'pending' ? handler() : [];
  }

  return state === 'pending'
    ? handler.pending()
    : state === 'idle'
      ? (handler.idle?.() ?? [])
      : (handler.reloading?.() ?? []);
}

/**
 * Thrown when a `CraftNotSettled` escapes every `pendingNode` boundary — the
 * runtime counterpart of the compile-time check, for the cases the types cannot
 * see (a settled read hidden inside a lambda, a dynamically built subtree).
 */
export class CraftUnhandledPendingError extends Error {
  readonly source: string;

  constructor(source: string) {
    super(
      `Craft async source "${source}" suspended outside of any pendingNode(...) boundary.`,
    );
    this.name = 'CraftUnhandledPendingError';
    this.source = source;
  }
}

export type PendingSlot = 'pending' | 'reloading' | 'idle' | 'none';

export type PendingDirective<
  Handlers extends PendingHandlers | undefined = undefined,
  FallbackChildren extends CraftNodeChildren = CraftNodeChildren,
  Slots extends PendingSlot = PendingSlot,
  IsPartial extends boolean = false,
> = CraftDirective & {
  readonly [PENDING_NODE_DIRECTIVE]: {
    /** `undefined` for the catch-all form: every source below is covered. */
    readonly handlers: Handlers;
    readonly fallback: PendingFallback | undefined;
    readonly reloading: PendingFallback | undefined;
    readonly idle: PendingFallback | undefined;
    readonly position: PendingPosition;
    readonly ssr: SsrMode | undefined;
    /** Phantom carrier — the fallback's own nodes, never read at runtime. */
    readonly fallbackChildren?: FallbackChildren;
    readonly slots?: Slots;
    /** Phantom: `pendingNode.only` lets unlisted sources reach an ancestor. */
    readonly partial?: IsPartial;
  };
};

/**
 * Opaque type-only entries share the pending carrier through all VNodes. They
 * are never source names, runtime keys or part of the public query name.
 *
 * Two families live there:
 *
 * - **demands** — what a settled read still asks a handler for: a bare source
 *   name (no value yet), {@link ReloadDemand} (refetching a stale value) and
 *   {@link IdleDemand} (has not started). A boundary clears the ones it answers.
 * - **state tokens** — bookkeeping that a boundary lets through untouched:
 *   {@link HandledState} / {@link HandledCode} (answered at component level by
 *   an `asyncStateNode`) and {@link DischargedState} / {@link DischargedCode}
 *   (answered by a boundary below). `craftComponent` reads them to refuse a
 *   state answered twice, or answered for a source the template never renders.
 */
declare const RELOAD_SOURCE: unique symbol;
declare const IDLE_SOURCE: unique symbol;
declare const MUTATION_SOURCE: unique symbol;
declare const MUTATION_FAILURE: unique symbol;
declare const CONDITIONAL_BOUNDARY: unique symbol;
/** Activity of a write that can change the displayed result, not a suspension
 * of the query. A loading skeleton around the query cannot discharge it. */
export type MutationDemand<Name extends string> = string & {
  readonly [MUTATION_SOURCE]: Name;
};
export type MutationNames<Sources> =
  Sources extends MutationDemand<infer Name> ? Name : never;
declare const HANDLED_STATE: unique symbol;
declare const DISCHARGED_STATE: unique symbol;
declare const DISCHARGED_CODE: unique symbol;
declare const RAISED_CODE: unique symbol;
declare const HANDLED_TWICE: unique symbol;
declare const LOCAL_ANSWER: unique symbol;
type LocalAnswer<Entry> = string & { readonly [LOCAL_ANSWER]: Entry };

export type ReloadDemand<Name extends string> = Name extends unknown
  ? string & { readonly [RELOAD_SOURCE]: Name }
  : never;
export type IdleDemand<Name extends string> = Name extends unknown
  ? string & { readonly [IDLE_SOURCE]: Name }
  : never;

/** The states a source can be in that need a visible answer. */
export type AsyncStateName = 'loading' | 'reloading' | 'idle';

/**
 * What a node can answer: a state, or one exception code of the source. The
 * code is part of the state so that two nodes answering the same code of the
 * same source are told apart from two sources raising the same code.
 */
export type HandledStateName = AsyncStateName | `exception:${string}`;

type StateEntry<
  Name extends string,
  State extends HandledStateName,
> = Name extends unknown
  ? State extends unknown
    ? { readonly name: Name; readonly state: State }
    : never
  : never;

export type HandledState<
  Name extends string,
  State extends HandledStateName,
> = string & { readonly [HANDLED_STATE]: StateEntry<Name, State> };
export type DischargedState<
  Name extends string,
  State extends AsyncStateName,
> = string & { readonly [DISCHARGED_STATE]: StateEntry<Name, State> };
export type ExceptionDemand<
  Name extends string,
  Code extends string,
> = Name extends unknown
  ? Code extends unknown
    ? string & {
        readonly [RAISED_CODE]: { readonly name: Name; readonly code: Code };
      }
    : never
  : never;
type ExceptionToken = ExceptionDemand<string, string>;
/** A linked write does not throw through the query's catch boundary. */
export type MutationFailure<Pair> = Pair extends ExceptionToken
  ? string & { readonly [MUTATION_FAILURE]: Pair }
  : never;
export type WritePairs<Sources> = EntryOf<Sources, typeof MUTATION_FAILURE>;
export type FailureLabel<Pair> = Pair extends ExceptionToken
  ? `${Pair[typeof RAISED_CODE]['name']}:${Pair[typeof RAISED_CODE]['code']}`
  : never;
type ConditionalBoundary = { readonly [CONDITIONAL_BOUNDARY]: true };
type MarkConditional<Token> = Token extends
  | DischargedState<string, AsyncStateName>
  | DischargedCode<ExceptionToken>
  ? Token & ConditionalBoundary
  : Token;
export type ActivityAnswers<Sources> = InitialNames<
  | HandledDemands<Sources>
  | DischargedDemands<Exclude<Sources, ConditionalBoundary>>
>;
export type WriteAnswers<Sources> =
  | HandledPairs<Sources>
  | DischargedPairs<Exclude<Sources, ConditionalBoundary>>;
type DischargedCode<Pair extends ExceptionToken> = Pair extends unknown
  ? string & { readonly [DISCHARGED_CODE]: Pair }
  : never;
export type ExceptionCodes<Pairs> = Pairs extends ExceptionToken
  ? Pairs[typeof RAISED_CODE]['code']
  : never;
export type RaisedPairs<Sources> = Extract<Sources, ExceptionToken>;
export type CatchResidualSources<Sources, Codes extends string> =
  Sources extends ExceptionDemand<string, Codes>
    ? DischargedCode<Sources>
    : Sources;
/** Poison: the same state of the same source is answered by two nodes. */
export type HandledTwice<
  Name extends string,
  State extends HandledStateName,
> = string & { readonly [HANDLED_TWICE]: StateEntry<Name, State> };

/** The poison a node leaves when two of its children answer the same state. */
export type HandledTwiceOf<Token> = Token extends {
  readonly [HANDLED_STATE]: infer Entry;
}
  ? string & { readonly [HANDLED_TWICE]: Entry }
  : never;

export type HandledStateToken = HandledState<string, HandledStateName>;

export type AsyncStateToken =
  | MutationDemand<string>
  | MutationFailure<ExceptionToken>
  | LocalAnswer<unknown>
  | HandledStateToken
  | DischargedState<string, AsyncStateName>
  | DischargedCode<ExceptionToken>
  | ExceptionToken
  | HandledTwice<string, HandledStateName>;

type EntryOf<Tokens, Key extends symbol> = Tokens extends {
  readonly [K in Key]: infer Entry;
}
  ? Entry
  : never;

/** What a handled or discharged state entry stands for, as a demand. */
type DemandOfEntry<Entry> = Entry extends {
  readonly name: infer Name extends string;
  readonly state: infer State;
}
  ? State extends 'loading'
    ? Name
    : State extends 'reloading'
      ? ReloadDemand<Name>
      : State extends 'idle'
        ? IdleDemand<Name>
        : never
  : never;

type CodeOfEntry<Entry> = Entry extends {
  readonly state: `exception:${infer Code}`;
}
  ? Code
  : never;

/** The demands an `asyncStateNode` answers. */
export type HandledDemands<Sources> = DemandOfEntry<
  EntryOf<Extract<Sources, HandledStateToken>, typeof HANDLED_STATE>
>;
/** The demands a boundary answered below. */
export type DischargedDemands<Sources> = DemandOfEntry<
  EntryOf<
    Extract<Sources, DischargedState<string, AsyncStateName>>,
    typeof DISCHARGED_STATE
  >
>;
/** The demands two `asyncStateNode`s both answer. */
export type DoubleHandledDemands<Sources> = DemandOfEntry<
  EntryOf<
    Extract<Sources, HandledTwice<string, HandledStateName>>,
    typeof HANDLED_TWICE
  >
>;
/** The exception codes an `asyncStateNode` answers. */
export type HandledCodes<Sources> = CodeOfEntry<
  EntryOf<Extract<Sources, HandledStateToken>, typeof HANDLED_STATE>
>;
/** The exception codes answered twice by two `asyncStateNode`s. */
export type DoubleHandledCodes<Sources> = CodeOfEntry<
  EntryOf<
    Extract<Sources, HandledTwice<string, HandledStateName>>,
    typeof HANDLED_TWICE
  >
>;
export type DischargedPairs<Sources> = EntryOf<Sources, typeof DISCHARGED_CODE>;
type PairOfEntry<Entry> = Entry extends {
  readonly name: infer Name extends string;
  readonly state: `exception:${infer Code}`;
}
  ? ExceptionDemand<Name, Code>
  : never;
export type HandledPairs<Sources> = PairOfEntry<
  EntryOf<Sources, typeof HANDLED_STATE>
>;

export type LocalDemands<Sources> = DemandOfEntry<
  EntryOf<Sources, typeof LOCAL_ANSWER>
>;
export type LocalPairs<Sources> = PairOfEntry<
  EntryOf<Sources, typeof LOCAL_ANSWER>
>;

type BranchDouble<Entry, Sources> = Entry extends unknown
  ? [
      | Extract<DemandOfEntry<Entry>, DischargedDemands<Sources>>
      | Extract<PairOfEntry<Entry>, DischargedPairs<Sources>>,
    ] extends [never]
    ? never
    : string & { readonly [HANDLED_TWICE]: Entry }
  : never;

/** A conditional answer is local to the branch that constructs it. Keep the
 * evidence of a resolved read, never a reusable answer for siblings. */
export type BranchSources<Sources> =
  | MarkConditional<
      Exclude<
        Sources,
        | HandledStateToken
        | HandledDemands<Sources>
        | HandledPairs<Sources>
        | MutationFailure<WriteAnswers<Sources>>
        | MutationDemand<Extract<ActivityAnswers<Sources>, string>>
      >
    >
  | ([Extract<Sources, HandledStateToken>] extends [never]
      ? never
      : LocalAnswer<EntryOf<Sources, typeof HANDLED_STATE>>)
  | BranchDouble<EntryOf<Sources, typeof HANDLED_STATE>, Sources>
  | MarkConditional<
      DischargedTokens<
        Extract<
          DemandsOf<Sources> | MutationNames<Sources>,
          HandledDemands<Sources>
        >
      >
    >
  | MarkConditional<
      DischargedCode<
        Extract<
          RaisedPairs<Sources> | WritePairs<Sources>,
          HandledPairs<Sources>
        >
      >
    >;
export type BranchCodes<Sources, Codes> =
  | Exclude<Codes, ExceptionCodes<HandledPairs<Sources>>>
  | ExceptionCodes<Exclude<RaisedPairs<Sources>, HandledPairs<Sources>>>;

export type ReloadNames<Sources> = Sources extends {
  readonly [RELOAD_SOURCE]: infer Name extends string;
}
  ? Name
  : never;
export type IdleNames<Sources> = Sources extends {
  readonly [IDLE_SOURCE]: infer Name extends string;
}
  ? Name
  : never;
/** Bare source names: demands for a first value, and nothing else. */
export type InitialNames<Sources> = Exclude<
  Sources,
  ReloadDemand<string> | IdleDemand<string> | AsyncStateToken
>;
/** Every demand of a union, tokens left out. */
export type DemandsOf<Sources> = Exclude<Sources, AsyncStateToken>;

type ReloadHandlers<Handlers extends PendingHandlers> = {
  [Name in keyof Handlers]: Handlers[Name] extends {
    readonly reloading: PendingFallback;
  }
    ? Name
    : never;
}[keyof Handlers];

type IdleHandlers<Handlers extends PendingHandlers> = {
  [Name in keyof Handlers]: Handlers[Name] extends {
    readonly idle: PendingFallback;
  }
    ? Name
    : never;
}[keyof Handlers];

/** A skeleton never discharges a refresh demand, or vice versa. */
type PendingResidualDemands<
  Sources extends string,
  Handlers extends PendingHandlers | undefined,
  Slots extends PendingSlot,
> = Handlers extends PendingHandlers
  ? Exclude<
      Sources,
      | Extract<keyof Handlers, string>
      | ReloadDemand<Extract<ReloadHandlers<Handlers>, string>>
      | IdleDemand<Extract<IdleHandlers<Handlers>, string>>
    >
  :
      | ('pending' extends Slots ? never : InitialNames<Sources>)
      | ('reloading' extends Slots
          ? never
          : Extract<Sources, ReloadDemand<string>>)
      | ('idle' extends Slots ? never : Extract<Sources, IdleDemand<string>>);

/** Records which demand a boundary answered, for the component-level check. */
type DischargedTokens<Demand> = Demand extends {
  readonly [RELOAD_SOURCE]: infer Name extends string;
}
  ? DischargedState<Name, 'reloading'>
  : Demand extends { readonly [IDLE_SOURCE]: infer Name extends string }
    ? DischargedState<Name, 'idle'>
    : Demand extends string
      ? DischargedState<Demand, 'loading'>
      : never;

/**
 * What a `pendingNode` boundary leaves of a subtree's pending channel: the
 * demands it does not answer, the bookkeeping it lets through, and a record of
 * the demands it did answer.
 */
export type PendingResidualSources<
  Sources extends string,
  Handlers extends PendingHandlers | undefined,
  Slots extends PendingSlot,
> =
  | Extract<Sources, AsyncStateToken>
  | PendingResidualDemands<DemandsOf<Sources>, Handlers, Slots>
  | DischargedTokens<
      Exclude<
        DemandsOf<Sources>,
        PendingResidualDemands<DemandsOf<Sources>, Handlers, Slots>
      >
    >;

/** Exhaustiveness check for `pendingNode.exhaustive({...})`. */
export type PendingExhaustiveCheck<
  Demands extends string,
  Handlers extends PendingHandlers,
  Sources extends string = InitialNames<Demands>,
  Allowed extends string = Sources | ReloadNames<Demands> | IdleNames<Demands>,
> = [Exclude<Sources, Extract<keyof Handlers, string>>] extends [never]
  ? [Exclude<Extract<keyof Handlers, string>, Allowed>] extends [never]
    ? unknown
    : {
        'pendingNode.exhaustive has fallbacks for sources that never suspend here': Exclude<
          Extract<keyof Handlers, string>,
          Allowed
        >;
      }
  : {
      'pendingNode.exhaustive is missing a fallback for async sources': Exclude<
        Sources,
        Extract<keyof Handlers, string>
      >;
    };

/** `pendingNode.only` may omit sources, but cannot name one absent below it. */
export type PendingOnlyCheck<
  Demands extends string,
  Handlers extends PendingHandlers,
  Allowed extends string =
    | InitialNames<Demands>
    | ReloadNames<Demands>
    | IdleNames<Demands>,
> = [Exclude<Extract<keyof Handlers, string>, Allowed>] extends [never]
  ? unknown
  : {
      'pendingNode.only has fallbacks for sources that never suspend here': Exclude<
        Extract<keyof Handlers, string>,
        Allowed
      >;
    };

function createPendingDirective<Handlers extends PendingHandlers | undefined>(
  name: string,
  handlers: Handlers,
  fallback: PendingFallback | undefined,
  reloading: PendingFallback | undefined,
  idle: PendingFallback | undefined,
  position: PendingPosition,
  ssr: SsrMode | undefined,
): PendingDirective<Handlers> {
  const directive = (() => undefined) as unknown as PendingDirective<Handlers>;

  Object.defineProperty(directive, CRAFT_DIRECTIVE, {
    value: {
      name,
      meta: {},
      logic: (baseLogic: (...args: any[]) => any) => baseLogic,
      template: (baseTemplate: (context: any) => any) => baseTemplate,
    },
    enumerable: false,
  });
  Object.defineProperty(directive, PENDING_NODE_DIRECTIVE, {
    value: { handlers, fallback, reloading, idle, position, ssr },
    enumerable: false,
  });

  return directive;
}

type PendingBaseOptions<Reloading extends PendingFallback> = Readonly<{
  /**
   * Rendered next to the still-visible subtree while a source that already has
   * a value is refetching. A refetch does not suspend — the stale value stays
   * on screen — so this is how the boundary reports it.
   */
  readonly reloading?: Reloading;
  /**
   * Rendered when a source below has not started — a query whose `params` is
   * `undefined`, a mutation nobody triggered. Not the same as `reloading`:
   * there is no value to keep on screen, and an empty `idle` is a deliberate
   * "show nothing until it starts".
   */
  readonly idle?: PendingFallback;
  /** Where the fallback goes relative to the (hidden) subtree. Defaults to `'before'`. */
  readonly position?: PendingPosition;
}>;

/**
 * A client-only SSR boundary must name the shell that replaces the skipped
 * subtree. Other modes may omit it when an exhaustive handler or an outer
 * boundary owns the pending UI.
 */
export type PendingOptions<
  Fallback extends PendingFallback = PendingFallback,
  Reloading extends PendingFallback = Fallback,
> = PendingBaseOptions<Reloading> &
  (
    | Readonly<{
        readonly ssr: 'client';
        readonly fallback: Fallback;
      }>
    | Readonly<{
        readonly ssr?: Exclude<SsrMode, 'client'>;
        /** Rendered while the subtree has an async source with no value yet. */
        readonly fallback?: Fallback;
      }>
  );

interface PendingFactory {
  /**
   * A boundary that renders `fallback` while **any** async source read below it
   * has no value yet — the template equivalent of Solid's `Suspense`.
   *
   * ```ts
   * div([span(users.settledValue)]).pipe(
   *   pendingNode({ fallback: () => span('Chargement…') }),
   * )
   * ```
   *
   * The suspended subtree stays mounted (detached from the document, not
   * CSS-hidden) so nothing below it is torn down and rebuilt when the data
   * arrives. The fallback is announced with `aria-live="polite"`.
   */
  (): PendingDirective<undefined, readonly [], 'none'>;
  <const Options extends PendingOptions>(
    options: Options,
  ): PendingDirective<
    undefined,
    ReturnType<
      Extract<
        Options[keyof Options & ('fallback' | 'reloading' | 'idle')],
        PendingFallback
      >
    >,
    | ([Options] extends [{ readonly fallback: PendingFallback }]
        ? 'pending'
        : 'none')
    | ([Options] extends [{ readonly reloading: PendingFallback }]
        ? 'reloading'
        : 'none')
    | ([Options] extends [{ readonly idle: PendingFallback }] ? 'idle' : 'none')
  >;

  /** Use one indicator for both phases. Only the initial load hides the subtree. */
  shared<
    Indicator extends PendingFallback,
    const Options extends Omit<PendingOptions, 'fallback' | 'reloading'> = {},
  >(
    indicator: Indicator,
    options?: Options,
  ): PendingDirective<
    undefined,
    ReturnType<Indicator>,
    | 'pending'
    | 'reloading'
    | ([Options] extends [{ readonly idle: PendingFallback }] ? 'idle' : never)
  >;

  /**
   * A boundary with one fallback per async source, checked exhaustively against
   * the sources actually read below it — an unlisted source is a compile error,
   * and so is a fallback for a source that never suspends here.
   *
   * ```ts
   * div([...]).pipe(
   *   pendingNode.exhaustive({
   *     users: () => SkeletonList(),
   *     orders: () => SkeletonRows(),
   *   }),
   * )
   * ```
   *
   * When several listed sources are pending at once, the fallback of the first
   * one to suspend is rendered.
   */
  exhaustive<const Handlers extends PendingHandlers>(
    handlers: Handlers,
    options?: Omit<PendingOptions, 'fallback' | 'reloading' | 'idle'>,
  ): PendingDirective<
    Handlers,
    PendingHandlerChildren<Handlers[keyof Handlers]> extends CraftNodeChildren
      ? PendingHandlerChildren<Handlers[keyof Handlers]>
      : CraftNodeChildren
  >;

  /**
   * Like `exhaustive`, for the listed sources only. Every other source below
   * keeps its obligations and is handled by an ancestor boundary.
   *
   * ```ts
   * div([span(userName), span(orderCount)])
   *   .pipe(pendingNode.only({ users: () => UsersSkeleton() }))
   *   .pipe(pendingNode.shared(() => Spinner())); // orders
   * ```
   */
  only<const Handlers extends PendingHandlers>(
    handlers: Handlers,
    options?: Omit<PendingOptions, 'fallback' | 'reloading' | 'idle'>,
  ): PendingDirective<
    Handlers,
    PendingHandlerChildren<Handlers[keyof Handlers]> extends CraftNodeChildren
      ? PendingHandlerChildren<Handlers[keyof Handlers]>
      : CraftNodeChildren,
    PendingSlot,
    true
  >;
}

export const pendingNode: PendingFactory = Object.assign(
  (options: PendingOptions = {}) =>
    createPendingDirective(
      'pendingNode',
      undefined,
      options.fallback,
      options.reloading,
      options.idle,
      options.position ?? 'before',
      options.ssr,
    ),
  {
    shared: (
      indicator: PendingFallback,
      options: Omit<PendingOptions, 'fallback' | 'reloading'> = {},
    ) =>
      createPendingDirective(
        'pendingNode.shared',
        undefined,
        indicator,
        indicator,
        options.idle,
        options.position ?? 'before',
        options.ssr,
      ),
    exhaustive: (
      handlers: PendingHandlers,
      options: Omit<PendingOptions, 'fallback' | 'reloading' | 'idle'> = {},
    ) =>
      createPendingDirective(
        'pendingNode.exhaustive',
        handlers,
        undefined,
        undefined,
        undefined,
        options.position ?? 'before',
        options.ssr,
      ),
    only: (
      handlers: PendingHandlers,
      options: Omit<PendingOptions, 'fallback' | 'reloading' | 'idle'> = {},
    ) =>
      createPendingDirective(
        'pendingNode.only',
        handlers,
        undefined,
        undefined,
        undefined,
        options.position ?? 'before',
        options.ssr,
      ),
  },
) as PendingFactory;

export function isPendingDirective(
  value: unknown,
): value is PendingDirective<PendingHandlers | undefined> {
  return (
    typeof value === 'function' && PENDING_NODE_DIRECTIVE in (value as object)
  );
}
