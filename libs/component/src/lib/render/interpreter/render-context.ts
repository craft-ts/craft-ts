/**
 * The render context a rendered node mounts in: renderer, injector, hydration
 * cursor, replay targets and template trace, with the ambient state shared by
 * one injector, and the helpers that derive child contexts from it.
 */

import {
  ɵeffectOwnerTags,
  ɵeffectRegistry,
  ɵcraftTargetWrappers,
  ɵchildCraftRenderIdentity,
  ɵcreateCraftReplayTargetTree,
  ɵfallbackComponentRegister,
  ɵinjectComponentRegister,
  type ɵCraftReplayTargetTree,
  ɵinjectCraftMatch,
  ɵinjectCraftChildMatch,
} from '@craft-ts/core/internal';
import {
  injectFnWrapper,
  isCraftDevelopment,
  type AppSnapshotRegistry,
  type FnFactoryAdapter,
  type CraftTargetWrapper,
  type AnyCraftException,
  type FieldExceptionBoundaryRegistration,
  type TemplateTraceContext,
  type CraftRenderIdentity,
  type CraftDomEvent,
  runInCraftContext,
  HOST_TAG_LIST,
} from '@craft-ts/core';
import type { CraftInjector } from '../../host-runtime';
import { CRAFT_COMPONENT } from '../../types';
import type { CraftNode } from '../vnode';
import type { HydrationCursor } from '../hydration';
import type { CraftSsrCoordinator } from '../ssr-coordinator';
import type { Renderer } from './host-nodes';
import type { AsyncStateScope } from './async-state-scope';
import { NO_HOST_TAGS } from './component-host';

export interface RenderContext {
  readonly renderer: Renderer;
  readonly injector: CraftInjector;
  readonly componentContext?: unknown;
  readonly componentName?: string;
  readonly ownerScope?: string;
  readonly rootScope?: string;
  /**
   * Reports an exception to the nearest `catchNode`. `token` identifies the
   * reporter: the boundary keeps its fallback up until every reporter has
   * either recovered or been destroyed, so a re-render between the failure and
   * the recovery cannot strand it.
   */
  readonly exceptionBoundary?: (
    exception: AnyCraftException,
    token?: object,
  ) => boolean;
  readonly exceptionBoundaryResolved?: (token?: object) => void;
  /** Nearest `pendingNode` boundary, notified by any binding that suspends on a load. */
  readonly pendingBoundary?: PendingBoundaryRegistration;
  /**
   * What the component's `asyncStateNode`s answer. One per component, shared
   * by every node of its template — an `asyncStateNode` has no ancestor
   * relation to the data it reports on.
   */
  readonly asyncStates?: AsyncStateScope;
  readonly handledResourceExceptionCodes?: Set<string>;
  readonly fieldExceptionBoundary?: FieldExceptionBoundaryRegistration;
  /** Lexical context of content declared by the parent component. */
  readonly declarationContext?: RenderContext;
  /**
   * How the nearest `asyncSlot` above seats a feedback: over the data it
   * leaves in place, or in place of it. Read from the container's class.
   */
  readonly asyncSlotPlacement?: 'over' | 'replace';
  /** Current heading outline level (1–6). `heading()` reads this; `headingSection` increments it. */
  readonly headingLevel?: number;
  /** Directives composed around the current component. */
  readonly directiveNames?: readonly string[];
  /** Mutable render number shared by one component and its nested views. */
  readonly traceState?: TemplateTraceState;
  readonly mode: 'create' | 'hydrate';
  readonly identity: CraftRenderIdentity;
  /** False when the current repeated item is addressed by its position. */
  readonly replayTargetStable?: boolean;
  /** The nearest `forNode` row, read by DOM event hooks when an event fires. */
  readonly repeatedItem?: RepeatedItem;
  readonly hydration?: HydrationCursor;
  readonly emitHydrationKeys?: boolean;
  readonly ssr?: CraftSsrCoordinator;
  /** Where component names are unique, when the render tree has its own. */
  readonly scopeNames?: Map<string, object>;
  /** Replay targets of the render tree this context belongs to. */
  readonly replayTargets?: ɵCraftReplayTargetTree;
  /** What the renderer resolved once for `injector`; see {@link ambientOf}. */
  readonly ambient?: RenderAmbient;
}

/**
 * What the renderer asks an injector again and again — at every effect, every
 * binding, every template — and that only depends on the injector: the effect
 * registry, the tags its effects report, the runtime mode and the function
 * wrappers. Each is resolved the first time it is needed, in the order the
 * renderer needed it before, then kept for every context of that injector.
 *
 * A component that declares no provider cannot change the registry, the mode
 * or the wrappers: its ambient reads them from the ambient of its parent.
 */
export class RenderAmbient {
  private resolvedRegistry: AppSnapshotRegistry | null | undefined = undefined;
  private resolvedOwnerTags: readonly string[] | undefined = undefined;
  private resolvedDevelopment: boolean | undefined = undefined;
  private resolvedFnAdapter: FnFactoryAdapter | undefined = undefined;
  private resolvedTargetWrappers: readonly CraftTargetWrapper[] | undefined =
    undefined;
  readonly injector: CraftInjector;
  private readonly inherited: RenderAmbient | undefined;
  // Set for the own injector of a component that declares no provider: its
  // ambient names the instance, the injector does not have to.
  private hostName: string | undefined = undefined;
  private parentInjector: CraftInjector | undefined = undefined;
  private parentTags: readonly string[] | undefined = undefined;
  private ordinal: number | undefined = undefined;

  constructor(injector: CraftInjector, inherited: RenderAmbient | undefined) {
    this.injector = injector;
    this.inherited = inherited;
  }

  get registry(): AppSnapshotRegistry | null {
    if (this.resolvedRegistry !== undefined) return this.resolvedRegistry;
    return (this.resolvedRegistry = this.inherited
      ? this.inherited.registry
      : ɵeffectRegistry(this.injector));
  }

  get ownerTags(): readonly string[] {
    if (this.resolvedOwnerTags !== undefined) return this.resolvedOwnerTags;
    if (this.hostName === undefined) {
      return (this.resolvedOwnerTags = ɵeffectOwnerTags(this.injector));
    }
    const ordinal = this.drawOrdinal();
    return (this.resolvedOwnerTags = [
      // Without tags of its own to start from, the parent is named too.
      ...(this.parentTags ?? this.inherited?.ownerTags ?? NO_HOST_TAGS),
      `component:${this.hostName}#${ordinal}`,
    ]);
  }

  ɵprepareOwnerTags(): void {
    // A named instance can put its tags together at any time.
    if (this.hostName === undefined) void this.ownerTags;
  }

  /** Makes this the ambient that names the component instance. */
  nameHost(definitionName: string, parentInjector: CraftInjector): void {
    this.hostName = definitionName;
    this.parentInjector = parentInjector;
  }

  /** Whether {@link nameHost} was called. */
  get namesHost(): boolean {
    return this.hostName !== undefined;
  }

  /**
   * The number of the instance, drawn the first time it is needed. A parent
   * takes its number before its children, as reading its tags would.
   */
  drawOrdinal(): number {
    if (this.ordinal !== undefined) return this.ordinal;
    if (this.inherited?.namesHost) this.inherited.drawOrdinal();
    else {
      this.parentTags = this.parentInjector?.get(HOST_TAG_LIST, NO_HOST_TAGS);
    }
    this.parentInjector = undefined;
    return (this.ordinal = runInCraftContext(this.injector, () =>
      (ɵinjectComponentRegister() ?? ɵfallbackComponentRegister).next(),
    ));
  }

  get development(): boolean {
    if (this.resolvedDevelopment !== undefined) return this.resolvedDevelopment;
    return (this.resolvedDevelopment = this.inherited
      ? this.inherited.development
      : isCraftDevelopment(this.injector));
  }

  /**
   * Owner tags the renderer already read for this injector: the tag list of a
   * component's own injector is what its effects report before their own.
   */
  seedOwnerTags(tags: readonly string[]): void {
    this.resolvedOwnerTags ??= tags;
  }

  get targetWrappers(): readonly CraftTargetWrapper[] {
    if (this.resolvedTargetWrappers !== undefined) {
      return this.resolvedTargetWrappers;
    }
    return (this.resolvedTargetWrappers = this.inherited
      ? this.inherited.targetWrappers
      : ɵcraftTargetWrappers(this.injector));
  }

  get fnAdapter(): FnFactoryAdapter {
    if (this.resolvedFnAdapter !== undefined) return this.resolvedFnAdapter;
    return (this.resolvedFnAdapter = this.inherited
      ? this.inherited.fnAdapter
      : runInCraftContext(this.injector, injectFnWrapper));
  }
}

/** The ambient of the context's injector, created when first asked for. */
export function ambientOf(context: RenderContext): RenderAmbient {
  const environment = stateOf(context).environment;
  const current = environment.ambient;
  if (current !== undefined && current.injector === environment.injector) {
    return current;
  }
  const ambient = new RenderAmbient(environment.injector, undefined);
  environment.ambient = ambient;
  return ambient;
}

/**
 * What a render context has in common with the contexts derived from it,
 * until one of them changes it: where things are rendered and injected, the
 * component being rendered, the boundaries around it. A component or a
 * boundary makes its own; the nodes below share it.
 */
class RenderEnvironment {
  renderer: Renderer;
  injector: CraftInjector;
  componentContext: unknown;
  componentName: string | undefined;
  ownerScope: string | undefined;
  exceptionBoundary: RenderContext['exceptionBoundary'];
  exceptionBoundaryResolved: RenderContext['exceptionBoundaryResolved'];
  pendingBoundary: PendingBoundaryRegistration | undefined;
  asyncStates: AsyncStateScope | undefined;
  handledResourceExceptionCodes: Set<string> | undefined;
  fieldExceptionBoundary: FieldExceptionBoundaryRegistration | undefined;
  declarationContext: RenderContext | undefined;
  headingLevel: number | undefined;
  asyncSlotPlacement: 'over' | 'replace' | undefined;
  directiveNames: readonly string[] | undefined;
  mode: 'create' | 'hydrate';
  hydration: HydrationCursor | undefined;
  emitHydrationKeys: boolean | undefined;
  ssr: CraftSsrCoordinator | undefined;
  scopeNames: Map<string, object> | undefined;
  replayTargets: ɵCraftReplayTargetTree | undefined;
  ambient: RenderAmbient | undefined;

  constructor(source: RenderContext | RenderEnvironment) {
    this.renderer = source.renderer;
    this.injector = source.injector;
    this.componentContext = source.componentContext;
    this.componentName = source.componentName;
    this.ownerScope = source.ownerScope;
    this.exceptionBoundary = source.exceptionBoundary;
    this.exceptionBoundaryResolved = source.exceptionBoundaryResolved;
    this.pendingBoundary = source.pendingBoundary;
    this.asyncStates = source.asyncStates;
    this.handledResourceExceptionCodes = source.handledResourceExceptionCodes;
    this.fieldExceptionBoundary = source.fieldExceptionBoundary;
    this.declarationContext = source.declarationContext;
    this.headingLevel = source.headingLevel;
    this.asyncSlotPlacement = source.asyncSlotPlacement;
    this.directiveNames = source.directiveNames;
    this.mode = source.mode;
    this.hydration = source.hydration;
    this.emitHydrationKeys = source.emitHydrationKeys;
    this.ssr = source.ssr;
    this.scopeNames = source.scopeNames;
    this.replayTargets = source.replayTargets;
    this.ambient = source.ambient;
  }
}

/**
 * The context of one node: what changes from a node to the next — its
 * identity, whether its replay address is stable, the component root scope
 * and the render being traced — and the environment it shares with the nodes
 * around it. Deriving the context of a child copies these few fields, not
 * the environment.
 */
class RenderContextState implements RenderContext {
  environment: RenderEnvironment;
  identity: CraftRenderIdentity;
  replayTargetStable: boolean | undefined;
  rootScope: string | undefined;
  traceState: TemplateTraceState | undefined;
  repeatedItem: RepeatedItem | undefined;

  constructor(
    environment: RenderEnvironment,
    identity: CraftRenderIdentity,
    replayTargetStable: boolean | undefined,
    rootScope: string | undefined,
    traceState: TemplateTraceState | undefined,
    repeatedItem: RepeatedItem | undefined,
  ) {
    this.environment = environment;
    this.identity = identity;
    this.replayTargetStable = replayTargetStable;
    this.rootScope = rootScope;
    this.traceState = traceState;
    this.repeatedItem = repeatedItem;
  }

  get renderer(): Renderer {
    return this.environment.renderer;
  }
  get injector(): CraftInjector {
    return this.environment.injector;
  }
  get componentContext(): unknown {
    return this.environment.componentContext;
  }
  get componentName(): string | undefined {
    return this.environment.componentName;
  }
  get ownerScope(): string | undefined {
    return this.environment.ownerScope;
  }
  get exceptionBoundary(): RenderContext['exceptionBoundary'] {
    return this.environment.exceptionBoundary;
  }
  get exceptionBoundaryResolved(): RenderContext['exceptionBoundaryResolved'] {
    return this.environment.exceptionBoundaryResolved;
  }
  get pendingBoundary(): PendingBoundaryRegistration | undefined {
    return this.environment.pendingBoundary;
  }
  get asyncStates(): AsyncStateScope | undefined {
    return this.environment.asyncStates;
  }
  get handledResourceExceptionCodes(): Set<string> | undefined {
    return this.environment.handledResourceExceptionCodes;
  }
  get fieldExceptionBoundary(): FieldExceptionBoundaryRegistration | undefined {
    return this.environment.fieldExceptionBoundary;
  }
  get declarationContext(): RenderContext | undefined {
    return this.environment.declarationContext;
  }
  get headingLevel(): number | undefined {
    return this.environment.headingLevel;
  }
  get asyncSlotPlacement(): 'over' | 'replace' | undefined {
    return this.environment.asyncSlotPlacement;
  }
  get directiveNames(): readonly string[] | undefined {
    return this.environment.directiveNames;
  }
  get mode(): 'create' | 'hydrate' {
    return this.environment.mode;
  }
  get hydration(): HydrationCursor | undefined {
    return this.environment.hydration;
  }
  get emitHydrationKeys(): boolean | undefined {
    return this.environment.emitHydrationKeys;
  }
  get ssr(): CraftSsrCoordinator | undefined {
    return this.environment.ssr;
  }
  get scopeNames(): Map<string, object> | undefined {
    return this.environment.scopeNames;
  }
  get replayTargets(): ɵCraftReplayTargetTree | undefined {
    return this.environment.replayTargets;
  }
  get ambient(): RenderAmbient | undefined {
    return this.environment.ambient;
  }
}

/** The state behind a context; a context handed in as plain data gets one. */
function stateOf(context: RenderContext): RenderContextState {
  return context instanceof RenderContextState
    ? context
    : new RenderContextState(
        new RenderEnvironment(context),
        context.identity,
        context.replayTargetStable,
        context.rootScope,
        context.traceState,
        context.repeatedItem,
      );
}

/** The context a render tree starts from, with its own replay targets. */
export function rootRenderContext(
  source: Omit<RenderContext, 'replayTargets' | 'ambient'>,
): RenderContext {
  const context = stateOf(source);
  context.environment.replayTargets = ɵcreateCraftReplayTargetTree();
  return context;
}

export interface TemplateTraceState {
  renderCount: number;
}

/**
 * One `forNode` row as its entry keeps it: the key it is tracked by and its
 * current position, updated when the list moves it.
 */
interface RepeatedItem {
  readonly key: unknown;
  readonly index: number;
}

/** The row an interaction happened in, as DOM event hooks receive it. */
export function repeatedItemOf(
  context: RenderContext,
): CraftDomEvent['repeatedItem'] {
  const item = context.repeatedItem;
  if (item === undefined) return undefined;
  return typeof item.key === 'string' || typeof item.key === 'number'
    ? { track: item.key, index: item.index }
    : { index: item.index };
}

/**
 * How a suspended binding talks to its boundary. Every reactive binding owns a
 * token: it suspends with it when its settled read throws, and releases it as
 * soon as the same binding runs to completion (or is destroyed). The boundary
 * shows its fallback while at least one token is held.
 */
interface PendingBoundaryRegistration {
  suspend(token: object, source: string, cause: 'loading' | 'idle'): boolean;
  resume(token: object): void;
}

export function childContext(
  context: RenderContext,
  overrides?: Partial<RenderContext>,
): RenderContext {
  const source = stateOf(context);
  const next = new RenderContextState(
    source.environment,
    source.identity,
    source.replayTargetStable,
    source.rootScope,
    source.traceState,
    source.repeatedItem,
  );
  if (overrides === undefined) return next;
  // The environment is copied the first time an override belongs to it.
  let environment: Record<string, unknown> | undefined;
  for (const key in overrides) {
    const value = (overrides as Record<string, unknown>)[key];
    switch (key) {
      case 'identity':
        next.identity = value as CraftRenderIdentity;
        break;
      case 'replayTargetStable':
        next.replayTargetStable = value as boolean | undefined;
        break;
      case 'rootScope':
        next.rootScope = value as string | undefined;
        break;
      case 'traceState':
        next.traceState = value as TemplateTraceState | undefined;
        break;
      case 'repeatedItem':
        next.repeatedItem = value as RepeatedItem | undefined;
        break;
      default:
        if (environment === undefined) {
          next.environment = new RenderEnvironment(source.environment);
          environment = next.environment as unknown as Record<string, unknown>;
        }
        environment[key] = value;
    }
  }
  return next;
}

/**
 * Gives the injector a component renders in to the context that was just
 * derived for it. Only for a context whose environment nothing else shares.
 */
export function renderInOwnInjector(
  context: RenderContext,
  injector: CraftInjector,
  componentContext: unknown,
  ambient: RenderAmbient | undefined,
): RenderContext {
  const environment = stateOf(context).environment;
  environment.injector = injector;
  environment.componentContext = componentContext;
  environment.ambient = ambient;
  return context;
}

export function childNodeContext(
  context: RenderContext,
  node: CraftNode,
  index: number,
  clearRootScope = false,
): RenderContext {
  // A text node only reads its identity to claim or emit a hydration key:
  // a client render gives it the context of its parent as it is.
  if (
    (node.kind === 'text' || node.kind === 'reactive-text') &&
    !context.emitHydrationKeys &&
    !isHydrating(context)
  ) {
    return context;
  }
  const source = stateOf(context);
  const parent = source.identity;
  return new RenderContextState(
    source.environment,
    node.kind === 'component'
      ? ɵchildCraftRenderIdentity(
          parent,
          node.component[CRAFT_COMPONENT].name,
          index,
        )
      : node.kind === 'for'
        ? ɵchildCraftRenderIdentity(parent, `for:${node.sourceName ?? index}`)
        : node.kind === 'if'
          ? ɵchildCraftRenderIdentity(parent, `if:${node.conditionName}`)
          : ɵchildCraftRenderIdentity(parent, index),
    source.replayTargetStable,
    clearRootScope ? undefined : source.rootScope,
    source.traceState,
    source.repeatedItem,
  );
}

export function lexicalContext(context: RenderContext): RenderContext {
  return context.declarationContext ?? context;
}

export function tracePhase(context: RenderContext): 'initialRender' | 'update' {
  return (context.traceState?.renderCount ?? 0) <= 1
    ? 'initialRender'
    : 'update';
}

export function traceContext(
  context: RenderContext,
  kind: TemplateTraceContext['kind'],
  phase: TemplateTraceContext['phase'],
  name?: string,
): TemplateTraceContext {
  return {
    kind,
    phase,
    ...(context.componentName ? { componentName: context.componentName } : {}),
    ...(name ? { name } : {}),
    ...(context.directiveNames && context.directiveNames.length > 0
      ? { directiveNames: context.directiveNames }
      : {}),
    renderCount: context.traceState?.renderCount ?? 0,
  };
}

export function activeSsrRoute(context: RenderContext): string | undefined {
  const { childMatch, parentMatch } = runInCraftContext(
    context.injector,
    () => ({
      childMatch: ɵinjectCraftChildMatch(),
      parentMatch: ɵinjectCraftMatch(),
    }),
  );
  try {
    return childMatch?.()?.route?.path ?? parentMatch?.()?.route?.path;
  } catch {
    return undefined;
  }
}

/** Is this node still being claimed from server HTML, rather than created? */
export function isHydrating(
  context: RenderContext,
): context is RenderContext & {
  readonly hydration: NonNullable<RenderContext['hydration']>;
} {
  return (
    context.mode === 'hydrate' &&
    context.hydration !== undefined &&
    !context.hydration.finished
  );
}
