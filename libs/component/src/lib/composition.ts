import type {
  AnyCraftException,
  CraftServiceProvider,
  PrimitiveProvidersOperator,
} from '@craft-ts/core';
import { ɵPRIMITIVE_PROVIDERS } from '@craft-ts/core/internal';
import type { CraftNodeChildren } from './render/vnode';
import { applyHostPropsToChildren } from './render/vnode';
import type { HostProps } from './hyperscript';
import { craftDirective } from './directive';
import { craftComponent } from './component';
import {
  COMPONENT_OPERATOR,
  CRAFT_COMPONENT,
  type ComponentFactory,
  type ComponentExceptionGenerator,
  type ComponentBranchOperator,
  type ComponentOperator,
  type ComponentInitializationExceptionsOf,
  type CraftComponent,
  type TemplateInput,
} from './types';

/**
 * The operator of a provider scope: a list known where the operator is applied
 * (`providers`), or one built once per rendered instance (`componentProviders`).
 */
function providersOperator<Providers extends readonly CraftServiceProvider[]>(
  definition:
    | { readonly providers: Providers }
    | { readonly componentProviders: (inputs: object) => Providers },
): ComponentOperator<Providers> {
  const operator = craftDirective(
    'withProviders',
    {},
    {},
    definition,
  ) as unknown as ComponentOperator<Providers>;

  Object.defineProperty(operator, COMPONENT_OPERATOR, {
    value: { kind: 'providers', ...definition },
    enumerable: false,
  });
  return operator;
}

/**
 * Declares the providers of a component's own scope.
 *
 * The callback receives the typed `Input<T>` readers of the template, like a
 * route's `.withProviders(...)` receives its helpers, and runs once per rendered
 * instance. Where it sits in the pipe does not matter: the list and its order
 * stay fixed, and the services it provides stay alive across input, template
 * and host updates. Put what varies in the values passed to a service (a reader
 * consumed by a `craftComputed` or a query's `params`), or choose the providers
 * with `withDynamicProviders`.
 *
 * A callback that declares no parameter reads nothing from the instance: it is
 * read once, where the operator is applied, and the component's scope is
 * prepared from that list.
 *
 * The same operator pipes onto a primitive (`query(...).pipe(withProviders(…))`)
 * or an application config (`craftAppConfig().pipe(withProviders(…))`): one
 * name for every host that takes providers. There it has no inputs to read.
 */
export function withProviders<
  Factory extends ComponentFactory,
  const Providers extends readonly CraftServiceProvider[],
>(
  providers: (inputs: TemplateInput<Factory>) => Providers,
): ((component: {
  readonly [CRAFT_COMPONENT]: { readonly template: Factory };
}) => ComponentOperator<Providers>) &
  PrimitiveProvidersOperator<Providers> {
  const forComponent = () =>
    providers.length === 0
      ? providersOperator({ providers: (providers as () => Providers)() })
      : providersOperator({
          componentProviders: providers as (inputs: object) => Providers,
        });
  return Object.assign(forComponent, {
    [ɵPRIMITIVE_PROVIDERS]: () => providers(noInputs as TemplateInput<Factory>),
  });
}

/** What a callback written for a component reads when it is piped elsewhere. */
const noInputs = new Proxy(
  {},
  {
    get(_target, property) {
      throw new Error(
        `withProviders: input '${String(property)}' only exists on a component; a primitive or an application config has none.`,
      );
    },
  },
);

/**
 * The providers of a conditional scope. `when` reads the component's inputs the
 * way a template does; only the providers of the active branch are resolved.
 */
export interface DynamicProviders<
  Then extends readonly CraftServiceProvider[],
  Else extends readonly CraftServiceProvider[],
> {
  readonly when: () => boolean | Generator<unknown, boolean, unknown>;
  readonly then: () => Then;
  readonly else?: () => Else;
}

/**
 * Chooses the providers of a child scope from the inputs of the component.
 *
 * The scope is a child of the component's own: providers declared before this
 * operator (`withProviders`) stay stable, and each time `when` changes the
 * previous child scope is destroyed before the next one is built. `then` and
 * `else` are checked independently. If the active branch fails, the component
 * does not fall back to the previous scope, and `when` stays observed.
 */
export function withDynamicProviders<
  Factory extends ComponentFactory,
  const Then extends readonly CraftServiceProvider[],
  const Else extends readonly CraftServiceProvider[] = readonly [],
>(
  decide: (inputs: TemplateInput<Factory>) => DynamicProviders<Then, Else>,
): (component: {
  readonly [CRAFT_COMPONENT]: { readonly template: Factory };
}) => ComponentBranchOperator<Then, Else> {
  return () => {
    const operator = craftDirective(
      'withDynamicProviders',
      {},
      {
        template: ((base: ComponentFactory, context?: { name: string }) => {
          const name = context?.name ?? 'DynamicProviders';
          const branches = new Map<'then' | 'else', unknown>();
          return function* (inputs: object, ...rest: unknown[]) {
            const spec = decide(inputs as TemplateInput<Factory>);
            const condition = spec.when();
            const active =
              typeof condition === 'boolean' ? condition : yield* condition;
            const key = active ? 'then' : 'else';
            let branch = branches.get(key) as
              | ((props: object) => unknown)
              | undefined;
            if (!branch) {
              const providers =
                (key === 'then' ? spec.then() : spec.else?.()) ?? [];
              branch = (
                craftComponent(`${name}/${key}`, base as never) as {
                  pipe(operator: unknown): (props: object) => unknown;
                }
              ).pipe(() =>
                providersOperator({
                  componentProviders: () =>
                    providers as readonly CraftServiceProvider[],
                }),
              );
              branches.set(key, branch);
            }
            void rest;
            return branch(inputs);
          };
        }) as never,
      },
      { forwardChildExceptions: true },
    ) as unknown as ComponentBranchOperator<Then, Else>;
    Object.defineProperty(operator, COMPONENT_OPERATOR, {
      value: { kind: 'providers' },
      enumerable: false,
    });
    return operator;
  };
}

export type CatchTagHandlers<Codes extends string> = {
  readonly [Code in Codes]: (
    exception: AnyCraftException & { readonly _tag: Code },
  ) => Generator<unknown, void, unknown>;
};

/** Component-logic adapter for the core catchTag exhaustive algorithm. */
interface CatchTag {
  exhaustive<
    Codes extends string,
    const Handlers extends CatchTagHandlers<Codes> = CatchTagHandlers<Codes>,
  >(
    handlers: CatchTagHandlers<Codes> & Handlers,
  ): ComponentOperator<readonly [], Extract<keyof Handlers, string>>;
  exhaustive<
    Component extends CraftComponent<any>,
    const Handlers extends CatchTagHandlers<
      ComponentInitializationExceptionsOf<NoInfer<Component>>
    > = CatchTagHandlers<ComponentInitializationExceptionsOf<Component>>,
  >(
    component: Component,
    handlers: CatchTagHandlers<
      ComponentInitializationExceptionsOf<NoInfer<Component>>
    > &
      Handlers,
  ): ComponentOperator<readonly [], Extract<keyof Handlers, string>>;
}

function exhaustiveCatchTag<
  Codes extends string,
  const Handlers extends CatchTagHandlers<Codes>,
>(
  handlers: CatchTagHandlers<Codes> & Handlers,
): ComponentOperator<readonly [], Extract<keyof Handlers, string>>;
function exhaustiveCatchTag<
  Component extends CraftComponent<any>,
  const Handlers extends CatchTagHandlers<
    ComponentInitializationExceptionsOf<NoInfer<Component>>
  >,
>(
  component: Component,
  handlers: CatchTagHandlers<
    ComponentInitializationExceptionsOf<NoInfer<Component>>
  > &
    Handlers,
): ComponentOperator<readonly [], Extract<keyof Handlers, string>>;
function exhaustiveCatchTag(
  componentOrHandlers: CraftComponent<any> | CatchTagHandlers<string>,
  maybeHandlers?: CatchTagHandlers<string>,
) {
  return createCatchTagOperator(
    maybeHandlers ?? (componentOrHandlers as CatchTagHandlers<string>),
  );
}

export const catchTag: CatchTag = {
  exhaustive: exhaustiveCatchTag,
};

function createCatchTagOperator<
  Codes extends string,
  const Handlers extends CatchTagHandlers<Codes>,
>(handlers: CatchTagHandlers<Codes> & Handlers) {
  const operator = craftDirective(
    'catchTag.exhaustive',
    {},
    {},
    {
      catchTagHandlers: handlers as unknown as Record<
        string,
        ComponentExceptionGenerator
      >,
    },
  ) as unknown as ComponentOperator<
    readonly [],
    Extract<keyof Handlers, string>
  >;

  Object.defineProperty(operator, COMPONENT_OPERATOR, {
    value: { kind: 'catchTag', catchTagHandlers: handlers },
    enumerable: false,
  });

  return operator;
}

/**
 * Puts host props on what a template rendered.
 *
 * A directive that decorates a component's host — a class, an attribute — has
 * the children in hand, not the host element: this is how it reaches it.
 */
export function withHostProps<Children extends CraftNodeChildren>(
  children: Children,
  hostProps: HostProps,
): Children {
  return applyHostPropsToChildren(children, hostProps) as Children;
}
