import {
  CRAFT_REGISTRATION_TARGET,
  type CraftComponentDependencies,
  type CraftServiceTransform,
  type CraftServiceProvider,
  type SealDependencyMap,
} from '@craft-ts/core';
import {
  CRAFT_COMPONENT,
  CRAFT_DIRECTIVE,
  type ComponentFactory,
  type ComponentMeta,
  type ComponentCompositionDefinition,
  type ComponentInitializationExceptionCodesForTemplate,
  type ComponentTemplate,
  type ComponentResidualFieldExceptions,
  type ContentRequirementsOfContext,
  type CraftComponent,
  type FactoryYielded,
  type PropsFromFactory,
  type ScopeOwner,
  type TemplateDependencies,
  type TemplateHeadingNeed,
  type TemplateInput,
  type TemplateAsyncSources,
  type TemplateSettledExceptions,
  type ValidComponentFactoryInputs,
  type ValidFactoryYields,
} from './types';
import type {
  ComponentNode,
  CraftNodeChildren,
  CraftNodeChildrenChannels,
} from './render/vnode';
import type { TemplateChildren } from './types';
import type { AsyncSlotObligation } from '@craft-ts/style';
import type { HostProps } from './hyperscript';
import type {
  DemandsOf,
  DischargedPairs,
  HandledPairs,
  RaisedPairs,
  ExceptionCodes,
  DischargedDemands,
  ShownDemands,
  DoubleHandledCodes,
  HiddenAnswerLabels,
  DoubleHandledDemands,
  HandledCodes,
  HandledDemands,
  HandlerFailureTags,
  HandlerWait,
  IdleNames,
  InitialNames,
  MutationNames,
  WritePairs,
  FailureLabel,
  ActivityAnswers,
  WriteAnswers,
  LocalDemands,
  LocalPairs,
  ReloadNames,
} from './pending-node';
import { currentCraftRenderContext, ɵComponentVNode } from './render/vnode';
import { ɵasGeneratorTemplate } from './factory-runtime';
import { ɵPROVIDERS_CALLBACK } from '@craft-ts/core/internal';
import { providersOperator } from './provider-operator';

type ProvidersFromMeta<Meta extends ComponentMeta> = Meta extends {
  readonly providers: infer Providers;
}
  ? Providers
  : readonly [];

type IsAny<Value> = 0 extends 1 & Value ? true : false;

/**
 * The linter enforces direct templates where the project enables that rule.
 * Keep generator adapters typed for teaching examples that intentionally opt
 * out of the rule.
 */
export type ValidDirectComponentTemplate<Template extends ComponentFactory> =
  ReturnType<Template> extends CraftNodeChildren | Generator<any, any, any>
    ? unknown
    : never;

/**
 * A template may only render an async source (`settledValue`, or a
 * `craftComputed` that consumed one with `yield* settled(...)`) if every state
 * the read can be in has a handler: an `asyncStateNode` anywhere in the same template. A
 * `pendingNode` boundary answers nothing: it only detaches the subtree. Anything left uncovered
 * fails here, on the template argument, naming the sources that have nowhere to
 * show that state.
 */
export type ValidPendingSources<Template> =
  IsAny<TemplateAsyncSources<Template>> extends true
    ? unknown
    : // `string` means the template's children were not narrowed at all (a
      // broadly typed template): there is no source to point at.
      string extends TemplateAsyncSources<Template>
      ? unknown
      : ValidateAsyncSlots<TemplateAsyncSources<Template>>;

/** `users:loading`, `users:reloading`, `users:idle` — one state of one source. */
type StateLabel<Demand> = Demand extends unknown
  ? [ReloadNames<Demand>] extends [never]
    ? [IdleNames<Demand>] extends [never]
      ? `${Extract<Demand, string>}:loading`
      : `${IdleNames<Demand>}:idle`
    : `${ReloadNames<Demand>}:reloading`
  : never;

type NamesOfDemands<Demand> =
  | InitialNames<Demand>
  | ReloadNames<Demand>
  | IdleNames<Demand>;

type ValidateAsyncSlots<
  Sources,
  // What the template asks for, minus what an `asyncStateNode` answers.
  Remaining = Exclude<
    DemandsOf<Sources>,
    HandledDemands<Sources> | ShownDemands<Sources>
  >,
  // Every demand the template makes, answered by a boundary or not.
  Present =
    | DemandsOf<Sources>
    | ShownDemands<Sources>
    | DischargedDemands<Sources>
    | MutationNames<Sources>,
  MissingActivity = Exclude<MutationNames<Sources>, ActivityAnswers<Sources>>,
  Twice =
    | DoubleHandledDemands<Sources>
    | Extract<HandledDemands<Sources>, DischargedDemands<Sources>>,
  Hidden = HiddenAnswerLabels<Sources>,
  NotRendered = Exclude<
    NamesOfDemands<HandledDemands<Sources> | LocalDemands<Sources>>,
    NamesOfDemands<Present>
  >,
> = ([HandlerFailureTags<Sources>] extends [never]
  ? unknown
  : {
      readonly ERROR_handler_exception_must_be_caught_in_the_handler: HandlerFailureTags<Sources>;
    }) &
  ([Extract<Sources, HandlerWait>] extends [never]
    ? unknown
    : {
        readonly ERROR_handler_cannot_wait: 'A handler runs at once: start a mutation from it instead of returning a program that waits.';
      }) &
  ([MissingActivity] extends [never]
    ? unknown
    : {
        readonly ERROR_displayed_query_mutation_requires_loading_handler: MissingActivity;
      }) &
  ([InitialNames<Remaining>] extends [never]
    ? unknown
    : {
        readonly ERROR_async_source_loading_without_a_handler: InitialNames<Remaining>;
      }) &
  ([ReloadNames<Remaining>] extends [never]
    ? unknown
    : {
        readonly ERROR_async_source_reloaded_without_a_reloading_handler: ReloadNames<Remaining>;
      }) &
  ([IdleNames<Remaining>] extends [never]
    ? unknown
    : {
        readonly ERROR_async_source_idle_without_a_handler: IdleNames<Remaining>;
      }) &
  ([Twice] extends [never]
    ? unknown
    : {
        readonly ERROR_async_state_handled_twice: StateLabel<Twice>;
      }) &
  ([Hidden] extends [never]
    ? unknown
    : {
        readonly ERROR_async_state_answered_inside_a_pendingNode: Hidden;
      }) &
  ([NotRendered] extends [never]
    ? unknown
    : {
        readonly ERROR_async_state_handled_for_a_source_not_rendered_here: NotRendered;
      }) &
  // An idle handler for a source this template renders but that never idles.
  ([
    Exclude<
      IdleNames<HandledDemands<Sources> | LocalDemands<Sources>>,
      IdleNames<Present> | NotRendered
    >,
  ] extends [never]
    ? unknown
    : {
        readonly ERROR_async_state_idle_handled_for_a_source_that_is_never_idle: Exclude<
          IdleNames<HandledDemands<Sources> | LocalDemands<Sources>>,
          IdleNames<Present> | NotRendered
        >;
      });

/**
 * A template may only render a value whose settled read can raise an exception
 * if the code is handled: from inside a `catchNode`, or by the `exception`
 * handlers of an `asyncStateNode`. Anything left uncovered fails here, on the
 * template argument, naming the codes with nowhere to be handled.
 */
export type ValidSettledExceptions<Template> =
  IsAny<TemplateSettledExceptions<Template>> extends true
    ? unknown
    : string extends TemplateSettledExceptions<Template>
      ? unknown
      : IsAny<TemplateAsyncSources<Template>> extends true
        ? unknown
        : string extends TemplateAsyncSources<Template>
          ? unknown
          : ValidateAsyncExceptions<
              TemplateSettledExceptions<Template>,
              TemplateAsyncSources<Template>
            >;

type ValidateAsyncExceptions<
  Raised,
  Sources,
  MissingWriteFailure = FailureLabel<
    Exclude<WritePairs<Sources>, WriteAnswers<Sources>>
  >,
  Uncaught =
    | Exclude<Raised, HandledCodes<Sources>>
    | ExceptionCodes<Exclude<RaisedPairs<Sources>, HandledPairs<Sources>>>,
  Orphan = ExceptionCodes<
    Exclude<
      HandledPairs<Sources> | LocalPairs<Sources>,
      RaisedPairs<Sources> | DischargedPairs<Sources> | WritePairs<Sources>
    >
  >,
  Twice =
    | DoubleHandledCodes<Sources>
    | ExceptionCodes<Extract<HandledPairs<Sources>, DischargedPairs<Sources>>>,
> = ([MissingWriteFailure] extends [never]
  ? unknown
  : {
      readonly ERROR_displayed_query_mutation_requires_exception_handler: MissingWriteFailure;
    }) &
  ([Uncaught] extends [never]
    ? unknown
    : {
        readonly ERROR_settled_read_exception_not_caught_by_a_catchNode: Uncaught;
      }) &
  ([Orphan] extends [never]
    ? unknown
    : {
        readonly ERROR_async_state_handles_exceptions_not_raised_here: Orphan;
      }) &
  ([Twice] extends [never]
    ? unknown
    : {
        readonly ERROR_async_state_exception_handled_twice: Twice;
      });

/**
 * A reusable child may render `heading()` without a local `headingSection` —
 * the need bubbles. The *parent* that calls that child must wrap the call in
 * `headingSection` (same DNA as `pendingNode` on the parent, not the child).
 */
export type ValidHeadingNeed<Template> =
  IsAny<TemplateHeadingNeed<Template>> extends true
    ? unknown
    : string extends TemplateHeadingNeed<Template>
      ? unknown
      : [Extract<TemplateHeadingNeed<Template>, 'heading-from-child'>] extends [
            never,
          ]
        ? unknown
        : {
            readonly ERROR_child_heading_rendered_outside_a_headingSection: 'heading-from-child';
          };

/**
 * Everything `craftComponent(...)` refuses about a template's async sources, as
 * the error members it would be asked to satisfy. Empty (`unknown`) when the
 * template is valid. Exposed for the type-level tests.
 */
export type ComponentTemplateErrors<Template> = ValidPendingSources<
  NoInfer<Template>
> &
  ValidSettledExceptions<NoInfer<Template>>;

/**
 * What `craftComponent(...)` refuses about the *room* of a template's loading
 * feedback: empty (`unknown`) when every feedback sits under a slot. Apart from
 * `ComponentTemplateErrors` — it answers another question (where), not which
 * sources are handled.
 */
export type ComponentSlotErrors<Template> = ValidAsyncSlots<NoInfer<Template>>;

/**
 * Feedback shown by an `asyncStateNode` must sit in a container that declares
 * how it reserves room (`asyncSlot.overlay/stack/reserved/shift`). The
 * obligation travels the style channel; anything still open at the component
 * root has no slot.
 */
export type ValidAsyncSlots<Template> = [
  Extract<
    CraftNodeChildrenChannels<TemplateChildren<Template>> extends {
      obligations: infer O;
    }
      ? O
      : never,
    AsyncSlotObligation
  >,
] extends [never]
  ? unknown
  : {
      readonly ERROR_async_feedback_without_a_slot: 'Put the feedback under an element whose class uses asyncSlot.overlay, asyncSlot.stack, asyncSlot.reserved({ block }) or asyncSlot.shift(reason).';
    };

type EmptyComponentMeta = {};

export type ComponentOf<
  Name extends string,
  Meta extends ComponentMeta,
  Template extends ComponentFactory,
> = CraftComponent<
  PropsFromFactory<Template>,
  CraftComponentDependencies<
    FactoryYielded<Template>,
    unknown,
    ProvidersFromMeta<Meta>,
    PropsFromFactory<Template>,
    TemplateDependencies<Template>
  >,
  Template,
  Meta,
  Template,
  SealDependencyMap<TemplateDependencies<Template>>,
  Template,
  Name,
  ComponentInitializationExceptionCodesForTemplate<
    Template,
    ProvidersFromMeta<Meta>,
    Template
  >,
  ContentRequirementsOfContext<TemplateInput<Template>>,
  ComponentResidualFieldExceptions<Template, Template>
>;

/**
 * Declares a component with an inline, synchronous template factory that
 * directly returns the rendered children.
 *
 * Local state does not live here — it lives in a `craftService` the component
 * provides, so a rerender reads the same instance instead of building a new one.
 */
export function craftComponent<
  const Name extends string,
  Template extends ComponentFactory,
>(
  name: Name,
  template: Template &
    ValidDirectComponentTemplate<Template> &
    ValidComponentFactoryInputs<Template> &
    ValidPendingSources<NoInfer<Template>> &
    ValidSettledExceptions<NoInfer<Template>> &
    ValidAsyncSlots<NoInfer<Template>> &
    ValidHeadingNeed<NoInfer<Template>> &
    ValidFactoryYields<NoInfer<Template>>,
): ComponentOf<Name, EmptyComponentMeta, Template> {
  return createCraftComponent<Name, EmptyComponentMeta, Template>({
    name,
    meta: {},
    template,
    service: [],
    scopeOwners: [{ name }],
    scopeDefinition: undefined,
  });
}

export function createCraftComponent<
  const Name extends string,
  const Meta extends ComponentMeta,
  Template extends ComponentFactory,
>(definition: {
  readonly name: Name;
  readonly meta: Meta;
  readonly template: Template;
  readonly service: readonly CraftServiceTransform[];
  readonly scopeOwners: readonly ScopeOwner[];
  readonly scopeDefinition: object | undefined;
  readonly composition?: ComponentCompositionDefinition;
}): ComponentOf<Name, Meta, Template> {
  type Props = PropsFromFactory<Template>;
  type ComponentDeps = CraftComponentDependencies<
    FactoryYielded<Template>,
    unknown,
    ProvidersFromMeta<Meta>,
    Props,
    TemplateDependencies<Template>
  >;

  const craftComponent = ((
    props: Props & HostProps = {} as Props & HostProps,
  ): ComponentNode<Props & HostProps, ComponentDeps> => {
    const node = new ɵComponentVNode(
      craftComponent,
      props,
      currentCraftRenderContext(),
    ) as unknown as ComponentNode<Props & HostProps, ComponentDeps>;
    if ('key' in props) {
      Object.defineProperty(node, 'key', {
        configurable: false,
        enumerable: false,
        get: () => (props as Record<string, unknown>)['key'],
      });
    }
    return node;
  }) as unknown as ComponentOf<Name, Meta, Template>;

  const scopeDefinition = definition.scopeDefinition ?? {};
  const scopeOwners = definition.scopeOwners.map((owner, index) =>
    index === 0 && !owner.definition
      ? { ...owner, definition: scopeDefinition }
      : owner,
  );

  Object.defineProperty(craftComponent, CRAFT_COMPONENT, {
    value: {
      ...definition,
      scopeDefinition,
      scopeOwners,
    },
    enumerable: false,
  });

  Object.defineProperty(craftComponent, CRAFT_REGISTRATION_TARGET, {
    value: { kind: 'component', name: definition.name },
    enumerable: false,
  });

  Object.defineProperty(craftComponent, 'pipe', {
    value: (...directives: object[]) =>
      directives.reduce<unknown>((current, directive) => {
        const currentComponent = current as CraftComponent<any>;
        const resolvedDirective = (
          CRAFT_DIRECTIVE in directive
            ? directive
            : ɵPROVIDERS_CALLBACK in directive
              ? sharedProvidersOperator(directive[ɵPROVIDERS_CALLBACK])
              : typeof directive === 'function'
                ? directive(currentComponent)
                : invalidComponentOperator()
        ) as { readonly [CRAFT_DIRECTIVE]: DirectiveDefinition };
        const applied = resolvedDirective[CRAFT_DIRECTIVE];
        const currentDefinition = currentComponent[CRAFT_COMPONENT];
        const providerOnly = declaresOnlyProviders(applied);
        const operator = applied.componentOperator;
        // A list known up front, before any per-instance provider, joins the
        // component's own scope; every other provider declaration is built once
        // per instance, in declaration order.
        const lifted =
          providerOnly &&
          operator?.providers !== undefined &&
          !currentDefinition.composition?.componentProviders;
        return createCraftComponent<any, any, any>({
          name: currentDefinition.name,
          meta: lifted
            ? {
                ...currentDefinition.meta,
                providers: [
                  ...(currentDefinition.meta.providers ?? []),
                  ...operator.providers!,
                ],
              }
            : currentDefinition.meta,
          template: applied.template
            ? (
                applied.template as (
                  base: ComponentTemplate,
                  context: { name: string },
                ) => ComponentTemplate
              )(ɵasGeneratorTemplate(currentDefinition.template), {
                name: currentDefinition.name,
              })
            : currentDefinition.template,
          service: [
            ...(currentDefinition.service ?? []),
            ...(applied.service ?? []),
          ],
          scopeOwners: providerOnly
            ? currentDefinition.scopeOwners
            : [
                ...currentDefinition.scopeOwners,
                {
                  name: applied.name,
                  definition: applied,
                  registrationTarget: resolvedDirective,
                },
              ],
          scopeDefinition: currentDefinition.scopeDefinition,
          composition: lifted
            ? currentDefinition.composition
            : mergeComponentComposition(
                currentDefinition.composition,
                stableProvidersOf(operator),
              ),
        });
      }, craftComponent),
    enumerable: false,
  });

  return craftComponent;
}

/**
 * An operator that only declares providers adds no directive to the component:
 * its providers join the component's own scope.
 */
function declaresOnlyProviders(applied: DirectiveDefinition): boolean {
  const operator = applied.componentOperator;
  return (
    applied.name === 'withProviders' &&
    operator !== undefined &&
    Object.keys(operator).every(
      (key) => key === 'providers' || key === 'componentProviders',
    ) &&
    !applied.template &&
    (applied.service?.length ?? 0) === 0
  );
}

/** A provider list becomes a provider scope built once per instance. */
function stableProvidersOf(
  operator: ComponentCompositionDefinition | undefined,
): ComponentCompositionDefinition | undefined {
  if (!operator?.providers) {
    return operator;
  }
  const { providers, ...rest } = operator;
  return { ...rest, componentProviders: () => providers };
}

/** Adapt the checked, host-independent operator to component composition. */
function sharedProvidersOperator(callback: unknown): object {
  if (typeof callback !== 'function') {
    return invalidComponentOperator();
  }
  // The typed pipe has already checked the callback against this template's
  // inputs. The renderer supplies those inputs when it creates the scope.
  const providers = callback as (
    inputs: object | undefined,
  ) => readonly CraftServiceProvider[];
  return providers.length === 0
    ? providersOperator({ providers: providers(undefined) })
    : providersOperator({ componentProviders: providers });
}

function invalidComponentOperator(): never {
  throw new Error(
    'A component can only be piped through a directive, an operator, or withProviders(...).',
  );
}

type DirectiveDefinition = {
  readonly name: string;
  readonly service: readonly CraftServiceTransform[];
  readonly template?: (baseTemplate: ComponentTemplate) => ComponentTemplate;
  readonly componentOperator?: ComponentCompositionDefinition;
};

function mergeComponentComposition(
  existing: ComponentCompositionDefinition | undefined,
  next: ComponentCompositionDefinition | undefined,
): ComponentCompositionDefinition | undefined {
  if (!existing && !next) {
    return undefined;
  }

  // Keep declaration order across the provider declarations of a pipe.
  const componentProviders =
    existing?.componentProviders && next?.componentProviders
      ? (inputs: object) => [
          ...existing.componentProviders!(inputs),
          ...next.componentProviders!(inputs),
        ]
      : (existing?.componentProviders ?? next?.componentProviders);
  const catchHandlers = next?.catchHandlers ?? existing?.catchHandlers;
  const catchTagHandlers = next?.catchTagHandlers ?? existing?.catchTagHandlers;
  const catchNodePosition =
    next?.catchNodePosition ?? existing?.catchNodePosition;
  const forwardChildExceptions =
    next?.forwardChildExceptions ?? existing?.forwardChildExceptions;
  const fieldExceptionHandlers =
    next?.fieldExceptionHandlers ?? existing?.fieldExceptionHandlers;
  const fieldExceptionOptions =
    next?.fieldExceptionOptions ?? existing?.fieldExceptionOptions;

  return {
    ...(componentProviders ? { componentProviders } : {}),
    ...(catchHandlers ? { catchHandlers } : {}),
    ...(catchTagHandlers ? { catchTagHandlers } : {}),
    ...(catchNodePosition ? { catchNodePosition } : {}),
    ...(forwardChildExceptions ? { forwardChildExceptions } : {}),
    ...(fieldExceptionHandlers ? { fieldExceptionHandlers } : {}),
    ...(fieldExceptionOptions ? { fieldExceptionOptions } : {}),
  };
}
