import type {
  CraftComponentDependencies,
  CraftServiceProvider,
} from '@craft-ts/core';
import {
  createCraftComponent,
  type ComponentOf,
  type ValidAsyncSlots,
  type ValidDirectComponentTemplate,
  type ValidHeadingNeed,
  type ValidPendingSources,
  type ValidSettledExceptions,
} from './component';
import type { ComponentTemplateChannels } from './render/vnode';
import type {
  ComponentCallNode,
  ComponentCallProps,
  ComponentMeta,
  ContentConditionsCheck,
  ContentRequirementsOfContext,
  CraftComponent,
  FactoryYielded,
  PropsFromContext,
  PropsFromFactory,
  TemplateDependencies,
  ValidComponentFactoryInputs,
  ValidFactoryYields,
} from './types';

type GenericTemplate<Inputs extends object, Rendered> = (
  inputs: Inputs,
) => Rendered;

/**
 * The checks of `craftComponent`, one for one. They sit on what the template
 * returns: TypeScript only keeps the type parameters of a generic template when
 * the parameter that receives it is a plain function type.
 */
export type ValidGenericTemplate<
  Inputs extends object,
  Rendered,
> = ValidDirectComponentTemplate<GenericTemplate<Inputs, Rendered>> &
  ValidComponentFactoryInputs<GenericTemplate<Inputs, Rendered>> &
  ValidPendingSources<GenericTemplate<Inputs, Rendered>> &
  ValidSettledExceptions<GenericTemplate<Inputs, Rendered>> &
  ValidAsyncSlots<GenericTemplate<Inputs, Rendered>> &
  ValidHeadingNeed<GenericTemplate<Inputs, Rendered>> &
  ValidFactoryYields<GenericTemplate<Inputs, Rendered>>;

/**
 * The scope a generic component opens, given where it is declared: its type is
 * a plain call signature, so there is no `.pipe(...)` to add one afterwards.
 */
export interface GenericComponentScope<
  Inputs,
  Providers extends readonly CraftServiceProvider[],
> {
  /** Built once per instance when it reads the inputs, as `withProviders`. */
  readonly providers: (inputs: Inputs) => Providers;
}

/** The contract one call of a generic component is checked against. */
export type GenericComponentOf<
  Name extends string,
  Inputs extends object,
  Rendered,
  Providers extends readonly CraftServiceProvider[],
> = ComponentOf<
  Name,
  { readonly providers: Providers },
  GenericTemplate<Inputs, Rendered>
>;

type GenericCallNode<
  CallProps extends object,
  Name extends string,
  Inputs extends object,
  Rendered,
  Providers extends readonly CraftServiceProvider[],
> =
  // Inferred rather than written in place: TypeScript 6 cannot compare the
  // contract with its own dependencies while the template is still generic.
  GenericComponentOf<
    Name,
    Inputs,
    Rendered,
    Providers
  > extends infer Component extends CraftComponent<
    PropsFromFactory<GenericTemplate<Inputs, Rendered>>,
    GenericComponentDependencies<Inputs, Rendered, Providers>
  >
    ? ComponentCallNode<
        CallProps,
        GenericComponentDependencies<Inputs, Rendered, Providers>,
        Component,
        PropsFromContext<Inputs>,
        ComponentTemplateChannels<GenericTemplate<Inputs, Rendered>>
      >
    : unknown;

type GenericComponentDependencies<
  Inputs extends object,
  Rendered,
  Providers extends readonly CraftServiceProvider[],
> = CraftComponentDependencies<
  FactoryYielded<GenericTemplate<Inputs, Rendered>>,
  unknown,
  Providers,
  PropsFromFactory<GenericTemplate<Inputs, Rendered>>,
  TemplateDependencies<GenericTemplate<Inputs, Rendered>>
>;

/**
 * Keeps the exact props of each call: their dependencies, exceptions and
 * projected content are then checked as they are for any component.
 */
export function callProps<CallProps extends object>(
  props: CallProps,
): CallProps {
  return props;
}

/**
 * Declares a component whose template has type parameters: they are inferred
 * again at each call.
 */
export function craftGenericComponent<
  const Name extends string,
  Inputs extends object,
  Rendered,
  CallProps extends object,
  const Providers extends readonly CraftServiceProvider[] = readonly [],
>(
  name: Name,
  template: (
    inputs: Inputs,
  ) => Rendered & ValidGenericTemplate<Inputs, NoInfer<Rendered>>,
  call: (props: CallProps) => CallProps,
  scope?: GenericComponentScope<NoInfer<Inputs>, Providers>,
): (
  props: CallProps &
    ComponentCallProps<PropsFromContext<Inputs>> &
    ContentConditionsCheck<
      NoInfer<CallProps>,
      ContentRequirementsOfContext<Inputs>
    >,
) => GenericCallNode<NoInfer<CallProps>, Name, Inputs, Rendered, Providers>;
export function craftGenericComponent<
  Name extends string,
  Inputs extends object,
  Rendered,
  Providers extends readonly CraftServiceProvider[],
>(
  name: Name,
  template: GenericTemplate<Inputs, Rendered>,
  _call: unknown,
  scope?: GenericComponentScope<object, Providers>,
): (props: never) => unknown {
  const declared = scope?.providers;
  const meta: ComponentMeta =
    // As with `.pipe(withProviders(...))`: a list that reads no input is known
    // here, the others are built once per instance.
    declared?.length === 0 ? { providers: declared({}) } : {};
  return createCraftComponent({
    name,
    meta,
    template,
    service: [],
    scopeOwners: [{ name }],
    scopeDefinition: undefined,
    ...(declared?.length
      ? { composition: { componentProviders: declared } }
      : {}),
  });
}
