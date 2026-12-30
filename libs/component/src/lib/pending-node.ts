import { CRAFT_DIRECTIVE, type CraftDirective } from './types';
import type { SsrMode } from '@craft-ts/core';

export const PENDING_NODE_DIRECTIVE = Symbol('craft-pending-node-directive');

/**
 * Thrown when a `CraftNotSettled` suspends a read that no `asyncStateNode`
 * answers — the runtime counterpart of the compile-time check, for the cases
 * the types cannot see (a settled read hidden inside a lambda, a dynamically
 * built subtree).
 */
export class CraftUnhandledPendingError extends Error {
  readonly source: string;

  constructor(source: string) {
    super(
      `Craft async source "${source}" suspended with no asyncStateNode answering its state.`,
    );
    this.name = 'CraftUnhandledPendingError';
    this.source = source;
  }
}

/** A `pendingNode` has no slot: its only option is its SSR behaviour. */
export type PendingDirective = CraftDirective & {
  readonly [PENDING_NODE_DIRECTIVE]: {
    readonly ssr: SsrMode | undefined;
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
declare const SHOWN_STATE: unique symbol;
declare const DISCHARGED_CODE: unique symbol;
declare const RAISED_CODE: unique symbol;
declare const HANDLED_TWICE: unique symbol;
declare const HIDDEN_ANSWER: unique symbol;
declare const LOCAL_ANSWER: unique symbol;
declare const HANDLER_FAILURE: unique symbol;
declare const HANDLER_WAIT: unique symbol;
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
/**
 * A phase read (`isLoading`, `status`) placed in a **visible** property: the
 * user already sees the phase there, so it answers the `loading` (and, for a
 * reloadable source, `reloading`) demand of that source.
 *
 * Unlike {@link HandledState} it does not count as an answer for the
 * « handled twice » check: a disabled button and an `asyncStateNode` spinner
 * on the same source are a normal pairing. It does count as rendering the
 * source, so an `asyncStateNode` for a source only shown that way is accepted.
 */
export type ShownState<
  Name extends string,
  State extends 'loading' | 'reloading',
> = string & { readonly [SHOWN_STATE]: StateEntry<Name, State> };
export type ShownStateToken = ShownState<string, 'loading' | 'reloading'>;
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

/** Poison: an answer sits inside the subtree a `pendingNode` detaches. */
export type HiddenAnswer<
  Name extends string,
  State extends HandledStateName,
> = string & { readonly [HIDDEN_ANSWER]: StateEntry<Name, State> };

/** The poison a `pendingNode` leaves for every answer it would hide. */
export type HiddenAnswerOf<Token> = Token extends {
  readonly [HANDLED_STATE]: infer Entry;
}
  ? string & { readonly [HIDDEN_ANSWER]: Entry }
  : never;

/** `users:loading`, `users:exception:A` — the answers a boundary hides. */
export type HiddenAnswerLabels<Sources> =
  EntryOf<
    Extract<Sources, HiddenAnswer<string, HandledStateName>>,
    typeof HIDDEN_ANSWER
  > extends infer Entry
    ? Entry extends {
        readonly name: infer Name extends string;
        readonly state: infer State extends string;
      }
      ? `${Name}:${State}`
      : never
    : never;

/**
 * A handler (a DOM event, a node directive, an `Output`) that can raise. It
 * runs outside of the rendering, so no boundary receives the exception: every
 * boundary lets this token through, and `craftComponent` refuses it.
 */
export type HandlerFailure<Tag extends string> = Tag extends unknown
  ? string & { readonly [HANDLER_FAILURE]: Tag }
  : never;
/** A handler that returns a program only the async driver runs. */
export type HandlerWait = string & { readonly [HANDLER_WAIT]: true };
export type HandlerFailureTags<Sources> = EntryOf<
  Sources,
  typeof HANDLER_FAILURE
>;

export type HandledStateToken = HandledState<string, HandledStateName>;

export type AsyncStateToken =
  | MutationDemand<string>
  | MutationFailure<ExceptionToken>
  | LocalAnswer<unknown>
  | HandlerFailure<string>
  | HandlerWait
  | HandledStateToken
  | ShownStateToken
  | DischargedState<string, AsyncStateName>
  | DischargedCode<ExceptionToken>
  | ExceptionToken
  | HandledTwice<string, HandledStateName>
  | HiddenAnswer<string, HandledStateName>;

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
/** The demands a visible phase read answers (see {@link ShownState}). */
export type ShownDemands<Sources> = DemandOfEntry<
  EntryOf<Extract<Sources, ShownStateToken>, typeof SHOWN_STATE>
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
 * What a `pendingNode` boundary leaves of a subtree's pending channel: all of
 * it. A boundary answers nothing — `asyncStateNode` does — so every demand and
 * every bookkeeping token passes through, and each answer found below the
 * boundary is poisoned, because the boundary detaches what holds it while any
 * source below is loading.
 */
export type PendingResidualSources<Sources extends string> =
  | Sources
  | HiddenAnswerOf<Extract<Sources, HandledStateToken>>;

/** Options of a suspension boundary. */
export type PendingOptions = Readonly<{
  /**
   * What the server does while a source below is loading: wait for it
   * (`'block'`), stream the shell first (`'fallback'`) or skip the subtree
   * and render it in the browser (`'client'`).
   */
  readonly ssr?: SsrMode;
}>;

function createPendingDirective(ssr: SsrMode | undefined): PendingDirective {
  const directive = (() => undefined) as unknown as PendingDirective;

  Object.defineProperty(directive, CRAFT_DIRECTIVE, {
    value: {
      name: 'pendingNode',
      meta: {},
      logic: (baseLogic: (...args: any[]) => any) => baseLogic,
      template: (baseTemplate: (context: any) => any) => baseTemplate,
    },
    enumerable: false,
  });
  Object.defineProperty(directive, PENDING_NODE_DIRECTIVE, {
    value: { ssr },
    enumerable: false,
  });

  return directive;
}

/**
 * A suspension boundary: while an async source read below it is loading, the
 * subtree stays mounted but **detached from the document** (its nodes live in a
 * DocumentFragment, so its state survives the wait). It answers nothing and
 * renders nothing: the loading state of every source is answered by an
 * `asyncStateNode`, once, wherever the template wants the indicator.
 *
 * ```ts
 * div([
 *   asyncStateNode(users, { loading: () => Spinner() }),
 *   div([span(users.settledValue)]).pipe(pendingNode()),
 * ]);
 * ```
 */
export function pendingNode(options: PendingOptions = {}): PendingDirective {
  return createPendingDirective(options.ssr);
}

export function isPendingDirective(value: unknown): value is PendingDirective {
  return (
    typeof value === 'function' && PENDING_NODE_DIRECTIVE in (value as object)
  );
}
