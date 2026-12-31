import type {
  AnyCraftException,
  ComponentDepsCarrier,
  ComponentExceptionsCarrier,
  CraftComponentDependencies,
  CraftServiceProvider,
  SealComponentDependencies,
  SealDependencyMap,
  UnknownComponentDependencies,
  ExtractCraftGenExceptions,
  ResolveGeneratorResult,
  Yieldable,
  YieldableMethod,
  NamedYieldableValue,
  CatchTagExhaustiveCodesCheck,
  CraftRegistrationTarget,
  CraftNodeDirectiveMount,
  CRAFT_FIELD_VALIDATION_CASES,
  CraftFieldValidationCasesCarrier,
  ReactiveReadRequest,
  DEEP_YIELDABLE,
  YIELDABLE_DEPENDENCY,
  YieldableReactiveValue,
} from '@craft-ts/core';
import { CRAFT_SERVICE_PROVIDER_BRAND } from '@craft-ts/core';
import type { CraftServiceTransform, ProvidersOperator } from '@craft-ts/core';
import type {
  CraftChannels,
  EmptyChannels,
  REACTIVE_VALUE_TYPE,
  YIELDABLE_VALUE,
} from '@craft-ts/core';
import type { ɵRAW_REACTIVE_VALUE as RAW_REACTIVE_VALUE } from '@craft-ts/core/internal';
import type { HostProps } from './hyperscript';
import type { StaticLocatorCriteria } from './locator';
import type {
  CraftNodeChildren,
  CraftNodeChildrenDependencies,
  CraftNodeChildrenAsyncSources,
  CraftNodeChildrenPendingSources,
  DuplicateHandledAmong,
  CraftNodeChildrenHeadingNeed,
  CraftNodeChildrenSettledExceptions,
  CraftNodeChildrenExceptions,
  CraftNodeChildrenFieldExceptions,
  CraftNodeChildrenRawFieldExceptions,
  CraftNodeChildrenHandledExceptionCodes,
  CraftNodeDepsCarrier,
  ComponentNode,
  ComponentTemplateChannels,
  ComponentCallHandlerFailures,
  ContentDependenciesFromProps,
  CraftTextValue,
  ElementNodeBase,
} from './render/vnode';
import type {
  FieldErrorDirective,
  FieldErrorExhaustiveCheck,
  FieldErrorPartialCheck,
  FieldErrorOptions,
  FieldExceptionHandlerFieldExceptions,
  FieldExceptionHandlerChildren,
  FieldExceptionHandlers,
  ResidualFieldValidationCases,
  ResidualFieldValidationCasesByIdentity,
  FieldValidationHandledIdentitiesOf,
  UnhandledFieldValidationCases,
} from './field-error-node';

export type CraftProvider = unknown;
type HostReader<T> = () => T;
type HostSignal<T> = HostReader<T> &
  Omit<
    YieldableReactiveValue<T, string>,
    | typeof RAW_REACTIVE_VALUE
    | typeof REACTIVE_VALUE_TYPE
    | typeof YIELDABLE_VALUE
  >;

declare const INPUT_BRAND: unique symbol;
declare const OUTPUT_BRAND: unique symbol;
declare const TEMPLATE_METHOD_USE: unique symbol;
declare const COMPONENT_TEMPLATE_NAME: unique symbol;
declare const COMPONENT_INITIALIZATION_EXCEPTIONS: unique symbol;
declare const COMPONENT_FIELD_EXCEPTIONS: unique symbol;
declare const COMPONENT_OPERATOR_PROVIDERS: unique symbol;
declare const COMPONENT_OPERATOR_BRANCHES: unique symbol;
declare const COMPONENT_OPERATOR_CODES: unique symbol;
export const CONTENT_OUTPUT = Symbol('craft-content-output');
export const CONTENT_REQUIREMENT = Symbol('craft-content-requirement');
export const CONTENT_RENDERABLE = Symbol('craft-content-renderable');
// Registered globally: core has to recognise projected content to keep its
// hands off it when it crosses a service input.
export const CONTENT_DECLARATION_CONTEXT = Symbol.for(
  'craft-content-declaration-context',
);
export const CRAFT_TEMPLATE = Symbol('craft-template');

/** Type-only carrier for exceptions raised while evaluating a component input. */
export declare const CRAFT_INPUT_EXCEPTIONS: unique symbol;

export type CraftInputExceptionsCarrier<Exceptions extends string = string> = {
  readonly [CRAFT_INPUT_EXCEPTIONS]?: Exceptions;
};

// `keyof (A | B)` keeps only keys common to every member. A translator can
// therefore carry `{}` for most messages and a dependency map for one message;
// distribute before checking so the callable translator remains projected as-is.
type DependencyKeys<Dependencies> = Dependencies extends unknown
  ? keyof Dependencies
  : never;

type HasComponentDependencies<Value> =
  Value extends ComponentDepsCarrier<infer Dependencies extends object>
    ? [DependencyKeys<Dependencies>] extends [never]
      ? false
      : true
    : false;

/**
 * A component input is a yieldable reader.
 *
 * Inputs deliberately use the same read contract as Craft primitives: callers
 * can pass a primitive reader directly and component logic/templates consume
 * it with `yield* input()`. Its reactive-read contract is also accepted by
 * CraftServiceInput<T> when passed through a provider's configuration.
 */
export type Input<T> = Yieldable<[], T, ReactiveReadRequest<T>> & InputBrand<T>;

/**
 * The brands of {@link Input} and {@link Output}. Interfaces, so the declaration
 * file of a library built on Craft names them instead of spelling out their
 * `unique symbol` keys, which no other package can reference.
 */
export interface InputBrand<T> {
  readonly [INPUT_BRAND]?: T;
}

export type Output<Handler extends (...args: any[]) => unknown> = Handler &
  OutputBrand<Handler>;

/** See {@link InputBrand}. */
export interface OutputBrand<Handler> {
  readonly [OUTPUT_BRAND]: Handler;
}

/** A callback that a Craft template may delegate with `yield*`. */
export type YieldableTemplateCallback<
  Args extends unknown[] = unknown[],
  Result = unknown,
  Yielded = unknown,
  ContextMethod extends string = never,
> = (
  ...args: Args
) => Generator<Yielded | TemplateMethodUse<ContextMethod>, Result, unknown>;

export interface TemplateMethodUse<ContextMethod extends string> {
  readonly [TEMPLATE_METHOD_USE]: ContextMethod;
}

/**
 * Projects branded Craft methods and outputs to generator callbacks only while
 * a template is type-checked. Inputs already use the generator reader
 * contract, while ordinary render-time functions stay unchanged.
 */
type ContextPathKey<
  Prefix extends string,
  Key extends PropertyKey,
> = Key extends string | number
  ? Prefix extends ''
    ? `${Key}`
    : `${Prefix}.${Key}`
  : Prefix;

type ProjectTemplateObject<
  Value extends object,
  ContextMethod extends string,
> = {
  [Key in keyof Value as Key extends typeof YIELDABLE_VALUE
    ? never
    : Key extends typeof RAW_REACTIVE_VALUE
      ? never
      : Key extends typeof REACTIVE_VALUE_TYPE
        ? never
        : Key extends typeof YIELDABLE_DEPENDENCY
          ? never
          : Key extends typeof DEEP_YIELDABLE
            ? never
            : Key extends '__craftDeepYieldable'
              ? never
              : Key]: Key extends typeof CRAFT_FIELD_VALIDATION_CASES
    ? Value[Key]
    : ProjectTemplateValue<Value[Key], ContextPathKey<ContextMethod, Key>>;
};

type ProjectTemplateSignalProperties<
  Value extends object,
  ContextMethod extends string,
> = {
  [Key in keyof Value as Key extends typeof YIELDABLE_VALUE
    ? never
    : Key extends typeof REACTIVE_VALUE_TYPE
      ? never
      : Key extends keyof HostSignal<any>
        ? never
        : Key]: ProjectTemplateValue<
    Value[Key],
    ContextPathKey<ContextMethod, Key>
  >;
};

// Brand-only check: `Value extends RenderableContent` expands CraftNodeChildren
// and cycles back here through component nodes (TS2456).
type ProjectTemplateValue<Value, ContextMethod extends string> = Value extends {
  readonly [CONTENT_RENDERABLE]: true;
}
  ? Value
  : Value extends (...args: any[]) => infer Result
    ? HasComponentDependencies<Value> extends true
      ? Value
      : ProjectTemplateValueWithoutComponentDeps<Value, ContextMethod>
    : ProjectTemplateValueWithoutComponentDeps<Value, ContextMethod>;

type ProjectTemplateValueWithoutComponentDeps<
  Value,
  ContextMethod extends string,
> = Value extends {
  readonly [CONTENT_RENDERABLE]: true;
}
  ? Value
  : Value extends { readonly kind: 'component' }
    ? Value
    : Value extends { readonly __craftDeepYieldable: true }
      ? ProjectTemplateDeepYieldableValue<Value, ContextMethod>
      : Value extends {
            readonly [REACTIVE_VALUE_TYPE]: infer ReactiveState;
          }
        ? YieldableTemplateCallback<
            [],
            ReactiveState,
            ReactiveReadRequest<ReactiveState>,
            ContextMethod
          > & {
            readonly [YIELDABLE_VALUE]: ContextMethod;
          } & ProjectTemplateObject<Value & object, ContextMethod>
        : Value extends YieldableMethod<infer Args, infer Result, infer Yielded>
          ? Value extends NamedYieldableValue<
              infer _Name extends string,
              infer _Value
            >
            ? NamedYieldableValue<
                ContextMethod,
                YieldableTemplateCallback<Args, Result, Yielded, ContextMethod>
              >
            : YieldableTemplateCallback<Args, Result, Yielded, ContextMethod>
          : Value extends NamedYieldableValue<
                infer _Name extends string,
                infer _Value
              >
            ? Value extends HostSignal<infer State>
              ? NamedYieldableValue<
                  ContextMethod,
                  () => State & TemplateMethodUse<ContextMethod>
                > &
                  ProjectTemplateSignalProperties<Value & object, ContextMethod>
              : Value extends object
                ? ProjectTemplateObject<Value & object, ContextMethod>
                : Value
            : Value extends {
                  readonly [OUTPUT_BRAND]: infer Handler extends (
                    ...args: any[]
                  ) => unknown;
                }
              ? YieldableTemplateCallback<
                  Parameters<Handler>,
                  ReturnType<Handler>,
                  unknown,
                  ContextMethod
                >
              : Value extends HostSignal<infer State>
                ? NamedYieldableValue<
                    ContextMethod,
                    () => State & TemplateMethodUse<ContextMethod>
                  > &
                    ProjectTemplateObject<Value, ContextMethod>
                : Value extends readonly (infer Item)[]
                  ? readonly ProjectTemplateValue<Item, ContextMethod>[]
                  : Value extends (
                        ...args: infer Args
                      ) => Generator<infer Yielded, infer Result, any>
                    ? (
                        ...args: Args
                      ) => Generator<
                        Yielded | TemplateMethodUse<ContextMethod>,
                        Result,
                        unknown
                      >
                    : Value extends (...args: infer Args) => infer Result
                      ? ((
                          ...args: Args
                        ) => ProjectTemplateValue<Result, ContextMethod>) &
                          ProjectTemplateObject<Value & object, ContextMethod>
                      : Value extends object
                        ? ProjectTemplateObject<Value, ContextMethod>
                        : Value;

// A deep-yieldable reader is an intersection of two call signatures (the
// generator reader and the raw host signal). Inferring `Generator<…>` from it
// picks the signal one and collapses both channels to `unknown`, so the value
// type is read from the `REACTIVE_VALUE_TYPE` carrier instead — the same
// carrier the non-deep reactive branch above uses.
type ProjectTemplateDeepYieldableValue<Value, ContextMethod extends string> = {
  readonly __craftDeepYieldable: true;
} & (Value extends {
  readonly [REACTIVE_VALUE_TYPE]: infer ReactiveState;
}
  ? YieldableTemplateCallback<
      [],
      ReactiveState,
      ReactiveReadRequest<ReactiveState>,
      ContextMethod
    > &
      ProjectTemplateObject<Value & object, ContextMethod>
  : Value extends (
        ...args: infer Args
      ) => Generator<infer Yielded, infer Result, any>
    ? ((
        ...args: Args
      ) => Generator<
        Yielded | TemplateMethodUse<ContextMethod>,
        Result,
        unknown
      >) &
        ProjectTemplateObject<Value & object, ContextMethod>
    : ProjectTemplateObject<Value & object, ContextMethod>);

type DirectTemplateContextMethod<Context> =
  Context extends NamedYieldableValue<infer Name extends string, any>
    ? Name
    : '';

export type YieldableTemplateContext<Context> = Context extends {
  readonly [REACTIVE_VALUE_TYPE]: unknown;
}
  ? ProjectTemplateValue<Context, DirectTemplateContextMethod<Context>>
  : {
      [Key in keyof Context]: ProjectTemplateValue<
        Context[Key],
        ContextPathKey<'', Key>
      >;
    };

/** Public call-site shape of an {@link Input}. */
export type InputValue<T> = Yieldable<[], T>;

/** A lazily evaluated, declaration-context-preserving piece of Craft content. */
export type RenderableContent<
  Output extends CraftNodeChildren = CraftNodeChildren,
> = (() => Output) &
  CraftNodeDepsCarrier<CraftNodeChildrenDependencies<Output>> &
  RenderableContentBrand;

/** The mark of {@link RenderableContent}; named for declaration files. */
export interface RenderableContentBrand {
  readonly [CONTENT_RENDERABLE]: true;
}

export type ContentSlot<Output extends CraftNodeChildren = CraftNodeChildren> =
  RenderableContent<Output>;

export type ContentRequirement = {
  readonly selector: ContentSelector;
};

/** A content slot whose DOM shape is checked at each component call site. */
export type RequiredContent<Requirement extends ContentRequirement> =
  RenderableContent & { readonly [CONTENT_REQUIREMENT]: Requirement };

/** Contraintes DOM statiques qu'un fragment projeté doit satisfaire. */
export type ContentSelector = {
  readonly tag?: keyof HTMLElementTagNameMap;
  readonly class?: string;
  readonly [dataAttribute: `data-${string}`]: string | undefined;
  readonly [ariaAttribute: `aria-${string}`]: string | undefined;
};

export type ContentSelectorCondition = ContentRequirement;

/** A reusable, parameterized Craft fragment. */
export interface CraftTemplate<
  Context,
  Output extends CraftNodeChildren = CraftNodeChildren,
> extends CraftNodeDepsCarrier<CraftNodeChildrenDependencies<Output>> {
  (context: Context): Output;
  readonly [CRAFT_TEMPLATE]: true;
}

/**
 * Contrats DOM vérifiés statiquement chez l'appelant. Le type est volontairement
 * structurel : `content(...)` ne connaît pas le slot consommateur.
 */
export type ContentRequirementOf<Value> = Value extends {
  readonly [CONTENT_REQUIREMENT]: infer Requirement extends ContentRequirement;
}
  ? Requirement
  : never;

type SlotOutput<Value> = Value extends (...args: any[]) => infer Output
  ? Output
  : never;

/** Dependencies declared by the renderers stored in a slot map. */
export type ContentDependencies<Slots extends object> =
  CraftNodeChildrenDependencies<SlotOutput<NonNullable<Slots[keyof Slots]>>>;

/**
 * A template may be either a direct renderer or an internal generator adapter.
 * Public craftComponent templates are narrowed by ValidDirectComponentTemplate.
 */
export type ComponentFactory = (...args: any[]) => any;

/**
 * The children a template renders, whether it is a generator or not.
 *
 * Read from the generator's own return type rather than through `Awaited` and
 * `ResolveGeneratorResult`: a node tree is a deep recursive type, and walking it
 * twice more is what tips the checker into giving up on it.
 */
export type TemplateChildren<Template> = Template extends (
  ...args: any[]
) => infer Output
  ? Output extends Generator<any, infer Children, any>
    ? Children
    : Output
  : never;

/**
 * What a template returns once its generator is driven.
 *
 * Kept under the historical name because every consumer reads it as "the value
 * the component function produced".
 */
export type FactoryContext<Factory extends ComponentFactory> = Awaited<
  ResolveGeneratorResult<ReturnType<Factory>>
>;

type DirectComponentLogicFieldExceptions<Value> = 0 extends 1 & Value
  ? never
  : Value extends CraftFieldValidationCasesCarrier<infer Cases>
    ? unknown extends Cases
      ? never
      : Cases
    : never;

/** Typed field-validation cases exposed by a component logic factory. */
export type ComponentLogicFieldExceptions<Context> =
  | DirectComponentLogicFieldExceptions<Context>
  | (Context extends (...args: any[]) => any
      ? never
      : Context extends object
        ? {
            [Key in keyof Context]: DirectComponentLogicFieldExceptions<
              Context[Key]
            >;
          }[keyof Context]
        : never);

type ComponentTemplateFieldExceptions<Template> = Template extends (
  ...args: any[]
) => any
  ? CraftNodeChildrenRawFieldExceptions<TemplateChildren<Template>>
  : never;

/**
 * The values the services a template yields resolve to.
 *
 * Read structurally from the yield request's own resolver so this layer stays
 * ignorant of how core shapes a service request.
 */
export type TemplateServiceOutputs<Template> = Template extends (
  ...args: any[]
) => infer Output
  ? Output extends Generator<infer Yielded, any, any>
    ? Yielded extends { readonly resolve: (...args: any[]) => infer Result }
      ? Result
      : never
    : never
  : never;

export type ComponentResidualFieldExceptions<Factory, Template> = 0 extends 1 &
  Factory
  ? any
  : 0 extends 1 & Template
    ? any
    : Factory extends ComponentFactory
      ? Template extends (...args: any[]) => any
        ?
            | ResidualFieldValidationCasesByIdentity<
                ComponentLogicFieldExceptions<TemplateServiceOutputs<Template>>,
                FieldValidationHandledIdentitiesOf<
                  ComponentTemplateFieldExceptions<Template>
                >
              >
            | UnhandledFieldValidationCases<
                ComponentTemplateFieldExceptions<Template>
              >
        : never
      : never;

export type FactoryYielded<Factory extends ComponentFactory> =
  ReturnType<Factory> extends Generator<infer Yielded, any, any>
    ? Yielded
    : never;

/**
 * A `yield*` of an `any` value types every yield of the template `any`: the
 * services read beside it are lost, and the route check asks for no provider.
 */
export type ValidFactoryYields<Factory> = Factory extends (
  ...args: never[]
) => infer Result
  ? // A template that only throws returns `never`: nothing to distribute over.
    [Result] extends [never]
    ? unknown
    : 0 extends 1 & Result
      ? unknown
      : Result extends Generator<infer Yielded, unknown, never>
        ? // Double test: while `Yielded` is a type parameter, TypeScript drops
          // the refusal branch of `… extends never`, so a generic helper
          // compiles. A single `0 extends 1 & Yielded ? message : unknown`
          // refuses it.
          (
            [0 extends 1 & Yielded ? true : never] extends [never]
              ? true
              : never
          ) extends never
          ? {
              readonly ERROR_untyped_yield: 'This generator yields `any` (a `yield*` of an `any` value, or a `Generator<any, …>` annotation), which hides the services it needs, so their providers are never asked for. Type the value delegated to, or what the annotation yields.';
            }
          : unknown
        : unknown
  : unknown;

/** A component template may be a direct renderer or generator adapter. */
export type ComponentTemplate<
  Output extends CraftNodeChildren = CraftNodeChildren,
> = (...args: any[]) => Output | Generator<any, Output, any>;

/** Shape the interpreter drives: inputs as an array, host props aside. */
export type RuntimeComponentTemplate = (
  args: readonly unknown[],
  hostProps?: HostProps,
) => CraftNodeChildren | Generator<any, CraftNodeChildren, any>;

type NamedComponentTemplate<Template, Name extends string> = Template & {
  readonly [COMPONENT_TEMPLATE_NAME]?: Name;
};

export type ComponentTemplateNameOf<Template> = Template extends {
  readonly [COMPONENT_TEMPLATE_NAME]?: infer Name extends string;
}
  ? Name
  : string;

export type TemplateDependencies<Template> = Template extends (
  ...args: any[]
) => any
  ? CraftNodeChildrenDependencies<TemplateChildren<Template>>
  : {};

/** Async sources a template renders that no `asyncStateNode` answers. */
export type TemplatePendingSources<Template> = Template extends (
  ...args: any[]
) => any
  ? CraftNodeChildrenPendingSources<TemplateChildren<Template>>
  : never;

/**
 * The whole pending channel of a template: its uncovered demands, plus the
 * bookkeeping `craftComponent` needs to check them against the `asyncStateNode`s
 * and the boundaries of the same template (what each answers, and twice).
 */
export type TemplateAsyncSources<Template> = Template extends (
  ...args: never[]
) => unknown
  ?
      | CraftNodeChildrenAsyncSources<TemplateChildren<Template>>
      | DuplicateHandledAmong<TemplateChildren<Template>>
  : never;

/**
 * Heading outline a template still exposes. Local `heading()` is `'heading'`.
 * A child component with an uncovered `heading()` is `'heading-from-child'`.
 */
export type TemplateHeadingNeed<Template> = Template extends (
  ...args: any[]
) => any
  ? CraftNodeChildrenHeadingNeed<TemplateChildren<Template>>
  : never;

/**
 * Exception codes a template can reach through a settled read without covering
 * them with a `catchNode`.
 */
export type TemplateSettledExceptions<Template> = Template extends (
  ...args: any[]
) => any
  ? CraftNodeChildrenSettledExceptions<TemplateChildren<Template>>
  : never;

export type HostRequiredLogic<Context extends object> = (
  ...args: any[]
) => Context;

export type HostTemplate = ComponentTemplate;

export type TemplateDecorator = (
  baseTemplate: ComponentTemplate<any>,
) => ComponentTemplate<any>;

/**
 * What a directive is allowed to change about a component.
 *
 * `service` rewrites an implementation for the scope the directive is piped
 * into; `template` wraps what the component renders. Nothing else: a directive
 * no longer adds props, it enriches or restricts a service façade.
 */
export type DirectiveTransforms = {
  readonly service?: CraftServiceTransform | readonly CraftServiceTransform[];
  readonly template?: TemplateDecorator;
};

export const CRAFT_DIRECTIVE = Symbol('craft-directive');
declare const CRAFT_DIRECTIVE_DEPS: unique symbol;

export interface CraftDirective<
  Template extends (
    baseTemplate: ComponentTemplate<any>,
  ) => any = TemplateDecorator,
  TemplateDependencies extends object = {},
> extends CraftRegistrationTarget<string, 'directive', unknown> {
  readonly [CRAFT_DIRECTIVE]: {
    readonly name: string;
    readonly meta: DirectiveMeta;
    readonly service: readonly CraftServiceTransform[];
    readonly template: Template | undefined;
    readonly componentOperator?: ComponentOperatorDefinition;
  };
  readonly [CRAFT_DIRECTIVE_DEPS]?: TemplateDependencies;
}

export type CraftDirectiveTemplateDependencies<Directive> =
  Directive extends CraftDirective<any, infer Dependencies extends object>
    ? // A directive that renders nothing contributes no map. `{}` would not be
      // neutral in `TemplateDependencies | …`: the union only keeps the keys
      // both members share, so it would erase the template's own dependencies.
      [keyof Dependencies] extends [never]
      ? never
      : Dependencies
    : never;

/**
 * What a component needs once a directive is applied to it. The two maps are
 * intersected, never put in a union: a union of maps only keeps the keys both
 * share, which would drop what the template and the directive each need alone.
 */
type WithDirectiveDependencies<
  TemplateDependencies extends object,
  Directive,
> = [CraftDirectiveTemplateDependencies<Directive>] extends [never]
  ? TemplateDependencies
  : [TemplateDependencies] extends [never]
    ? CraftDirectiveTemplateDependencies<Directive>
    : TemplateDependencies & CraftDirectiveTemplateDependencies<Directive>;

export function isCraftDirective(value: unknown): value is CraftDirective {
  return typeof value === 'function' && CRAFT_DIRECTIVE in value;
}

type Simplify<T> = { [K in keyof T]: T[K] } & {};

// An optional output holds `undefined` too, which is no `Output` on its own.
type IsOutputContextValue<Value> = [NonNullable<Value>] extends [never]
  ? false
  : [NonNullable<Value>] extends [Output<(...args: any[]) => unknown>]
    ? true
    : false;

type IsInputContextValue<Value> = [NonNullable<Value>] extends [never]
  ? false
  : [NonNullable<Value>] extends [object]
    ? typeof INPUT_BRAND extends keyof NonNullable<Value>
      ? true
      : false
    : false;

type InputValueOfContextValue<Value> =
  NonNullable<Value> extends Yieldable<[], infer Result> ? Result : never;

type IsContentContextValue<Value> = [NonNullable<Value>] extends [never]
  ? false
  : NonNullable<Value> extends RenderableContent | readonly KeyedComponentNode[]
    ? true
    : false;

type PlainInputValue =
  | string
  | number
  | bigint
  | boolean
  | symbol
  | null
  | undefined;

/**
 * What a call site may give an input of type `T`: a reader, and for a
 * primitive the value itself. A function, an object or a list stays a reader:
 * given plain, nothing would tell it apart from content or from a reader. A
 * text input also takes what a text child does, such as the translation a
 * service member hands back.
 */
type CallSiteInput<T> = 0 extends 1 & T
  ? InputValue<T>
  : [T] extends [PlainInputValue]
    ?
        | InputValue<T>
        | T
        | ([T] extends [CraftTextValue | null | undefined]
            ? Generator<unknown, InputValue<T> | T, never>
            : never)
    : InputValue<T>;

// A call site writes its props as a fresh object, so the readonly modifiers the
// input declaration carries have nothing to say there.
export type PropsFromContext<Context> = Simplify<{
  -readonly [Key in keyof Context as IsInputContextValue<
    Context[Key]
  > extends true
    ? Key
    : IsContentContextValue<Context[Key]> extends true
      ? Key
      : ContentRequirementOf<Context[Key]> extends never
        ? IsOutputContextValue<Context[Key]> extends true
          ? Key
          : never
        : Key]: IsInputContextValue<Context[Key]> extends true
    ? CallSiteInput<InputValueOfContextValue<Context[Key]>>
    : IsContentContextValue<Context[Key]> extends true
      ? Context[Key]
      : ContentRequirementOf<Context[Key]> extends never
        ? NonNullable<Context[Key]> extends Output<infer Handler>
          ? Handler | Extract<Context[Key], undefined>
          : never
        : Context[Key];
}>;

export const CRAFT_COMPONENT = Symbol('craft-component');

type ComponentProvider = (CraftProvider & any) | (CraftProvider & any)[];

export interface ComponentMeta<
  Providers extends readonly ComponentProvider[] = readonly ComponentProvider[],
> {
  readonly providers?: Providers;
}

export interface DirectiveMeta {
  /** Optional behavior mounted against the concrete DOM node being decorated. */
  readonly node?: {
    readonly inputs?: readonly string[];
    readonly mount: CraftNodeDirectiveMount<any>;
  };
}

/**
 * Who owns a scope in a component's definition: the component first, then each
 * directive piped onto it. `registrationTarget` is what the directive registers
 * under in the injector.
 */
export interface ScopeOwner {
  readonly name: string;
  readonly definition?: object;
  readonly registrationTarget?: unknown;
}

export interface ComponentDefinition {
  readonly name: string;
  readonly meta: ComponentMeta;
  readonly template: ComponentTemplate;
  readonly service: readonly CraftServiceTransform[];
  readonly scopeOwners: readonly ScopeOwner[];
  readonly scopeDefinition: object;
  readonly composition?: ComponentCompositionDefinition;
}

export type ComponentExceptionHandler = (
  exception: AnyCraftException,
) => CraftNodeChildren;

export type ComponentExceptionHandlerOptions = {
  /** Keep the component template visible while rendering the fallback. */
  readonly showSource?: boolean;
  /** Place the fallback before or after the source block. */
  readonly position?: 'before' | 'after';
};

export type ComponentExceptionHandlerDefinition =
  ComponentExceptionHandlerOptions & {
    readonly render: ComponentExceptionHandler;
  };

export type ComponentExceptionHandlerEntry =
  | ComponentExceptionHandler
  | ComponentExceptionHandlerDefinition;

export type ComponentExceptionHandlerChildren<Handler> = Handler extends (
  ...args: any[]
) => infer Children
  ? Children
  : Handler extends { readonly render: (...args: any[]) => infer Children }
    ? Children
    : never;

export type ComponentExceptionGenerator = (
  exception: AnyCraftException,
) => Generator<unknown, void, unknown>;

export type ComponentCompositionDefinition = {
  /** A provider list known where the operator is applied. */
  readonly providers?: readonly CraftServiceProvider[];
  /** Resolved once per rendered instance; input readers keep the scope reactive. */
  readonly componentProviders?: (
    inputs: object,
  ) => readonly CraftServiceProvider[];
  readonly catchHandlers?: Readonly<
    Record<string, ComponentExceptionHandlerEntry>
  >;
  readonly catchTagHandlers?: Readonly<
    Record<string, ComponentExceptionGenerator>
  >;
  readonly catchNodePosition?: 'before' | 'after';
  /**
   * The component renders its own template through a child component (a
   * conditional provider scope): the exceptions of that child are the ones
   * this component's `catchNode` / `catchTag` handlers are written for.
   */
  readonly forwardChildExceptions?: boolean;
  readonly fieldExceptionHandlers?: FieldExceptionHandlers;
  readonly fieldExceptionOptions?: Required<
    Pick<FieldErrorOptions, 'mode' | 'position'>
  > &
    Pick<FieldErrorOptions, 'visibility'>;
};

export type ComponentOperatorDefinition = ComponentCompositionDefinition;

/** Internal marker carried by operators that alter component composition. */
export const COMPONENT_OPERATOR = Symbol('craft-component-operator');
export const COMPONENT_CATCH_NODE = Symbol('craft-component-catch-node');
export const COMPONENT_FIELD_ERROR_NODE = Symbol(
  'craft-component-field-error-node',
);
export const FIELD_ERROR_NODE_DIRECTIVE = Symbol(
  'craft-field-error-node-directive',
);

export type ComponentOperator<
  Providers extends
    readonly CraftServiceProvider[] = readonly CraftServiceProvider[],
  Codes extends string = never,
  TemplateDependencies extends object = {},
> = CraftDirective<TemplateDecorator, TemplateDependencies> & {
  readonly [COMPONENT_OPERATOR_PROVIDERS]: Providers;
  readonly [COMPONENT_OPERATOR_CODES]: Codes;
  readonly [COMPONENT_OPERATOR]: ComponentCompositionDefinition &
    (Codes extends never
      ? { readonly kind: 'providers'; readonly providers: Providers }
      :
          | {
              readonly kind: 'catchTag';
              readonly catchTagHandlers: Record<
                Codes,
                ComponentExceptionGenerator
              >;
            }
          | {
              readonly kind: 'catchNode';
              readonly catchHandlers: Record<
                Codes,
                ComponentExceptionHandlerEntry
              >;
              readonly catchNodePosition?: 'before' | 'after';
            });
};

/**
 * An operator whose providers depend on a condition. The two branches are
 * checked on their own: what the component needs must be provided by each.
 */
export type ComponentBranchOperator<
  Then extends readonly CraftServiceProvider[],
  Else extends readonly CraftServiceProvider[],
> = ComponentOperator<Then | Else> & {
  readonly [COMPONENT_OPERATOR_BRANCHES]: readonly [Then, Else];
};

export type PublicComponentProps<Props extends object> = {
  [Key in keyof Props]: NonNullable<Props[Key]> extends RenderableContent
    ? () => CraftNodeChildren
    : Props[Key];
};

/**
 * A directive does nothing on a component call: the key is refused, unless the
 * component declares an input of that name.
 */
type RefuseDirectives<Props extends object> = 'directives' extends keyof Props
  ? unknown
  : {
      readonly directives?: 'ERROR: `directives` does not apply to a component. Give it what the directive needs as an input, and pipe the directive on the element inside.';
    };

export type ComponentCallProps<Props extends object> =
  PublicComponentProps<Props> & HostProps & RefuseDirectives<Props>;

type CraftInputExceptionsOf<Value> =
  Value extends CraftInputExceptionsCarrier<infer Exceptions extends string>
    ? Exceptions
    : never;

export type ComponentInputExceptionsOf<Props extends object> =
  CraftInputExceptionsOf<Props[keyof Props]>;

type ProvidersFromMeta<Meta extends ComponentMeta> = Meta extends {
  readonly providers: infer Providers;
}
  ? Providers
  : readonly [];

/**
 * How deep lists of providers are walked. `CraftServiceProvider` contains
 * itself, so a walk without a bound never ends (TS5114).
 */
type ProviderListDepth = 3;

export type ProviderExceptions<
  Providers,
  Depth extends 0[] = [],
> = Providers extends readonly (infer Provider)[]
  ? Depth['length'] extends ProviderListDepth
    ? never
    : ProviderExceptions<Provider, [...Depth, 0]>
  : Providers extends {
        readonly [CRAFT_SERVICE_PROVIDER_BRAND]?: infer Metadata;
      }
    ? Metadata extends {
        readonly yielded: infer Yielded;
        readonly output: infer Output;
      }
      ?
          | ExtractCraftGenExceptions<Yielded>
          | Extract<Output, { readonly _tag: string }>
      : never
    : never;

type ProviderYielded<
  Providers,
  Depth extends 0[] = [],
> = Providers extends readonly (infer Provider)[]
  ? Depth['length'] extends ProviderListDepth
    ? never
    : ProviderYielded<Provider, [...Depth, 0]>
  : Providers extends {
        readonly [CRAFT_SERVICE_PROVIDER_BRAND]?: infer Metadata;
      }
    ? Metadata extends { readonly yielded: infer Yielded }
      ? Yielded
      : never
    : never;

type ComponentFactoryExceptions<Factory extends ComponentFactory> =
  ExtractCraftGenExceptions<FactoryYielded<Factory>>;

export type ComponentInitializationExceptions<
  Factory extends ComponentFactory,
  Providers,
> = ComponentFactoryExceptions<Factory> | ProviderExceptions<Providers>;

type ComponentExceptionCodes<Exceptions> = Exceptions extends {
  readonly _tag: infer Code extends string;
}
  ? Code
  : never;

export type ComponentInitializationExceptionCodes<
  Factory extends ComponentFactory,
  Providers,
> = ComponentExceptionCodes<
  ComponentInitializationExceptions<Factory, Providers>
>;

export type ComponentInitializationExceptionCodesForTemplate<
  Factory extends ComponentFactory,
  Providers,
  Template extends ComponentTemplate,
> = Exclude<
  ComponentInitializationExceptionCodes<Factory, Providers>,
  Extract<
    CraftNodeChildrenHandledExceptionCodes<TemplateChildren<Template>>,
    string
  >
>;

/**
 * The providers of one operator added to the component's own: both scopes are
 * provided, so the lists are concatenated; a union stays a set of alternatives
 * that must each prove a service.
 */
type ConcatProviders<Base, Added> = Base extends readonly unknown[]
  ? Added extends readonly unknown[]
    ? readonly [...Base, ...Added]
    : never
  : never;

type ComponentOperatorProviders<Operator> = Operator extends {
  readonly [COMPONENT_OPERATOR_PROVIDERS]: infer Providers;
}
  ? Providers
  : readonly [];

type ComponentOperatorHandlers<Operator> = Operator extends {
  readonly [COMPONENT_OPERATOR_CODES]: infer Codes;
}
  ? Codes
  : never;

type ComponentOperatorExceptionCodes<Operator> = ComponentExceptionCodes<
  ProviderExceptions<ComponentOperatorProviders<Operator>>
>;

type ComponentOperatorFallbackExceptionCodes<Operator> = Operator extends {
  readonly [COMPONENT_OPERATOR]: {
    readonly catchHandlers: infer Handlers extends Record<
      string,
      ComponentExceptionHandlerEntry
    >;
  };
}
  ? CraftNodeChildrenExceptions<
      ComponentExceptionHandlerChildren<Handlers[keyof Handlers]>
    >
  : never;

type ComponentExceptionsBeforeOperator<
  Factory extends ComponentFactory,
  Meta extends ComponentMeta,
  Operator,
  ExistingExceptions extends string,
> =
  | ExistingExceptions
  | ComponentInitializationExceptionCodes<Factory, ProvidersFromMeta<Meta>>
  | ComponentOperatorExceptionCodes<Operator>;

type ComponentExceptionsAfterOperator<
  Factory extends ComponentFactory,
  Meta extends ComponentMeta,
  Operator,
  ExistingExceptions extends string = never,
> = [ComponentOperatorHandlers<Operator>] extends [never]
  ? ComponentExceptionsBeforeOperator<
      Factory,
      Meta,
      Operator,
      ExistingExceptions
    >
  :
      | Exclude<
          ComponentExceptionsBeforeOperator<
            Factory,
            Meta,
            Operator,
            ExistingExceptions
          >,
          ComponentOperatorHandlers<Operator>
        >
      | ComponentOperatorFallbackExceptionCodes<Operator>;

type ComponentOperatorExhaustiveCheck<
  Factory extends ComponentFactory,
  Meta extends ComponentMeta,
  Operator,
  ExistingExceptions extends string,
  HandledByTemplate extends string = never,
> = [ComponentOperatorHandlers<Operator>] extends [never]
  ? unknown
  : CatchTagExhaustiveCodesCheck<
      ComponentExceptionsBeforeOperator<
        Factory,
        Meta,
        Operator,
        ExistingExceptions
      >,
      Record<Extract<ComponentOperatorHandlers<Operator>, string>, unknown>
    > &
      (Operator extends { readonly [COMPONENT_CATCH_NODE]: true }
        ? [
            Extract<ComponentOperatorHandlers<Operator>, HandledByTemplate>,
          ] extends [never]
          ? unknown
          : {
              'catchNode.exhaustive has handlers for codes already handled by the template': Extract<
                ComponentOperatorHandlers<Operator>,
                HandledByTemplate
              >;
            }
        : unknown);

type ComponentTemplateHandledExceptionCodes<Template> = Extract<
  CraftNodeChildrenHandledExceptionCodes<TemplateChildren<Template>>,
  string
>;

type NextContentSelectorDepth<Depth extends readonly unknown[]> = [
  ...Depth,
  unknown,
];

type IsAnyContentSelector<Value> = 0 extends 1 & Value ? true : false;

type ContentSelectorCandidate<
  Tag extends keyof HTMLElementTagNameMap,
  Criteria extends object,
> = {
  readonly tag: Tag;
  readonly criteria: Criteria;
};

type VisitProjectedContent<
  Node,
  Depth extends readonly unknown[] = [],
> = Depth['length'] extends 8
  ? never
  : IsAnyContentSelector<Node> extends true
    ? never
    : Node extends readonly (infer Child)[]
      ? VisitProjectedContent<Child, NextContentSelectorDepth<Depth>>
      : Node extends ElementNodeBase<
            any,
            infer Tag extends keyof HTMLElementTagNameMap,
            infer Props,
            infer Children
          >
        ?
            | ContentSelectorCandidate<Tag, StaticLocatorCriteria<Props>>
            | VisitProjectedContent<Children, NextContentSelectorDepth<Depth>>
        : Node extends {
              readonly kind: 'directive';
              readonly node: infer DirectiveNode;
            }
          ? VisitProjectedContent<
              DirectiveNode,
              NextContentSelectorDepth<Depth>
            >
          : Node extends {
                readonly kind: 'if';
                readonly whenTrue: () => infer TrueChildren;
                readonly whenFalse?: () => infer FalseChildren;
              }
            ? VisitProjectedContent<
                TrueChildren | FalseChildren,
                NextContentSelectorDepth<Depth>
              >
            : Node extends {
                  readonly kind: 'for';
                  readonly itemTemplate: (...args: any[]) => infer ItemChildren;
                  readonly empty?: () => infer EmptyChildren;
                }
              ? VisitProjectedContent<
                  ItemChildren | EmptyChildren,
                  NextContentSelectorDepth<Depth>
                >
              : Node extends {
                    readonly kind: 'defer';
                    readonly resolve: (...args: any[]) => infer Resolved;
                  }
                ? VisitProjectedContent<
                    Resolved,
                    NextContentSelectorDepth<Depth>
                  >
                : Node extends {
                      readonly kind: 'template';
                      readonly template: (...args: any[]) => infer Output;
                    }
                  ? VisitProjectedContent<
                      Output,
                      NextContentSelectorDepth<Depth>
                    >
                  : never;

type ContentSelectorClassMatches<Selector, Available> = Selector extends {
  readonly class: infer Token extends string;
}
  ? Available extends { readonly class: infer Tokens extends string }
    ? [Token] extends [Tokens]
      ? true
      : false
    : false
  : true;

type ContentSelectorCriteriaMatch<Selector, Available> = [Available] extends [
  never,
]
  ? false
  : // Attributes must be present and their static values must satisfy the
    // selector. A class criterion instead names a token among many.
    [Available] extends [Omit<Selector, 'tag' | 'class'>]
    ? ContentSelectorClassMatches<Selector, Available>
    : false;

type ContentSelectorMatches<Candidate, Selector extends ContentSelector> =
  Candidate extends ContentSelectorCandidate<infer Tag, infer Available>
    ? Selector extends {
        readonly tag: infer WantedTag extends keyof HTMLElementTagNameMap;
      }
      ? Tag extends WantedTag
        ? ContentSelectorCriteriaMatch<Selector, Available>
        : false
      : ContentSelectorCriteriaMatch<Selector, Available>
    : false;

type MatchingProjectedContent<
  Candidates,
  Selector extends ContentSelector,
> = Candidates extends unknown
  ? ContentSelectorMatches<Candidates, Selector> extends true
    ? Candidates
    : never
  : never;

type ContentSelectorContractCheck<Output, Selector extends ContentSelector> = [
  MatchingProjectedContent<VisitProjectedContent<Output>, Selector>,
] extends [never]
  ? {
      readonly 'projected content does not satisfy the declared selector': Selector;
    }
  : unknown;

export type ContentConditionsCheck<
  Actual extends object,
  Requirements extends object,
> = {
  [Key in keyof Actual & keyof Requirements]: Requirements[Key] extends {
    readonly selector: infer Selector extends ContentSelector;
  }
    ? ContentSelectorContractCheck<
        SlotOutput<NonNullable<Actual[Key]>>,
        Selector
      >
    : unknown;
};

type IsLogicInputObject<Value> = Value extends (...args: any[]) => any
  ? false
  : Value extends object
    ? true
    : false;

type IsAnyComponentFactoryInput<Value> = 0 extends 1 & Value ? true : false;

type IsComponentFactoryInput<Value> =
  IsAnyComponentFactoryInput<Value> extends true
    ? false
    : [Value] extends [Yieldable<[], any> | undefined]
      ? true
      : [Value] extends [Output<(...args: any[]) => unknown> | undefined]
        ? true
        : [Value] extends [RenderableContent | undefined]
          ? true
          : [Value] extends [readonly KeyedComponentNode[]]
            ? true
            : false;

type InvalidComponentFactoryInputKeys<Value extends object> = {
  [Key in keyof Value]-?: IsComponentFactoryInput<Value[Key]> extends true
    ? never
    : Key;
}[keyof Value];

type InvalidComponentFactoryInput<Value, Path extends string> = 0 extends 1 &
  Value
  ? never
  : IsComponentFactoryInput<Value> extends true
    ? never
    : Value extends object
      ? [InvalidComponentFactoryInputKeys<Value>] extends [never]
        ? never
        : {
            readonly ERROR_component_factory_inputs_must_be_Input_or_Output: `${Path}.${Extract<InvalidComponentFactoryInputKeys<Value>, string>}`;
          }
      : {
          readonly ERROR_component_factory_inputs_must_be_Input_or_Output: Path;
        };

type InvalidComponentFactoryInputs<Factory extends ComponentFactory> =
  Parameters<Factory> extends infer Parameters extends readonly unknown[]
    ? {
        [Index in keyof Parameters]: InvalidComponentFactoryInput<
          Parameters[Index],
          `component input ${Extract<Index, string>}`
        >;
      }[Extract<keyof Parameters, `${number}`>]
    : never;

export type ValidComponentFactoryInputs<Factory extends ComponentFactory> = [
  InvalidComponentFactoryInputs<Factory>,
] extends [never]
  ? unknown
  : InvalidComponentFactoryInputs<Factory>;

/**
 * A component declares its inputs as one object parameter.
 *
 * One parameter, because the prop *names* have to be written somewhere the
 * caller can read: positional parameters only name themselves inside the
 * function.
 */
export type TemplateInput<Template> = Template extends (
  input: infer Input,
  ...rest: any[]
) => any
  ? IsLogicInputObject<Input> extends true
    ? Input & object
    : {}
  : {};

export type PropsFromFactory<Factory extends ComponentFactory> =
  PropsFromContext<TemplateInput<Factory>>;

type ContentRequirementsFromContext<Context> = Simplify<{
  [Key in keyof Context as ContentRequirementOf<Context[Key]> extends never
    ? never
    : Key]: ContentRequirementOf<Context[Key]>;
}>;

type ContentRequirementsOfFactory<Factory extends ComponentFactory> =
  ContentRequirementsFromContext<TemplateInput<Factory>>;

/** A component invocation carrying an explicit identity for keyed collections. */
export type KeyedComponentNode<Key extends PropertyKey = PropertyKey> =
  ComponentNode<any, any> & { readonly key: Key };

export type ComponentCallNode<
  CallProps extends object,
  ComponentDeps extends object,
  Component extends CraftComponent<any, ComponentDeps>,
  InputProps extends object = {},
  Channels extends CraftChannels = EmptyChannels,
> =
  ComponentInputExceptionsOf<
    Pick<CallProps, keyof InputProps & keyof CallProps>
  > extends infer InputExceptions extends string
    ? ComponentNode<
        CallProps,
        ComponentDeps,
        Component,
        ContentDependenciesFromProps<CallProps>,
        InputExceptions,
        ComponentCallHandlerFailures<CallProps, InputProps>,
        never,
        Channels
      > &
        (CallProps extends { readonly key: infer Key extends PropertyKey }
          ? { readonly key: Key }
          : unknown)
    : never;

type MissingProviderMap<Dependencies> = Dependencies extends {
  missingProvider: infer Missing extends object;
}
  ? Missing
  : {};

type MergePipedComponentDependencies<
  Existing extends object,
  Recomputed extends object,
> = Simplify<
  Omit<Recomputed, 'missingProvider' | 'provided' | 'deps'> & {
    deps: DependencyMap<Existing, 'deps'> & DependencyMap<Recomputed, 'deps'>;
    provided: DependencyMap<Existing, 'provided'> &
      DependencyMap<Recomputed, 'provided'>;
    missingProvider: Simplify<
      Omit<
        MissingProviderMap<Existing> & MissingProviderMap<Recomputed>,
        | keyof DependencyMap<Existing, 'provided'>
        | keyof DependencyMap<Recomputed, 'provided'>
      >
    >;
  }
>;

/**
 * The contract of a component whose providers depend on a condition: only what
 * both branches provide is provided, and what either branch leaves missing is
 * missing.
 */
type BranchedComponentDependencies<
  Then extends object,
  Else extends object,
> = Simplify<
  Omit<Then, 'missingProvider' | 'provided'> & {
    provided: DependencyMap<Then, 'provided'> | DependencyMap<Else, 'provided'>;
    missingProvider: MissingProviderMap<Then> & MissingProviderMap<Else>;
  }
>;

/**
 * The merged contract of a piped component, sealed like the contract of any
 * other component so a parent never re-expands the operators' inputs.
 */
type SealedPipedComponentDependencies<
  Existing extends object,
  Recomputed extends object,
> = [
  Existing,
  Recomputed,
  MergePipedComponentDependencies<Existing, Recomputed>,
] extends [unknown, unknown, infer Contract extends object]
  ? // Sealed through `infer` so the seal only runs on the concrete contract
    // (see `CraftComponentDependencies`).
    SealComponentDependencies<Contract>
  : never;

type DependencyMap<Dependencies, Key extends string> =
  Dependencies extends Record<Key, infer Map extends object> ? Map : {};

type ComponentFieldExceptionsAfterOperator<ExistingFieldExceptions, Directive> =
  Directive extends FieldErrorDirective<
    infer Handlers extends FieldExceptionHandlers,
    boolean
  >
    ?
        | ResidualFieldValidationCases<ExistingFieldExceptions, Handlers>
        | FieldExceptionHandlerFieldExceptions<Handlers>
    : ExistingFieldExceptions;

type ComponentFieldExceptionOperatorCheck<ExistingFieldExceptions, Directive> =
  Directive extends FieldErrorDirective<
    infer Handlers extends FieldExceptionHandlers,
    infer Exhaustive extends boolean
  >
    ? Exhaustive extends true
      ? FieldErrorExhaustiveCheck<ExistingFieldExceptions, Handlers>
      : FieldErrorPartialCheck<ExistingFieldExceptions, Handlers>
    : unknown;

type ComponentFieldExceptionFallbackExceptionCodes<Directive> =
  Directive extends FieldErrorDirective<
    infer Handlers extends FieldExceptionHandlers,
    boolean
  >
    ? CraftNodeChildrenExceptions<
        FieldExceptionHandlerChildren<Handlers[keyof Handlers]>
      >
    : never;

type ComponentDependenciesAfterPipe<
  NextFactory extends ComponentFactory,
  Meta extends ComponentMeta,
  Directive extends CraftDirective,
  RootFactory extends ComponentFactory,
  ExistingComponentDeps extends object,
  TemplateDependencies extends object,
> = SealedPipedComponentDependencies<
  ExistingComponentDeps,
  Directive extends {
    readonly [COMPONENT_OPERATOR_BRANCHES]: readonly [
      infer Then extends readonly ComponentProvider[],
      infer Else extends readonly ComponentProvider[],
    ];
  }
    ? BranchedComponentDependencies<
        CraftComponentDependencies<
          | FactoryYielded<RootFactory>
          | FactoryYielded<NextFactory>
          | ProviderYielded<Then>,
          unknown,
          ConcatProviders<ProvidersFromMeta<Meta>, Then>,
          PropsFromFactory<NextFactory>,
          TemplateDependencies
        >,
        CraftComponentDependencies<
          | FactoryYielded<RootFactory>
          | FactoryYielded<NextFactory>
          | ProviderYielded<Else>,
          unknown,
          ConcatProviders<ProvidersFromMeta<Meta>, Else>,
          PropsFromFactory<NextFactory>,
          TemplateDependencies
        >
      >
    : CraftComponentDependencies<
        | FactoryYielded<RootFactory>
        | FactoryYielded<NextFactory>
        | ProviderYielded<ComponentOperatorProviders<Directive>>,
        unknown,
        ConcatProviders<
          ProvidersFromMeta<Meta>,
          ComponentOperatorProviders<Directive>
        >,
        PropsFromFactory<NextFactory>,
        WithDirectiveDependencies<TemplateDependencies, Directive>
      >
>;

type PipedComponent<
  Factory extends ComponentFactory,
  Meta extends ComponentMeta,
  Directive extends CraftDirective,
  RootFactory extends ComponentFactory,
  ExistingComponentDeps extends object,
  ExistingExceptions extends string,
  ExistingFieldExceptions,
  TemplateDependencies extends object,
  Template extends ComponentTemplate = ComponentTemplate,
  Name extends string = string,
> = Factory extends infer NextFactory extends ComponentFactory
  ? CraftComponent<
      PropsFromFactory<NextFactory>,
      ComponentDependenciesAfterPipe<
        NextFactory,
        Meta,
        Directive,
        RootFactory,
        ExistingComponentDeps,
        TemplateDependencies
      >,
      NextFactory,
      Meta,
      RootFactory,
      SealDependencyMap<
        WithDirectiveDependencies<TemplateDependencies, Directive>
      >,
      Template,
      Name,
      (
        | ComponentExceptionsAfterOperator<
            Factory,
            Meta,
            Directive,
            ExistingExceptions
          >
        | ComponentFieldExceptionFallbackExceptionCodes<Directive>
      ) &
        ComponentOperatorExhaustiveCheck<
          Factory,
          Meta,
          Directive,
          ExistingExceptions
        >,
      ContentRequirementsOfFactory<NextFactory>,
      ComponentFieldExceptionsAfterOperator<ExistingFieldExceptions, Directive>
    >
  : never;

/** Directive arguments without the shared provider protocol. */
type PipeableDirective =
  | CraftDirective
  | ((component: never) => CraftDirective);

/** A contextual shape in the first overload, not an accepted operator. */
declare const CONTEXT_ONLY: unique symbol;
type ContextualProviders<Input> = ProvidersOperator<Input, never> & {
  readonly [CONTEXT_ONLY]: never;
};

type ContextualPair<Input> =
  | readonly [PipeableDirective, ContextualProviders<Input>]
  | readonly [
      ContextualProviders<Input>,
      PipeableDirective | ContextualProviders<Input>,
    ];

type ResolvePipeDirective<Operator extends PipeableDirective> =
  Operator extends CraftDirective
    ? Operator
    : Operator extends ((
          component: never,
        ) => infer Directive extends CraftDirective)
      ? Directive
      : never;

type ComponentWithProviderPair<
  Factory extends ComponentFactory,
  Meta extends ComponentMeta,
  Directive extends CraftDirective,
  RootFactory extends ComponentFactory,
  ExistingComponentDeps extends object,
  ExistingExceptions extends string,
  ExistingFieldExceptions,
  TemplateDependencies extends object,
  Template extends ComponentTemplate,
  Name extends string,
  Providers extends readonly CraftServiceProvider[],
> = PipedComponent<
  Factory,
  Meta,
  Directive,
  RootFactory,
  ComponentDependenciesAfterPipe<
    Factory,
    Meta,
    ComponentOperator<Providers>,
    RootFactory,
    ExistingComponentDeps,
    TemplateDependencies
  >,
  ComponentExceptionsAfterOperator<
    Factory,
    Meta,
    ComponentOperator<Providers>,
    ExistingExceptions
  >,
  ExistingFieldExceptions,
  TemplateDependencies,
  Template,
  Name
>;

/** Two operators in one `.pipe(...)`: the same result as two `.pipe(...)`. */
type ComponentWithDirectivePair<
  Factory extends ComponentFactory,
  Meta extends ComponentMeta,
  Operators extends readonly [PipeableDirective, PipeableDirective],
  RootFactory extends ComponentFactory,
  ExistingComponentDeps extends object,
  ExistingExceptions extends string,
  ExistingFieldExceptions,
  TemplateDependencies extends object,
  Template extends ComponentTemplate,
  Name extends string,
> =
  // Resolved at the call only: spelled out on the interface, it would be
  // compared again for every pair of component types.
  [
    ResolvePipeDirective<Operators[0]>,
    ResolvePipeDirective<Operators[1]>,
  ] extends [
    infer First extends CraftDirective,
    infer Second extends CraftDirective,
  ]
    ? PipedComponent<
        Factory,
        Meta,
        Second,
        RootFactory,
        ComponentDependenciesAfterPipe<
          Factory,
          Meta,
          First,
          RootFactory,
          ExistingComponentDeps,
          TemplateDependencies
        >,
        | ComponentExceptionsAfterOperator<
            Factory,
            Meta,
            First,
            ExistingExceptions
          >
        | ComponentFieldExceptionFallbackExceptionCodes<First>,
        ComponentFieldExceptionsAfterOperator<ExistingFieldExceptions, First>,
        WithDirectiveDependencies<TemplateDependencies, First>,
        Template,
        Name
      >
    : never;

type ProviderPairCheck<
  Factory extends ComponentFactory,
  Meta extends ComponentMeta,
  Directive extends CraftDirective,
  ExistingExceptions extends string,
  ExistingFieldExceptions,
  Template extends ComponentTemplate,
  Providers extends readonly CraftServiceProvider[],
> = ComponentOperatorExhaustiveCheck<
  Factory,
  Meta,
  Directive,
  ComponentExceptionsAfterOperator<
    Factory,
    Meta,
    ComponentOperator<Providers>,
    ExistingExceptions
  >,
  ComponentTemplateHandledExceptionCodes<Template>
> &
  ComponentFieldExceptionOperatorCheck<ExistingFieldExceptions, Directive>;

export interface CraftComponent<
  Props extends object = Record<never, never>,
  // Not `{}`: a component typed without its contract must not prove anything.
  ComponentDeps extends object = UnknownComponentDependencies,
  Factory extends ComponentFactory = ComponentFactory,
  Meta extends ComponentMeta = ComponentMeta,
  RootFactory extends ComponentFactory = Factory,
  TemplateDependencies extends object = never,
  Template extends ComponentTemplate = ComponentTemplate,
  Name extends string = string,
  InitializationExceptions extends string = string,
  ContentRequirements extends object = {},
  FieldExceptions = any,
> extends ComponentDepsCarrier<ComponentDeps>,
    // The public twin of COMPONENT_INITIALIZATION_EXCEPTIONS, which only this
    // library can name: the same codes, where `ComponentExceptionsOf` and the
    // contract readers of the core look for them.
    ComponentExceptionsCarrier<InitializationExceptions>,
    // A registered component hands out no instance of its own any more: what a
    // test or a parent wants to reach is the service the component provides.
    CraftRegistrationTarget<Name, 'component', undefined> {
  <CallProps extends ComponentCallProps<Props> = ComponentCallProps<Props>>(
    ...args: keyof Props extends never
      ? [
          props?: CallProps &
            ContentConditionsCheck<NoInfer<CallProps>, ContentRequirements>,
        ]
      : [
          props: CallProps &
            ContentConditionsCheck<NoInfer<CallProps>, ContentRequirements>,
        ]
  ): ComponentCallNode<
    // Never inferred from where the call is written: a callback expecting any
    // node would make it `any`, and a missing input would go unnoticed.
    NoInfer<CallProps>,
    ComponentDeps,
    CraftComponent<
      Props,
      ComponentDeps,
      Factory,
      Meta,
      RootFactory,
      TemplateDependencies,
      Template,
      Name,
      InitializationExceptions,
      ContentRequirements,
      FieldExceptions
    >,
    Props,
    ComponentTemplateChannels<Template>
  >;
  readonly [CRAFT_COMPONENT]: ComponentDefinition & {
    readonly name: Name;
    readonly template: Factory;
  };
  readonly [COMPONENT_INITIALIZATION_EXCEPTIONS]: InitializationExceptions;
  readonly [COMPONENT_FIELD_EXCEPTIONS]: FieldExceptions;
  readonly pipe: {
    <Directive extends CraftDirective>(
      operator: // TS takes contextual types for nested calls from the first overload.
      // Supply the provider callback's inputs here, but let the provider
      // overload below infer its list and calculate the DI contract.
      | ContextualProviders<TemplateInput<Factory>>
        | ((
            component: CraftComponent<
              Props,
              ComponentDeps,
              Factory,
              Meta,
              RootFactory,
              TemplateDependencies,
              Template,
              Name,
              InitializationExceptions,
              ContentRequirements,
              FieldExceptions
            >,
          ) => Directive &
            ComponentOperatorExhaustiveCheck<
              Factory,
              Meta,
              Directive,
              InitializationExceptions,
              ComponentTemplateHandledExceptionCodes<Template>
            > &
            ComponentFieldExceptionOperatorCheck<FieldExceptions, Directive>),
    ): PipedComponent<
      Factory,
      Meta,
      Directive,
      RootFactory,
      ComponentDeps,
      InitializationExceptions,
      FieldExceptions,
      TemplateDependencies,
      Template,
      Name
    >;
    <Directive extends CraftDirective>(
      directive: Directive &
        ComponentOperatorExhaustiveCheck<
          Factory,
          Meta,
          Directive,
          InitializationExceptions,
          ComponentTemplateHandledExceptionCodes<Template>
        > &
        ComponentFieldExceptionOperatorCheck<FieldExceptions, Directive>,
    ): PipedComponent<
      Factory,
      Meta,
      Directive,
      RootFactory,
      ComponentDeps,
      InitializationExceptions,
      FieldExceptions,
      TemplateDependencies,
      Template,
      Name
    >;
    /** `withProviders(...)` shares the provider protocol with primitives and apps. */
    <const Providers extends readonly CraftServiceProvider[]>(
      operator: ProvidersOperator<TemplateInput<Factory>, Providers>,
    ): PipedComponent<
      Factory,
      Meta,
      ComponentOperator<Providers>,
      RootFactory,
      ComponentDeps,
      InitializationExceptions,
      FieldExceptions,
      TemplateDependencies,
      Template,
      Name
    >;
    // Never selected: it only gives the arguments of a pair their contextual
    // types, which TS takes from the first overload that has two parameters.
    (...operators: ContextualPair<TemplateInput<Factory>>): never;
    <First extends PipeableDirective, Second extends PipeableDirective>(
      first: First,
      second: Second,
    ): ComponentWithDirectivePair<
      Factory,
      Meta,
      readonly [First, Second],
      RootFactory,
      ComponentDeps,
      InitializationExceptions,
      FieldExceptions,
      TemplateDependencies,
      Template,
      Name
    >;
    <
      const First extends readonly CraftServiceProvider[],
      const Second extends readonly CraftServiceProvider[],
    >(
      first: ProvidersOperator<TemplateInput<Factory>, First>,
      second: ProvidersOperator<TemplateInput<Factory>, Second>,
    ): PipedComponent<
      Factory,
      Meta,
      ComponentOperator<readonly [...First, ...Second]>,
      RootFactory,
      ComponentDeps,
      InitializationExceptions,
      FieldExceptions,
      TemplateDependencies,
      Template,
      Name
    >;
    <
      const Providers extends readonly CraftServiceProvider[],
      Operator extends PipeableDirective,
    >(
      providers: ProvidersOperator<TemplateInput<Factory>, Providers>,
      operator: Operator &
        ProviderPairCheck<
          Factory,
          Meta,
          ResolvePipeDirective<Operator>,
          InitializationExceptions,
          FieldExceptions,
          Template,
          Providers
        >,
    ): ComponentWithProviderPair<
      Factory,
      Meta,
      ResolvePipeDirective<Operator>,
      RootFactory,
      ComponentDeps,
      InitializationExceptions,
      FieldExceptions,
      TemplateDependencies,
      Template,
      Name,
      Providers
    >;
    <
      Operator extends PipeableDirective,
      const Providers extends readonly CraftServiceProvider[],
    >(
      operator: Operator &
        ProviderPairCheck<
          Factory,
          Meta,
          ResolvePipeDirective<Operator>,
          InitializationExceptions,
          FieldExceptions,
          Template,
          Providers
        >,
      providers: ProvidersOperator<TemplateInput<Factory>, Providers>,
    ): ComponentWithProviderPair<
      Factory,
      Meta,
      ResolvePipeDirective<Operator>,
      RootFactory,
      ComponentDeps,
      InitializationExceptions,
      FieldExceptions,
      TemplateDependencies,
      Template,
      Name,
      Providers
    >;
  };
}

export type ComponentNameOf<Component> =
  Component extends CraftComponent<
    any,
    any,
    any,
    any,
    any,
    any,
    any,
    infer Name,
    any,
    any,
    any
  >
    ? Name
    : string;

export type ComponentInitializationExceptionsOf<Component> = Component extends {
  readonly [COMPONENT_INITIALIZATION_EXCEPTIONS]: infer Exceptions extends
    string;
}
  ? Exceptions
  : never;

export type ComponentFieldExceptionsOf<Component> = Component extends {
  readonly [COMPONENT_FIELD_EXCEPTIONS]: infer FieldExceptions;
}
  ? Exclude<FieldExceptions, undefined>
  : never;

/** The value returned by a component's logic factory. */
export type ContentRequirementsOfContext<Context> =
  ContentRequirementsFromContext<Context>;

export type ComponentTemplateOf<Component> =
  Component extends CraftComponent<
    any,
    any,
    any,
    any,
    any,
    any,
    infer Template extends ComponentTemplate<any>,
    infer Name extends string
  >
    ? NamedComponentTemplate<Template, Name>
    : never;

export type PropsOf<Component> =
  Component extends CraftComponent<infer Props, any> ? Props : never;

export function isCraftComponent(
  value: unknown,
): value is CraftComponent<object> {
  return typeof value === 'function' && CRAFT_COMPONENT in value;
}
