/**
 * Rendered nodes bound to one host node: text, reactive text, elements (with
 * their node directives) and headings.
 */

import type { AsyncTiming } from '../../async-presence';
import { adoptAsyncPhase, asyncPhaseBindings } from '../../async-phase';
import type { AsyncStateRegistration } from './async-state-notice';
import {
  ɵcraftBatch,
  ɵrunCraftCleanups,
  ɵdestroyCraftOwner,
  ɵinjectCraftDomEventHooks,
  ɵregisterCraftTarget,
  ɵlinkCraftReplayTarget,
  ɵunlinkCraftReplayTarget,
  type ɵCraftReplayTargetRecord,
} from '@craft-ts/core/internal';
import {
  CRAFT_NODE_DIRECTIVE,
  provideCraftNodeEffectFactory,
  provideCraftFieldExceptionBoundary,
  isGenerator,
  type CraftDomEvent,
  type CraftNodeDirectiveContext,
  runInCraftContext,
} from '@craft-ts/core';
import {
  createCraftChildInjector,
  HostElementRef,
  CraftInjector,
  signal,
  untracked,
  type EffectRef,
} from '../../host-runtime';
import {
  type AppliedCraftNodeDirective,
  type CraftDirectiveNode,
  type CraftNode,
  type CraftTextBinding,
  type HeadingNode,
  type ElementNodeBase,
  CRAFT_NODE_DIRECTIVES,
} from '../vnode';
import {
  setCraftLocatorContentNames,
  directCraftContentNames,
} from '../../locator';
import { HydrationMismatchError } from '../hydration';
import { setNodeHydrationKey } from '../hydration-metadata';
import {
  type NativeNode,
  type NativeParent,
  type NativeElement,
  type NativeText,
  type Renderer,
  domView,
  domAdapterView,
  hostNode,
  insertBefore,
  removeNode,
  createNativeElement,
} from './host-nodes';
import { ɵasyncSlotPlacementOfClass } from '@craft-ts/style';
import {
  type RenderContext,
  childContext,
  isHydrating,
  repeatedItemOf,
} from './render-context';
import {
  createRenderEffect,
  createEffectInInjector,
  executeTemplateCallback,
  readResolvedBinding,
  runResolvedAction,
  resolveTemplateValue,
} from './template-bindings';
import {
  type RenderedNode,
  keepCleanupError,
  throwCleanupErrors,
  destroyRenderedChildren,
  patchRenderedChildren,
} from './rendered-children';
import {
  NO_EVENT_NAMES,
  eventNameFor,
  interactionName,
  executeDomEventHooks,
  className,
  containsRenderBinding,
  resolveStyleBindingValue,
  sameStyleValue,
  applyStyles,
  flattenAttributes,
  applyAttribute,
  NO_PROPS,
  attributeNames,
  AttributeBinding,
} from './element-attributes';
import { allocateCraftHostName } from './component-host';

class CraftNodeDirectiveMount {
  private readonly inputs;
  private readonly environmentInjector: CraftInjector;
  private readonly cleanup: (() => void) | undefined;
  private readonly registrationRelease: () => void;

  constructor(
    descriptor: AppliedCraftNodeDirective,
    element: NativeElement,
    context: RenderContext,
  ) {
    this.inputs = signal(descriptor.inputs);
    const definition = descriptor.directive[CRAFT_NODE_DIRECTIVE];
    this.environmentInjector = createCraftChildInjector(
      [
        { provide: HostElementRef, useValue: new HostElementRef(element) },
        provideCraftNodeEffectFactory((name: string, effectFn: () => void) =>
          createEffectInInjector(
            context.injector,
            `node-directive-${name}`,
            effectFn,
          ),
        ),
        ...(context.fieldExceptionBoundary
          ? [provideCraftFieldExceptionBoundary(context.fieldExceptionBoundary)]
          : []),
      ],
      context.injector.get(CraftInjector),
      `CraftNodeDirective(${definition.name})`,
    );
    const inputs = this.inputs;
    const nodeContext = {
      element: domView(element),
      injector: this.environmentInjector,
      renderer: domAdapterView(context.renderer),
      get props() {
        return inputs();
      },
    } satisfies CraftNodeDirectiveContext;
    this.registrationRelease = ɵregisterCraftTarget(
      this.environmentInjector,
      descriptor.directive,
      nodeContext,
      allocateCraftHostName(
        this.environmentInjector,
        'directive',
        definition.name,
      ),
      false,
    );
    const cleanup = untracked(() =>
      runInCraftContext(this.environmentInjector, () =>
        definition.mount(nodeContext),
      ),
    );
    this.cleanup = typeof cleanup === 'function' ? cleanup : undefined;
  }

  update(descriptor: AppliedCraftNodeDirective): void {
    this.inputs.set(descriptor.inputs);
  }

  destroy(): void {
    ɵdestroyCraftOwner(this, [
      () => {
        this.registrationRelease();
      },
      () => {
        this.cleanup?.();
      },
      () => {
        this.environmentInjector.destroy();
      },
    ]);
  }
}

export function sameCraftDirectives(
  left: readonly CraftDirectiveNode['directives'][number][],
  right: readonly CraftDirectiveNode['directives'][number][],
): boolean {
  return (
    left.length === right.length &&
    left.every((directive, index) => directive === right[index])
  );
}

function sameCraftNodeDirectives(
  left: readonly AppliedCraftNodeDirective[],
  right: readonly AppliedCraftNodeDirective[],
): boolean {
  return (
    left.length === right.length &&
    left.every(
      (descriptor, index) => descriptor.directive === right[index]?.directive,
    )
  );
}

export function createElementForRender(
  tag: string,
  parent: NativeParent,
  before: NativeNode | null,
  context: RenderContext,
): { readonly element: NativeElement; readonly context: RenderContext } {
  if (isHydrating(context)) {
    try {
      return {
        element: hostNode(
          context.hydration.claimElement(context.identity.hydrationKey, tag),
        ),
        context,
      };
    } catch (error) {
      if (!(error instanceof HydrationMismatchError)) throw error;
      context.hydration.recordMismatch(error);
      const actual = hostNode(error.actualNode);
      const actualParent = actual ? context.renderer.parentOf(actual) : null;
      const replacementBefore =
        actual && actualParent === parent
          ? context.renderer.nextOf(actual)
          : before;
      if (actual && actualParent) removeNode(context.renderer, actual);
      const createContext = childContext(context, {
        mode: 'create',
        hydration: undefined,
      });
      const element = createNativeElement(createContext.renderer, tag, parent);
      if (createContext.emitHydrationKeys) {
        createContext.renderer.setAttribute(
          element,
          'data-craft-hk',
          createContext.identity.hydrationKey,
        );
      }
      insertBefore(createContext.renderer, parent, element, replacementBefore);
      return { element, context: createContext };
    }
  }
  const element = createNativeElement(context.renderer, tag, parent);
  if (context.emitHydrationKeys) {
    context.renderer.setAttribute(
      element,
      'data-craft-hk',
      context.identity.hydrationKey,
    );
  }
  insertBefore(context.renderer, parent, element, before);
  return { element, context };
}

export function createTextForRender(
  value: string,
  parent: NativeParent,
  before: NativeNode | null,
  context: RenderContext,
  compare: boolean,
): { readonly text: NativeText; readonly context: RenderContext } {
  if (isHydrating(context)) {
    try {
      return {
        text: hostNode(
          context.hydration.claimText(
            context.identity.hydrationKey,
            compare ? value : undefined,
          ),
        ),
        context,
      };
    } catch (error) {
      if (!(error instanceof HydrationMismatchError)) throw error;
      context.hydration.recordMismatch(error);
      const actual = hostNode(error.actualNode);
      const actualParent = actual ? context.renderer.parentOf(actual) : null;
      const replacementBefore =
        actual && actualParent === parent
          ? context.renderer.nextOf(actual)
          : before;
      if (actual && actualParent) removeNode(context.renderer, actual);
      const createContext = childContext(context, {
        mode: 'create',
        hydration: undefined,
      });
      const text = createContext.renderer.createText(value);
      if (createContext.emitHydrationKeys) {
        setNodeHydrationKey(text, createContext.identity.hydrationKey);
      }
      insertBefore(createContext.renderer, parent, text, replacementBefore);
      return { text, context: createContext };
    }
  }
  const text = context.renderer.createText(value);
  if (context.emitHydrationKeys) {
    setNodeHydrationKey(text, context.identity.hydrationKey);
  }
  insertBefore(context.renderer, parent, text, before);
  return { text, context };
}

export class TextRenderedNode implements RenderedNode {
  readonly kind = 'text';
  private destroyed = false;
  private node: NativeText;
  private value: string;
  private renderer: Renderer;

  constructor(node: NativeText, value: string, renderer: Renderer) {
    this.node = node;
    this.value = value;
    this.renderer = renderer;
  }

  firstNode(): NativeNode {
    return this.node;
  }

  lastNode(): NativeNode {
    return this.node;
  }

  patch(node: CraftNode): boolean {
    if (node.kind !== 'text') {
      return false;
    }

    if (node.value !== this.value) {
      this.renderer.setValue(this.node, node.value);
      this.value = node.value;
    }
    return true;
  }

  destroy(detached?: boolean): void {
    if (this.destroyed) return;
    this.destroyed = true;
    if (!detached) removeNode(this.renderer, this.node);
  }
}

export class ReactiveTextRenderedNode implements RenderedNode {
  readonly kind = 'reactive-text';
  private destroyed = false;
  private binding: CraftTextBinding;
  private effectRef: EffectRef;
  private value = '';

  private readonly node: NativeText;
  private readonly context: RenderContext;

  constructor(
    node: NativeText,
    binding: CraftTextBinding,
    context: RenderContext,
  ) {
    this.node = node;
    this.context = context;
    this.binding = binding;
    this.effectRef = this.createEffect();
  }

  firstNode(): NativeNode {
    return this.node;
  }

  lastNode(): NativeNode {
    return this.node;
  }

  patch(node: CraftNode): boolean {
    if (node.kind !== 'reactive-text') {
      return false;
    }
    if (node.binding !== this.binding) {
      this.effectRef.destroy();
      this.binding = node.binding;
      this.effectRef = this.createEffect();
    }
    return true;
  }

  destroy(detached?: boolean): void {
    if (this.destroyed) return;
    this.destroyed = true;
    try {
      this.effectRef.destroy();
    } finally {
      if (!detached) removeNode(this.context.renderer, this.node);
    }
  }

  private createEffect(): EffectRef {
    return createRenderEffect(
      this.context,
      'text-binding',
      () => {
        const resolved = readResolvedBinding(
          executeTemplateCallback(this.binding, [], this.context),
          this.context,
        );
        const next =
          resolved === null || resolved === undefined || resolved === false
            ? ''
            : String(resolved);
        if (next !== this.value) {
          this.context.renderer.setValue(this.node, next);
          this.value = next;
        }
      },
      () => {
        this.context.renderer.setValue(this.node, '');
        this.value = '';
      },
    );
  }
}

/** What a mounted compiled element hands over to be patched from now on. */
export interface AdoptedElement {
  readonly children: RenderedNode[];
  readonly props: Readonly<Record<string, unknown>>;
  readonly localName: string | undefined;
  readonly bindings:
    | Map<string, { readonly source: unknown; readonly effectRef: EffectRef }>
    | undefined;
  readonly listeners: Map<string, () => void> | undefined;
  readonly appliedClass: string | undefined;
  readonly replayTarget: ɵCraftReplayTargetRecord;
}

/** What a listener reads when an event fires. */
export interface ElementEventOwner {
  readonly node: NativeElement;
  readonly tag: string;
  localName: string | undefined;
  readonly context: RenderContext;
  props: Readonly<Record<string, unknown>>;
  resync(): void;
}

export function listenElementEvent(
  owner: ElementEventOwner,
  eventName: string,
): () => void {
  return owner.context.renderer.listen(
    owner.node,
    eventName,
    (event: Event) => {
      const listener = Object.entries(owner.props).find(
        ([key, value]) => eventNameFor(key, value) === eventName,
      )?.[1] as EventListener | undefined;
      if (!listener) {
        return undefined;
      }
      const interaction: CraftDomEvent = {
        event,
        eventName,
        element: domView(owner.node),
        elementTag: owner.tag,
        elementName: owner.localName,
        componentName: owner.context.componentName,
        interactionName: interactionName(
          eventName,
          owner.tag,
          owner.localName,
          owner.context.componentName,
        ),
        repeatedItem: repeatedItemOf(owner.context),
      };
      const hooks = ɵinjectCraftDomEventHooks(owner.context.injector);
      // One handler, one publication: its writes reach the effects together.
      ɵcraftBatch(() =>
        runInCraftContext(owner.context.injector, () =>
          executeDomEventHooks(hooks, interaction, () =>
            runResolvedAction(
              executeTemplateCallback(listener, [event], owner.context),
              [event],
              owner.context,
            ),
          ),
        ),
      );
      if (eventName === 'input' || eventName === 'change') {
        owner.resync();
      }
      return undefined;
    },
  );
}

export class ElementRenderedNode implements RenderedNode {
  readonly kind = 'element';
  private destroyed = false;
  private children: RenderedNode[] = [];
  private props: Readonly<Record<string, unknown>> = NO_PROPS;
  // Created with the first listener and the first binding: most elements
  // have neither.
  private listeners: Map<string, () => void> | undefined;
  private bindings:
    | Map<string, { readonly source: unknown; readonly effectRef: EffectRef }>
    | undefined;
  private craftNodeDirectiveTypes: readonly AppliedCraftNodeDirective[] = [];
  private craftNodeDirectiveMounts: CraftNodeDirectiveMount[] = [];
  private localName: string | undefined;
  private dialogCleanup: (() => void) | undefined;
  private phaseRegistration: AsyncStateRegistration | undefined;

  private readonly node: NativeElement;
  private appliedClass: string | undefined;
  private readonly replayTarget: ɵCraftReplayTargetRecord;
  private tag: string;
  private context: RenderContext;

  constructor(
    node: NativeElement,
    tag: string,
    context: RenderContext,
    initial:
      | ElementNodeBase<any, any, any, any, any, any, any, any>
      | undefined,
    adopted?: AdoptedElement,
  ) {
    this.node = node;
    this.tag = tag;
    this.context = context;
    if (adopted !== undefined) {
      this.replayTarget = adopted.replayTarget;
      this.children = adopted.children;
      this.props = adopted.props;
      this.localName = adopted.localName;
      this.bindings = adopted.bindings;
      this.listeners = adopted.listeners;
      this.appliedClass = adopted.appliedClass;
      return;
    }
    if (initial === undefined) {
      throw new Error('An element needs a node to mount or one to adopt.');
    }
    this.replayTarget = ɵlinkCraftReplayTarget(
      domView(node),
      context.identity,
      context.replayTargetStable !== false,
      context.replayTargets,
    );
    this.adoptPhase(initial);
    this.patchProperties(initial);
    this.installDialog(initial);
    const slot = this.slotPlacement();
    const nested =
      this.tag === 'dialog'
        ? childContext(context, {
            rootScope: undefined,
            headingLevel: 1,
            ...(slot ? { asyncSlotPlacement: slot } : {}),
          })
        : slot
          ? childContext(context, { asyncSlotPlacement: slot })
          : context;
    this.children = patchRenderedChildren(
      this.node,
      this.children,
      initial.children,
      null,
      nested,
      nested.rootScope !== undefined,
    );
    this.reapplySelectValue(initial);
    this.openDialog(initial);
  }

  /**
   * The `asyncSlot` this element wears, if any: what an `asyncStateNode` below
   * reads to know whether its indicator lies over the data or replaces it.
   */
  private slotPlacement(): 'over' | 'replace' | undefined {
    // The class the host just received, so a class binding is not evaluated twice.
    return this.appliedClass === undefined
      ? undefined
      : ɵasyncSlotPlacementOfClass(this.appliedClass);
  }

  /**
   * A `<select>` only accepts a `value` that matches one of its `<option>`s,
   * and props are applied before children are mounted — so the initial
   * assignment lands on an empty element, is dropped, and the browser falls
   * back to the first option. The control then disagrees with the state it is
   * bound to, silently.
   *
   * Re-assert it now that the options exist. Later updates arrive through the
   * binding, by which point there is nothing to correct.
   */
  private reapplySelectValue(
    node: ElementNodeBase<any, any, any, any, any, any, any, any>,
  ): void {
    if (this.tag !== 'select') {
      return;
    }
    const value = flattenAttributes(node.props, this.context).get('value');
    if (value === null || value === undefined) {
      return;
    }
    const resolved =
      typeof value === 'function' || isGenerator(value)
        ? untracked(() => resolveTemplateValue(value, this.context))
        : value;
    applyAttribute(
      this.context.renderer,
      this.node,
      'value',
      resolved,
      this.context,
    );
  }

  firstNode(): NativeNode {
    return this.node;
  }

  lastNode(): NativeNode {
    return this.node;
  }

  patch(node: CraftNode): boolean {
    if (
      node.kind !== 'element' ||
      node.tag !== this.tag ||
      node.localName !== this.localName
    ) {
      return false;
    }

    this.adoptPhase(node);
    this.patchProperties(node);
    this.installDialog(node);
    this.children = patchRenderedChildren(
      this.node,
      this.children,
      node.children,
      null,
      this.context,
      this.context.rootScope !== undefined,
    );
    this.openDialog(node);
    return true;
  }

  private patchProperties(
    nextNode: ElementNodeBase<any, any, any, any, any, any, any, any>,
  ): void {
    const next = nextNode.props;
    const renderer = this.context.renderer;
    if (this.props === NO_PROPS && !('attrs' in next)) {
      // First properties of the element: nothing to compare with or remove,
      // so they are read straight from the object, in its order.
      for (const key of Object.keys(next)) {
        const value = next[key];
        if (key === 'asyncPhase' || key === 'observePhase') {
          if (value !== undefined && value !== null) {
            const bound = asyncPhaseBindings(
              value,
              this.context,
              next['asyncTiming'] as AsyncTiming | undefined,
            );
            this.patchAttribute('data-async-phase', bound.phase, undefined);
            this.patchAttribute('data-async-slow', bound.slow, undefined);
          }
        } else if (
          key !== 'class' &&
          key !== 'style' &&
          key !== 'directives' &&
          key !== 'labelledBy' &&
          key !== 'asyncTiming' &&
          key !== 'onClose' &&
          !eventNameFor(key, value)
        ) {
          this.patchAttribute(key, value, undefined);
        }
      }
    } else {
      const previousAttributes = flattenAttributes(this.props, this.context);
      const nextAttributes = flattenAttributes(next, this.context);

      for (const key of previousAttributes.keys()) {
        if (!nextAttributes.has(key)) {
          this.destroyBinding(attributeNames(key).binding);
          applyAttribute(renderer, this.node, key, null, this.context);
        }
      }
      for (const [key, value] of nextAttributes) {
        this.patchAttribute(key, value, previousAttributes.get(key));
      }
    }

    if (containsRenderBinding(next['class'])) {
      this.updateBinding(
        'class',
        next['class'],
        () => className(next['class'], this.context),
        (value) => {
          this.appliedClass = value ? String(value) : undefined;
          if (value) {
            renderer.setAttribute(this.node, 'class', String(value));
          } else {
            renderer.removeAttribute(this.node, 'class');
          }
        },
      );
    } else {
      this.destroyBinding('class');
    }
    if (
      !containsRenderBinding(next['class']) &&
      (!Object.is(this.props['class'], next['class']) ||
        containsRenderBinding(this.props['class']))
    ) {
      const value = className(next['class'], this.context);
      this.appliedClass = value || undefined;
      if (value) {
        renderer.setAttribute(this.node, 'class', value);
      } else {
        renderer.removeAttribute(this.node, 'class');
      }
    }

    if (containsRenderBinding(next['style'])) {
      this.updateBinding(
        'style',
        next['style'],
        () => resolveStyleBindingValue(next['style'], this.context),
        (value) => {
          renderer.removeAttribute(this.node, 'style');
          applyStyles(renderer, this.node, undefined, value, this.context);
        },
        sameStyleValue,
      );
    } else {
      this.destroyBinding('style');
    }
    if (
      !containsRenderBinding(next['style']) &&
      (!Object.is(this.props['style'], next['style']) ||
        containsRenderBinding(this.props['style']))
    ) {
      if (containsRenderBinding(this.props['style'])) {
        renderer.removeAttribute(this.node, 'style');
      }
      applyStyles(
        renderer,
        this.node,
        containsRenderBinding(this.props['style'])
          ? undefined
          : this.props['style'],
        next['style'],
        this.context,
      );
    }

    let nextEvents: Map<string, EventListener> | undefined;
    for (const key of Object.keys(next)) {
      const value = next[key];
      const eventName = eventNameFor(key, value);
      if (eventName) {
        (nextEvents ??= new Map()).set(eventName, value as EventListener);
      }
    }

    if (this.listeners) {
      for (const [eventName, dispose] of this.listeners) {
        if (!nextEvents?.has(eventName)) {
          dispose();
          this.listeners.delete(eventName);
        }
      }
    }

    for (const eventName of nextEvents?.keys() ?? NO_EVENT_NAMES) {
      if (!this.listeners?.has(eventName)) {
        (this.listeners ??= new Map()).set(
          eventName,
          listenElementEvent(this.eventOwner(), eventName),
        );
      }
    }

    const craftNodeDirectives = nextNode[CRAFT_NODE_DIRECTIVES] ?? [];
    if (
      !sameCraftNodeDirectives(
        this.craftNodeDirectiveTypes,
        craftNodeDirectives,
      )
    ) {
      ɵrunCraftCleanups(
        this.craftNodeDirectiveMounts.map((mount) => () => mount.destroy()),
      );
      this.craftNodeDirectiveMounts = craftNodeDirectives.map(
        (descriptor) =>
          new CraftNodeDirectiveMount(descriptor, this.node, this.context),
      );
    } else {
      this.craftNodeDirectiveMounts.forEach((mount, index) =>
        mount.update(craftNodeDirectives[index]!),
      );
    }
    this.craftNodeDirectiveTypes = craftNodeDirectives;

    if (this.localName !== nextNode.localName) {
      if (nextNode.localName === undefined) {
        renderer.removeAttribute(this.node, 'data-craft-name');
      } else {
        renderer.setAttribute(this.node, 'data-craft-name', nextNode.localName);
      }
      this.localName = nextNode.localName;
    }

    setCraftLocatorContentNames(
      this.node,
      directCraftContentNames(nextNode.children),
    );

    this.props = next;
    if (this.ownEvents) {
      this.ownEvents.props = next;
      this.ownEvents.localName = this.localName;
    }
  }

  private ownEvents: ElementEventOwner | undefined;

  private eventOwner(): ElementEventOwner {
    return (this.ownEvents ??= {
      node: this.node,
      tag: this.tag,
      localName: this.localName,
      context: this.context,
      props: this.props,
      resync: () => this.resyncControlledProperties(),
    });
  }

  /** Listeners installed by a compiled mount now read this element. */
  takeEvents(owner: ElementEventOwner): void {
    owner.resync = () => this.resyncControlledProperties();
    this.ownEvents = owner;
  }

  /**
   * After an `input` / `change`, the bound `value` / `checked` goes back to the
   * state: when the handler took the edit the effect has already written it,
   * and when it refused it the state did not move, so nothing else would.
   */
  private resyncControlledProperties(): void {
    for (const binding of this.bindings?.values() ?? []) {
      if (binding instanceof AttributeBinding) binding.resync();
    }
  }

  /** One attribute of the next properties, given the value it had before. */
  private patchAttribute(key: string, value: unknown, previous: unknown): void {
    if (typeof value === 'function' || isGenerator(value)) {
      const names = attributeNames(key);
      const current = this.bindings?.get(names.binding);
      if (current?.source === value) return;
      current?.effectRef.destroy();
      (this.bindings ??= new Map()).set(
        names.binding,
        new AttributeBinding(
          this.node,
          key,
          value,
          this.context,
          names.effect,
          this.tag === 'input' || this.tag === 'textarea',
        ),
      );
      return;
    }
    if (this.bindings !== undefined) {
      this.destroyBinding(attributeNames(key).binding);
    }
    if (
      !Object.is(previous, value) ||
      typeof previous === 'function' ||
      isGenerator(previous)
    ) {
      applyAttribute(
        this.context.renderer,
        this.node,
        key,
        value,
        this.context,
      );
    }
  }

  private updateBinding(
    key: string,
    source: unknown,
    evaluate: () => unknown,
    apply: (value: unknown) => void,
    equals: (left: unknown, right: unknown) => boolean = Object.is,
  ): void {
    const current = this.bindings?.get(key);
    if (current?.source === source) return;
    current?.effectRef.destroy();

    let initialized = false;
    let previous: unknown;
    const effectRef = createRenderEffect(
      this.context,
      `element-${key}-binding`,
      () => {
        const value = evaluate();
        if (!initialized || !equals(previous, value)) {
          apply(value);
          previous = value;
          initialized = true;
        }
      },
      () => {
        if (initialized) apply(undefined);
        initialized = false;
      },
    );
    (this.bindings ??= new Map()).set(key, { source, effectRef });
  }

  private destroyBinding(key: string): void {
    const bindings = this.bindings;
    if (bindings === undefined) return;
    bindings.get(key)?.effectRef.destroy();
    bindings.delete(key);
  }

  private installDialog(
    nextNode: ElementNodeBase<any, any, any, any, any, any, any, any>,
  ): void {
    if (this.tag !== 'dialog') return;
    const dialog = this.node;
    const renderer = this.context.renderer;
    if (!renderer.attributeOf(dialog, 'role')) {
      renderer.setAttribute(dialog, 'role', 'dialog');
    }
    if (!renderer.attributeOf(dialog, 'aria-modal')) {
      renderer.setAttribute(dialog, 'aria-modal', 'true');
    }
    const labelledBy = nextNode.props['labelledBy'];
    const label = nextNode.props['label'] ?? nextNode.props['aria-label'];
    if (typeof labelledBy === 'string' && labelledBy) {
      renderer.setAttribute(dialog, 'aria-labelledby', labelledBy);
    } else if (typeof label === 'string' && label) {
      renderer.setAttribute(dialog, 'aria-label', label);
    }
    const onClose = nextNode.props['onClose'];
    this.dialogCleanup?.();
    // `onClose` is bound like any `on*` prop, to the `close` event, so it runs
    // once per closing and through the DOM event hooks. Escape fires `cancel`
    // first: close the dialog, whose `close` event calls it. A host that
    // cannot close a dialog calls it from `cancel` instead.
    this.dialogCleanup = renderer.listen(dialog, 'cancel', (event: Event) => {
      event.preventDefault();
      const host = renderer.dialog;
      if (host?.isOpen(dialog)) host.close(dialog);
      // Still open: this host could not close it, so no `close` will follow.
      const closed = host !== undefined && !host.isOpen(dialog);
      if (!closed && typeof onClose === 'function') onClose(event);
    });
  }

  /**
   * Opens or closes a dialog node according to its `open` prop. It runs **after**
   * the children are mounted: `showModal()` moves focus into the dialog (to the
   * element marked `autofocus`, else the first control), and a dialog that is
   * still empty has nothing to move it to, so the focus would stay on the
   * dialog itself.
   */
  private openDialog(
    nextNode: ElementNodeBase<any, any, any, any, any, any, any, any>,
  ): void {
    if (this.tag !== 'dialog') return;
    const host = this.context.renderer.dialog;
    if (!host) return;
    const dialog = this.node;
    const open = nextNode.props['open'];
    if (open) {
      // `open` is also written by the property pass, which opens a dialog
      // *non-modally*; the host's `showModal` reopens it in the top layer.
      if (!host.isModal(dialog)) host.showModal(dialog);
    } else if (open === false && host.isOpen(dialog)) {
      host.close(dialog);
    }
  }

  /** An element bound with `asyncPhase` answers the activity of its sources. */
  private adoptPhase(node: {
    readonly props: Readonly<Record<string, unknown>>;
  }): void {
    const source = node.props['asyncPhase'];
    if (source === undefined && this.phaseRegistration === undefined) return;
    const previous = this.phaseRegistration;
    this.phaseRegistration =
      source === undefined || source === null
        ? undefined
        : adoptAsyncPhase(node, source, this.context);
    if (previous && previous !== this.phaseRegistration) previous.release();
  }

  destroy(detached?: boolean): void {
    if (this.destroyed) return;
    this.destroyed = true;
    // Every release runs, in this order, before any failure surfaces.
    let errors: unknown[] | undefined;
    this.phaseRegistration?.release();
    ɵunlinkCraftReplayTarget(this.replayTarget);
    if (this.dialogCleanup) {
      try {
        this.dialogCleanup();
      } catch (error) {
        errors = keepCleanupError(errors, error);
      }
    }
    if (this.bindings) {
      for (const binding of this.bindings.values()) {
        try {
          binding.effectRef.destroy();
        } catch (error) {
          errors = keepCleanupError(errors, error);
        }
      }
      this.bindings.clear();
    }
    if (this.listeners) {
      for (const dispose of this.listeners.values()) {
        try {
          dispose();
        } catch (error) {
          errors = keepCleanupError(errors, error);
        }
      }
      this.listeners.clear();
    }
    if (this.craftNodeDirectiveMounts.length > 0) {
      for (const mount of this.craftNodeDirectiveMounts) {
        try {
          mount.destroy();
        } catch (error) {
          errors = keepCleanupError(errors, error);
        }
      }
      this.craftNodeDirectiveMounts = [];
    }
    // The children leave the document with this element.
    errors = destroyRenderedChildren(this.children.splice(0), true, errors);
    if (!detached) {
      try {
        removeNode(this.context.renderer, this.node);
      } catch (error) {
        errors = keepCleanupError(errors, error);
      }
    }
    throwCleanupErrors(errors);
  }
}

export class HeadingRenderedNode implements RenderedNode {
  readonly kind = 'heading';
  private readonly elementView: ElementRenderedNode;
  private readonly tag: string;

  constructor(
    node: HeadingNode,
    parent: NativeParent,
    before: NativeNode | null,
    context: RenderContext,
  ) {
    const level = Math.min(6, Math.max(1, context.headingLevel ?? 1));
    this.tag = `h${level}`;
    const created = createElementForRender(this.tag, parent, before, context);
    this.elementView = new ElementRenderedNode(
      created.element,
      this.tag,
      created.context,
      {
        kind: 'element',
        tag: this.tag,
        props: node.props,
        children: node.children,
      },
    );
  }

  firstNode(): NativeNode {
    return this.elementView.firstNode();
  }

  lastNode(): NativeNode {
    return this.elementView.lastNode();
  }

  patch(node: CraftNode): boolean {
    if (node.kind !== 'heading') return false;
    return this.elementView.patch({
      kind: 'element',
      tag: this.tag,
      props: node.props,
      children: node.children,
    } as ElementNodeBase);
  }

  destroy(detached?: boolean): void {
    ɵdestroyCraftOwner(this, [
      () => {
        this.elementView.destroy(detached);
      },
    ]);
  }
}
