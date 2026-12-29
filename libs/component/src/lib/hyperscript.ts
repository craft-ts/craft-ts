import { looksLikeChildren } from './looks-like-children';
import type { AsyncTiming } from './async-presence';
import { registerAsyncPhase, type AsyncPhaseSource } from './async-phase';
import type { HostEventName, HostPropertyName } from './render/host-properties';
import type {
  CraftNodeChildrenDependencies,
  CraftNodeDependencies,
  CraftNodeChildrenHandledExceptionCodes,
  CraftNodeChildren,
  AppliedCraftNodeDirective,
  ElementNode,
  PipedCraftNodeDirective,
  RequireCaughtComponentExceptions,
} from './render/vnode';
import type {
  CraftLinkAddressCarrier,
  CraftNavigationNeedMap,
  EmptyChannels,
  Yieldable,
} from '@craft-ts/core';
import { ɵcraftNamedLink } from '@craft-ts/core/internal';
import { ɵElementVNode } from './render/vnode';

type ClassValueResult =
  | string
  | null
  | undefined
  | false
  | readonly ClassValueResult[]
  | Readonly<Record<string, boolean | null | undefined>>;

/**
 * Properties that can be supplied to a component's host element: exactly the
 * ones a component call forwards to its root element at run time
 * (`HOST_PROPERTY_NAMES`, `HOST_EVENT_NAMES`, `data-*`, `aria-*`), typed as
 * on a `div`. Any other key is the component's input, so an input may be
 * named like a DOM event the call does not forward (`progress`, `toggle`).
 */
export type HostProps = Pick<
  PrimitiveElementProps<HTMLDivElement>,
  HostPropertyName & PrimitivePropertyKeys<HTMLDivElement>
> & {
  readonly [EventName in HostEventName]?: ElementEventHandler<
    TypedDomEvent<HTMLDivElement, EventName>
  >;
} & {
  readonly [EventName in HostEventName as `on${Capitalize<EventName>}`]?: ElementEventHandler<
    TypedDomEvent<HTMLDivElement, EventName>
  >;
} & {
  readonly class?: ClassValue;
  readonly style?: StyleValue;
  /**
   * Wears the phase of one or several async resources as `data-async-phase`,
   * so the element's class can animate it in pure CSS. When that class styles
   * `asyncPhase.loading` / `asyncPhase.reloading`, the element also answers
   * those phases of the resources — no `asyncStateNode` needed for them.
   */
  readonly asyncPhase?: AsyncPhaseSource;
  /**
   * Same attribute, but **answers nothing**: another node already decides what
   * the user sees in these phases, and this element only decorates. Use it the
   * way `asyncStateNode.observe` is used.
   */
  readonly observePhase?: AsyncPhaseSource;
  /**
   * When the phase of `asyncPhase` / `observePhase` is worn: `'smart'` (default
   * — no `loading` for a fast answer, shown after `after`, kept `minimum`) or
   * `'immediate'` (at once, for what the user just did). Defaults to
   * `'immediate'` when every source is a mutation or an asyncProcess.
   */
  readonly asyncTiming?: AsyncTiming;
  readonly attrs?: ElementAttributes;
  readonly [dataAttribute: `data-${string}`]: unknown;
  readonly [ariaAttribute: `aria-${string}`]: unknown;
  readonly [property: string]: unknown;
};

export type YieldableRenderCallback<Value> = Yieldable<[], Value, unknown>;

type AttributeValue = string | number | boolean | null;

/** Attributes written as named: a value, or a reader of one. */
export type ElementAttributes = Readonly<
  Record<
    string,
    | AttributeValue
    | (() => AttributeValue)
    | YieldableRenderCallback<AttributeValue>
  >
>;

export type ClassValue =
  | ClassValueResult
  | (() => ClassValueResult)
  | YieldableRenderCallback<ClassValueResult>;

type StyleValueResult =
  | string
  | false
  | null
  | undefined
  | Readonly<Partial<Record<keyof CSSStyleDeclaration, string | number | null>>>
  | Readonly<Record<`--${string}`, string | number | null>>;

export type StyleValue =
  | StyleValueResult
  | (() => StyleValueResult)
  | YieldableRenderCallback<StyleValueResult>;

export type ElementEventHandler<E extends Event> = (
  event: E,
) => unknown | Generator<any, any, any>;

/**
 * A DOM event whose `currentTarget` is the element carrying the handler, so
 * `event.currentTarget.value` / `.checked` / `.selectedOptions` read the
 * control without a cast. `target` stays `EventTarget | null`: it can be any
 * descendant that dispatched the event.
 */
export type TypedDomEvent<
  El extends EventTarget,
  EventName extends keyof GlobalEventHandlersEventMap,
> = GlobalEventHandlersEventMap[EventName] & {
  readonly currentTarget: El;
};

export interface CommonDomEventMethods<El extends EventTarget> {
  input?(event: TypedDomEvent<El, 'input'>): unknown | Generator<any, any, any>;
  change?(
    event: TypedDomEvent<El, 'change'>,
  ): unknown | Generator<any, any, any>;
  keydown?(
    event: TypedDomEvent<El, 'keydown'>,
  ): unknown | Generator<any, any, any>;
  keyup?(event: TypedDomEvent<El, 'keyup'>): unknown | Generator<any, any, any>;
  paste?(event: TypedDomEvent<El, 'paste'>): unknown | Generator<any, any, any>;
  keypress?(
    event: TypedDomEvent<El, 'keypress'>,
  ): unknown | Generator<any, any, any>;
  click?(event: TypedDomEvent<El, 'click'>): unknown | Generator<any, any, any>;
  submit?(
    event: TypedDomEvent<El, 'submit'>,
  ): unknown | Generator<any, any, any>;
  blur?(event: TypedDomEvent<El, 'blur'>): unknown | Generator<any, any, any>;
  focus?(event: TypedDomEvent<El, 'focus'>): unknown | Generator<any, any, any>;
}

type DomEvents<El extends EventTarget> = CommonDomEventMethods<El> & {
  [EventName in Exclude<
    keyof GlobalEventHandlersEventMap,
    keyof CommonDomEventMethods<El>
  >]?: ElementEventHandler<TypedDomEvent<El, EventName>>;
};

export type OnDomEvents<El extends EventTarget> = {
  [EventName in keyof GlobalEventHandlersEventMap as `on${Capitalize<EventName>}`]?: ElementEventHandler<
    TypedDomEvent<El, EventName>
  >;
};

type PrimitivePropertyKeys<Element> = {
  [Key in keyof Element]-?: Element[Key] extends
    | string
    | number
    | boolean
    | null
    | undefined
    ? Key
    : never;
}[keyof Element];

export type PrimitiveElementProps<Element> = {
  [Key in PrimitivePropertyKeys<Element>]?:
    | Element[Key]
    | (() => Element[Key])
    | YieldableRenderCallback<Element[Key]>;
};

/** Native tags accepted by h(), including SVG children. */
export type ElementTagName =
  | keyof HTMLElementTagNameMap
  | keyof SVGElementTagNameMap;

type HostElementOf<Tag extends ElementTagName> =
  Tag extends keyof HTMLElementTagNameMap
    ? HTMLElementTagNameMap[Tag]
    : Tag extends keyof SVGElementTagNameMap
      ? SVGElementTagNameMap[Tag]
      : never;

type ElementPropsContext<
  Tag extends ElementTagName,
  El extends EventTarget = HostElementOf<Tag>,
> = DomEvents<El> &
  OnDomEvents<El> & {
    readonly class?: ClassValue;
    readonly style?: StyleValue;
    readonly attrs?: ElementAttributes;
    readonly [dataAttribute: `data-${string}`]: unknown;
    readonly [ariaAttribute: `aria-${string}`]: unknown;
  };

export type ElementProps<Tag extends ElementTagName> = PrimitiveElementProps<
  HostElementOf<Tag>
> &
  ElementPropsContext<Tag> & {
    readonly [property: string]: unknown;
  };

type HChildren<_Tag extends ElementTagName, PropsOrChildren, MaybeChildren> = (
  PropsOrChildren extends CraftNodeChildren ? PropsOrChildren : MaybeChildren
) extends infer Children extends CraftNodeChildren
  ? Children
  : never;

type HProps<PropsOrChildren> = PropsOrChildren extends object
  ? PropsOrChildren extends CraftNodeChildren
    ? Readonly<Record<never, never>>
    : PropsOrChildren
  : Readonly<Record<never, never>>;

type HElement<
  Tag extends ElementTagName,
  Props extends object,
  Children extends CraftNodeChildren,
> = ElementNode<
  CraftNodeDependencies<Props, Children>,
  Tag,
  Props,
  Children,
  undefined,
  string,
  CraftNodeChildrenHandledExceptionCodes<Children>,
  never
>;

/** `h('a', …)` follows the rule of `a(…)`: without an address, not a child. */
type HNode<
  Tag extends ElementTagName,
  Props extends object,
  Children extends CraftNodeChildren,
> = [Tag] extends ['a']
  ? HasHref<Props> extends true
    ? HElement<Tag, Props, Children>
    : CraftIncompleteLink<HElement<Tag, Props, Children>>
  : HElement<Tag, Props, Children>;

export function h<
  Tag extends ElementTagName,
  const PropsOrChildren extends
    | ElementPropsContext<Tag>
    | CraftNodeChildren = CraftNodeChildren,
  const MaybeChildren extends CraftNodeChildren = CraftNodeChildren,
>(
  tag: Tag,
  propsOrChildren?: PropsOrChildren,
  maybeChildren?: MaybeChildren,
): HNode<
  Tag,
  HProps<PropsOrChildren>,
  HChildren<Tag, PropsOrChildren, MaybeChildren>
> {
  const props = looksLikeChildren(propsOrChildren)
    ? {}
    : (propsOrChildren as ElementProps<Tag>);
  const children = looksLikeChildren(propsOrChildren)
    ? (propsOrChildren as CraftNodeChildren)
    : maybeChildren;

  const vnode = new ɵElementVNode(
    tag,
    props as Readonly<Record<string, unknown>>,
    children ?? [],
  );
  const phaseSource = (props as { readonly asyncPhase?: unknown } | undefined)
    ?.asyncPhase;
  if (phaseSource !== undefined && phaseSource !== null) {
    registerAsyncPhase(vnode, phaseSource);
  }
  return vnode as unknown as HNode<
    Tag,
    HProps<PropsOrChildren>,
    HChildren<Tag, PropsOrChildren, MaybeChildren>
  >;
}

/** The first argument of `customElement` is checked only when it is children. */
type RequireCaughtChildren<PropsOrChildren> =
  PropsOrChildren extends CraftNodeChildren
    ? RequireCaughtComponentExceptions<PropsOrChildren>
    : unknown;

/**
 * Creates a typed Craft node for a custom element or Web Component tag. The
 * node carries the dependencies and async sources of its children, like `h`.
 */
export function customElement<
  const PropsOrChildren extends
    | Readonly<Record<string, unknown>>
    | CraftNodeChildren = CraftNodeChildren,
  const MaybeChildren extends CraftNodeChildren = CraftNodeChildren,
>(
  tag: string,
  propsOrChildren?:
    | (PropsOrChildren & RequireCaughtChildren<NoInfer<PropsOrChildren>>)
    | null,
  maybeChildren?: MaybeChildren &
    RequireCaughtComponentExceptions<NoInfer<MaybeChildren>>,
): ElementNode<
  CraftNodeDependencies<
    HProps<PropsOrChildren>,
    HChildren<'div', PropsOrChildren, MaybeChildren>
  >,
  string,
  HProps<PropsOrChildren>,
  HChildren<'div', PropsOrChildren, MaybeChildren>,
  undefined,
  string,
  CraftNodeChildrenHandledExceptionCodes<
    HChildren<'div', PropsOrChildren, MaybeChildren>
  >,
  never
> {
  return h(
    tag as keyof HTMLElementTagNameMap,
    propsOrChildren as never,
    maybeChildren as never,
  ) as never;
}

function hNamed<
  Tag extends ElementTagName,
  const Name extends string,
  const Props extends object,
  const Children extends CraftNodeChildren,
>(
  tag: Tag,
  name: Name,
  props: Props | null,
  children?: Children,
): ElementNode<
  CraftNodeDependencies<Props, Children>,
  Tag,
  Props,
  Children,
  Name,
  string,
  CraftNodeChildrenHandledExceptionCodes<Children>,
  never
> {
  const node = h<Tag, Props & ElementPropsContext<Tag>, Children>(
    tag,
    props as Props & ElementPropsContext<Tag>,
    children,
  ) as unknown as ElementNode<
    CraftNodeDependencies<Props, Children>,
    Tag,
    Props,
    Children,
    Name,
    string,
    CraftNodeChildrenHandledExceptionCodes<Children>,
    never
  >;
  (node as { localName?: Name }).localName = name;
  return node;
}

export interface TagHelper<Tag extends ElementTagName> {
  <const Children extends CraftNodeChildren = CraftNodeChildren>(
    children?: Children &
      CraftNodeChildren &
      RequireCaughtComponentExceptions<NoInfer<Children>>,
  ): ElementNode<
    CraftNodeChildrenDependencies<Children>,
    Tag,
    Record<never, never>,
    Children,
    string | undefined,
    string,
    CraftNodeChildrenHandledExceptionCodes<Children>,
    never
  >;
  <
    const Props extends ElementPropsContext<Tag>,
    const Children extends CraftNodeChildren = CraftNodeChildren,
  >(
    props: Props | null,
    children?: Children &
      CraftNodeChildren &
      RequireCaughtComponentExceptions<NoInfer<Children>>,
  ): ElementNode<
    CraftNodeDependencies<NoInfer<Props>, NoInfer<Children>>,
    Tag,
    NoInfer<Props>,
    NoInfer<Children>,
    string | undefined,
    string,
    CraftNodeChildrenHandledExceptionCodes<NoInfer<Children>>,
    never
  >;
  <const Name extends string, const Props extends ElementPropsContext<Tag>>(
    name: Name,
    props: Props | null,
  ): ElementNode<
    CraftNodeDependencies<NoInfer<Props>, readonly []>,
    Tag,
    NoInfer<Props>,
    readonly [],
    Name,
    string,
    CraftNodeChildrenHandledExceptionCodes<readonly []>,
    never
  >;
  <
    const Name extends string,
    const Props extends ElementPropsContext<Tag>,
    const Children extends CraftNodeChildren,
  >(
    name: Name,
    props: Props | null,
    children: Children &
      CraftNodeChildren &
      RequireCaughtComponentExceptions<NoInfer<Children>>,
  ): ElementNode<
    CraftNodeDependencies<NoInfer<Props>, Children>,
    Tag,
    NoInfer<Props>,
    Children,
    Name,
    string,
    CraftNodeChildrenHandledExceptionCodes<Children>,
    never
  >;
}

function tagHelper<Tag extends ElementTagName>(tag: Tag): TagHelper<Tag> {
  return ((
    first?: string | ElementPropsContext<Tag> | CraftNodeChildren | null,
    second?: ElementPropsContext<Tag> | CraftNodeChildren | null,
    third?: CraftNodeChildren,
  ) => {
    if (
      typeof first === 'string' &&
      (second === null ||
        (typeof second === 'object' &&
          !Array.isArray(second) &&
          !('kind' in second)))
    ) {
      return hNamed(tag, first, second, third);
    }

    return h<Tag, never, never>(tag, first as never, second as never);
  }) as unknown as TagHelper<Tag>;
}

export type TextInputTypes =
  | 'text'
  | 'search'
  | 'email'
  | 'password'
  | 'tel'
  | 'url'
  | 'color'
  | 'hidden'
  | 'submit'
  | 'button'
  | 'reset'
  | 'image';

export type NumericInputTypes = 'number' | 'range';
type TemporalInputTypes = 'date' | 'time' | 'datetime-local' | 'month' | 'week';

type RestrictedInputElement<
  Type extends string,
  Omitted extends keyof HTMLInputElement,
  Extra extends object = {},
> = Omit<HTMLInputElement, Omitted | 'type'> & {
  type: Type;
} & Extra;

export type TextInputElement = RestrictedInputElement<
  TextInputTypes,
  'checked' | 'files' | 'indeterminate'
>;
export type CheckboxInputElement = RestrictedInputElement<
  'checkbox',
  'files' | 'valueAsNumber' | 'valueAsDate'
>;
type RadioInputElement = RestrictedInputElement<
  'radio',
  'files' | 'valueAsNumber' | 'valueAsDate' | 'indeterminate'
>;
type FileInputElement = RestrictedInputElement<
  'file',
  'checked' | 'indeterminate' | 'valueAsNumber' | 'valueAsDate',
  { files: FileList }
>;
export type NumericInputElement = RestrictedInputElement<
  NumericInputTypes,
  'checked' | 'files' | 'indeterminate' | 'valueAsDate'
>;
type TemporalInputElement = RestrictedInputElement<
  TemporalInputTypes,
  'checked' | 'files' | 'indeterminate'
>;

type InputElementForType<Type> = Type extends 'checkbox'
  ? CheckboxInputElement
  : Type extends 'radio'
    ? RadioInputElement
    : Type extends 'file'
      ? FileInputElement
      : Type extends NumericInputTypes
        ? NumericInputElement
        : Type extends TemporalInputTypes
          ? TemporalInputElement
          : Type extends TextInputTypes
            ? TextInputElement
            : HTMLInputElement;

export type LoosePrimitiveProps<El> = {
  [K in PrimitivePropertyKeys<El>]?:
    | El[K]
    | (() => El[K])
    | YieldableRenderCallback<El[K]>
    | object;
};

type InputTypeArg = string | (() => string) | YieldableRenderCallback<string>;

export type InputCallProps<T extends InputTypeArg> = Omit<
  LoosePrimitiveProps<InputElementForType<T>>,
  'type'
> &
  ElementPropsContext<'input', InputElementForType<T>> & {
    readonly type?: T;
  };

export type InputNode<
  Props extends object,
  Children extends CraftNodeChildren,
  Name extends string | undefined = string | undefined,
> = ElementNode<
  CraftNodeDependencies<Props, Children>,
  'input',
  NoInfer<Props>,
  Children,
  Name,
  string,
  CraftNodeChildrenHandledExceptionCodes<Children>,
  never
>;

/**
 * Infers `Props` from an argument without adding anything to what it accepts:
 * TypeScript infers into both branches, and the resolved one is `unknown`. The
 * attributes therefore stay checked, and completed, by `InputCallProps` alone.
 */
type InferredFrom<Props> = [Props] extends [never] ? Props : unknown;

/**
 * The attributes received, whichever position they came in. Without a name,
 * `Name` is inferred as `string | undefined`: both positions then count, and the
 * one left out is `{}`.
 */
type ReceivedInputProps<Name, Unnamed extends object, Named extends object> = [
  Name,
] extends [string]
  ? Named
  : [keyof HProps<Named>] extends [never]
    ? HProps<Unnamed>
    : HProps<Unnamed> & HProps<Named>;

export interface InputTagHelper {
  <
    const T extends InputTypeArg = 'text',
    const Name extends string | undefined = undefined,
    const Unnamed extends object = {},
    const Named extends object = {},
  >(
    first?:
      | (InputCallProps<T> & InferredFrom<Unnamed>)
      | Name
      | CraftNodeChildren
      | null,
    second?: Name extends string
      ? (InputCallProps<T> & InferredFrom<Named>) | null
      : CraftNodeChildren,
    third?: CraftNodeChildren,
  ): InputNode<
    NoInfer<ReceivedInputProps<Name, Unnamed, Named>>,
    Name extends string ? readonly [] : CraftNodeChildren,
    Name
  >;
}

type AltValue = string | (() => string) | YieldableRenderCallback<string>;

type WithRequiredAlt<Tag extends 'img' | 'area', Props extends object> = Props &
  ElementPropsContext<Tag> & {
    readonly alt: AltValue;
  };

/**
 * `img` / `area` must declare `alt` at the type level — including `''` for
 * decorative images. There is no children-only overload: a missing `alt` is a
 * compile error, not an Oxlint opt-out.
 */
export interface RequiredAltTagHelper<Tag extends 'img' | 'area'> {
  <
    const Props extends object,
    const Children extends CraftNodeChildren = CraftNodeChildren,
  >(
    props: WithRequiredAlt<Tag, Props>,
    children?: Children &
      CraftNodeChildren &
      RequireCaughtComponentExceptions<NoInfer<Children>>,
  ): ElementNode<
    CraftNodeDependencies<NoInfer<Props>, NoInfer<Children>>,
    Tag,
    NoInfer<Props>,
    NoInfer<Children>,
    string | undefined,
    string,
    CraftNodeChildrenHandledExceptionCodes<NoInfer<Children>>,
    never
  >;
  <const Name extends string, const Props extends object>(
    name: Name,
    props: WithRequiredAlt<Tag, Props>,
  ): ElementNode<
    CraftNodeDependencies<NoInfer<Props>, readonly []>,
    Tag,
    NoInfer<Props>,
    readonly [],
    Name,
    string,
    CraftNodeChildrenHandledExceptionCodes<readonly []>,
    never
  >;
  <
    const Name extends string,
    const Props extends object,
    const Children extends CraftNodeChildren,
  >(
    name: Name,
    props: WithRequiredAlt<Tag, Props>,
    children: Children &
      CraftNodeChildren &
      RequireCaughtComponentExceptions<NoInfer<Children>>,
  ): ElementNode<
    CraftNodeDependencies<NoInfer<Props>, Children>,
    Tag,
    NoInfer<Props>,
    Children,
    Name,
    string,
    CraftNodeChildrenHandledExceptionCodes<Children>,
    never
  >;
}

type AnchorProps = ElementPropsContext<'a'> & {
  /**
   * What the link gives to its navigation: an object, or the function or the
   * generator that reads it. `null` while it is not known: the link then leads
   * nowhere.
   */
  readonly data?: object;
  /** The address of a link is its `href`, where the types see it. */
  readonly attrs?: {
    readonly href?: 'Write href beside attrs: the types must see the address of a link';
  };
};

/** Whether every form of the props has an address: `undefined` is none. */
type HasHref<Props> = [
  Props extends { readonly href: infer Href }
    ? Extract<Href, undefined>
    : Props,
] extends [never]
  ? true
  : false;

/**
 * `data: undefined` written as is, no service will ever give this data; and a
 * reader that waits for an argument.
 */
type WrittenDataCheck<Props> = Props extends { readonly data: undefined }
  ? {
      readonly ERROR_this_link_gives_no_data: 'Remove data, or read it from a service: data: Service.field';
    }
  : Props extends { readonly data?: infer Source }
    ? [ReaderWithArgument<Source>] extends [never]
      ? unknown
      : {
          readonly data?: 'The link calls this function without argument. Fix: data: () => read(row)';
        }
    : unknown;

/** A function the link cannot call: it needs what nobody gives it. */
type ReaderWithArgument<Source> = Source extends (...args: never[]) => unknown
  ? Source extends () => unknown
    ? never
    : Source
  : never;

/**
 * What a named link gives to the route: what `data` is, or returns. A link that
 * may have no `data` gives `{}` then, like one written without it.
 */
type NavigationDataOf<Props> = Props extends unknown
  ? 'data' extends keyof Props
    ? LinkDataFrom<Props['data']>
    : {}
  : never;

type LinkDataFrom<Source> = Source extends (...args: never[]) => infer Result
  ? NonNullable<
      Result extends Generator<unknown, infer Returned, never>
        ? Returned
        : Result
    >
  : object extends Source
    ? {}
    : Source extends undefined
      ? {}
      : NonNullable<Source>;

/** With an `href`, the name is only a name; without one, it is a navigation. */
type NamedLinkNeed<Name extends string, Props> =
  HasHref<Props> extends true
    ? never
    : CraftNavigationNeedMap<Name, NavigationDataOf<Props>>;

/** The node, once the directive is on it. */
type PipedLink<Node, Directive extends LinkDirective> =
  Node extends ElementNode<
    infer Dependencies,
    infer Tag,
    infer Props,
    infer Children,
    infer LocalName,
    infer Exceptions,
    infer _Handled,
    infer FieldExceptions,
    infer PendingSources,
    infer SettledExceptions
  >
    ? PipedCraftNodeDirective<
        Dependencies,
        Exceptions,
        FieldExceptions,
        Directive,
        PendingSources,
        SettledExceptions,
        EmptyChannels,
        Tag,
        Props,
        Children,
        LocalName
      >
    : never;

type LinkDirective = AppliedCraftNodeDirective['directive'];

/**
 * A link that cannot be a child yet. `.pipe(CraftRouterLink(…))` completes it;
 * any other directive leaves it incomplete.
 */
export interface CraftIncompleteLink<Node> {
  readonly ERROR_this_link_leads_nowhere: "Name its navigation, a('back', …), or give it an href, a({ href: '…' }, …)";
  readonly pipe: <Directive extends LinkDirective>(
    directive: Directive,
  ) => keyof CraftLinkAddressCarrier extends keyof Directive
    ? PipedLink<Node, Directive>
    : CraftIncompleteLink<PipedLink<Node, Directive>>;
}

type AnchorNode<
  Props extends object,
  Children extends CraftNodeChildren,
  Name extends string | undefined,
  Need extends object = never,
> = ElementNode<
  CraftNodeDependencies<Props, Children> | Need,
  'a',
  Props,
  Children,
  Name,
  string,
  CraftNodeChildrenHandledExceptionCodes<Children>,
  never
>;

/**
 * A link says where it leads in one of two ways:
 *
 * - `a('back', …)` names its navigation, which the route answers in
 *   `handleNavigations`, with what `data` gives;
 * - `a({ href: 'https://…' }, …)` leaves the application, or goes to an anchor
 *   of the page. A name given beside an `href` only names the link.
 */
export interface AnchorTagHelper {
  <const Children extends CraftNodeChildren = CraftNodeChildren>(
    children?: Children &
      CraftNodeChildren &
      RequireCaughtComponentExceptions<NoInfer<Children>>,
  ): CraftIncompleteLink<
    AnchorNode<Record<never, never>, Children, string | undefined>
  >;
  <
    const Props extends AnchorProps,
    const Children extends CraftNodeChildren = CraftNodeChildren,
  >(
    props: Props | null,
    children?: Children &
      CraftNodeChildren &
      RequireCaughtComponentExceptions<NoInfer<Children>>,
  ): HasHref<Props> extends true
    ? AnchorNode<NoInfer<Props>, Children, string | undefined>
    : CraftIncompleteLink<
        AnchorNode<NoInfer<Props>, Children, string | undefined>
      >;
  <const Name extends string, const Props extends AnchorProps>(
    name: Name,
    props: (Props & WrittenDataCheck<NoInfer<Props>>) | null,
  ): AnchorNode<
    NoInfer<Props>,
    readonly [],
    Name,
    NamedLinkNeed<Name, NoInfer<Props>>
  >;
  <
    const Name extends string,
    const Props extends AnchorProps,
    const Children extends CraftNodeChildren,
  >(
    name: Name,
    props: (Props & WrittenDataCheck<NoInfer<Props>>) | null,
    children: Children &
      CraftNodeChildren &
      RequireCaughtComponentExceptions<NoInfer<Children>>,
  ): AnchorNode<
    NoInfer<Props>,
    Children,
    Name,
    NamedLinkNeed<Name, NoInfer<Props>>
  >;
}

/** Whether what follows a string is its props: the string is then a name. */
function isNamedLinkProps(
  second: unknown,
): second is { readonly data?: object; readonly href?: unknown } | null {
  return (
    second === null ||
    (typeof second === 'object' &&
      !Array.isArray(second) &&
      !('kind' in second))
  );
}

function anchorHelper(anchor: TagHelper<'a'>): AnchorTagHelper;
function anchorHelper(anchor: TagHelper<'a'>): object {
  return (
    first?: string | AnchorProps | CraftNodeChildren | null,
    // `unknown`: its narrowed type would cost every program that has a link.
    second?: unknown,
    third?: CraftNodeChildren,
  ) => {
    if (typeof first !== 'string' || !isNamedLinkProps(second)) {
      return anchor(first as never, second as never);
    }
    const { data, ...props } = second ?? {};
    const link = anchor(first, props, third as never);
    return props.href === undefined
      ? link.pipe(ɵcraftNamedLink(first, data))
      : link;
  };
}

// Pure: an application that has no link leaves the router out of its bundle.
export const a = /* @__PURE__ */ anchorHelper(/* @__PURE__ */ tagHelper('a'));
export const article = tagHelper('article');
export const aside = tagHelper('aside');
export const button = tagHelper('button');
export const div = tagHelper('div');
export const footer = tagHelper('footer');
export const form = tagHelper('form');
export const h1 = tagHelper('h1');
export const h2 = tagHelper('h2');
export const h3 = tagHelper('h3');
export const h4 = tagHelper('h4');
export const h5 = tagHelper('h5');
export const h6 = tagHelper('h6');
export const header = tagHelper('header');
export const i = tagHelper('i');
export const img = tagHelper('img') as RequiredAltTagHelper<'img'>;
export const input = tagHelper('input') as unknown as InputTagHelper;
export const label = tagHelper('label');
export const li = tagHelper('li');
export const main = tagHelper('main');
export const nav = tagHelper('nav');
export const ol = tagHelper('ol');
export const option = tagHelper('option');
export const p = tagHelper('p');
export const pre = tagHelper('pre');
export const section = tagHelper('section');
export const select = tagHelper('select');
export const small = tagHelper('small');
export const span = tagHelper('span');
export const strong = tagHelper('strong');
export const textarea = tagHelper('textarea');
export const ul = tagHelper('ul');
export const dialog = tagHelper('dialog');
export const fieldset = tagHelper('fieldset');
export const legend = tagHelper('legend');
export const table = tagHelper('table');
export const thead = tagHelper('thead');
export const tbody = tagHelper('tbody');
export const tr = tagHelper('tr');
export const th = tagHelper('th');
export const td = tagHelper('td');
export const caption = tagHelper('caption');
export const canvas = tagHelper('canvas');
export const video = tagHelper('video');
export const source = tagHelper('source');
export const kbd = tagHelper('kbd');
/** A disclosure, for detail that has to be there and does not have to be read. */
export const details = tagHelper('details');
export const summary = tagHelper('summary');
export const figure = tagHelper('figure');
export const figcaption = tagHelper('figcaption');
export const iframe = tagHelper('iframe');
export const area = tagHelper('area') as RequiredAltTagHelper<'area'>;
/** SVG elements inherit their namespace from their rendered parent. */
export const svg = tagHelper('svg');
export const path = tagHelper('path');
export const circle = tagHelper('circle');
export const ellipse = tagHelper('ellipse');
export const g = tagHelper('g');
export const line = tagHelper('line');
export const polygon = tagHelper('polygon');
export const polyline = tagHelper('polyline');
export const rect = tagHelper('rect');
export const defs = tagHelper('defs');
export const use = tagHelper('use');
export const foreignObject = tagHelper('foreignObject');
export const linearGradient = tagHelper('linearGradient');
export const stop = tagHelper('stop');
export const tspan = tagHelper('tspan');
/** The SVG `<text>` element, named so that `text` stays free for variables. */
export const svgText = tagHelper('text');
