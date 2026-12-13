import type {
  CraftSettledBrand,
  CraftSettledCodesOf,
  CraftSettledIdleSourcesOf,
  CraftSettledReloadSourcesOf,
  CraftSettledSourcesOf,
} from '@craft-ts/core';
import type { HandledState } from './pending-node';
import {
  registerAsyncStateTargets,
  ɵASYNC_STATE_REGISTRATION,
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
  type CraftNodeChildrenAsyncSources,
  type CraftNodeChildrenDependencies,
  type CraftNodeChildrenExceptions,
  type CraftNodeChildrenRawFieldExceptions,
  type CraftNodeChildrenSettledExceptions,
  type CraftNodeChildrenChannels,
} from './render/vnode';

/**
 * Anything that exposes a craft async resource: a `query`, a `mutation` or an
 * `asyncProcess` — created in the component or provided by a service.
 */
export type AsyncStateSource = {
  readonly settledValue: CraftSettledBrand<string, any, string, string>;
};

type SettledOf<Source> = Source extends { readonly settledValue: infer Settled }
  ? Settled
  : never;

/** The declared names of the sources — what the obligation system calls them. */
export type AsyncStateNames<Source> = Source extends unknown
  ? CraftSettledSourcesOf<SettledOf<Source>>
  : never;
/** The exception codes any of the sources may raise. */
export type AsyncStateCodes<Source> = Source extends unknown
  ? CraftSettledCodesOf<SettledOf<Source>>
  : never;
type AsyncStateReloadNames<Source> = Source extends unknown
  ? CraftSettledReloadSourcesOf<SettledOf<Source>>
  : never;
/** The names among the sources that can be idle. */
export type AsyncStateIdleNames<Source> = Source extends unknown
  ? CraftSettledIdleSourcesOf<SettledOf<Source>>
  : never;

type ExceptionHandlers<Codes extends string> = {
  readonly [Code in Codes]: AsyncExceptionHandler;
};

/**
 * The handlers of an `asyncStateNode`. Any state may be left out — another node
 * or a `pendingNode` answers it — but `exception` is checked exhaustively
 * against the codes the sources may raise.
 */
export type AsyncStateHandlers<Codes extends string> = {
  /** The source has not started: no params yet, never triggered. */
  readonly idle?: AsyncStateFallback;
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
export type AsyncStateObserveHandlers<Codes extends string> = {
  readonly idle?: AsyncStateFallback;
  readonly loading?: AsyncStateFallback;
  readonly reloading?: AsyncStateFallback;
  readonly exception?: Partial<ExceptionHandlers<Codes>>;
  readonly reloadException?: Partial<ExceptionHandlers<Codes>>;
};

type HandlerFunctionChildren<Handler> = Handler extends (
  ...args: any[]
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
type HandledStates<Names extends string, IdleNames extends string, Handlers> =
  | (Handlers extends { readonly loading: AsyncStateFallback }
      ? HandledState<Names, 'loading'>
      : never)
  | (Handlers extends { readonly reloading: AsyncStateFallback }
      ? HandledState<Names, 'reloading'>
      : never)
  | (Handlers extends { readonly idle: AsyncStateFallback }
      ? HandledState<IdleNames, 'idle'>
      : never)
  | (Handlers extends { readonly exception: infer Handled }
      ? HandledState<Names, `exception:${Extract<keyof Handled, string>}`>
      : never);

/**
 * What a node leaves in the pending channel: the states it answers (read, at
 * `craftComponent`, against the demands of the whole template) plus whatever its
 * own handlers need in turn.
 */
type AsyncStatePending<
  Names extends string,
  IdleNames extends string,
  Handlers,
> =
  | HandledStates<Names, IdleNames, Handlers>
  | CraftNodeChildrenAsyncSources<AsyncStateHandlerChildren<Handlers>>;

type AsyncStateNodeOf<Pending extends string, Handlers> = AsyncStateNode<
  CraftNodeChildrenDependencies<AsyncStateHandlerChildren<Handlers>>,
  CraftNodeChildrenExceptions<AsyncStateHandlerChildren<Handlers>>,
  CraftNodeChildrenRawFieldExceptions<AsyncStateHandlerChildren<Handlers>>,
  Pending,
  CraftNodeChildrenSettledExceptions<AsyncStateHandlerChildren<Handlers>>,
  CraftNodeChildrenChannels<AsyncStateHandlerChildren<Handlers>>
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

/** A handler for a code the sources never raise is refused where it is written. */
type AsyncStateExtraCodesCheck<Codes extends string, Handlers> = [
  Exclude<
    Extract<
      keyof (Handlers extends { readonly exception: infer Handled }
        ? Handled
        : {}),
      string
    >,
    Codes
  >,
] extends [never]
  ? unknown
  : {
      readonly 'asyncStateNode has exception handlers for codes the sources never raise': Exclude<
        Extract<
          keyof (Handlers extends { readonly exception: infer Handled }
            ? Handled
            : {}),
          string
        >,
        Codes
      >;
    };

type EachHandlers = {
  readonly [Name: string]: AsyncStateHandlers<string>;
};

type EachPending<Map> = {
  [Name in keyof Map & string]: HandledStates<
    Name,
    Name,
    Map[Name]
  > extends infer H
    ? Extract<H, string>
    : never;
}[keyof Map & string];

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
    const Source extends AsyncStateSource | readonly AsyncStateSource[],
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
      AsyncStateNames<Source extends readonly (infer Item)[] ? Item : Source>,
      AsyncStateIdleNames<
        Source extends readonly (infer Item)[] ? Item : Source
      >,
      Handlers
    >,
    Handlers
  >;

  /**
   * One handler set per source, keyed by the source's declared name. The
   * resources are resolved from what the component renders; the exception codes
   * are checked at the component against what each source may raise.
   */
  each<const Map extends EachHandlers>(
    handlers: Map,
  ): AsyncStateNodeOf<
    | EachPending<Map>
    | CraftNodeChildrenAsyncSources<AsyncStateHandlerChildren<Map>>,
    Map
  >;

  /**
   * Shows the status of a source **without answering anything**: no obligation
   * is raised or lifted, and the source need not be rendered here. Use it for an
   * informative indicator — « Enregistrement… » on a button that does not
   * display the mutation's result.
   */
  observe<
    const Source extends AsyncStateSource | readonly AsyncStateSource[],
    const Handlers extends AsyncStateObserveHandlers<
      AsyncStateCodes<Source extends readonly (infer Item)[] ? Item : Source>
    >,
  >(
    source: Source,
    handlers: Handlers,
  ): AsyncStateNodeOf<
    CraftNodeChildrenAsyncSources<AsyncStateHandlerChildren<Handlers>>,
    Handlers
  >;
}

function targetOf(
  resource: AsyncStateSource,
  handlers: AsyncStateTarget['handlers'],
): AsyncStateTarget {
  return {
    name: undefined,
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
    Object.defineProperty(node, ɵASYNC_STATE_REGISTRATION, {
      value: registerAsyncStateTargets(context.asyncStates, context, targets),
      enumerable: false,
    });
  }
  return node;
}

function sourcesOf(
  source: AsyncStateSource | readonly AsyncStateSource[],
): readonly AsyncStateSource[] {
  return Array.isArray(source)
    ? (source as readonly AsyncStateSource[])
    : [source as AsyncStateSource];
}

export const asyncStateNode: AsyncStateNodeFactory = Object.assign(
  (
    source: AsyncStateSource | readonly AsyncStateSource[],
    handlers: AsyncStateTarget['handlers'],
  ) =>
    createAsyncStateNode(
      'component',
      sourcesOf(source).map((resource) => targetOf(resource, handlers)),
    ),
  {
    each: (map: Readonly<Record<string, AsyncStateTarget['handlers']>>) =>
      createAsyncStateNode(
        'component',
        Object.entries(map).map(([name, handlers]) => ({
          name,
          resource: undefined,
          handlers,
        })),
      ),
    observe: (
      source: AsyncStateSource | readonly AsyncStateSource[],
      handlers: AsyncStateTarget['handlers'],
    ) =>
      createAsyncStateNode(
        'observe',
        sourcesOf(source).map((resource) => targetOf(resource, handlers)),
      ),
  },
) as unknown as AsyncStateNodeFactory;

export type { AsyncStateNode } from './render/vnode';
