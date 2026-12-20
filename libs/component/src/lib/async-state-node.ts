import type {
  CraftSettledBrand,
  MergeChannelUnion,
  CraftSettledCodesOf,
  CraftSettledIdleSourcesOf,
  CraftSettledSourcesOf,
} from '@craft-ts/core';
import type { AsyncSlotObligation } from '@craft-ts/style';
import type { HandledState } from './pending-node';
import type { AsyncTiming } from './async-presence';
import {
  registerAsyncStateTargets,
  carryAsyncStateRegistration,
} from './render/interpreter/async-state-notice';
import type { RenderContext } from './render/interpreter/render-context';
import {
  currentCraftRenderContext,
  type AsyncExceptionHandler,
  type AsyncStateFallback,
  type AsyncStateNode,
  type AsyncStateResource,
  type AsyncStateTarget,
  type CraftNodeChildren,
  type ConditionalSources,
  type ConditionalCodes,
  type CraftNodeChildrenDependencies,
  type CraftNodeChildrenExceptions,
  type CraftNodeChildrenRawFieldExceptions,
  type CraftNodeChildrenChannels,
} from './render/vnode';

/**
 * Anything that exposes a craft async resource: a `query`, a `mutation` or an
 * `asyncProcess` — created in the component or provided by a service — or a
 * computed derived from them.
 */
export type AsyncStateSource =
  | {
      readonly settledValue: CraftSettledBrand<string, any, string, string>;
    }
  // A derived value (`craftComputed`, `settled(...)` or a raw read of a
  // resource, possibly through a service shortcut): it keeps a runtime link to
  // the resources it read and follows the aggregated phase of those.
  | (CraftSettledBrand<string, any, string, string> & (() => unknown));

/** One source, or several — never none: an empty array answers nothing. */
type AsyncStateSources =
  | AsyncStateSource
  | readonly [AsyncStateSource, ...AsyncStateSource[]];

type SettledOf<Source> = Source extends { readonly settledValue: infer Settled }
  ? Settled
  : Source;

/** The declared names of the sources — what the obligation system calls them. */
export type AsyncStateNames<Source> = Source extends unknown
  ? CraftSettledSourcesOf<SettledOf<Source>>
  : never;
/** The exception codes any of the sources may raise. */
export type AsyncStateCodes<Source> = Source extends unknown
  ? CraftSettledCodesOf<SettledOf<Source>>
  : never;
/** The names among the sources that can be idle. */
export type AsyncStateIdleNames<Source> = Source extends unknown
  ? CraftSettledIdleSourcesOf<SettledOf<Source>>
  : never;

declare const noFeedbackReason: unique symbol;

/**
 * What {@link noFeedback} returns: a handler that renders nothing, and carries
 * the reason why, visible in the type and at runtime.
 */
export type NoFeedback<Reason extends string = string> = (() => []) & {
  readonly [noFeedbackReason]: Reason;
  readonly reason: Reason;
};

/**
 * Assumes, explicitly, that a phase of activity shows nothing. It answers the
 * phase exactly like a handler would — the obligation is lifted — and renders
 * nothing, like `() => []`, but says why.
 *
 * ```ts
 * asyncStateNode(price, {
 *   loading: () => Skeleton(),
 *   reloading: noFeedback('Le prix précédent reste valable pendant le recalcul.'),
 * });
 * ```
 *
 * The reason must be a non-empty string literal.
 */
export function noFeedback<const Reason extends string>(
  reason: '' extends Reason ? never : Reason,
): NoFeedback<Reason> {
  if (typeof reason !== 'string' || reason.trim() === '') {
    throw new Error(
      'CRAFT_NO_FEEDBACK_REASON_REQUIRED: noFeedback(reason) needs a non-empty reason that says why this phase shows nothing.',
    );
  }
  const handler = (() => []) as unknown as {
    -readonly [Key in 'reason']: string;
  } & (() => []);
  handler.reason = reason;
  return handler as unknown as NoFeedback<Reason>;
}

/** `busy` answers `loading` and `reloading`; an explicit one of them wins. */
function withBusy(
  handlers: AsyncStateTarget['handlers'] & {
    readonly busy?: AsyncStateFallback;
  },
): AsyncStateTarget['handlers'] {
  const { busy, ...rest } = handlers;
  if (!busy) return handlers;
  return {
    ...rest,
    loading: rest.loading ?? busy,
    reloading: rest.reloading ?? busy,
  };
}

type ExceptionHandlers<Codes extends string> = {
  readonly [Code in Codes]: AsyncExceptionHandler;
};

/** Whether an indicator replaces the content or lies over it. */
export type AsyncStatePlacement = 'replace' | 'over';

/**
 * How the indicator of an `asyncStateNode` behaves in time — smart loading.
 * Every key is optional and none is an obligation: the defaults are the tiers
 * of `provideAsyncTimings`.
 */
export type AsyncStateTimingOptions = {
  /**
   * `'smart'` (default): no indicator for a fast response, one after
   * `provideAsyncTimings({ after })`, kept at least `minimum`.
   * `'immediate'`: shown at once — for what a user just did. Defaults to
   * `'immediate'` for a mutation or an asyncProcess, `'smart'` otherwise. The
   * minimum still applies: an acknowledged click does not blink.
   */
  readonly timing?: AsyncTiming;
  /**
   * Whether the indicator **replaces** the content (a skeleton, an
   * `asyncSlot.stack`) or lies **over** it (`asyncSlot.overlay`). A replacing
   * indicator holds the data back for its minimum time; one laid over lets the
   * data in at once. Defaults to `'replace'` for a query and `'over'` for a
   * mutation or an asyncProcess; a `reloading` keeps its value either way.
   * Declare `'over'` for a container that uses `asyncSlot.overlay`.
   */
  readonly placement?: AsyncStatePlacement;
  /**
   * Shown instead of `loading` / `reloading` / `busy` once the source has been
   * busy for `provideAsyncTimings({ slow })` — « Toujours en cours… ». It
   * answers no state of its own: without an activity handler it shows nothing.
   */
  readonly slow?: AsyncStateFallback;
};

/**
 * The handlers of an `asyncStateNode`. Any state may be left out — another node
 * or a `pendingNode` answers it — but `exception` is checked exhaustively
 * against the codes the sources may raise.
 */
export type AsyncStateHandlers<Codes extends string> =
  AsyncStateTimingOptions & {
    /** The source has not started: no params yet, never triggered. */
    readonly idle?: AsyncStateFallback;
    /**
     * Shortcut answering both `loading` and `reloading` with one indicator. An
     * explicit `loading` or `reloading` wins over it for its own phase.
     */
    readonly busy?: AsyncStateFallback;
    /** The source has no value yet. */
    readonly loading?: AsyncStateFallback;
    /** The source refetches while its previous value stays visible. */
    readonly reloading?: AsyncStateFallback;
    readonly exception?: ExceptionHandlers<Codes>;
    /**
     * An exception raised while the previous value is still displayed. Defaults
     * to `exception` when absent.
     */
    readonly reloadException?: ExceptionHandlers<Codes>;
  };

/** `asyncStateNode.observe` answers nothing: any subset of codes may be shown. */
export type AsyncStateObserveHandlers<Codes extends string> =
  AsyncStateTimingOptions & {
    readonly idle?: AsyncStateFallback;
    readonly busy?: AsyncStateFallback;
    readonly loading?: AsyncStateFallback;
    readonly reloading?: AsyncStateFallback;
    readonly exception?: Partial<ExceptionHandlers<Codes>>;
    readonly reloadException?: Partial<ExceptionHandlers<Codes>>;
  };

type HandlerFunctionChildren<Handler> = Handler extends (
  ...args: never[]
) => infer Children
  ? Children
  : Handler extends object
    ? {
        [Key in keyof Handler]: HandlerFunctionChildren<Handler[Key]>;
      }[keyof Handler]
    : never;

/** The nodes the handlers of a node render. */
export type AsyncStateHandlerChildren<Handlers> =
  HandlerFunctionChildren<Handlers> extends infer Children
    ? Children extends CraftNodeChildren
      ? Children
      : CraftNodeChildren
    : never;

/** The states a handler set answers, as bookkeeping tokens for one source. */
type HandledStates<
  Source,
  Handlers,
  Names extends string = AsyncStateNames<Source>,
  IdleNames extends string = AsyncStateIdleNames<Source>,
> =
  | (Handlers extends { readonly loading: AsyncStateFallback }
      ? HandledState<Names, 'loading'>
      : Handlers extends { readonly busy: AsyncStateFallback }
        ? HandledState<Names, 'loading'>
        : never)
  | (Handlers extends { readonly reloading: AsyncStateFallback }
      ? HandledState<Names, 'reloading'>
      : Handlers extends { readonly busy: AsyncStateFallback }
        ? HandledState<Names, 'reloading'>
        : never)
  | (Handlers extends { readonly idle: AsyncStateFallback }
      ? HandledState<IdleNames, 'idle'>
      : never)
  | (Handlers extends { readonly exception: infer Handled }
      ? HandledState<
          Names,
          `exception:${Extract<keyof Handled, AsyncStateCodes<Source>>}`
        >
      : never);

/**
 * What a node leaves in the pending channel: the states it answers (read, at
 * `craftComponent`, against the demands of the whole template) plus whatever its
 * own handlers need in turn.
 */
type AsyncStatePending<Source, Handlers> =
  | (Source extends unknown ? HandledStates<Source, Handlers> : never)
  | ConditionalSources<AsyncStateHandlerChildren<Handlers>>;

/** A handler that shows something: anything but `noFeedback(reason)`. */
type ShowsFeedback<Handler> = [Handler] extends [undefined]
  ? false
  : [Handler] extends [NoFeedback]
    ? false
    : true;

/**
 * Does this handler set show a loading feedback — `loading`, `reloading` or
 * `busy` answered with something other than `noFeedback(reason)`? Then the
 * node owes the page a slot: see {@link AsyncSlotObligation}.
 */
type ShowsActivity<Handlers> =
  | (Handlers extends { readonly loading: infer Handler }
      ? ShowsFeedback<Handler>
      : never)
  | (Handlers extends { readonly reloading: infer Handler }
      ? ShowsFeedback<Handler>
      : never)
  | (Handlers extends { readonly busy: infer Handler }
      ? ShowsFeedback<Handler>
      : never);

/**
 * What the node asks of an ancestor: a feedback that appears and disappears
 * must be placed where the container reserved its room (`asyncSlot.*`).
 * `craftComponent` reports it as `ERROR_async_feedback_without_a_slot`.
 */
type AsyncSlotDemand<Handlers> =
  true extends ShowsActivity<Handlers>
    ? {
        readonly accumulate: never;
        readonly obligations: AsyncSlotObligation;
        readonly discharges: never;
        readonly violates: never;
      }
    : never;

type AsyncStateNodeOf<Pending extends string, Handlers> = AsyncStateNode<
  CraftNodeChildrenDependencies<AsyncStateHandlerChildren<Handlers>>,
  CraftNodeChildrenExceptions<AsyncStateHandlerChildren<Handlers>>,
  CraftNodeChildrenRawFieldExceptions<AsyncStateHandlerChildren<Handlers>>,
  Pending,
  ConditionalCodes<AsyncStateHandlerChildren<Handlers>>,
  MergeChannelUnion<
    | CraftNodeChildrenChannels<AsyncStateHandlerChildren<Handlers>>
    | AsyncSlotDemand<Handlers>
  >
>;

/** A handler for a state that can never happen is refused where it is written. */
type AsyncStateNeverIdleCheck<IdleNames extends string, Handlers> = [
  IdleNames,
] extends [never]
  ? Handlers extends { readonly idle: AsyncStateFallback }
    ? {
        readonly 'asyncStateNode has an idle handler for sources that are never idle': true;
      }
    : unknown
  : unknown;

/** The codes a handler set names, under `exception` and `reloadException`. */
type HandledCodeKeys<Handlers> =
  | (Handlers extends { readonly exception: infer Handled }
      ? Extract<keyof Handled, string>
      : never)
  | (Handlers extends { readonly reloadException: infer Reloaded }
      ? Extract<keyof Reloaded, string>
      : never);

/** A handler for a code the sources never raise is refused where it is written. */
type AsyncStateExtraCodesCheck<Codes extends string, Handlers> = [
  Exclude<HandledCodeKeys<Handlers>, Codes>,
] extends [never]
  ? unknown
  : {
      readonly 'asyncStateNode has exception handlers for codes the sources never raise': Exclude<
        HandledCodeKeys<Handlers>,
        Codes
      >;
    };

interface AsyncStateNodeFactory {
  /**
   * Answers the states of one async source (or several, in an array — the
   * handlers are shared and `exception` covers the union of their codes) at
   * this node's own position, wherever the data itself is displayed.
   *
   * ```ts
   * header([
   *   asyncStateNode(users, {
   *     loading: () => Spinner(),
   *     exception: { USERS_FORBIDDEN: () => p('Accès refusé') },
   *   }),
   * ]);
   * ```
   *
   * It does **not** hide the data. A state answered here no longer needs a
   * `pendingNode` / `catchNode` for it, and answering the same state twice, or
   * for a source the template does not render, is a compile error.
   */
  <
    const Source extends AsyncStateSources,
    const Handlers extends AsyncStateHandlers<
      AsyncStateCodes<Source extends readonly (infer Item)[] ? Item : Source>
    >,
  >(
    source: Source,
    handlers: Handlers &
      AsyncStateExtraCodesCheck<
        AsyncStateCodes<Source extends readonly (infer Item)[] ? Item : Source>,
        Handlers
      > &
      AsyncStateNeverIdleCheck<
        AsyncStateIdleNames<
          Source extends readonly (infer Item)[] ? Item : Source
        >,
        Handlers
      >,
  ): AsyncStateNodeOf<
    AsyncStatePending<
      Source extends readonly (infer Item)[] ? Item : Source,
      Handlers
    >,
    Handlers
  >;

  /**
   * Shows the status of a source **without answering anything**: no obligation
   * is raised or lifted, and the source need not be rendered here. Use it for an
   * informative indicator — « Enregistrement… » on a button that does not
   * display the mutation's result.
   */
  observe<
    const Source extends AsyncStateSources,
    const Handlers extends AsyncStateObserveHandlers<
      AsyncStateCodes<Source extends readonly (infer Item)[] ? Item : Source>
    >,
  >(
    source: Source,
    handlers: Handlers,
  ): AsyncStateNodeOf<
    ConditionalSources<AsyncStateHandlerChildren<Handlers>>,
    Handlers
  >;
}

function targetOf(
  resource: AsyncStateSource,
  handlers: AsyncStateTarget['handlers'],
): AsyncStateTarget {
  return {
    resource: resource as unknown as AsyncStateResource,
    handlers,
  };
}

function createAsyncStateNode(
  mode: 'component' | 'observe',
  targets: readonly AsyncStateTarget[],
): unknown {
  const context = currentCraftRenderContext() as RenderContext | undefined;
  const node: Record<PropertyKey, unknown> = {
    kind: 'async-state',
    mode,
    targets,
    declarationContext: context,
  };
  // What the node answers is known as soon as it is created, which is before
  // anything it reports on has been mounted: a read that suspends earlier in
  // the template still finds its answer. Observing answers nothing.
  if (mode === 'component' && context?.asyncStates) {
    carryAsyncStateRegistration(
      node,
      registerAsyncStateTargets(context.asyncStates, context, targets),
    );
  }
  return node;
}

/**
 * The type already refuses what has no `settledValue`; this is the same refusal
 * for what the type cannot see — a JavaScript caller, a cast, or the `!` that
 * hides the `undefined` of `select(key)` — and it names the way out. Without
 * it the node was created and answered nothing, in no state, or failed later
 * with `Cannot read properties of undefined (reading 'settledValue')`.
 */
function refusal(api: string, source: unknown): string {
  if (source === undefined || source === null) {
    return (
      `${api}(...) received ${String(source)} as a source. ` +
      '`select(key)` is undefined until the resource of that key exists: ' +
      'guard the node with `ifNode(name, () => resource.select(key) !== undefined, () => ' +
      `${api}(resource.select(key)!, handlers))\`.`
    );
  }
  if (typeof (source as { readonly select?: unknown }).select === 'function') {
    return (
      `${api}(...) received a resource with an identifier: it publishes no settled state of its own, ` +
      'each key has one. Answer one key with `select(key)`, ' +
      `${api}(resource.select(key)!, handlers), inside an \`ifNode\` that checks \`resource.select(key) !== undefined\`.`
    );
  }
  return (
    `${api}(...) received a source without a settledValue. ` +
    'Pass a query, a mutation or an asyncProcess, or `select(key)` of one that has an identifier.'
  );
}

/**
 * A derived value is a function (a computed, or its service shortcut). A
 * resource with an identifier is a function-less object with `select`, and
 * keeps its dedicated refusal.
 */
function isDerivedSource(candidate: unknown): boolean {
  return (
    typeof candidate === 'function' &&
    typeof (candidate as { readonly select?: unknown }).select !== 'function'
  );
}

function sourcesOf(
  api: string,
  source: AsyncStateSource | readonly AsyncStateSource[],
): readonly AsyncStateSource[] {
  const sources = Array.isArray(source)
    ? (source as readonly AsyncStateSource[])
    : [source as AsyncStateSource];
  if (sources.length === 0) {
    throw new Error(
      `CRAFT_ASYNC_STATE_SOURCE_INVALID: ${api}([], ...) received no source, so it would answer nothing. Pass a query, a mutation or an asyncProcess, or drop the node.`,
    );
  }
  for (const candidate of sources) {
    if (
      typeof (candidate as { readonly settledValue?: unknown } | undefined)
        ?.settledValue !== 'function' &&
      !isDerivedSource(candidate)
    ) {
      throw new Error(
        `CRAFT_ASYNC_STATE_SOURCE_INVALID: ${refusal(api, candidate)}`,
      );
    }
  }
  return sources;
}

export const asyncStateNode: AsyncStateNodeFactory = Object.assign(
  (
    source: AsyncStateSource | readonly AsyncStateSource[],
    handlers: AsyncStateTarget['handlers'],
  ) =>
    createAsyncStateNode(
      'component',
      sourcesOf('asyncStateNode', source).map((resource) =>
        targetOf(resource, withBusy(handlers)),
      ),
    ),
  {
    observe: (
      source: AsyncStateSource | readonly AsyncStateSource[],
      handlers: AsyncStateTarget['handlers'],
    ) =>
      createAsyncStateNode(
        'observe',
        sourcesOf('asyncStateNode.observe', source).map((resource) =>
          targetOf(resource, withBusy(handlers)),
        ),
      ),
  },
) as unknown as AsyncStateNodeFactory;

export type { AsyncStateNode } from './render/vnode';
