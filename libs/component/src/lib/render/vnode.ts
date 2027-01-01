import type { AsyncPhaseAnswers } from '../async-phase';
import type {
  AnyCraftException,
  CraftChannels,
  CraftChannelsCarrier,
  CRAFT_CHANNELS,
  EmptyChannels,
  MergeChannels,
  MergeChannelUnion,
  SealChannels,
  SERVICE_HELPER_DEPENDENCIES,
  CraftLinkAddressCarrier,
  CraftNavigationKey,
  CraftNavigationTable,
  CraftNodeDirective,
  CRAFT_NODE_DIRECTIVE_YIELDS,
  CraftLazyLoadHelpers,
  CRAFT_COMPONENT_DEPS,
  CatchTagExhaustiveCodesCheck,
  CraftSettledCodesOf,
  CraftSettledSourcesOf,
  CraftSettledLoadingSourcesOf,
  CraftSettledReloadSourcesOf,
  CraftSettledIdleSourcesOf,
  CraftSettledDataSourcesOf,
  ExtractCraftDataSources,
  ExtractCraftReloadSources,
  ExtractCraftIdleSources,
  ExtractCraftGenExceptions,
  ExtractCraftPendingSources,
  FieldValidationCasesOf,
  ServiceDependencyMapFromYielded,
  ServiceHelperDependencyMapOf,
  SsrMode,
} from '@craft-ts/core';
import {
  CRAFT_NODE_DIRECTIVE,
  isCraftNodeDirective,
  isGenerator,
} from '@craft-ts/core';
import {
  ɵCRAFT_NAMED_LINK,
  ɵCraftNavigationNames,
  type ɵCRAFT_NODE_DIRECTIVE_READS,
  type ɵCraftWaitRequest,
} from '@craft-ts/core/internal';
import type { HostEventName } from './host-properties';
import type {
  NavigationNames,
  RenamedNavigations,
  RenamedNavigationsNode,
  RenameNavigationsPipe,
} from '../rename-navigations';
import type {
  CraftComponent,
  CraftDirectiveTemplateDependencies,
  ComponentInitializationExceptionsOf,
  ComponentFieldExceptionsOf,
  CraftTemplate,
  InputValue,
} from '../types';
import {
  CRAFT_COMPONENT,
  isCraftDirective,
  type CraftDirective,
} from '../types';
import {
  EVENT_ACTION,
  isEventActionDirective,
  type EventActionOptions,
} from '../event-action';
import {
  CATCH_NODE_DIRECTIVE,
  type CatchDirective,
  type CatchHandlerChildren,
  type CatchHandlers,
  type CatchPosition,
} from '../catch-node';
import {
  PENDING_NODE_DIRECTIVE,
  type PendingDirective,
  type PendingResidualSources,
  type ReloadDemand,
  type IdleDemand,
  type BranchSources,
  type BranchCodes,
  type CatchResidualSources,
  type ExceptionDemand,
  type MutationDemand,
  type MutationFailure,
  type HandledStateToken,
  type HandlerFailure,
  type HandlerWait,
  type ShownState,
  type HandledTwiceOf,
  type DemandsOf,
} from '../pending-node';
import {
  FIELD_ERROR_NODE_DIRECTIVE,
  type FieldErrorDirective,
  type FieldErrorExhaustiveCheck,
  type FieldErrorPartialCheck,
  type FieldErrorOptions,
  type FieldExceptionHandlerFieldExceptions,
  type FieldExceptionHandlerChildren,
  type FieldExceptionHandlers,
  type FieldValidationHandledIdentities,
  type FieldValidationHandledIdentitiesCarrier,
  type ResidualFieldValidationCases,
  type UnhandledFieldValidationCases,
} from '../field-error-node';
import type {
  ForSchedulePolicy,
  ScheduleForDirective,
} from '../for-scheduling';
import {
  SCHEDULE_FOR_DIRECTIVE,
  isScheduleForDirective,
} from '../for-scheduling';

export type CraftHostInjector = unknown;
type HostInjector = CraftHostInjector & any;
type CraftHostType<T> = Function & {
  new (...args: any[]): T;
};

/**
 * What tells a node from data. Every factory sets it, and nothing else is
 * rendered as a node: an object read from a response can spell
 * `{ kind: 'element', tag: 'script' }`, but JSON cannot carry a symbol.
 *
 * Registered (`Symbol.for`) so that two copies of the package on one page still
 * read each other's nodes.
 */
export const CRAFT_NODE: unique symbol = Symbol.for('craft-ts.node');

export declare const CRAFT_NODE_DEPS: unique symbol;
export const CRAFT_NODE_DIRECTIVES = Symbol('craft-node-directives');
declare const CRAFT_NODE_EXCEPTIONS: unique symbol;
declare const CRAFT_NODE_HANDLED_EXCEPTIONS: unique symbol;
declare const CRAFT_NODE_PENDING: unique symbol;
declare const CRAFT_NODE_SETTLED_EXCEPTIONS: unique symbol;
declare const CRAFT_NODE_HEADING_NEED: unique symbol;
export declare const CRAFT_NODE_FIELD_EXCEPTIONS: unique symbol;

let activeCraftRenderContext: unknown;

/** Internal bridge used by factories that create nodes while a template runs. */
export function withCraftRenderContext<T>(context: unknown, work: () => T): T {
  const previous = activeCraftRenderContext;
  activeCraftRenderContext = context;
  try {
    return work();
  } finally {
    activeCraftRenderContext = previous;
  }
}

export function currentCraftRenderContext(): unknown {
  return activeCraftRenderContext;
}

export type CraftNodeDepsCarrier<Dependencies extends object = {}> = {
  readonly [CRAFT_NODE_DEPS]?: Dependencies;
};

type IsAny<Value> = 0 extends 1 & Value ? true : false;

export type CraftNodeExceptionsCarrier<Exceptions extends string = string> = {
  readonly [CRAFT_NODE_EXCEPTIONS]?: Exceptions;
};

export type CraftNodeHandledExceptionsCarrier<Codes extends string = string> = {
  readonly [CRAFT_NODE_HANDLED_EXCEPTIONS]?: Codes;
};

export type CraftNodeFieldExceptionsCarrier<Cases = never> = {
  readonly [CRAFT_NODE_FIELD_EXCEPTIONS]?: Cases;
};

/**
 * Type-only carrier for the async sources a subtree reads through a
 * `settledValue` (directly, or through a `craftComputed` that consumed one with
 * `yield* settled(...)`).
 *
 * It is the pending twin of {@link CraftNodeExceptionsCarrier}: sources bubble up
 * from children to parents until an `asyncStateNode` answers them, and any
 * source still uncovered when the template reaches `craftComponent(...)` is a
 * compile error.
 */
export type CraftNodePendingCarrier<Sources extends string = string> = {
  readonly [CRAFT_NODE_PENDING]?: Sources;
};

/**
 * Type-only carrier for the exception codes a subtree can reach **through a
 * settled read** — codes that only become reachable because the template renders
 * the value, not because a component declared them.
 *
 * They travel apart from {@link CraftNodeExceptionsCarrier} on purpose:
 * `RequireCaughtComponentExceptions` fires on the children of the tag helper
 * that receives them, and a text binding has no place to host a boundary
 * (`span(userName)` would demand a `catchNode` inside `span`'s own children).
 * These bubble silently instead, are cleared by any ancestor `catchNode`, and
 * are checked once at `craftComponent(...)`.
 */
export type CraftNodeSettledExceptionsCarrier<Codes extends string = string> = {
  readonly [CRAFT_NODE_SETTLED_EXCEPTIONS]?: Codes;
};

/**
 * Type-only carrier for a relative heading outline. `heading()` marks a
 * subtree as needing a parent `headingSection` (or the route-level outline).
 * `headingSection` absorbs that need for its children.
 *
 * `'heading'` is a local `heading()` in this template (allowed on the
 * component that declares it). `'heading-from-child'` is a nested component
 * that still exposes an uncovered heading — the parent must wrap that call in
 * `headingSection`.
 */
export type CraftNodeHeadingNeedCarrier<Need extends string = never> = {
  readonly [CRAFT_NODE_HEADING_NEED]?: Need;
};

export type ChildHeadingNeed = 'heading-from-child';

export type RemapToChildHeadingNeed<Need> = [Need] extends [never]
  ? never
  : string extends Need
    ? never
    : ChildHeadingNeed;

type UnionToIntersection<Union> = (
  Union extends any ? (value: Union) => void : never
) extends (value: infer Intersection) => void
  ? Intersection
  : never;

/**
 * The reader a bound generator returns: `p(I18n.translate('key'))`. The
 * renderer drives the generator, then binds the reader it gets, so the child
 * asks for what that reader asks for.
 */
type ReturnedReader<Value> =
  IsAny<Value> extends true
    ? never
    : Value extends Generator<unknown, infer Returned, never>
      ? ReaderOf<Returned>
      : never;

type ReaderOf<Returned> =
  IsAny<Returned> extends true
    ? never
    : Extract<Returned, (...args: never[]) => unknown>;

/**
 * A value and the reader it returns, if any.
 *
 * One distributive type rather than `Value | ReturnedReader<Value>`: in a
 * generic signature that union keeps two unresolved members, and every
 * distributive type reading it is then built twice, reader or not. `any` stays
 * `any`, the answer of both branches.
 */
type WithReturnedReader<Value> =
  Value extends Generator<unknown, infer Returned, never>
    ? Value | ReaderOf<Returned>
    : Value;

/** `never` has to answer `{}`: intersected, it would erase the yields' needs. */
type ReturnedReaderDependencies<Reader> = [Reader] extends [never]
  ? {}
  : CraftNodeChildrenDependenciesOf<Reader>;

type CraftNodeChildrenDependenciesOf<Value> =
  IsAny<Value> extends true
    ? {}
    : // Distributive on purpose: a `string` sibling answers for itself only.
      // Testing `string extends Value` looked at the whole union of children,
      // so that one `string` erased the needs of all the others.
      Value extends string
      ? {}
      : Value extends readonly (infer Child)[]
        ? // The open `CraftNodeChild` type contains arrays of itself: stop on
          // it, or the recursion never ends (TS2589).
          readonly CraftNodeChild[] extends Value
          ? {}
          : CraftNodeChildrenDependenciesOf<Child>
        : Value extends object
          ? Value extends Generator<infer Yielded, any, any>
            ? ServiceDependencyMapFromYielded<Yielded> &
                ReturnedReaderDependencies<ReturnedReader<Value>>
            : typeof CRAFT_NODE_DEPS extends keyof Value
              ? // Read the property itself. Through the carrier type, `infer`
                // is constrained to `object`, `1 & Dependencies` reduces to
                // `never` and `IsAny` misses the `any` of an open node, which
                // then erases the needs of its siblings.
                Value extends {
                  readonly [CRAFT_NODE_DEPS]?: infer Dependencies;
                }
                ? IsAny<Dependencies> extends true
                  ? {}
                  : Dependencies
                : {}
              : typeof CRAFT_COMPONENT_DEPS extends keyof Value
                ? Value extends {
                    readonly [CRAFT_COMPONENT_DEPS]?: infer Dependencies;
                  }
                  ? IsAny<Dependencies> extends true
                    ? {}
                    : Dependencies
                  : {}
                : // A `Service.member` shortcut bound here is a dependency of the
                  // component, exactly like the `yield*` it replaces: without
                  // this, the binding would resolve at runtime against a provider
                  // nobody checked. A marked shortcut states its own dependency,
                  // so it is read before the yields of its generator.
                  typeof SERVICE_HELPER_DEPENDENCIES extends keyof Value
                  ? ServiceHelperDependencyMapOf<Value>
                  : CraftBindingDependenciesOf<Value>
          : {};

/**
 * The services a binding written as a generator function reads:
 * `p(function* () { return yield* Page.title(); })`. The renderer drives it
 * inside the component, so it needs the same providers as a `yield*` there.
 */
type CraftBindingDependenciesOf<Value> = Value extends (
  ...args: any[]
) => Generator<infer Yielded, any, any>
  ? IsAny<Yielded> extends true
    ? {}
    : ServiceDependencyMapFromYielded<Yielded>
  : {};

/** The services read by generators the renderer drives, merged. */
export type CraftBindingDependencies<Value> =
  MergedCraftNodeChildrenDependencies<Value>;

/**
 * The conditional is what keeps declaration files small. Written as a plain
 * mapped type, a node prints as `CraftNodeDependencies<Props, Children>`: the
 * whole subtree, copied again at every level, until the compiler gives up
 * (TS7056). `infer` drops that alias, so the resolved map is printed instead.
 * It also computes the intersection once.
 */
type MergedCraftNodeChildrenDependencies<Value> =
  UnionToIntersection<
    CraftNodeChildrenDependenciesOf<Value>
  > extends infer Dependencies
    ? { [Key in keyof Dependencies]: Dependencies[Key] }
    : never;

/**
 * Prop values carry dependencies too: a reader bound to `title`, `aria-label`
 * or `placeholder` is rendered exactly like a text child, and the i18n lint
 * rule sends translations to those very attributes. Without this, such a
 * dependency would leave no trace in the component contract and a missing
 * provider would surface as a runtime injection failure.
 */
type CraftNodePropsDependencySources<Props> = [Props] extends [object]
  ? // A string prop, branded classes (`string & {…}`) included, carries
    // nothing: drop it before the children check looks at it.
    Exclude<Props[keyof Props], string>
  : never;

export type CraftNodeDependencies<Props, Children> =
  CraftNodeChildrenDependencies<
    Children | CraftNodePropsDependencySources<Props>
  >;

// Reading the node's own carrier and stopping there would be cheaper, but a
// node that went through `.pipe(...)` keeps the directive's template
// dependencies beside that carrier: the merge is what collects them.
export type CraftNodeChildrenDependencies<Value> =
  MergedCraftNodeChildrenDependencies<Value>;

/**
 * Every channel set reachable from a value the tree holds — children, or a prop
 * that carries one. Recursive over arrays, since children arrive nested as
 * often as flat; distributive over unions, so siblings come back as a union of
 * channel sets rather than a single collapsed one.
 *
 * Kept raw (un-merged) on purpose: merging is what cancels obligations against
 * discharges, and that must happen once, at the node that contains both sides,
 * not at every level of array nesting on the way there.
 */
type CraftNodeRawChannelsOf<
  Value,
  Depth extends unknown[] = [],
> = Depth['length'] extends 8
  ? never
  : IsAny<Value> extends true
    ? never
    : Value extends readonly (infer Child)[]
      ? CraftNodeRawChannelsOf<Child, [...Depth, unknown]>
      : DeclaredChannelsOf<Value>;

/**
 * The channel a value declares, `never` if it declares none.
 *
 * The `keyof` guard is load-bearing: the carrier property is optional, so a
 * bare `extends CraftChannelsCarrier<infer C>` matches every type, and for a
 * plain `string` child TypeScript falls back to the constraint and yields
 * `CraftChannels` — whose `discharges` is `unknown`, which then erases every
 * obligation in the tree through `Exclude`. Same guard the deps carrier uses.
 */
type DeclaredChannelsOf<Value> = Value extends object
  ? typeof CRAFT_CHANNELS extends keyof Value
    ? Value extends CraftChannelsCarrier<infer Channels extends CraftChannels>
      ? Channels
      : never
    : never
  : never;

/** The single channel set a children list hands its parent. */
export type CraftNodeChildrenChannels<Value> = MergeChannelUnion<
  CraftNodeRawChannelsOf<Value>
>;

/**
 * What an element contributes: its own channel, its children's, and the ones
 * riding on its props. Props matter because that is where a style class and a
 * `provides(...)` arrive — an element that answers its child's demand does so
 * through a prop, and the answer has to meet the demand here.
 */
export type ElementNodeChannels<
  Props extends object,
  Children extends CraftNodeChildren,
> = MergeChannels<
  CraftNodeRawChannelsOf<Props[keyof Props]>,
  CraftNodeRawChannelsOf<Children>
>;

declare const CHANNEL_PROP: unique symbol;

/**
 * Props that carry a channel nothing else can reach.
 *
 * Only `PipedCraftNodeDirective` needs this: piping a node directive erases the
 * node's props and children, so the demands it had collected would vanish. A
 * phantom prop puts them back on the one path where deriving them is not
 * possible — and, being keyed by a `unique symbol`, it cannot collide with an
 * actual DOM property.
 */
type ChannelCarryingProps<Channels extends CraftChannels> = Readonly<
  Record<string, unknown>
> & {
  readonly [CHANNEL_PROP]?: CraftChannelsCarrier<Channels>;
};

export type CraftTextValue = string | number | bigint | boolean;

/**
 * Text bindings supported by the renderer:
 *
 * - a plain read — `() => user.name()`;
 * - a generator — the projected form of a `craftComputed` bound by reference
 *   (`span(fullName)`), whose yields carry its exception and pending markers.
 */
export type CraftTextBinding =
  | (() => CraftTextValue | null | undefined)
  | (() => Generator<any, CraftTextValue | null | undefined, any>)
  // A `Service.member` shortcut: driving it resolves the member, and the
  // member is itself the reader the renderer then binds.
  | (() => Generator<
      any,
      | (() => CraftTextValue | null | undefined)
      | CraftTextValue
      | null
      | undefined,
      any
    >);

/**
 * A directly-called service shortcut can yield once to resolve its service,
 * then return the reactive reader that should be bound as text.
 */
export type CraftTextServiceShortcut = Generator<
  any,
  CraftTextBinding | CraftTextValue | null | undefined,
  any
>;

type ElementNodeExceptions<
  Children extends CraftNodeChildren,
  Exceptions extends string,
> =
  string extends CraftNodeChildrenExceptions<Children>
    ? Exceptions
    : CraftNodeChildrenExceptions<Children>;

/**
 * The async sources an element still needs an `asyncStateNode` for: the ones read
 * by its children, the ones bound to its own props, plus any inherited from a
 * node it was piped from.
 */
type ElementNodePendingSources<
  Props extends object,
  Children extends CraftNodeChildren,
  PendingSources extends string,
> =
  | PendingSources
  | CraftNodeChildrenAsyncSources<Children>
  | PropsAsyncSources<Props>
  | AsyncPhaseAnswers<Props>
  | DuplicateHandledAmong<Children>
  | OpenElementShownState<Props, Children>;

/**
 * An element of the open {@link CraftNode} union, whose props and children are
 * both unknown, may show the loading of any source. Without this, an element
 * that does show one would not be a `CraftNode`.
 */
type OpenElementShownState<Props extends object, Children> =
  IsAny<Children> extends true
    ? string extends keyof Props
      ? ShownState<string, 'loading'>
      : never
    : never;

/**
 * The properties of an element in which reading the **phase** of a resource
 * (`isLoading`, `status`, or a computed that derives only from them) shows that
 * phase to the user, and so answers the loading (and reloading) obligation of
 * the resource:
 *
 * - `disabled` — a control that refuses input while the resource works;
 * - `aria-busy` — the standard announcement of a busy region;
 * - `class` — a class (or class variant) chosen from the phase, read through a
 *   generator callback;
 * - `data-*` — an attribute a stylesheet selects on.
 *
 * Any other property (`title`, `hidden`, an `ifNode` condition…) does not show
 * the phase: a read placed there keeps the obligation. The list is closed on
 * purpose — extend it here, and in the docs, not at the call site. Rendered
 * text children are visible too (see {@link CraftNodeChildrenAsyncSources}).
 * Reading the **data** (`value`, `settledValue`) never answers anything.
 */
export type VisiblePhaseProperty =
  | 'disabled'
  | 'aria-busy'
  | 'class'
  | `data-${string}`;

/** The demands of the props, a visible one letting a phase read answer for itself. */
type PropsAsyncSources<Props extends object> = {
  [Key in keyof Props]: Key extends VisiblePhaseProperty
    ? CraftNodeChildrenAsyncSources<Props[Key]>
    :
        | CraftNodeChildrenDemandedSources<Props[Key]>
        | (Key extends HandlerProperty ? HandlerFailures<Props[Key]> : never);
}[keyof Props];

/** The properties of an element whose function is a handler, not a reader. */
type HandlerProperty =
  | keyof GlobalEventHandlersEventMap
  | `on${Capitalize<string>}`;

/**
 * The refused outcomes of a handler, one result of a union at a time: a branch
 * that returns a program beside a branch that returns nothing still runs it.
 */
type HandlerFailures<Handler> =
  IsAny<Handler> extends true
    ? never
    : Handler extends (...args: never[]) => infer Result
      ? ResultFailures<Result>
      : never;

type ResultFailures<Result> =
  IsAny<Result> extends true
    ? never
    : Result extends Generator<infer Yielded, unknown, never>
      ? YieldedFailures<Yielded>
      : never;

/** Waiting comes first: caught or not, a program that waits cannot run there. */
type YieldedFailures<Yielded> =
  IsAny<Yielded> extends true
    ? never
    : [Extract<Yielded, ɵCraftWaitRequest>] extends [never]
      ? HandlerFailure<YieldedExceptionCodes<Yielded>>
      : HandlerWait;

/**
 * The same outcomes for the handlers given to a component: the events its call
 * forwards to the root element, and its `Output`s. What is declared to return a
 * program is not one of them: the component reads it (an `Input`, content) or
 * runs it, and answers for it.
 */
export type ComponentCallHandlerFailures<
  CallProps extends object,
  InputProps extends object,
> = {
  [Key in keyof CallProps]: Key extends
    | HostEventName
    | `on${Capitalize<HostEventName>}`
    ? HandlerFailures<CallProps[Key]>
    : Key extends keyof InputProps
      ? NonNullable<InputProps[Key]> extends (
          ...args: never[]
        ) => infer Declared
        ? [Extract<Declared, Generator<unknown, unknown, never>>] extends [
            never,
          ]
          ? HandlerFailures<CallProps[Key]>
          : never
        : never
      : never;
}[keyof CallProps];

type ElementNodeSettledExceptions<
  Props extends object,
  Children extends CraftNodeChildren,
  SettledExceptions extends string,
> =
  | SettledExceptions
  | CraftNodeChildrenSettledExceptions<Children>
  | CraftNodeChildrenSettledExceptions<
      Props[Exclude<keyof Props, HandlerProperty>]
    >;

export interface ElementNodeBase<
  Dependencies extends object = {},
  Tag extends string = string,
  Props extends object = Readonly<Record<string, unknown>>,
  Children extends CraftNodeChildren = CraftNodeChildren,
  LocalName extends string | undefined = string | undefined,
  Exceptions extends string = string,
  HandledExceptions extends string = string,
  FieldExceptions = unknown,
  PendingSources extends string = never,
  SettledExceptions extends string = never,
> extends CraftNodeDepsCarrier<Dependencies>,
    CraftNodeExceptionsCarrier<ElementNodeExceptions<Children, Exceptions>>,
    CraftChannelsCarrier<ElementNodeChannels<Props, Children>>,
    CraftNodeHandledExceptionsCarrier<HandledExceptions>,
    CraftNodePendingCarrier<
      ElementNodePendingSources<Props, Children, PendingSources>
    >,
    CraftNodeSettledExceptionsCarrier<
      ElementNodeSettledExceptions<Props, Children, SettledExceptions>
    >,
    CraftNodeHeadingNeedCarrier<CraftNodeChildrenHeadingNeed<Children>>,
    CraftNodeFieldExceptionsCarrier<
      FieldExceptions | CraftNodeChildrenRawFieldExceptions<Children>
    > {
  readonly kind: 'element';
  readonly [CRAFT_NODE]: true;
  readonly tag: Tag;
  readonly localName?: LocalName;
  readonly props: Props;
  readonly children: Children;
  readonly [CRAFT_NODE_DIRECTIVES]?: readonly AppliedCraftNodeDirective[];
}

export interface ElementNode<
  Dependencies extends object = {},
  Tag extends string = string,
  Props extends object = Readonly<Record<string, unknown>>,
  Children extends CraftNodeChildren = CraftNodeChildren,
  LocalName extends string | undefined = string | undefined,
  Exceptions extends string = string,
  HandledExceptions extends string = string,
  FieldExceptions = never,
  PendingSources extends string = never,
  SettledExceptions extends string = never,
> extends ElementNodeBase<
    Dependencies,
    Tag,
    Props,
    Children,
    LocalName,
    Exceptions,
    HandledExceptions,
    FieldExceptions,
    PendingSources,
    SettledExceptions
  > {
  readonly [CRAFT_NODE_EXCEPTIONS]: ElementNodeExceptions<Children, Exceptions>;
  readonly [CRAFT_NODE_FIELD_EXCEPTIONS]:
    | FieldExceptions
    | CraftNodeChildrenRawFieldExceptions<Children>;
  readonly pipe: CraftNodePipe<
    Dependencies,
    ElementNodeExceptions<Children, Exceptions>,
    FieldExceptions | CraftNodeChildrenRawFieldExceptions<Children>,
    ElementNodePendingSources<Props, Children, PendingSources>,
    ElementNodeSettledExceptions<Props, Children, SettledExceptions>,
    ElementNodeChannels<Props, Children>,
    ElementNode<
      Dependencies,
      Tag,
      Props,
      Children,
      LocalName,
      Exceptions,
      HandledExceptions,
      FieldExceptions,
      PendingSources,
      SettledExceptions
    >,
    Children,
    Tag,
    Props,
    LocalName
  >;
}

type PipedNode<
  Dependencies extends object,
  Exceptions extends string,
  FieldExceptions,
  Directive extends CraftDirective,
  PendingSources extends string = never,
  SettledExceptions extends string = never,
  Channels extends CraftChannels = EmptyChannels,
  Source extends CraftNodeChildren = CraftNodeChildren,
> = Directive extends PendingDirective
  ? PendingNode<
      Dependencies,
      Exceptions,
      FieldExceptions,
      // A suspension boundary answers nothing and breaks nothing: every
      // demand, exception and channel passes straight through it.
      PendingResidualSources<PendingSources>,
      SettledExceptions,
      Channels
    >
  : PipedNodeWithoutPending<
      Dependencies,
      Exceptions,
      FieldExceptions,
      Directive,
      PendingSources,
      SettledExceptions,
      Channels,
      Source
    >;

type PipedNodeWithoutPending<
  Dependencies extends object,
  Exceptions extends string,
  FieldExceptions,
  Directive extends CraftDirective,
  PendingSources extends string,
  SettledExceptions extends string,
  Channels extends CraftChannels,
  Source extends CraftNodeChildren,
> =
  Directive extends FieldErrorDirective<
    infer FieldHandlers extends FieldExceptionHandlers,
    boolean
  >
    ? FieldErrorNode<
        Dependencies | CraftDirectiveTemplateDependencies<Directive>,
        | Exceptions
        | CraftNodeChildrenExceptions<
            FieldExceptionHandlerChildren<FieldHandlers[keyof FieldHandlers]>
          >,
        | ResidualFieldValidationCases<
            UnhandledFieldValidationCases<FieldExceptions>,
            FieldHandlers
          >
        | FieldExceptionHandlerFieldExceptions<FieldHandlers>
        | Extract<FieldExceptions, FieldValidationHandledIdentitiesCarrier<any>>
        | FieldValidationHandledIdentitiesCarrier<
            FieldValidationHandledIdentities<FieldExceptions, FieldHandlers>
          >,
        FieldHandlers,
        | PendingSources
        | CraftNodeChildrenAsyncSources<
            FieldExceptionHandlerChildren<FieldHandlers[keyof FieldHandlers]>
          >,
        | SettledExceptions
        | CraftNodeChildrenSettledExceptions<
            FieldExceptionHandlerChildren<FieldHandlers[keyof FieldHandlers]>
          >,
        MergeChannelUnion<
          | Channels
          | CraftNodeRawChannelsOf<
              FieldExceptionHandlerChildren<FieldHandlers[keyof FieldHandlers]>
            >
        >,
        Source
      >
    : Directive extends CatchDirective<infer Handlers extends CatchHandlers>
      ? CatchNode<
          Dependencies | CraftDirectiveTemplateDependencies<Directive>,
          | Exclude<Exceptions, Extract<keyof Handlers, string>>
          | CraftNodeChildrenExceptions<
              CatchHandlerChildren<Handlers[keyof Handlers]>
            >,
          Handlers,
          Directive[typeof CATCH_NODE_DIRECTIVE]['position'],
          FieldExceptions,
          | CatchResidualSources<
              PendingSources,
              Extract<keyof Handlers, string>
            >
          | ConditionalSources<CatchHandlerChildren<Handlers[keyof Handlers]>>,
          // The boundary clears the settled codes it handles, and inherits any
          // its own handlers reach.
          | Exclude<SettledExceptions, Extract<keyof Handlers, string>>
          | ConditionalCodes<CatchHandlerChildren<Handlers[keyof Handlers]>>,
          // An exception boundary is not a style boundary. A demand raised
          // under it still has to be answered above it, and the handlers'
          // own demands join in.
          MergeChannelUnion<
            | Channels
            | CraftNodeRawChannelsOf<
                CatchHandlerChildren<Handlers[keyof Handlers]>
              >
          >
        >
      : CraftDirectiveNode<
          Dependencies | CraftDirectiveTemplateDependencies<Directive>,
          Exceptions,
          FieldExceptions,
          PendingSources,
          SettledExceptions,
          Channels
        >;

/**
 * What a node directive yields once mounted, `never` when it states nothing:
 * the node then keeps its own dependencies and exceptions untouched.
 */
type CraftNodeDirectiveYielded<
  Directive,
  Carrier extends
    | typeof CRAFT_NODE_DIRECTIVE_YIELDS
    | typeof ɵCRAFT_NODE_DIRECTIVE_READS,
> = Carrier extends keyof Directive
  ? Directive extends {
      readonly [Key in Carrier]?: infer Yielded;
    }
    ? [Yielded] extends [never]
      ? never
      : IsAny<Yielded> extends true
        ? never
        : Yielded
    : never
  : never;

/** The services a node directive reads once mounted. */
type CraftNodeDirectiveDependencies<
  Directive,
  Yielded =
    | CraftNodeDirectiveYielded<Directive, typeof CRAFT_NODE_DIRECTIVE_YIELDS>
    | CraftNodeDirectiveYielded<Directive, typeof ɵCRAFT_NODE_DIRECTIVE_READS>,
> = [Yielded] extends [never]
  ? never
  : ServiceDependencyMapFromYielded<Yielded>;

/** A link with an address of its own no longer asks for the one of its name. */
type DependenciesOnceLinked<
  Dependencies,
  Directive,
  LocalName extends string | undefined,
> = keyof CraftLinkAddressCarrier extends keyof Directive
  ? Dependencies extends unknown
    ? CraftNavigationKey<Extract<LocalName, string>> extends keyof Dependencies
      ? never
      : Dependencies
    : never
  : Dependencies;

export type PipedCraftNodeDirective<
  Dependencies extends object,
  Exceptions extends string,
  FieldExceptions,
  Directive extends CraftNodeDirective<any>,
  PendingSources extends string = never,
  SettledExceptions extends string = never,
  Channels extends CraftChannels = EmptyChannels,
  Tag extends string = string,
  Props extends object = Readonly<Record<string, unknown>>,
  Children extends CraftNodeChildren = CraftNodeChildren,
  LocalName extends string | undefined = string | undefined,
> = ElementNode<
  | DependenciesOnceLinked<Dependencies, Directive, LocalName>
  | CraftNodeDirectiveDependencies<Directive>,
  Tag,
  Props,
  Children,
  LocalName,
  Exceptions,
  string,
  FieldExceptions | FieldValidationCasesOf<Directive>,
  | PendingSources
  | YieldedFailures<
      CraftNodeDirectiveYielded<Directive, typeof CRAFT_NODE_DIRECTIVE_YIELDS>
    >,
  | SettledExceptions
  | YieldedExceptionCodes<
      CraftNodeDirectiveYielded<Directive, typeof ɵCRAFT_NODE_DIRECTIVE_READS>
    >
>;

export type CraftNodePipe<
  Dependencies extends object = {},
  Exceptions extends string = string,
  FieldExceptions = never,
  PendingSources extends string = never,
  SettledExceptions extends string = never,
  Channels extends CraftChannels = EmptyChannels,
  Source extends CraftNodeChildren = CraftNodeChildren,
  NodeChildren extends CraftNodeChildren = CraftNodeChildren,
  Tag extends string = string,
  Props extends object = Readonly<Record<string, unknown>>,
  LocalName extends string | undefined = string | undefined,
> = {
  // The signature of `RenameNavigationsPipe`, written out: an intersection with
  // it costs every program that compares two nodes, renamed or not.
  <Self, const Renamed extends NavigationNames>(
    this: Self,
    names: RenamedNavigations<Self, Renamed>,
  ): RenamedNavigationsNode<Self, Renamed>;
  <Directive extends CraftDirective>(
    directive: (Directive extends ScheduleForDirective ? never : Directive) &
      (Directive extends CatchDirective<infer Handlers extends CatchHandlers>
        ? CatchTagExhaustiveCodesCheck<
            Exceptions | SettledExceptions,
            Record<Extract<keyof Handlers, string>, unknown>
          >
        : Directive extends FieldErrorDirective<
              infer FieldHandlers extends FieldExceptionHandlers,
              infer Exhaustive extends boolean
            >
          ? Exhaustive extends true
            ? [UnhandledFieldValidationCases<FieldExceptions>] extends [never]
              ? unknown
              : FieldErrorExhaustiveCheck<
                  UnhandledFieldValidationCases<FieldExceptions>,
                  FieldHandlers
                >
            : [UnhandledFieldValidationCases<FieldExceptions>] extends [never]
              ? unknown
              : FieldErrorPartialCheck<
                  UnhandledFieldValidationCases<FieldExceptions>,
                  FieldHandlers
                >
          : unknown),
  ): PipedNode<
    Dependencies,
    Exceptions,
    FieldExceptions,
    Directive,
    PendingSources,
    SettledExceptions,
    Channels,
    Source
  >;
  <Directive extends CraftNodeDirective<any>>(
    directive: Directive,
  ): PipedCraftNodeDirective<
    Dependencies,
    Exceptions,
    FieldExceptions,
    Directive,
    PendingSources,
    SettledExceptions,
    Channels,
    Tag,
    Props,
    NodeChildren,
    LocalName
  >;
  (directive: CraftHostType<unknown>): CraftNode;
};

export type ForNodePipe<
  Dependencies extends object = {},
  Exceptions extends string = string,
  FieldExceptions = never,
  PendingSources extends string = never,
  SettledExceptions extends string = never,
  Item = unknown,
  Key = unknown,
  SourceName extends string | undefined = string | undefined,
  ItemChildren extends CraftNodeChildren = CraftNodeChildren,
  EmptyChildren extends CraftNodeChildren = CraftNodeChildren,
  Schedule extends ForSchedulePolicy | undefined =
    | ForSchedulePolicy
    | undefined,
  SourcePending extends string = never,
  SourceCodes extends string = never,
> = CraftNodePipe<
  Dependencies,
  Exceptions,
  FieldExceptions,
  PendingSources,
  SettledExceptions
> & {
  <Policy extends ForSchedulePolicy>(
    directive: ScheduleForDirective<Policy>,
  ): ForNode<
    Item,
    Key,
    Dependencies,
    SourceName,
    ItemChildren,
    EmptyChildren,
    Policy,
    SourcePending,
    SourceCodes
  >;
};

export interface AppliedCraftNodeDirective {
  readonly directive: CraftNodeDirective<any>;
  readonly inputs: Readonly<Record<string, unknown>>;
}

export interface CraftDirectiveNode<
  Dependencies extends object = {},
  Exceptions extends string = string,
  FieldExceptions = unknown,
  PendingSources extends string = never,
  SettledExceptions extends string = never,
  Channels extends CraftChannels = EmptyChannels,
> extends CraftNodeDepsCarrier<Dependencies>,
    CraftNodeExceptionsCarrier<Exceptions>,
    CraftChannelsCarrier<Channels>,
    CraftNodePendingCarrier<PendingSources>,
    CraftNodeSettledExceptionsCarrier<SettledExceptions>,
    CraftNodeFieldExceptionsCarrier<FieldExceptions> {
  readonly [CRAFT_NODE_EXCEPTIONS]: Exceptions;
  readonly [CRAFT_NODE_FIELD_EXCEPTIONS]: FieldExceptions;
  readonly kind: 'directive';
  readonly [CRAFT_NODE]: true;
  readonly node: CraftNode;
  readonly directives: readonly CraftDirective[];
  readonly pipe: CraftNodePipe<
    Dependencies,
    Exceptions,
    FieldExceptions,
    PendingSources,
    SettledExceptions,
    Channels
  >;
}

export interface TextNode {
  readonly kind: 'text';
  readonly value: string;
}

/**
 * Internal: who is told before a node, once mounted, is taken down. Kept beside
 * the node rather than on it: no type has to carry it.
 */
export const ɵunmountNotices = new WeakMap<object, () => void>();

/**
 * Internal VNode used to retain a text binding until it is mounted. Keeping
 * the callback intact lets the renderer give every binding its own reactive
 * effect instead of collecting its dependencies in the component render.
 */
export interface ReactiveTextNode {
  readonly kind: 'reactive-text';
  readonly binding: CraftTextBinding;
}

export interface ServiceShortcutTextNode {
  readonly kind: 'service-shortcut-text';
  readonly shortcut: CraftTextServiceShortcut;
}

export interface ComponentNode<
  Props extends object = object,
  ComponentDeps extends object = {},
  Component extends CraftComponent<
    any,
    ComponentDeps,
    any,
    any,
    any,
    any,
    any,
    any,
    any
  > = CraftComponent<any, ComponentDeps, any, any, any, any, any, any, any>,
  ContentDependencies extends object = ContentDependenciesFromProps<Props>,
  InputExceptions extends string = never,
  PendingSources extends string = never,
  SettledExceptions extends string = never,
  Channels extends CraftChannels = EmptyChannels,
> extends CraftNodeDepsCarrier<ComponentDeps & ContentDependencies>,
    CraftChannelsCarrier<ComponentNodeChannels<Props, Channels>>,
    CraftNodeExceptionsCarrier<
      ComponentInitializationExceptionsOf<Component> | InputExceptions
    >,
    CraftNodePendingCarrier<
      PendingSources | ContentPendingSourcesFromProps<Props>
    >,
    CraftNodeSettledExceptionsCarrier<
      SettledExceptions | ContentSettledExceptionsFromProps<Props>
    >,
    CraftNodeHeadingNeedCarrier<
      RemapToChildHeadingNeed<
        ComponentHeadingNeedOf<Component> | ContentHeadingNeedFromProps<Props>
      >
    >,
    CraftNodeFieldExceptionsCarrier<
      | ComponentFieldExceptionsOf<Component>
      | ContentFieldExceptionsFromProps<Props>
    > {
  /** Internal: told that mounting this node threw, before the failure goes on. */
  readonly ɵonMountError?: (error: unknown) => void;
  /** Internal: set by the router outlet, whose inputs come from the route. */
  readonly ɵroutedInputs?: boolean;
  readonly kind: 'component';
  readonly [CRAFT_NODE]: true;
  readonly component: Component;
  readonly props: Props;
  /** Optional route/feature injector used as this component's DI parent. */
  readonly injector?: HostInjector;
  readonly declarationContext?: unknown;
  readonly [CRAFT_NODE_EXCEPTIONS]:
    | ComponentInitializationExceptionsOf<Component>
    | InputExceptions;
  readonly [CRAFT_NODE_FIELD_EXCEPTIONS]:
    | ComponentFieldExceptionsOf<Component>
    | ContentFieldExceptionsFromProps<Props>;
  readonly pipe: CraftNodePipe<
    ComponentDeps & ContentDependencies,
    ComponentInitializationExceptionsOf<Component> | InputExceptions,
    | ComponentFieldExceptionsOf<Component>
    | ContentFieldExceptionsFromProps<Props>,
    PendingSources | ContentPendingSourcesFromProps<Props>,
    SettledExceptions | ContentSettledExceptionsFromProps<Props>,
    ComponentNodeChannels<Props, Channels>
  >;
}

export interface CatchNode<
  Dependencies extends object = {},
  Exceptions extends string = string,
  Handlers extends CatchHandlers = CatchHandlers,
  Position extends CatchPosition = CatchPosition,
  FieldExceptions = unknown,
  PendingSources extends string = never,
  SettledExceptions extends string = never,
  Channels extends CraftChannels = EmptyChannels,
> extends CraftNodeDepsCarrier<Dependencies>,
    CraftNodeExceptionsCarrier<Exceptions>,
    CraftChannelsCarrier<Channels>,
    CraftNodeHandledExceptionsCarrier<Extract<keyof Handlers, string>>,
    CraftNodePendingCarrier<PendingSources>,
    CraftNodeSettledExceptionsCarrier<SettledExceptions>,
    CraftNodeFieldExceptionsCarrier<FieldExceptions> {
  readonly kind: 'catch';
  readonly [CRAFT_NODE]: true;
  readonly source: CraftNode;
  readonly handlers: Handlers;
  readonly position: Position;
  readonly pipe: RenameNavigationsPipe;
}

export interface FieldErrorNode<
  Dependencies extends object = {},
  Exceptions extends string = string,
  FieldExceptions = never,
  Handlers extends FieldExceptionHandlers = FieldExceptionHandlers,
  PendingSources extends string = never,
  SettledExceptions extends string = never,
  Channels extends CraftChannels = EmptyChannels,
  Source extends CraftNodeChildren = CraftNodeChildren,
> extends CraftNodeDepsCarrier<Dependencies>,
    CraftNodeExceptionsCarrier<Exceptions>,
    CraftChannelsCarrier<Channels>,
    CraftNodePendingCarrier<PendingSources>,
    CraftNodeSettledExceptionsCarrier<SettledExceptions>,
    CraftNodeFieldExceptionsCarrier<FieldExceptions> {
  readonly kind: 'field-error';
  readonly [CRAFT_NODE]: true;
  readonly [CRAFT_NODE_FIELD_EXCEPTIONS]: FieldExceptions;
  readonly source: Source;
  readonly handlers: Handlers;
  readonly options: Required<Pick<FieldErrorOptions, 'mode' | 'position'>> &
    Pick<FieldErrorOptions, 'visibility'>;
  readonly pipe: CraftNodePipe<
    Dependencies,
    Exceptions,
    FieldExceptions,
    PendingSources,
    SettledExceptions,
    Channels,
    Source
  >;
}

export interface MatchNode<
  Dependencies extends object = {},
  Source extends ((...args: any[]) => unknown) | object = () =>
    | object
    | undefined,
  Children extends CraftNodeChildren = CraftNodeChildren,
  HandledExceptions extends string = string,
> extends CraftNodeDepsCarrier<Dependencies>,
    CraftNodeHandledExceptionsCarrier<HandledExceptions>,
    CraftChannelsCarrier<CraftNodeChildrenChannels<Children>>,
    CraftNodePendingCarrier<CraftNodeChildrenAsyncSources<Children>>,
    CraftNodeSettledExceptionsCarrier<
      CraftNodeChildrenSettledExceptions<Children>
    > {
  readonly kind: 'match';
  readonly [CRAFT_NODE]: true;
  readonly source: Source;
  readonly key: PropertyKey;
  readonly handlers: Record<string, (exception: AnyCraftException) => Children>;
}

export interface ForNode<
  Item = unknown,
  Key = unknown,
  Dependencies extends object = {},
  SourceName extends string | undefined = string | undefined,
  ItemChildren extends CraftNodeChildren = CraftNodeChildren,
  EmptyChildren extends CraftNodeChildren = CraftNodeChildren,
  Schedule extends ForSchedulePolicy | undefined =
    | ForSchedulePolicy
    | undefined,
  SourcePending extends string = string,
  SourceCodes extends string = string,
> extends CraftNodeDepsCarrier<Dependencies>,
    CraftChannelsCarrier<
      CraftNodeChildrenChannels<ItemChildren | EmptyChildren>
    >,
    CraftNodePendingCarrier<
      | SourcePending
      | ConditionalSources<ItemChildren>
      | ConditionalSources<EmptyChildren>
    >,
    CraftNodeSettledExceptionsCarrier<
      | SourceCodes
      | ConditionalCodes<ItemChildren>
      | ConditionalCodes<EmptyChildren>
    >,
    CraftNodeHeadingNeedCarrier<
      | CraftNodeChildrenHeadingNeed<ItemChildren>
      | CraftNodeChildrenHeadingNeed<EmptyChildren>
    >,
    CraftNodeFieldExceptionsCarrier<
      | CraftNodeChildrenRawFieldExceptions<ItemChildren>
      | CraftNodeChildrenRawFieldExceptions<EmptyChildren>
    > {
  readonly kind: 'for';
  readonly [CRAFT_NODE]: true;
  readonly source:
    | readonly Item[]
    | null
    | undefined
    | (() => readonly Item[] | null | undefined)
    | (() => Generator<unknown, readonly Item[] | null | undefined, unknown>);
  readonly sourceName?: SourceName;
  readonly track: (item: Item, index: number) => Key;
  readonly empty?: () => EmptyChildren;
  readonly schedule?: Schedule;
  /** How many rows that left are held in reserve. Absent: none. */
  readonly keepAlive?: number;
  readonly itemTemplate: (
    item: InputValue<Item>,
    index: InputValue<number>,
  ) => ItemChildren;
  readonly pipe: ForNodePipe<
    Dependencies,
    CraftNodeChildrenExceptions<ItemChildren | EmptyChildren>,
    CraftNodeChildrenRawFieldExceptions<ItemChildren | EmptyChildren>,
    | SourcePending
    | ConditionalSources<ItemChildren>
    | ConditionalSources<EmptyChildren>,
    | SourceCodes
    | ConditionalCodes<ItemChildren>
    | ConditionalCodes<EmptyChildren>,
    Item,
    Key,
    SourceName,
    ItemChildren,
    EmptyChildren,
    Schedule,
    SourcePending,
    SourceCodes
  >;
}

export interface IfNode<
  ConditionName extends string = string,
  Dependencies extends object = {},
  TrueChildren extends CraftNodeChildren = CraftNodeChildren,
  FalseChildren extends CraftNodeChildren = CraftNodeChildren,
  ConditionPending extends string = string,
  ConditionCodes extends string = string,
> extends CraftNodeDepsCarrier<Dependencies>,
    // A union, not a product: what the two branches demand is the sum of what
    // each demands, and a discharge in either branch is not a discharge for
    // the other. Task 16 tags the branches so the *variant* contract can tell
    // them apart; the demands themselves merge here.
    CraftChannelsCarrier<
      CraftNodeChildrenChannels<TrueChildren | FalseChildren>
    >,
    CraftNodePendingCarrier<
      | ConditionPending
      | ConditionalSources<TrueChildren>
      | ConditionalSources<FalseChildren>
    >,
    CraftNodeSettledExceptionsCarrier<
      | ConditionCodes
      | ConditionalCodes<TrueChildren>
      | ConditionalCodes<FalseChildren>
    >,
    CraftNodeHeadingNeedCarrier<
      | CraftNodeChildrenHeadingNeed<TrueChildren>
      | CraftNodeChildrenHeadingNeed<FalseChildren>
    >,
    CraftNodeFieldExceptionsCarrier<
      | CraftNodeChildrenRawFieldExceptions<TrueChildren>
      | CraftNodeChildrenRawFieldExceptions<FalseChildren>
    > {
  readonly kind: 'if';
  readonly [CRAFT_NODE]: true;
  readonly condition: () => boolean;
  readonly conditionName: ConditionName;
  readonly whenTrue: () => TrueChildren;
  readonly whenFalse?: () => FalseChildren;
  /** Present when the branch the node leaves is held in reserve. */
  readonly keepAlive?: true;
  readonly pipe: RenameNavigationsPipe;
}

/**
 * Relative heading. The runtime picks `h1`–`h6` from the current outline
 * level. The node brands the subtree as needing a parent outline.
 */
export interface HeadingNode<
  Dependencies extends object = {},
  Children extends CraftNodeChildren = CraftNodeChildren,
  Props extends object = Readonly<Record<string, unknown>>,
  Need extends string = never,
> extends CraftNodeDepsCarrier<Dependencies>,
    CraftChannelsCarrier<CraftNodeChildrenChannels<Children>>,
    CraftNodePendingCarrier<CraftNodeChildrenAsyncSources<Children>>,
    CraftNodeSettledExceptionsCarrier<
      CraftNodeChildrenSettledExceptions<Children>
    >,
    CraftNodeHeadingNeedCarrier<Need>,
    CraftNodeFieldExceptionsCarrier<
      CraftNodeChildrenRawFieldExceptions<Children>
    > {
  readonly kind: 'heading';
  readonly [CRAFT_NODE]: true;
  readonly props: Props;
  readonly children: Children;
  readonly pipe: CraftNodePipe<
    Dependencies,
    CraftNodeChildrenExceptions<Children>,
    CraftNodeChildrenRawFieldExceptions<Children>,
    CraftNodeChildrenAsyncSources<Children>,
    CraftNodeChildrenSettledExceptions<Children>,
    CraftNodeChildrenChannels<Children>
  >;
}

/**
 * Increments the heading outline for its subtree without a DOM wrapper.
 * Absorbs children's heading need — the parent established the outline.
 * `reset: true` (`headingRoot`) starts the outline at level 1 instead of
 * incrementing — used by route pages and skip-link shells.
 */
export interface HeadingSectionNode<
  Dependencies extends object = {},
  Children extends CraftNodeChildren = CraftNodeChildren,
> extends CraftNodeDepsCarrier<Dependencies>,
    CraftChannelsCarrier<CraftNodeChildrenChannels<Children>>,
    CraftNodePendingCarrier<CraftNodeChildrenAsyncSources<Children>>,
    CraftNodeSettledExceptionsCarrier<
      CraftNodeChildrenSettledExceptions<Children>
    >,
    CraftNodeHeadingNeedCarrier<never>,
    CraftNodeFieldExceptionsCarrier<
      CraftNodeChildrenRawFieldExceptions<Children>
    > {
  readonly kind: 'heading-section';
  readonly [CRAFT_NODE]: true;
  readonly reset?: boolean;
  readonly children: Children;
}

/**
 * Answers navigations of its subtree without a DOM wrapper: the component above
 * a link speaks before the route. What it does not answer goes on rising.
 */
export interface NavigationsNode<
  Dependencies extends object = {},
  Children extends CraftNodeChildren = CraftNodeChildren,
> extends CraftNodeDepsCarrier<Dependencies>,
    CraftChannelsCarrier<CraftNodeChildrenChannels<Children>>,
    CraftNodeExceptionsCarrier<CraftNodeChildrenExceptions<Children>>,
    CraftNodePendingCarrier<CraftNodeChildrenAsyncSources<Children>>,
    CraftNodeSettledExceptionsCarrier<
      CraftNodeChildrenSettledExceptions<Children>
    >,
    CraftNodeHeadingNeedCarrier<CraftNodeChildrenHeadingNeed<Children>>,
    CraftNodeFieldExceptionsCarrier<
      CraftNodeChildrenRawFieldExceptions<Children>
    > {
  readonly kind: 'navigations';
  readonly [CRAFT_NODE]: true;
  readonly table: CraftNavigationTable | ɵCraftNavigationNames;
  readonly children: Children;
  readonly pipe: CraftNodePipe<
    Dependencies,
    CraftNodeChildrenExceptions<Children>,
    CraftNodeChildrenRawFieldExceptions<Children>,
    CraftNodeChildrenAsyncSources<Children>,
    CraftNodeChildrenSettledExceptions<Children>,
    CraftNodeChildrenChannels<Children>
  >;
}

export type DeferTrigger = 'immediate' | 'idle' | 'viewport' | 'interaction';

export interface DeferNode<
  Loaded = unknown,
  Dependencies extends object = {},
  Children extends CraftNodeChildren = CraftNodeChildren,
> extends CraftNodeDepsCarrier<Dependencies>,
    CraftChannelsCarrier<CraftNodeChildrenChannels<Children>>,
    CraftNodePendingCarrier<ConditionalSources<Children>>,
    CraftNodeSettledExceptionsCarrier<ConditionalCodes<Children>>,
    CraftNodeHeadingNeedCarrier<CraftNodeChildrenHeadingNeed<Children>>,
    CraftNodeFieldExceptionsCarrier<
      CraftNodeChildrenRawFieldExceptions<Children>
    > {
  readonly kind: 'defer';
  readonly [CRAFT_NODE]: true;
  readonly loader: (helpers: CraftLazyLoadHelpers) => Promise<Loaded>;
  readonly resolve: (loaded: Loaded) => CraftNodeChildren;
  readonly trigger: DeferTrigger;
  readonly placeholder?: () => CraftNodeChildren;
  readonly loading?: () => CraftNodeChildren;
  readonly error?: (error: unknown) => CraftNodeChildren;
  readonly pipe: RenameNavigationsPipe;
}

/**
 * A suspension boundary. Its source subtree stays mounted while a source below
 * is loading — detached, not destroyed. It renders nothing of its own.
 */
export interface PendingNode<
  Dependencies extends object = {},
  Exceptions extends string = string,
  FieldExceptions = unknown,
  PendingSources extends string = never,
  SettledExceptions extends string = never,
  Channels extends CraftChannels = EmptyChannels,
> extends CraftNodeDepsCarrier<Dependencies>,
    CraftNodeExceptionsCarrier<Exceptions>,
    CraftChannelsCarrier<Channels>,
    CraftNodePendingCarrier<PendingSources>,
    CraftNodeSettledExceptionsCarrier<SettledExceptions>,
    CraftNodeFieldExceptionsCarrier<FieldExceptions> {
  readonly [CRAFT_NODE_EXCEPTIONS]: Exceptions;
  readonly kind: 'pending';
  readonly [CRAFT_NODE]: true;
  readonly source: CraftNode;
  readonly ssr: SsrMode | undefined;
  readonly pipe: CraftNodePipe<
    Dependencies,
    Exceptions,
    FieldExceptions,
    PendingSources,
    SettledExceptions,
    Channels
  >;
}

/**
 * Reports the states of async sources at the node's own position, without
 * hiding anything. Its handlers are the component's answer to the demands of
 * the sources it names, wherever those are rendered (`mode: 'component'`), or a
 * plain status display that answers nothing (`mode: 'observe'`).
 */
export interface AsyncStateNode<
  Dependencies extends object = {},
  Exceptions extends string = string,
  FieldExceptions = unknown,
  PendingSources extends string = never,
  SettledExceptions extends string = never,
  Channels extends CraftChannels = EmptyChannels,
> extends CraftNodeDepsCarrier<Dependencies>,
    CraftNodeExceptionsCarrier<Exceptions>,
    CraftChannelsCarrier<Channels>,
    CraftNodePendingCarrier<PendingSources>,
    CraftNodeSettledExceptionsCarrier<SettledExceptions>,
    CraftNodeFieldExceptionsCarrier<FieldExceptions> {
  readonly [CRAFT_NODE_EXCEPTIONS]: Exceptions;
  readonly kind: 'async-state';
  readonly [CRAFT_NODE]: true;
  readonly mode: 'component' | 'observe';
  /** Direct resource references, preserving instance identity even for identical names. */
  readonly targets: readonly AsyncStateTarget[];
  readonly declarationContext?: unknown;
}

export interface AsyncStateTarget {
  readonly resource: AsyncStateResource;
  readonly handlers: AsyncStateHandlerSet;
}

/** The members of a craft resource an `asyncStateNode` reads at runtime. */
export interface AsyncStateResource {
  readonly status: () => unknown;
  readonly value: () => unknown;
  readonly hasException?: () => boolean;
  readonly exceptions?: () => { readonly list: readonly AnyCraftException[] };
}

export type AsyncStateFallback = () => CraftNodeChildren;
export type AsyncExceptionHandler = (
  exception: AnyCraftException,
) => CraftNodeChildren;

export interface AsyncStateHandlerSet {
  readonly idle?: AsyncStateFallback;
  readonly loading?: AsyncStateFallback;
  readonly reloading?: AsyncStateFallback;
  /** Replaces the activity indicator once the source has become slow. */
  readonly slow?: AsyncStateFallback;
  /** When the indicator appears; see `AsyncTiming`. */
  readonly timing?: 'smart' | 'immediate';
  readonly exception?: Readonly<Record<string, AsyncExceptionHandler>>;
  readonly reloadException?: Readonly<Record<string, AsyncExceptionHandler>>;
}

/**
 * The element member of {@link CraftNode}, typed so that the union is not
 * defined in terms of itself.
 *
 * What a node carries (exceptions, pending sources, channels…) is computed from
 * its `Children`. With the default `CraftNodeChildren`, the carriers of the
 * union would be computed from the union itself, a cycle TypeScript 7.1 reports
 * (TS5115). `any` closes it, and `children` keeps its real type. The union must
 * stay closed: a member added to it takes `any` for its children too.
 */
interface AnyElementNode
  extends ElementNodeBase<any, string, Readonly<Record<string, unknown>>, any> {
  readonly children: CraftNodeChildren;
}

export type CraftNode =
  | AnyElementNode
  | TextNode
  | ReactiveTextNode
  | ServiceShortcutTextNode
  | ComponentNode<any, any, any, any, any, any>
  | CraftDirectiveNode<any>
  | ForNode<any, any, any, any, any, any>
  | IfNode<any, any, any, any>
  | HeadingNode<any, any, any>
  | HeadingSectionNode<any, any>
  | NavigationsNode<any, any>
  | DeferNode<any, any, any>
  | CatchNode<any, any>
  | PendingNode<any, any, any, any>
  | AsyncStateNode<object, string, unknown, string>
  | FieldErrorNode<any, any, any>
  | MatchNode<any, any, any>
  | ProjectionNode<any, any>
  | PortalNode<any, any>
  | TemplateNode<any, any, any>;

export type CraftNodeChild =
  | CraftNode
  // Keep generic node specialisations assignable even when their type-only
  // carriers contain narrower contracts than the broad CraftNode union.
  | { readonly kind: CraftNode['kind']; readonly [CRAFT_NODE]: true }
  | CraftTextValue
  | CraftTextBinding
  | CraftTextServiceShortcut
  | null
  | undefined
  | readonly CraftNodeChild[];

export type CraftNodeChildren = CraftNodeChild | readonly CraftNodeChild[];

type ContentChildrenFromProps<Props extends object> =
  Props[keyof Props] extends infer Value
    ? Value extends (...args: any[]) => infer Output
      ? Output
      : Value extends readonly (infer Item)[]
        ? Item
        : Value extends CraftNode
          ? Value
          : never
    : never;

/** The shortcuts called in an input: `Card({ label: I18n.translate('key') })`. */
type ShortcutCallsFromProps<Props extends object> =
  Props[keyof Props] extends infer Value
    ? IsAny<Value> extends true
      ? never
      : Value extends Generator<unknown, unknown, never>
        ? Value
        : never
    : never;

export type ContentDependenciesFromProps<Props extends object> =
  CraftNodeChildrenDependencies<
    ContentChildrenFromProps<Props> | ShortcutCallsFromProps<Props>
  >;

export type ContentFieldExceptionsFromProps<Props extends object> =
  CraftNodeChildrenRawFieldExceptions<ContentChildrenFromProps<Props>>;

/**
 * Async sources read by content a caller projects into a component. They are the
 * caller's responsibility: the nodes are declared in the caller's template, so
 * the boundary belongs there too.
 */
export type ContentPendingSourcesFromProps<Props extends object> =
  CraftNodeChildrenAsyncSources<ContentChildrenFromProps<Props>>;

/** Settled exceptions reachable through content a caller projects in. */
export type ContentSettledExceptionsFromProps<Props extends object> =
  CraftNodeChildrenSettledExceptions<ContentChildrenFromProps<Props>>;

export type ContentHeadingNeedFromProps<Props extends object> =
  CraftNodeChildrenHeadingNeed<ContentChildrenFromProps<Props>>;

/**
 * What a component's own template still demands of whoever renders it — read
 * off the template's return type, the same way the css-var contract is.
 *
 * A component boundary is not a boundary for these: an obligation the template
 * could not answer internally is exactly the one the caller must answer.
 *
 * Computed from `Template`, never from the assembled `CraftComponent`. Going
 * through the component would re-derive the whole component type at every call
 * site, and since a template's children are themselves component nodes, that
 * nests until TypeScript gives up with TS2589. Reading `Template` once — and
 * letting each child node hand back the channel it already carries — keeps the
 * work flat.
 */
export type ComponentTemplateChannels<Template> = Template extends (
  ...args: any[]
) => infer Output
  ? SealChannels<
      CraftNodeChildrenChannels<
        Output extends Generator<any, infer Children, any> ? Children : Output
      >
    >
  : EmptyChannels;

/**
 * A component call site merges two sources: what the component's own template
 * still demands, and what the content projected into it demands — the caller
 * wrote those nodes, so they are the caller's problem.
 */
type ComponentNodeChannels<
  Props extends object,
  Channels extends CraftChannels,
> = MergeChannelUnion<
  | Channels
  | DischargedBy<
      MergeChannelUnion<
        CraftNodeRawChannelsOf<ContentChildrenFromProps<Props>>
      >,
      Channels['discharges']
    >
>;

/**
 * Content projected into a component is rendered inside that component's
 * template, so what the template provides answers the content's demands: a
 * layout that provides a scroll port around a slot satisfies the content put in
 * it. The template's discharges are all a call site can see of where the slot
 * sits, so a provider that is only a sibling of the slot is counted too.
 */
type DischargedBy<Content extends CraftChannels, Discharges> = {
  readonly accumulate: Content['accumulate'];
  readonly obligations: Exclude<Content['obligations'], Discharges>;
  readonly discharges: Content['discharges'];
  readonly violates: Content['violates'];
};

/**
 * What the template of a sealed component hands its parent: the summaries a
 * parent reads — dependencies, channels, heading need, handled exception
 * codes — and nothing of the tree that produced them.
 *
 * An interface on purpose (see `SealedDependencyEntry`): a reference to it only
 * carries its resolved arguments, so a parent comparing or instantiating a type
 * that contains it stops here instead of walking the child's whole subtree.
 *
 * Pending sources, settled exceptions and uncaught exceptions are absent: the
 * component's own `craftComponent(...)` call already refused any that were
 * left open, so none reaches its boundary.
 */
export interface SealedTemplateOutput<
  Dependencies extends object = {},
  Channels extends CraftChannels = EmptyChannels,
  HeadingNeed extends string = never,
  HandledExceptions extends string = never,
> extends CraftNodeDepsCarrier<Dependencies>,
    CraftChannelsCarrier<Channels>,
    CraftNodeHeadingNeedCarrier<HeadingNeed>,
    CraftNodeHandledExceptionsCarrier<HandledExceptions> {
  readonly kind: 'element';
  readonly [CRAFT_NODE]: true;
}

export type ComponentHeadingNeedOf<Component> =
  // `any` would read as the widest template, whose output is the open union.
  IsAny<Component> extends true
    ? never
    : Component extends CraftComponent<
          any,
          any,
          any,
          any,
          any,
          any,
          infer Template
        >
      ? Template extends (...args: any[]) => infer Output
        ? CraftNodeChildrenHeadingNeed<
            Output extends Generator<any, infer Children, any>
              ? Children
              : Output
          >
        : never
      : never;

export interface ProjectionNode<
  Dependencies extends object = {},
  Output extends CraftNodeChildren = CraftNodeChildren,
> extends CraftNodeDepsCarrier<Dependencies>,
    CraftChannelsCarrier<CraftNodeChildrenChannels<Output>>,
    CraftNodePendingCarrier<ConditionalSources<Output>>,
    CraftNodeSettledExceptionsCarrier<ConditionalCodes<Output>>,
    CraftNodeFieldExceptionsCarrier<
      CraftNodeChildrenRawFieldExceptions<Output>
    > {
  readonly kind: 'projection';
  readonly [CRAFT_NODE]: true;
  readonly render: () => Output;
  readonly slotName?: string;
  readonly declarationContext?: unknown;
}

export type PortalTarget = Element | 'body' | (() => Element);

export interface PortalNode<
  Dependencies extends object = {},
  Output extends CraftNodeChildren = CraftNodeChildren,
> extends CraftNodeDepsCarrier<Dependencies>,
    CraftChannelsCarrier<CraftNodeChildrenChannels<Output>>,
    CraftNodePendingCarrier<ConditionalSources<Output>>,
    CraftNodeSettledExceptionsCarrier<ConditionalCodes<Output>>,
    CraftNodeFieldExceptionsCarrier<
      CraftNodeChildrenRawFieldExceptions<Output>
    > {
  readonly kind: 'portal';
  readonly [CRAFT_NODE]: true;
  readonly target: PortalTarget;
  readonly render: () => Output;
  readonly declarationContext?: unknown;
}

export interface TemplateNode<
  Context = unknown,
  Output extends CraftNodeChildren = CraftNodeChildren,
  Dependencies extends object = CraftNodeChildrenDependencies<Output>,
> extends CraftNodeDepsCarrier<Dependencies>,
    CraftChannelsCarrier<CraftNodeChildrenChannels<Output>>,
    CraftNodePendingCarrier<ConditionalSources<Output>>,
    CraftNodeSettledExceptionsCarrier<ConditionalCodes<Output>> {
  readonly [CRAFT_NODE_FIELD_EXCEPTIONS]?: CraftNodeChildrenRawFieldExceptions<Output>;
  readonly kind: 'template';
  readonly [CRAFT_NODE]: true;
  readonly template: CraftTemplate<Context, Output>;
  readonly context: Context;
  readonly declarationContext?: unknown;
}

/** The yields of a child written as (or projected to) a generator callback. */
type ChildBindingYielded<Value> = Value extends (
  ...args: any[]
) => Generator<infer Yielded, any, any>
  ? Yielded
  : never;

// NOTE — the exceptions a settled read may raise are deliberately NOT folded in
// here. `RequireCaughtComponentExceptions` fires on the children of the tag
// helper that receives them, and a text binding has no place to put a boundary:
// `span(userName)` would demand a `catchNode` inside `span`'s own children.
// They are routed at runtime instead (to the nearest `catchNode`, else
// `CraftUnhandledExceptionError`); a deferred compile-time channel for them,
// checked at `craftComponent` like the pending one, is the next iteration.
type CraftNodeDirectExceptions<Value> =
  IsAny<Value> extends true
    ? never
    : Value extends CraftNodeExceptionsCarrier<infer Exceptions>
      ? string extends Exceptions
        ? never
        : Exceptions
      : never;

export type CraftNodeChildrenExceptions<Value> = Value extends unknown
  ? Value extends readonly (infer Child)[]
    ? CraftNodeDirectExceptions<Child>
    : CraftNodeDirectExceptions<Value>
  : never;

/** Reduce each lazy alternative independently before merging its residual demands. */
export type ConditionalSources<Children> = Children extends unknown
  ? BranchSources<CraftNodeChildrenAsyncSources<Children>>
  : never;
export type ConditionalCodes<Children> = Children extends unknown
  ? BranchCodes<
      CraftNodeChildrenAsyncSources<Children>,
      CraftNodeChildrenSettledExceptions<Children>
    >
  : never;

type OriginsOf<Value> = Value extends {
  readonly __craftSettledOrigins__: infer Origins;
}
  ? Origins
  : never;
type OriginDemand<Origin> = Origin extends {
  readonly source: infer Name extends string;
  readonly code: infer Code extends string;
}
  ? ExceptionDemand<Name, Code>
  : Origin extends { readonly mutation: infer Mutation extends string }
    ? MutationDemand<Mutation>
    : Origin extends {
          readonly write: infer Write extends string;
          readonly failure: infer Failure extends string;
        }
      ? MutationFailure<ExceptionDemand<Write, Failure>>
      : never;
type ReadOrigins<
  Value,
  Origins = OriginsOf<Value | ChildBindingYielded<Value>>,
> =
  | OriginDemand<Origins>
  | ([Extract<Origins, { readonly code: string }>] extends [never]
      ? ExceptionDemand<
          CraftSettledSourcesOf<Value>,
          CraftSettledCodesOf<Value>
        >
      : never);

/** The sources of a value that it reads only as an indicator: no data. */
type PhaseOnlySources<Value> = Exclude<
  | CraftSettledSourcesOf<Value>
  | ExtractCraftPendingSources<ChildBindingYielded<Value>>,
  | CraftSettledDataSourcesOf<Value>
  | ExtractCraftDataSources<ChildBindingYielded<Value>>
>;

/**
 * What a value left in a position that shows it asks of the template.
 *
 * `Visible` positions (rendered text, the {@link VisiblePhaseProperty} list)
 * turn a read of the phase alone into a {@link ShownState} — an answer —
 * instead of a demand.
 */
type CraftNodeDirectPendingSources<
  Value,
  Visible extends boolean,
  Shown extends string = Visible extends true ? PhaseOnlySources<Value> : never,
> =
  IsAny<Value> extends true
    ? never
    : // Either a bound `settledValue` / async `craftComputed` (branded signal),
      // or a child node that still carries uncovered sources of its own.
      | Exclude<
            | CraftSettledLoadingSourcesOf<Value>
            | ExtractCraftPendingSources<ChildBindingYielded<Value>>,
            Shown
          >
        | ReadOrigins<Value>
        | ReloadDemand<
            Exclude<
              | CraftSettledReloadSourcesOf<Value>
              | ExtractCraftReloadSources<ChildBindingYielded<Value>>,
              Shown
            >
          >
        | ShownState<Shown, 'loading'>
        | ShownState<
            Extract<
              | CraftSettledReloadSourcesOf<Value>
              | ExtractCraftReloadSources<ChildBindingYielded<Value>>,
              Shown
            >,
            'reloading'
          >
        | IdleDemand<
            | CraftSettledIdleSourcesOf<Value>
            | ExtractCraftIdleSources<ChildBindingYielded<Value>>
          >
        | (Value extends CraftNodePendingCarrier<infer Sources>
            ? string extends Sources
              ? never
              : Sources
            : never);

/**
 * The demands of children — rendered, hence visible: `p(save.status)` shows the
 * phase, and so answers it.
 */
export type CraftNodeChildrenAsyncSources<Value> = Value extends unknown
  ? Value extends readonly (infer Child)[]
    ? CraftNodeDirectPendingSources<WithReturnedReader<Child>, true>
    : CraftNodeDirectPendingSources<WithReturnedReader<Value>, true>
  : never;

/** The demands of a value placed where the phase it reads is not shown. */
export type CraftNodeChildrenDemandedSources<Value> = Value extends unknown
  ? Value extends readonly (infer Child)[]
    ? CraftNodeDirectPendingSources<WithReturnedReader<Child>, false>
    : CraftNodeDirectPendingSources<WithReturnedReader<Value>, false>
  : never;

/**
 * The demands a subtree still asks an `asyncStateNode` for: bare source names,
 * refresh and idle demands. The component-level bookkeeping that rides the same
 * channel ({@link CraftNodeChildrenAsyncSources}) is left out.
 */
type HandledTokensOfChild<Value> = Extract<
  CraftNodeChildrenAsyncSources<Value>,
  HandledStateToken
>;

type DuplicateHandledScan<Rest, Seen> = Rest extends readonly [
  infer Head,
  ...infer Tail,
]
  ?
      | HandledTwiceOf<Extract<HandledTokensOfChild<Head>, Seen>>
      | DuplicateHandledAmong<Head>
      | DuplicateHandledScan<Tail, Seen | HandledTokensOfChild<Head>>
  : RepeatedHandled<Rest>;

/**
 * A list whose length the type does not know (`nodes.map(...)`) can repeat any
 * answer it holds, so an answer found inside one counts as given twice.
 */
type RepeatedHandled<Rest> = Rest extends readonly (infer Child)[]
  ? HandledTwiceOf<HandledTokensOfChild<Child>>
  : never;

/**
 * The state answered by two of the siblings of a tuple of children — the one
 * place where two `asyncStateNode`s can be told apart, since a union of
 * carriers collapses equal entries. A plain array (`readonly Child[]`) has no
 * positions: it may hold any number of copies, so it cannot hold an answer.
 */
export type DuplicateHandledAmong<Children> = Children extends readonly [
  infer Head,
  ...infer Tail,
]
  ?
      | DuplicateHandledScan<Tail, HandledTokensOfChild<Head>>
      | DuplicateHandledAmong<Head>
  : RepeatedHandled<Children>;

export type CraftNodeChildrenPendingSources<Value> = DemandsOf<
  CraftNodeChildrenAsyncSources<Value>
>;

/** The codes a generator may raise, read from what it yields. */
type YieldedExceptionCodes<Yielded> = Extract<
  ExtractCraftGenExceptions<Yielded>,
  { readonly _tag: string }
>['_tag'];

type CraftNodeDirectSettledExceptions<Value> =
  IsAny<Value> extends true
    ? never
    : // A bound `settledValue` carries its source's exceptions; through the
      // template context an async `craftComputed` is projected to a generator
      // callback, so the same markers arrive on its yields instead.
      | CraftSettledCodesOf<Value>
        | YieldedExceptionCodes<ChildBindingYielded<Value>>
        | (Value extends CraftNodeSettledExceptionsCarrier<infer Codes>
            ? string extends Codes
              ? never
              : Codes
            : never);

export type CraftNodeChildrenSettledExceptions<Value> = Value extends unknown
  ? Value extends readonly (infer Child)[]
    ? CraftNodeDirectSettledExceptions<WithReturnedReader<Child>>
    : CraftNodeDirectSettledExceptions<WithReturnedReader<Value>>
  : never;

type CraftNodeDirectHeadingNeed<Value> =
  IsAny<Value> extends true
    ? never
    : Value extends CraftNodeHeadingNeedCarrier<infer Need>
      ? string extends Need
        ? never
        : Need
      : never;

export type CraftNodeChildrenHeadingNeed<Value> = Value extends unknown
  ? Value extends readonly (infer Child)[]
    ? CraftNodeDirectHeadingNeed<Child>
    : CraftNodeDirectHeadingNeed<Value>
  : never;

type CraftNodeDirectFieldExceptions<Value> =
  IsAny<Value> extends true
    ? never
    : Value extends CraftNodeFieldExceptionsCarrier<infer Cases>
      ? IsAny<Cases> extends true
        ? never
        : unknown extends Cases
          ? never
          : Exclude<Cases, undefined>
      : never;

export type CraftNodeChildrenRawFieldExceptions<Value> = Value extends unknown
  ? Value extends readonly (infer Child)[]
    ? CraftNodeDirectFieldExceptions<Child>
    : CraftNodeDirectFieldExceptions<Value>
  : never;

export type CraftNodeChildrenFieldExceptions<Value> =
  UnhandledFieldValidationCases<CraftNodeChildrenRawFieldExceptions<Value>>;

type CraftNodeDirectHandledExceptionCodes<Value> =
  IsAny<Value> extends true
    ? never
    : Value extends CraftNodeHandledExceptionsCarrier<
          infer Codes extends string
        >
      ? string extends Codes
        ? never
        : Codes
      : never;

export type CraftNodeChildrenHandledExceptionCodes<Value> =
  Value extends unknown
    ? Value extends readonly (infer Child)[]
      ? CraftNodeDirectHandledExceptionCodes<Child>
      : CraftNodeDirectHandledExceptionCodes<Value>
    : never;

/** A template child is renderable only after its component exceptions are handled. */
type RequireCaughtInitializationExceptions<Children extends CraftNodeChildren> =
  IsAny<CraftNodeChildrenExceptions<Children>> extends true
    ? unknown
    : [CraftNodeChildrenExceptions<Children>] extends [never]
      ? unknown
      : {
          'catchTag.exhaustive or catchNode.exhaustive is required before rendering component exceptions': CraftNodeChildrenExceptions<Children>;
        };

type DirectComponentFieldExceptions<Value> =
  IsAny<Value> extends true
    ? never
    : Value extends ComponentNode<any, any, infer Component>
      ? ComponentFieldExceptionsOf<Component> extends infer Cases
        ? IsAny<Cases> extends true
          ? never
          : Cases
        : never
      : never;

type ComponentFieldExceptionsInChildren<Value> =
  Value extends readonly (infer Child)[]
    ? DirectComponentFieldExceptions<Child>
    : DirectComponentFieldExceptions<Value>;

type RequireHandledComponentFieldExceptions<
  Children extends CraftNodeChildren,
> =
  unknown extends ComponentFieldExceptionsInChildren<Children>
    ? unknown
    : [ComponentFieldExceptionsInChildren<Children>] extends [never]
      ? unknown
      : {
          'fieldErrorNode.exhaustive is required before rendering component field exceptions': ComponentFieldExceptionsInChildren<Children>;
        };

export type RequireCaughtComponentExceptions<
  Children extends CraftNodeChildren,
> = RequireCaughtInitializationExceptions<Children> &
  RequireHandledComponentFieldExceptions<Children>;

export function isCraftNode(value: unknown): value is CraftNode {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as { readonly [CRAFT_NODE]?: unknown })[CRAFT_NODE] === true
  );
}

function withPipe(node: any): any {
  // A node class carries the mark on its prototype, which a spread drops.
  const marked = { ...node, [CRAFT_NODE]: true };
  return {
    ...marked,
    // The next directive wraps this node: it must be a marked one too.
    pipe: ((
      directive:
        | ɵCraftNavigationNames
        | CraftDirective
        | CraftNodeDirective<any>
        | ScheduleForDirective
        | CraftHostType<unknown>,
    ) => pipeCraftNode(marked as CraftNode, directive)) as CraftNodePipe,
  };
}

/**
 * What a node built by a factory inherits: `pipe`, as one shared method
 * instead of a closure and a property definition for every node. As before,
 * `pipe` is not enumerable and is not carried over by a spread.
 */
export class ɵPipeableNode {
  declare readonly [CRAFT_NODE]: true;

  pipe(
    directive:
      | ɵCraftNavigationNames
      | CraftDirective
      | CraftNodeDirective<any>
      | ScheduleForDirective
      | CraftHostType<unknown>,
  ): CraftNode {
    return pipeCraftNode(this as unknown as CraftNode, directive);
  }
}

// On the prototype: a node pays nothing for its mark.
Object.defineProperty(ɵPipeableNode.prototype, CRAFT_NODE, { value: true });

/** A node of these fields, with the shared `pipe` of {@link ɵPipeableNode}. */
export function ɵpipeableNode<Node extends CraftNode>(
  fields: Omit<Node, 'pipe' | typeof CRAFT_NODE>,
): Node;
export function ɵpipeableNode(fields: object): object {
  return Object.assign(new ɵPipeableNode(), fields);
}

/** The element node `h()` builds. */
export class ɵElementVNode extends ɵPipeableNode {
  readonly kind = 'element';
  readonly tag: string;
  readonly props: Readonly<Record<string, unknown>>;
  readonly children: CraftNodeChildren;

  constructor(
    tag: string,
    props: Readonly<Record<string, unknown>>,
    children: CraftNodeChildren,
  ) {
    super();
    this.tag = tag;
    this.props = props;
    this.children = children;
  }
}

/** The node a component call builds. */
export class ɵComponentVNode extends ɵPipeableNode {
  /** Set by the router outlet: these inputs come from the route. */
  declare readonly ɵroutedInputs?: boolean;
  readonly kind = 'component';
  readonly component: unknown;
  readonly props: object;
  readonly declarationContext: unknown;

  constructor(component: unknown, props: object, declarationContext: unknown) {
    super();
    this.component = component;
    this.props = props;
    this.declarationContext = declarationContext;
  }
}

export function pipeCraftNode(
  node: CraftNode,
  directive:
    | ɵCraftNavigationNames
    | CraftDirective
    | CraftNodeDirective<any>
    | ScheduleForDirective
    | CraftHostType<unknown>,
): CraftNode {
  if (directive instanceof ɵCraftNavigationNames) {
    return withPipe({ kind: 'navigations', table: directive, children: node });
  }

  if (isEventActionDirective(directive)) {
    return applyEventAction(node, directive[EVENT_ACTION]);
  }

  if (isScheduleForDirective(directive)) {
    if (node.kind !== 'for') {
      throw new TypeError(
        'scheduleFor(...) can only be piped onto a forNode(...) block.',
      );
    }
    return withPipe({
      ...node,
      schedule: directive[SCHEDULE_FOR_DIRECTIVE],
    });
  }

  if (isCraftNodeDirective(directive)) {
    node = applyCraftNodeDirective(node, directive);
    if (!isCraftDirective(directive)) {
      return node;
    }
  }

  if (!isCraftDirective(directive)) {
    if (node.kind === 'directive') {
      return withPipe({
        ...node,
        node: pipeCraftNode(node.node, directive),
      });
    }

    // Only Craft directives are applicable; other values are no-ops.
    return node;
  }

  const catchNodeDefinition = (
    directive as Partial<Record<typeof CATCH_NODE_DIRECTIVE, unknown>>
  )[CATCH_NODE_DIRECTIVE];
  if (catchNodeDefinition) {
    const definition = catchNodeDefinition as {
      readonly handlers: CatchHandlers;
      readonly position: CatchPosition;
    };
    return withPipe({
      kind: 'catch',
      source: node,
      handlers: definition.handlers,
      position: definition.position,
    } as CatchNode);
  }

  const pendingNodeDefinition = (
    directive as Partial<Record<typeof PENDING_NODE_DIRECTIVE, unknown>>
  )[PENDING_NODE_DIRECTIVE];
  if (pendingNodeDefinition) {
    const definition = pendingNodeDefinition as {
      readonly ssr: SsrMode | undefined;
    };
    return withPipe({
      kind: 'pending',
      source: node,
      ssr: definition.ssr,
    } as PendingNode);
  }

  const fieldErrorNodeDefinition = (
    directive as Partial<Record<typeof FIELD_ERROR_NODE_DIRECTIVE, unknown>>
  )[FIELD_ERROR_NODE_DIRECTIVE];
  if (fieldErrorNodeDefinition) {
    const definition = fieldErrorNodeDefinition as {
      readonly handlers: FieldExceptionHandlers;
      readonly options: FieldErrorNode['options'];
    };
    return withPipe({
      kind: 'field-error',
      source: node,
      handlers: definition.handlers,
      options: definition.options,
    } as FieldErrorNode);
  }

  if (node.kind === 'directive') {
    return withPipe({
      ...node,
      directives: [...node.directives, directive],
    });
  }

  return withPipe({
    kind: 'directive',
    node,
    directives: [directive],
  });
}

function applyEventAction(
  node: CraftNode,
  actions: Readonly<Record<string, EventActionOptions<any> | undefined>>,
): CraftNode {
  if (node.kind === 'directive') {
    return withPipe({ ...node, node: applyEventAction(node.node, actions) });
  }
  if (node.kind !== 'element') {
    throw new TypeError('eventAction(...) can only be piped onto an element.');
  }

  const props: Record<string, unknown> = { ...node.props };
  for (const [eventName, options] of Object.entries(actions)) {
    if (!options) continue;
    const onName = `on${eventName[0]?.toUpperCase()}${eventName.slice(1)}`;
    if (props[eventName] !== undefined || props[onName] !== undefined) {
      throw new TypeError(
        `eventAction(...) cannot bind ${eventName} because the element already has a ${eventName} handler.`,
      );
    }
    props[eventName] = function* (event: Event) {
      if (options.preventDefault) event.preventDefault();
      if (options.stopPropagation) event.stopPropagation();
      if (options.stopImmediatePropagation) event.stopImmediatePropagation();
      const result: unknown = options.action(event);
      if (
        result !== null &&
        typeof result === 'object' &&
        Symbol.iterator in result &&
        'next' in result
      ) {
        return yield* result as Generator<unknown, unknown, unknown>;
      }
      return result;
    };
  }
  return withPipe({ ...node, props });
}

function applyCraftNodeDirective(
  node: CraftNode,
  directive: CraftNodeDirective<any>,
): CraftNode {
  if (node.kind === 'directive') {
    return withPipe({
      ...node,
      node: applyCraftNodeDirective(node.node, directive),
    });
  }

  const definition = directive[CRAFT_NODE_DIRECTIVE];
  if (node.kind !== 'element') {
    throw new TypeError(nodeDirectiveTargetMessage(node, definition.name));
  }

  const props = { ...node.props } as Record<string, unknown>;
  const inputs = Object.fromEntries(
    definition.inputs
      .filter((name) => name in props)
      .map((name) => [name, props[name]]),
  );
  definition.inputs.forEach((name) => delete props[name]);

  return withPipe({
    ...node,
    props,
    [CRAFT_NODE_DIRECTIVES]: [
      ...withoutNamedLink(node[CRAFT_NODE_DIRECTIVES] ?? [], definition.name),
      { directive, inputs },
    ],
  });
}

/** `CraftRouterLink` gives the address: the name of the link asks for none. */
function withoutNamedLink<
  Applied extends {
    readonly directive: {
      readonly [CRAFT_NODE_DIRECTIVE]: { readonly name: string };
    };
  },
>(applied: readonly Applied[], added: string): readonly Applied[] {
  return added === 'CraftRouterLink'
    ? applied.filter(
        ({ directive }) =>
          directive[CRAFT_NODE_DIRECTIVE].name !== ɵCRAFT_NAMED_LINK,
      )
    : applied;
}

/**
 * A node directive mounts on the DOM element it decorates. Any other node
 * (a component call, text, a block…) has no element of its own to mount on,
 * so the directive would be dropped without a trace: say where it belongs.
 */
function nodeDirectiveTargetMessage(node: CraftNode, name: string): string {
  const directive = `Node directive "${name}"`;
  if (node.kind === 'component') {
    const component = (
      node.component as
        | Partial<Record<typeof CRAFT_COMPONENT, { readonly name?: string }>>
        | undefined
    )?.[CRAFT_COMPONENT]?.name;
    const target = component ? `component "${component}"` : 'a component';
    return (
      `${directive} cannot be piped onto ${target}: a node directive mounts on a DOM element, and a component call is not one. ` +
      "Pipe it onto an element instead: the component's root element in its template, or an element that wraps the component call."
    );
  }
  return (
    `${directive} cannot be piped onto a "${node.kind}" node: a node directive mounts on a DOM element. ` +
    'Pipe it onto an element instead.'
  );
}

function resolveHostValue(value: unknown): unknown {
  return typeof value === 'function' ? value() : value;
}

function hasHostBinding(value: unknown, seen?: Set<object>): boolean {
  if (typeof value === 'function') return true;
  if (typeof value !== 'object' || value === null) return false;
  if (seen?.has(value)) return false;
  const visited = seen ?? new Set<object>();
  visited.add(value);
  return Object.values(value).some((child) => hasHostBinding(child, visited));
}

function classTokens(value: unknown): string[] {
  const resolved = resolveHostValue(value);
  if (Array.isArray(resolved)) {
    return resolved.flatMap((item) => classTokens(item));
  }
  if (typeof resolved === 'object' && resolved !== null) {
    return Object.entries(resolved)
      .filter(([, enabled]) => enabled)
      .map(([name]) => name);
  }
  return resolved == null || resolved === false
    ? []
    : String(resolved).split(/\s+/).filter(Boolean);
}

function mergeResolvedClasses(
  left: unknown,
  right: unknown,
): string | undefined {
  const classes = [...classTokens(left), ...classTokens(right)];
  return classes.length ? [...new Set(classes)].join(' ') : undefined;
}

function mergeClasses(left: unknown, right: unknown): unknown {
  return hasHostBinding(left) || hasHostBinding(right)
    ? () => mergeResolvedClasses(left, right)
    : mergeResolvedClasses(left, right);
}

function mergeResolvedStyles(left: unknown, right: unknown): unknown {
  const resolvedLeft = resolveHostValue(left);
  const resolvedRight = resolveHostValue(right);
  if (
    typeof resolvedLeft === 'object' &&
    resolvedLeft !== null &&
    typeof resolvedRight === 'object' &&
    resolvedRight !== null
  ) {
    return { ...resolvedLeft, ...resolvedRight };
  }
  if (resolvedRight === undefined || resolvedRight === null) {
    return resolvedLeft;
  }
  if (typeof resolvedLeft === 'string' && typeof resolvedRight === 'string') {
    return `${resolvedLeft.replace(/;?\s*$/, ';')}${resolvedRight}`;
  }
  return resolvedRight;
}

function mergeStyles(left: unknown, right: unknown): unknown {
  return hasHostBinding(left) || hasHostBinding(right)
    ? () => mergeResolvedStyles(left, right)
    : mergeResolvedStyles(left, right);
}

const NO_HOST_PROPS: Readonly<Record<string, unknown>> = Object.freeze({});

function hasNoOwnKey(value: Readonly<Record<string, unknown>>): boolean {
  for (const key in value) {
    if (Object.prototype.hasOwnProperty.call(value, key)) return false;
  }
  return true;
}

export function mergeHostProps(
  base: Readonly<Record<string, unknown>>,
  added: Readonly<Record<string, unknown>>,
): Readonly<Record<string, unknown>> {
  // Most components declare no host property and receive none.
  if (hasNoOwnKey(base) && hasNoOwnKey(added)) return NO_HOST_PROPS;
  const merged = { ...base, ...added };
  const classes = mergeClasses(base['class'], added['class']);
  if (classes === undefined) {
    delete merged['class'];
  } else {
    merged['class'] = classes;
  }
  if ('style' in base || 'style' in added) {
    merged['style'] = mergeStyles(base['style'], added['style']);
  }
  return merged;
}

function addHostPropsToNode(
  node: CraftNode,
  props: Readonly<Record<string, unknown>>,
  applied: { value: boolean },
): CraftNode {
  if (applied.value) {
    return node;
  }

  if (node.kind === 'element') {
    applied.value = true;
    return withPipe({
      ...node,
      props: mergeHostProps(node.props, props),
    });
  }

  if (node.kind === 'component') {
    applied.value = true;
    return {
      ...node,
      [CRAFT_NODE]: true,
      props: mergeHostProps(node.props, props),
    } as ComponentNode;
  }

  if (node.kind === 'directive') {
    return withPipe({
      ...node,
      node: addHostPropsToNode(node.node, props, applied),
    });
  }

  return node;
}

/** Adds host properties to the first host node produced by a template. */
export function applyHostPropsToChildren(
  children: CraftNodeChildren,
  props: Readonly<Record<string, unknown>> | undefined,
): CraftNodeChildren {
  if (!props || hasNoOwnKey(props)) {
    return children;
  }

  const applied = { value: false };
  const visit = (child: CraftNodeChild): CraftNodeChild => {
    if (Array.isArray(child)) {
      return child.map(visit);
    }
    return isCraftNode(child)
      ? addHostPropsToNode(child, props, applied)
      : child;
  };
  return visit(children);
}

export function normalizeChildren(children: CraftNodeChildren): CraftNode[] {
  const result: CraftNode[] = [];
  collectChildNodes(children, result);
  return result;
}

function collectChildNodes(child: CraftNodeChild, result: CraftNode[]): void {
  if (Array.isArray(child)) {
    for (const item of child) collectChildNodes(item, result);
    return;
  }

  if (child === null || child === undefined || child === false) {
    return;
  }

  if (isCraftNode(child)) {
    result.push(child);
    return;
  }

  if (typeof child === 'function') {
    result.push({
      kind: 'reactive-text',
      binding: child,
    } as CraftNode);
    return;
  }

  if (isGenerator(child)) {
    result.push({
      kind: 'service-shortcut-text',
      shortcut: child as CraftTextServiceShortcut,
    } as CraftNode);
    return;
  }

  result.push({
    kind: 'text',
    value: String(child),
  } as CraftNode);
}
