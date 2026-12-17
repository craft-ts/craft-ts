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
    };

/** One handler per async source name, for the `.exhaustive` form. */
export type PendingHandlers = Readonly<Record<string, PendingHandler>>;

type HandlerChildrenOf<Handler> = Handler extends () => infer Children
  ? Children
  : Handler extends {
        readonly pending: () => infer Pending;
        readonly reloading?: () => infer Reloading;
      }
    ? Pending | Reloading
    : never;

export type PendingHandlerChildren<Handler> = HandlerChildrenOf<Handler>;

/** Resolves the children a handler renders for one of its two states. */
export function resolvePendingHandler(
  handler: PendingHandler,
  state: 'pending' | 'reloading',
): CraftNodeChildren {
  if (typeof handler === 'function') {
    return state === 'pending' ? handler() : [];
  }

  return state === 'pending'
    ? handler.pending()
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

export type PendingSlot = 'pending' | 'reloading' | 'none';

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
    readonly position: PendingPosition;
    readonly ssr: SsrMode | undefined;
    /** Phantom carrier — the fallback's own nodes, never read at runtime. */
    readonly fallbackChildren?: FallbackChildren;
    readonly slots?: Slots;
    /** Phantom: `pendingNode.only` lets unlisted sources reach an ancestor. */
    readonly partial?: IsPartial;
  };
};

/** Opaque type-only entries share the pending carrier through all VNodes.
 * They are never source names, runtime keys or part of the public query name. */
declare const RELOAD_SOURCE: unique symbol;
export type ReloadDemand<Name extends string> = Name extends unknown
  ? string & { readonly [RELOAD_SOURCE]: Name }
  : never;
export type ReloadNames<Sources> = Sources extends {
  readonly [RELOAD_SOURCE]: infer Name extends string;
}
  ? Name
  : never;
export type InitialNames<Sources> = Exclude<Sources, ReloadDemand<string>>;

type ReloadHandlers<Handlers extends PendingHandlers> = {
  [Name in keyof Handlers]: Handlers[Name] extends {
    readonly reloading: PendingFallback;
  }
    ? Name
    : never;
}[keyof Handlers];

/** A skeleton never discharges a refresh demand, or vice versa. */
export type PendingResidualSources<
  Sources extends string,
  Handlers extends PendingHandlers | undefined,
  Slots extends PendingSlot,
> = Handlers extends PendingHandlers
  ? Exclude<
      Sources,
      | Extract<keyof Handlers, string>
      | ReloadDemand<Extract<ReloadHandlers<Handlers>, string>>
    >
  :
      | ('pending' extends Slots ? never : InitialNames<Sources>)
      | ('reloading' extends Slots
          ? never
          : Extract<Sources, ReloadDemand<string>>);

/** Exhaustiveness check for `pendingNode.exhaustive({...})`. */
export type PendingExhaustiveCheck<
  Demands extends string,
  Handlers extends PendingHandlers,
  Sources extends string = InitialNames<Demands>,
  Allowed extends string = Sources | ReloadNames<Demands>,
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
  Allowed extends string = InitialNames<Demands> | ReloadNames<Demands>,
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
    value: { handlers, fallback, reloading, position, ssr },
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
        Options[keyof Options & ('fallback' | 'reloading')],
        PendingFallback
      >
    >,
    | ([Options] extends [{ readonly fallback: PendingFallback }]
        ? 'pending'
        : 'none')
    | ([Options] extends [{ readonly reloading: PendingFallback }]
        ? 'reloading'
        : 'none')
  >;

  /** Use one indicator for both phases. Only the initial load hides the subtree. */
  shared<Indicator extends PendingFallback>(
    indicator: Indicator,
    options?: Omit<PendingOptions, 'fallback' | 'reloading'>,
  ): PendingDirective<
    undefined,
    ReturnType<Indicator>,
    'pending' | 'reloading'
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
    options?: Omit<PendingOptions, 'fallback' | 'reloading'>,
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
    options?: Omit<PendingOptions, 'fallback' | 'reloading'>,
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
        options.position ?? 'before',
        options.ssr,
      ),
    exhaustive: (
      handlers: PendingHandlers,
      options: Omit<PendingOptions, 'fallback' | 'reloading'> = {},
    ) =>
      createPendingDirective(
        'pendingNode.exhaustive',
        handlers,
        undefined,
        undefined,
        options.position ?? 'before',
        options.ssr,
      ),
    only: (
      handlers: PendingHandlers,
      options: Omit<PendingOptions, 'fallback' | 'reloading'> = {},
    ) =>
      createPendingDirective(
        'pendingNode.only',
        handlers,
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
