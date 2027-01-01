/**
 * The component rendered node: creates the component injector, runs its
 * factory, renders its template, and keeps inputs, host properties and
 * providers in step across updates.
 */

import { CRAFT_NODE } from '../vnode';
import {
  ɵinputReadersOf,
  ɵrunCraftCleanups,
  ɵcraftEffectRef,
  ɵcurrentReserve,
  ɵwhenAwake,
  ɵCraftRenderEffect,
  ɵregisterCraftTarget,
  ɵcreatePreparedChildInjector,
  ɵcraftBatch,
  ɵcraftPrivateCell,
  type ɵCraftPrivateCell,
} from '@craft-ts/core/internal';
import {
  registerCraftSyncTemplateFlush,
  HOST_TAG_LIST,
  executeTemplateTrace,
  CraftGenShortCircuit,
  isCraftGenShortCircuit,
  type CraftServiceProvider,
  type AnyCraftException,
  provideCraftRenderIdentity,
  runInCraftContext,
} from '@craft-ts/core';
import {
  executeCraftComponentFactory,
  renderCraftComponentTemplate,
} from '../../factory-runtime';
import {
  createCraftChildInjector,
  DestroyRef,
  HostElementRef,
  type CraftInjector,
  untracked,
  type EffectRef,
} from '../../host-runtime';
import type { HostProps } from '../../hyperscript';
import { CRAFT_COMPONENT, type CraftComponent } from '../../types';
import {
  type CraftNode,
  type CraftNodeChildren,
  type FieldErrorNode,
  withCraftRenderContext,
} from '../vnode';
import {
  CraftUnhandledExceptionError,
  resolveCatchHandler,
} from '../../catch-node';
import { scopeIdFor } from '../scope-id';
import {
  findCraftTemplateLocator,
  type RuntimeLocatorCriteria,
} from '../../locator';
import type { NativeNode, NativeParent, NativeElement } from './host-nodes';
import {
  type RenderContext,
  RenderAmbient,
  ambientOf,
  type TemplateTraceState,
  childContext,
  renderInOwnInjector,
  traceContext,
} from './render-context';
import { AsyncStateScope } from './async-state-scope';
import { BodyPasses } from './body-passes';
import {
  type RenderedNode,
  keepCleanupError,
  throwCleanupErrors,
  abandonMount,
} from './rendered-children';
import {
  inputKeys,
  newInputKeys,
  hostPropsFromComponentProps,
  sameHostProps,
  HostPropertyBindings,
} from './element-attributes';
import {
  traceComponentLifecycle,
  eagerlyResolveBrandedProviders,
  findResourceException,
  scopeTokens,
  directiveNamesOf,
  NO_HOST_TAGS,
  componentHostName,
  allocateCraftHostName,
  componentHostProviders,
  ComponentScope,
  preparedComponentProviders,
} from './component-host';
import {
  createInputShell,
  ComponentInputsHandler,
  reportUnreadInputs,
} from './component-inputs';
import {
  type FragmentRenderedNode,
  createFragment,
  createSingleRootFragment,
} from './fragment-rendered-nodes';

/**
 * A `craftEffect` whose first run may throw. The kernel only hands back the
 * stop of an effect once that run returns: the failure is held until then, the
 * effect is stopped, and the failure rethrown.
 */
function startComponentEffect(
  name: string,
  body: (onCleanup: (cleanup: () => void) => void) => void,
): EffectRef {
  let initialRender = true;
  let initialFailure: { readonly error: unknown } | undefined;
  const effectRef = ɵcraftEffectRef(name, (onCleanup) => {
    try {
      body(onCleanup);
    } catch (error) {
      if (!initialRender) throw error;
      initialFailure = { error };
    }
  });
  initialRender = false;
  if (initialFailure !== undefined) {
    effectRef.destroy();
    throw initialFailure.error;
  }
  return effectRef;
}

/** The template of an instance that has not rendered it yet. */
const NOT_RENDERED: CraftNodeChildren = [];

export class ComponentRenderedNode implements RenderedNode {
  readonly kind = 'component';
  private destroyed = false;
  /** Told before this is taken down. */
  beforeDestroy: (() => void) | undefined;
  private environmentInjector: CraftInjector | undefined;
  private readonly propKeys: string[];
  // Renderer-private cells: application code receives the values they hold
  // through the input shells, never the cells themselves.
  private readonly propSources: ɵCraftPrivateCell<unknown>[];
  private inputsHandler: ComponentInputsHandler | undefined;
  private readonly hostPropsSource: ɵCraftPrivateCell<
    ReturnType<typeof hostPropsFromComponentProps>
  >;
  private readonly view: FragmentRenderedNode;
  private readonly effectRef: EffectRef;
  private composedTemplateEffect: EffectRef | undefined;
  private componentExceptionEffect: EffectRef | undefined;
  private syncTemplateFlushRelease: (() => void) | undefined;
  private componentFallbackVisible = false;
  private componentFallbackException: AnyCraftException | undefined;
  private readonly componentProviders:
    | readonly CraftServiceProvider[]
    | undefined;
  private readonly templateOnly: boolean;
  private readonly traceState: TemplateTraceState;
  private readonly componentRenderContext: RenderContext;
  private traceCreated = false;
  /** Ambient of this component's own injector, when it has no composition. */
  private ownAmbient: RenderAmbient | undefined;
  // Kept as one array for the whole component: the nodes that read it (a field
  // error boundary looking for validation cases) hold on to the reference.
  private readonly resolvedServices: unknown[] = [];
  private templateArgs: readonly unknown[] = [];
  private latestTemplate: CraftNodeChildren = NOT_RENDERED;
  private readonly bodyPasses = new BodyPasses();
  private registrationReleases: (() => void)[] = [];
  private readonly hostBindings: HostPropertyBindings | undefined;

  private component: CraftComponent<object>;
  private readonly context: RenderContext;

  constructor(
    component: CraftComponent<object>,
    props: object,
    parent: NativeParent,
    before: NativeNode | null,
    context: RenderContext,
    hostTarget?: NativeElement,
    templateContext?: { readonly value: unknown },
    additionalProviders: readonly CraftServiceProvider[] = [],
    declarationContext?: RenderContext,
  ) {
    this.component = component;
    this.context = context;
    this.templateOnly = templateContext !== undefined;
    const definition = component[CRAFT_COMPONENT];
    const declared = definition.composition;
    // A composition that only declares providers is a scope like any other: the
    // component renders in its own injector, with those providers in it.
    const providerOnly =
      declared !== undefined &&
      Object.keys(declared).every((key) => key === 'componentProviders');
    const composition = providerOnly ? undefined : declared;
    const ownScope = scopeIdFor(
      definition.scopeDefinition,
      definition.name,
      context.scopeNames ?? context.ssr?.scopeNames,
    );
    this.traceState = { renderCount: 0 };
    const componentRenderContext = childContext(context, {
      ownerScope: ownScope,
      rootScope: scopeTokens(context.rootScope, ownScope),
      componentName: definition.name,
      declarationContext: declarationContext ?? context,
      directiveNames: directiveNamesOf(definition),
      traceState: this.traceState,
      asyncStates: new AsyncStateScope(),
    });
    this.componentRenderContext = componentRenderContext;
    this.hostBindings = hostTarget
      ? new HostPropertyBindings(hostTarget, context)
      : undefined;
    const componentElement =
      hostTarget ??
      (context.renderer.isElement(parent)
        ? parent
        : (context.renderer.parentOf(parent) as NativeElement | null));
    // The runtime accepts any parent injector even
    // though the public helper narrows the type to CraftInjector. Keep
    // the immediate parent here: unwrapping it through
    // `get(CraftInjector)` would skip route-scoped providers such as
    // CraftRouteContext and ChildrenOutletContexts.
    const parentInjector = context.injector as CraftInjector;
    this.propKeys = this.templateOnly ? [] : inputKeys(props);
    this.propSources = this.propKeys.map((key) =>
      ɵcraftPrivateCell((props as Record<string, unknown>)[key]),
    );
    this.hostPropsSource = ɵcraftPrivateCell(
      hostPropsFromComponentProps(props as Readonly<Record<string, unknown>>),
    );

    // A shell is created when the template first reads its input: an input
    // the template never reads costs nothing.
    const inputShells: unknown[] = [];
    const inputShell = (index: number): unknown =>
      (inputShells[index] ??= createInputShell(
        this.propSources[index],
        declarationContext ?? context,
      ));

    // A component takes its inputs as one object. The callable shell keeps the
    // historical Input<T> invocation while exposing the object's properties.
    const args = this.templateOnly
      ? [templateContext?.value]
      : [
          new Proxy(
            ((...callbackArgs: unknown[]) =>
              (inputShell(0) as (...args: unknown[]) => unknown)(
                ...callbackArgs,
              )) as (...args: unknown[]) => unknown,
            (this.inputsHandler = new ComponentInputsHandler(
              this.propKeys,
              this.propSources,
              inputShell,
              declarationContext ?? context,
            )),
          ),
        ];

    this.templateArgs = args;
    try {
      const componentProviders = declared?.componentProviders;
      this.componentProviders = componentProviders
        ? untracked(() => componentProviders(args[0] as object))
        : undefined;

      let scopeInjector: CraftInjector | undefined;
      let scope: ComponentScope | undefined;
      if (!composition) {
        const scopedProviders = this.componentProviders
          ? [...additionalProviders, ...this.componentProviders]
          : additionalProviders;
        if (scopedProviders.length === 0) {
          scope = new ComponentScope(
            componentRenderContext.identity,
            componentElement,
          );
        }
        scopeInjector =
          scope !== undefined
            ? ɵcreatePreparedChildInjector(
                preparedComponentProviders(definition),
                parentInjector,
                scope,
              )
            : createCraftChildInjector(
                [
                  ...componentHostProviders(definition),
                  provideCraftRenderIdentity(componentRenderContext.identity),
                  ...(definition.meta.providers ?? []),
                  {
                    provide: HostElementRef,
                    useValue: new HostElementRef(componentElement),
                  },
                  ...scopedProviders,
                ],
                parentInjector,
                'CraftComponent',
              );
        // A service transform wraps what the scope above resolved, so it has to
        // live one scope below the providers it decorates.
        this.environmentInjector = definition.service.length
          ? createCraftChildInjector(
              [...definition.service],
              scopeInjector,
              'CraftComponentServiceTransforms',
            )
          : scopeInjector;
        // Nothing this component declares can change what its parent resolved.
        const inheritsAmbient =
          (definition.meta.providers?.length ?? 0) === 0 &&
          scopedProviders.length === 0 &&
          definition.service.length === 0;
        this.ownAmbient = new RenderAmbient(
          this.environmentInjector,
          inheritsAmbient ? ambientOf(context) : undefined,
        );
        if (inheritsAmbient) {
          this.ownAmbient.nameHost(definition.name, parentInjector);
          if (scope) scope.ambient = this.ownAmbient;
        }
        this.traceCreated = true;
        if (this.ownAmbient.development) {
          traceComponentLifecycle(
            this.environmentInjector,
            'create',
            definition.name,
            this.traceState.renderCount,
          );
        }
      }
      if (!composition) {
        this.registerRuntimeTargets(
          definition,
          undefined,
          this.environmentInjector!,
        );
      }

      // A plain component renders in its own injector from the start: the
      // context built above, which nothing else holds yet, becomes the context
      // of its view instead of being copied into it.
      const viewContext = composition
        ? childContext(componentRenderContext, {
            injector: parentInjector,
            componentContext: this.resolvedServices,
            ambient: componentRenderContext.ambient,
          })
        : renderInOwnInjector(
            componentRenderContext,
            this.environmentInjector as CraftInjector,
            this.resolvedServices,
            this.ownAmbient,
          );
      this.view = composition
        ? createFragment(parent, before, viewContext, [], 'craft-component')
        : createSingleRootFragment(
            parent,
            before,
            viewContext,
            'craft-component',
          );

      if (composition) {
        this.effectRef = untracked(() =>
          runInCraftContext(parentInjector, () =>
            startComponentEffect(
              'component-render',
              (onCleanup: (cleanup: () => void) => void) => {
                // The scope is stable whatever the providers' form: template and
                // host updates are tracked by the dedicated template effect below.
                untracked(() =>
                  this.refreshComposedComponent(
                    definition,
                    args,
                    componentElement,
                    parentInjector,
                    additionalProviders,
                    hostTarget,
                    context,
                    componentRenderContext,
                    onCleanup,
                  ),
                );
              },
            ),
          ),
        );
        return;
      }

      const environmentInjector = this.environmentInjector!;
      // A first render that throws must not leave a live effect behind: the
      // kernel hands back the stop only once that run returns, so its failure
      // is held until then, the effect is stopped, and the failure rethrown.
      let initialRender = true;
      let initialFailure: { readonly error: unknown } | undefined;
      let providersChecked =
        this.componentProviders === undefined &&
        definition.meta.providers === undefined;
      // The same effect a binding gets: owned and destroyed by this node. Like
      // `craftEffect`, it also stops with the injector it renders in.
      const renderEffect = new ɵCraftRenderEffect(
        'component-render',
        () => {
          // Releasing the component can write what its body reads: no new run
          // starts in an injector that is going away.
          if (environmentInjector.destroyed) return;
          try {
            if (!providersChecked) {
              // An abstract service implemented with an exception is raised even
              // when the template never reads it.
              const providerException = eagerlyResolveBrandedProviders(
                [
                  ...(definition.meta.providers ?? []),
                  ...(this.componentProviders ?? []),
                ],
                environmentInjector,
              );
              if (providerException) {
                throw new CraftGenShortCircuit(providerException);
              }
              providersChecked = true;
            }
            const callSiteHostProps = this.hostPropsSource();
            // A context of its own for each render: content declared by this
            // render is told apart from the previous one by it.
            const renderContext = childContext(componentRenderContext);
            this.traceState.renderCount += 1;
            const renderTemplate = (passInjector: CraftInjector) =>
              withCraftRenderContext(renderContext, () => {
                renderContext.asyncStates?.sweep();
                this.resolvedServices.length = 0;
                return renderCraftComponentTemplate(
                  definition,
                  args,
                  callSiteHostProps,
                  passInjector,
                  (instance) => this.resolvedServices.push(instance),
                  ambientOf(renderContext).fnAdapter,
                );
              });
            this.bodyPasses.run(
              environmentInjector,
              (passInjector) =>
                ambientOf(renderContext).development
                  ? executeTemplateTrace(
                      renderContext.injector,
                      traceContext(
                        renderContext,
                        'component',
                        this.traceState.renderCount === 1
                          ? 'initialRender'
                          : 'update',
                        definition.name,
                      ),
                      () => renderTemplate(passInjector),
                    )
                  : renderTemplate(passInjector),
              (template) => {
                this.latestTemplate = template;
                this.view.patchChildren(template);
              },
            );
            if (this.hostBindings) {
              this.hostBindings.patch(callSiteHostProps);
            }
            context.exceptionBoundaryResolved?.();
          } catch (error) {
            if (
              isCraftGenShortCircuit(error) &&
              context.exceptionBoundary?.(error.exception)
            ) {
              this.view.patchChildren([]);
              return;
            }
            const failure = isCraftGenShortCircuit(error)
              ? new CraftUnhandledExceptionError(error.exception)
              : error;
            if (!initialRender) throw failure;
            initialFailure = { error: failure };
          }
        },
        environmentInjector,
        this.ownAmbient ?? new RenderAmbient(environmentInjector, undefined),
      );
      initialRender = false;
      if (initialFailure !== undefined) {
        renderEffect.destroy();
        throw initialFailure.error;
      }
      if (
        scope !== undefined &&
        environmentInjector === scopeInjector &&
        'ɵonDestroyFirst' in environmentInjector
      ) {
        // The injector tells its scope when it goes: nothing to register.
        scope.effect = renderEffect;
      } else {
        const stopWithInjector = () => renderEffect.destroy();
        const owner = environmentInjector as CraftInjector & {
          ɵonDestroy?: (callback: () => void) => void;
        };
        if (typeof owner.ɵonDestroy === 'function') {
          owner.ɵonDestroy(stopWithInjector);
        } else {
          environmentInjector.get(DestroyRef).onDestroy(stopWithInjector);
        }
      }
      this.effectRef = renderEffect;
    } catch (error) {
      abandonMount(error, context, (detached) => this.destroy(detached));
    }
  }

  /**
   * Development only, for a call written in a template. A template that has not
   * rendered yet (suspended) has read nothing, so nothing is said about it.
   */
  reportUnreadInputs(): void {
    if (this.latestTemplate === NOT_RENDERED || !this.inputsHandler) return;
    reportUnreadInputs(
      this.component[CRAFT_COMPONENT].name,
      this.inputsHandler.unreadKeys(),
      [
        this.component[CRAFT_COMPONENT].template,
        // The inputs object itself, as `withProviders((inputs) => …)` got it.
        ...ɵinputReadersOf(this.templateArgs[0] as object),
      ],
    );
  }

  firstNode(): NativeNode {
    return this.view.firstNode();
  }

  private refreshComposedComponent(
    definition: (typeof this.component)[typeof CRAFT_COMPONENT],
    args: readonly unknown[],
    componentElement: NativeElement | null,
    parentInjector: CraftInjector,
    additionalProviders: readonly CraftServiceProvider[],
    hostTarget: NativeElement | undefined,
    context: RenderContext,
    componentRenderContext: RenderContext,
    onCleanup: (cleanup: () => void) => void,
  ): void {
    const composition = definition.composition;
    if (!composition) {
      return;
    }

    this.view.patchChildren([]);
    this.environmentInjector = createCraftChildInjector(
      [
        ...componentHostProviders(definition),
        provideCraftRenderIdentity(componentRenderContext.identity),
        ...(definition.meta.providers ?? []),
        ...(this.componentProviders ?? []),
        {
          provide: HostElementRef,
          useValue: new HostElementRef(componentElement),
        },
        ...additionalProviders,
      ],
      parentInjector,
      'CraftComponent',
    );

    if (!this.traceCreated) {
      this.traceCreated = true;
      traceComponentLifecycle(
        this.environmentInjector,
        'create',
        definition.name,
        this.traceState.renderCount,
      );
    }

    const environmentInjector = this.environmentInjector;
    let renderInjector = environmentInjector;
    onCleanup(() => {
      ɵrunCraftCleanups([
        () => {
          ɵrunCraftCleanups(this.registrationReleases.splice(0));
        },
        () => {
          this.registrationReleases = [];
        },
        () => {
          this.composedTemplateEffect?.destroy();
        },
        () => {
          this.composedTemplateEffect = undefined;
        },
        () => {
          this.syncTemplateFlushRelease?.();
        },
        () => {
          this.syncTemplateFlushRelease = undefined;
        },
        () => {
          this.componentExceptionEffect?.destroy();
        },
        () => {
          this.componentExceptionEffect = undefined;
        },
        () => {
          this.componentFallbackVisible = false;
        },
        () => {
          this.componentFallbackException = undefined;
        },
        () => {
          this.view.patchChildren([]);
        },
        () => {
          renderInjector.destroy();
        },
        () => {
          if (renderInjector !== environmentInjector) {
            environmentInjector.destroy();
          }
        },
        () => {
          if (this.environmentInjector === renderInjector) {
            this.environmentInjector = undefined;
          }
        },
      ]);
    });

    let renderContext: RenderContext;
    const handledResourceExceptionCodes = new Set<string>();
    const forwardsChildExceptions =
      composition.forwardChildExceptions === true &&
      (composition.catchNodePosition !== undefined ||
        composition.catchTagHandlers !== undefined);
    const componentBoundary =
      composition.catchNodePosition || forwardsChildExceptions
        ? (exception: AnyCraftException): boolean => {
            if (
              !composition.catchHandlers?.[exception._tag] &&
              !(
                forwardsChildExceptions &&
                composition.catchTagHandlers?.[exception._tag]
              )
            ) {
              return context.exceptionBoundary?.(exception) ?? false;
            }
            this.renderComposedException(
              definition,
              exception,
              renderInjector,
              renderContext,
              context,
              hostTarget,
            );
            return true;
          }
        : undefined;
    renderContext = childContext(componentRenderContext, {
      injector: environmentInjector,
      handledResourceExceptionCodes,
      ...(componentBoundary
        ? {
            exceptionBoundary: componentBoundary,
          }
        : {}),
    });
    try {
      const providerException = eagerlyResolveBrandedProviders(
        [
          ...(definition.meta.providers ?? []),
          ...(this.componentProviders ?? []),
        ],
        environmentInjector,
      );
      if (providerException) {
        renderContext = childContext(componentRenderContext, {
          injector: environmentInjector,
        });
        this.view.updateContext(renderContext);
        this.renderComposedException(
          definition,
          providerException,
          environmentInjector,
          renderContext,
          context,
          hostTarget,
        );
        return;
      }
      if (definition.service.length > 0) {
        renderInjector = createCraftChildInjector(
          [...definition.service],
          environmentInjector,
          'CraftComponentProviders',
        );
        this.environmentInjector = renderInjector;
      }
      renderContext = childContext(componentRenderContext, {
        injector: renderInjector,
        handledResourceExceptionCodes,
        componentContext: this.resolvedServices,
        ...(forwardsChildExceptions && componentBoundary
          ? { exceptionBoundary: componentBoundary }
          : {}),
      });
      this.view.updateContext(renderContext);
      this.registerRuntimeTargets(definition, undefined, renderInjector);
    } catch (error) {
      if (!isCraftGenShortCircuit(error)) {
        throw error;
      }

      if (this.context.exceptionBoundary?.(error.exception)) {
        return;
      }

      this.renderComposedException(
        definition,
        error.exception,
        renderInjector,
        renderContext,
        context,
        hostTarget,
      );
      return;
    }

    this.composedTemplateEffect = untracked(() =>
      runInCraftContext(renderInjector, () =>
        startComponentEffect('component-template', () => {
          this.renderComposedTemplate(
            definition,
            args,
            renderInjector,
            renderContext,
            context,
            hostTarget,
          );
          if (composition.catchNodePosition && !this.componentExceptionEffect) {
            this.installComponentExceptionEffect(
              definition,
              args,
              renderInjector,
              renderContext,
              context,
              hostTarget,
            );
          }
        }),
      ),
    );
    this.syncTemplateFlushRelease?.();
    // A view-transition commit must not redraw a component held in reserve.
    const reserve = ɵcurrentReserve();
    let cancelHeld: (() => void) | undefined;
    const flush = () => {
      this.renderComposedTemplate(
        definition,
        args,
        renderInjector,
        renderContext,
        context,
        hostTarget,
      );
    };
    const release = registerCraftSyncTemplateFlush(() => {
      if (!reserve) return flush();
      cancelHeld?.();
      cancelHeld = ɵwhenAwake(reserve, flush);
    }, renderInjector);
    this.syncTemplateFlushRelease = () => {
      cancelHeld?.();
      release();
    };
  }

  private installComponentExceptionEffect(
    definition: (typeof this.component)[typeof CRAFT_COMPONENT],
    args: readonly unknown[],
    renderInjector: CraftInjector,
    renderContext: RenderContext,
    context: RenderContext,
    hostTarget: NativeElement | undefined,
  ): void {
    this.componentExceptionEffect = untracked(() =>
      runInCraftContext(renderInjector, () =>
        ɵcraftEffectRef(
          'component-catch-node-resource-exceptions',
          () => {
            const exception = findResourceException(this.resolvedServices);
            if (exception) {
              if (
                renderContext.handledResourceExceptionCodes?.has(exception._tag)
              ) {
                if (this.componentFallbackVisible) {
                  this.componentFallbackVisible = false;
                  this.componentFallbackException = undefined;
                  untracked(() =>
                    this.renderComposedTemplate(
                      definition,
                      args,
                      renderInjector,
                      renderContext,
                      context,
                      hostTarget,
                    ),
                  );
                }
                return;
              }
              if (
                this.componentFallbackVisible &&
                this.componentFallbackException === exception
              ) {
                return;
              }
              this.componentFallbackVisible = true;
              this.componentFallbackException = exception;
              untracked(() =>
                this.renderComposedException(
                  definition,
                  exception,
                  renderInjector,
                  renderContext,
                  context,
                  hostTarget,
                  true,
                ),
              );
            } else if (this.componentFallbackVisible) {
              this.componentFallbackVisible = false;
              this.componentFallbackException = undefined;
              untracked(() =>
                this.renderComposedTemplate(
                  definition,
                  args,
                  renderInjector,
                  renderContext,
                  context,
                  hostTarget,
                ),
              );
            }
          },
          { manualCleanup: true },
        ),
      ),
    );
  }

  private registerRuntimeTargets(
    definition: (typeof this.component)[typeof CRAFT_COMPONENT],
    factoryContext: unknown,
    injector: CraftInjector,
  ): void {
    if (this.registrationReleases.length > 0) {
      ɵrunCraftCleanups(this.registrationReleases.splice(0));
    }
    // What a plain component already knows of its own injector: no lookup of
    // the wrappers at each instance, and its tag list read once for both its
    // host name and the tags of its effects.
    const ambient =
      injector === this.environmentInjector ? this.ownAmbient : undefined;
    const wrappers = ambient?.targetWrappers;
    let hostName: string;
    if (ambient?.namesHost) {
      hostName = `component:${definition.name}#${ambient.drawOrdinal()}`;
    } else {
      const tags = injector.get(HOST_TAG_LIST, NO_HOST_TAGS);
      ambient?.seedOwnerTags(tags);
      hostName = componentHostName(injector, definition.name, tags);
    }
    const release = ɵregisterCraftTarget(
      injector,
      this.component,
      factoryContext,
      hostName,
      true,
      wrappers,
    );
    const owners = definition.scopeOwners;
    if (owners.length === 1 && owners[0].registrationTarget === undefined) {
      // No directive composed around the component: one registration.
      this.registrationReleases = [release];
      return;
    }
    this.registrationReleases = [
      release,
      ...owners.flatMap((owner) =>
        owner.registrationTarget === undefined
          ? []
          : [
              ɵregisterCraftTarget(
                injector,
                owner.registrationTarget,
                factoryContext,
                allocateCraftHostName(injector, 'directive', owner.name),
                true,
                wrappers,
              ),
            ],
      ),
    ];
  }

  private renderComposedTemplate(
    definition: (typeof this.component)[typeof CRAFT_COMPONENT],
    args: readonly unknown[],
    renderInjector: CraftInjector,
    renderContext: RenderContext,
    context: RenderContext,
    hostTarget: NativeElement | undefined,
  ): void {
    if (this.componentFallbackVisible || renderInjector.destroyed) return;
    try {
      this.traceState.renderCount += 1;
      this.bodyPasses.run(
        renderInjector,
        (passInjector) =>
          this.composedTemplateChildren(
            definition,
            args,
            renderContext,
            passInjector,
          ),
        (rendered) => {
          const children = this.withComponentFieldError(
            definition,
            rendered.children,
          );
          this.latestTemplate = children;
          this.view.patchChildren(children);
          this.hostBindings?.patch(rendered.hostProps);
        },
      );
    } catch (error) {
      if (!isCraftGenShortCircuit(error)) throw error;
      if (renderContext.exceptionBoundary?.(error.exception)) return;
      this.renderComposedException(
        definition,
        error.exception,
        renderInjector,
        renderContext,
        context,
        hostTarget,
      );
      return;
    }
    renderContext.exceptionBoundaryResolved?.();
  }

  private composedTemplateChildren(
    definition: (typeof this.component)[typeof CRAFT_COMPONENT],
    args: readonly unknown[],
    renderContext: RenderContext,
    passInjector: CraftInjector,
  ): { readonly children: CraftNodeChildren; readonly hostProps: HostProps } {
    this.view.updateContext(
      childContext(renderContext, {
        componentContext: this.resolvedServices,
      }),
    );
    const callSiteHostProps = this.hostPropsSource();
    const hostProps = callSiteHostProps;
    return {
      children: executeTemplateTrace(
        renderContext.injector,
        traceContext(
          renderContext,
          'component',
          this.traceState.renderCount === 1 ? 'initialRender' : 'update',
          definition.name,
        ),
        () =>
          withCraftRenderContext(renderContext, () => {
            renderContext.asyncStates?.sweep();
            this.resolvedServices.length = 0;
            return renderCraftComponentTemplate(
              definition,
              args,
              callSiteHostProps,
              passInjector,
              (instance) => this.resolvedServices.push(instance),
            );
          }),
      ),
      hostProps,
    };
  }

  private withComponentFieldError(
    definition: (typeof this.component)[typeof CRAFT_COMPONENT],
    children: CraftNodeChildren,
  ): CraftNodeChildren {
    const handlers = definition.composition?.fieldExceptionHandlers;
    const options = definition.composition?.fieldExceptionOptions;
    if (!handlers || !options) return children;
    return {
      kind: 'field-error',
      [CRAFT_NODE]: true,
      source: children,
      handlers,
      options,
    } as FieldErrorNode<any, any, any, any>;
  }

  private renderComposedException(
    definition: (typeof this.component)[typeof CRAFT_COMPONENT],
    exception: AnyCraftException,
    environmentInjector: CraftInjector,
    renderContext: RenderContext,
    context: RenderContext,
    hostTarget: NativeElement | undefined,
    preserveSource = false,
  ): void {
    const blockHandler =
      definition.composition?.catchHandlers?.[exception._tag];
    const tagHandler =
      definition.composition?.catchTagHandlers?.[exception._tag];
    if (!blockHandler && !tagHandler) {
      if (this.context.exceptionBoundary?.(exception)) {
        return;
      }
      throw new CraftUnhandledExceptionError(exception);
    }

    this.view.updateContext(renderContext);
    const hostProps = this.hostPropsSource();
    if (tagHandler) {
      try {
        executeCraftComponentFactory(
          function* () {
            return yield* tagHandler(exception);
          },
          [],
          environmentInjector,
        );
      } catch (error) {
        if (!isCraftGenShortCircuit(error)) throw error;
        if (context.exceptionBoundary?.(error.exception)) return;
        throw new CraftUnhandledExceptionError(error.exception);
      }
      this.view.patchChildren([]);
    } else {
      const resolved = runInCraftContext(environmentInjector, () =>
        resolveCatchHandler(
          blockHandler!,
          exception,
          false,
          definition.composition?.catchNodePosition ?? 'after',
        ),
      );
      if (preserveSource && resolved.showSource) {
        try {
          this.bodyPasses.run(
            environmentInjector,
            (passInjector) =>
              untracked(() =>
                this.composedTemplateChildren(
                  definition,
                  this.templateArgs,
                  renderContext,
                  passInjector,
                ),
              ),
            (source) => {
              const shown = this.withComponentFieldError(
                definition,
                source.children,
              );
              this.view.patchChildren(
                resolved.position === 'before'
                  ? [resolved.children, shown]
                  : [shown, resolved.children],
              );
              this.hostBindings?.patch(source.hostProps);
            },
          );
        } catch (error) {
          if (!isCraftGenShortCircuit(error)) throw error;
          this.view.patchChildren(resolved.children);
        }
      } else {
        this.view.patchChildren(resolved.children);
      }
    }
    this.hostBindings?.patch(hostProps);
  }

  lastNode(): NativeNode {
    return this.view.lastNode();
  }

  patch(node: CraftNode): boolean {
    if (
      node.kind !== 'component' ||
      node.component !== this.component ||
      (node.injector !== undefined && node.injector !== this.context.injector)
    ) {
      return false;
    }

    const props = node.props as Record<string, unknown>;
    if (!this.templateOnly && !this.addInputs(props)) return false;
    this.publishProps(props);
    return true;
  }

  /**
   * Gives the instance the inputs it was mounted without. One it already looked
   * for cannot be added: what it built from the absence would stay, so another
   * instance takes its place.
   */
  private addInputs(props: Record<string, unknown>): boolean {
    const added = newInputKeys(props, this.propKeys);
    if (added === undefined) return true;
    if (added.some((key) => this.inputsHandler?.lookedFor(key))) return false;
    for (const key of added) {
      this.propKeys.push(key);
      this.propSources.push(ɵcraftPrivateCell<unknown>(undefined));
    }
    return true;
  }

  private publishProps(props: Record<string, unknown>): void {
    // One update, not one per input: effects run synchronously, so each separate write
    // would run the component's template again with the others still the old value, and
    // a component with twelve inputs would be drawn thirteen times for one change —
    // each of them patching its own children the same way.
    ɵcraftBatch(() => {
      this.propKeys.forEach((key, index) => {
        this.propSources[index].set(props[key]);
      });
      // The host properties are a new object at every patch. Publishing it as
      // it is would run the component's template again each time its parent
      // renders, inputs unchanged: only a difference is a change.
      const hostProps = hostPropsFromComponentProps(
        props as Readonly<Record<string, unknown>>,
      );
      if (!sameHostProps(untracked(this.hostPropsSource), hostProps)) {
        this.hostPropsSource.set(hostProps);
      }
    });
  }

  updateProps(props: object): void {
    if (this.templateOnly) {
      return;
    }

    // Asked of this instance: nothing can replace it here.
    this.publishProps(props as Record<string, unknown>);
  }

  updateContext(context: unknown): void {
    if (!this.templateOnly) {
      throw new Error('Cannot update the inputs of a mounted component.');
    }

    this.templateArgs = [context];
    const definition = this.component[CRAFT_COMPONENT];
    const callSiteHostProps = this.hostPropsSource();
    const hostProps = callSiteHostProps;
    this.traceState.renderCount += 1;
    const owner = this.environmentInjector ?? this.context.injector;
    this.bodyPasses.run(
      owner,
      (passInjector) =>
        executeTemplateTrace(
          owner,
          traceContext(
            this.componentRenderContext,
            'component',
            this.traceState.renderCount === 1 ? 'initialRender' : 'update',
            definition.name,
          ),
          () =>
            renderCraftComponentTemplate(
              definition,
              this.templateArgs,
              callSiteHostProps,
              passInjector,
            ),
        ),
      (template) => {
        this.latestTemplate = template;
        this.view.patchChildren(template);
      },
    );
    this.hostBindings?.patch(hostProps);
  }

  locator(
    host: NativeElement,
    tag: string,
    criteria: RuntimeLocatorCriteria,
  ): NativeElement | undefined {
    return findCraftTemplateLocator(
      this.context.renderer,
      host,
      this.latestTemplate,
      tag,
      criteria,
    );
  }

  destroy(detached?: boolean): void {
    if (this.destroyed) return;
    this.destroyed = true;
    // Every release runs, in this order, before any failure surfaces.
    let errors: unknown[] | undefined;
    // While everything it holds is still there.
    try {
      this.beforeDestroy?.();
    } catch (error) {
      errors = keepCleanupError(errors, error);
    }
    if (this.traceCreated) {
      try {
        // Nothing traces outside development: no trace to build then.
        if (this.ownAmbient?.development !== false) {
          traceComponentLifecycle(
            this.environmentInjector ?? this.context.injector,
            'destroy',
            this.componentRenderContext.componentName ?? 'unknown',
            this.traceState.renderCount,
          );
        }
        this.traceCreated = false;
      } catch (error) {
        errors = keepCleanupError(errors, error);
      }
    }
    try {
      this.effectRef?.destroy();
    } catch (error) {
      errors = keepCleanupError(errors, error);
    }
    if (this.hostBindings) {
      try {
        this.hostBindings.destroy();
      } catch (error) {
        errors = keepCleanupError(errors, error);
      }
    }
    try {
      this.view?.destroy(detached);
    } catch (error) {
      errors = keepCleanupError(errors, error);
    }
    if (this.environmentInjector) {
      try {
        this.environmentInjector.destroy();
      } catch (error) {
        errors = keepCleanupError(errors, error);
      }
    }
    throwCleanupErrors(errors);
  }
}
