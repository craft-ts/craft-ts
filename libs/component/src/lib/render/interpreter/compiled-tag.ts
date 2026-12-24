/**
 * Element expressions prepared by the optional compiler: the static part of
 * `div({...}, [...])` is a module constant, the values it reads stay where the
 * template wrote them. Mounting goes straight to the host; whatever is not a
 * plain creation reads `props` and `children`, which rebuild the usual node.
 */
import {
  ɵlinkCraftReplayTarget,
  ɵunlinkCraftReplayTarget,
  ɵchildCraftRenderIdentity,
  type ɵCraftReplayTargetRecord,
} from '@craft-ts/core/internal';
import { isGenerator, type CraftRenderIdentity } from '@craft-ts/core';
import { ɵasyncSlotPlacementOfClass } from '@craft-ts/style';
import {
  directCraftContentNames,
  setCraftLocatorContentNames,
} from '../../locator';
import type { EffectRef } from '../../host-runtime';
import {
  normalizeChildren,
  ɵElementVNode,
  ɵPipeableNode,
  ɵPLAIN_NODE,
  type CraftNode,
  type CraftNodeChildren,
  type ElementNodeBase,
} from '../vnode';
import {
  applyAttribute,
  applyStyles,
  attributeNames,
  AttributeBinding,
  className,
  containsRenderBinding,
  eventNameFor,
  resolveStyleBindingValue,
  sameStyleValue,
} from './element-attributes';
import {
  createNativeElement,
  domView,
  insertBefore,
  removeNode,
  type NativeElement,
  type NativeNode,
  type NativeParent,
} from './host-nodes';
import {
  childContext,
  childNodeContext,
  isHydrating,
  type RenderContext,
} from './render-context';
import { createRenderEffect } from './template-bindings';
import {
  destroyRenderedChildren,
  keepCleanupError,
  mountNode,
  throwCleanupErrors,
  type RenderedNode,
} from './rendered-children';
import {
  ElementRenderedNode,
  ReactiveTextRenderedNode,
  TextRenderedNode,
  listenElementEvent,
  type ElementEventOwner,
} from './element-rendered-node';

type PlanProperty = readonly [string, unknown] | readonly [string, number, 1];
type PlanChild = string | number | CompiledTagPlan;
export interface CompiledTagPlan {
  readonly t: string;
  readonly n?: string;
  readonly p?: readonly PlanProperty[];
  readonly c?: readonly PlanChild[];
}
const NO_PROPERTIES: readonly PlanProperty[] = [];
const NO_CHILDREN: readonly PlanChild[] = [];

function planProps(
  plan: CompiledTagPlan,
  values: readonly unknown[],
): Record<string, unknown> {
  const props: Record<string, unknown> = {};
  for (const p of plan.p ?? NO_PROPERTIES)
    props[p[0]] = p.length === 3 ? values[p[1] as number] : p[1];
  return props;
}
function planChildren(
  plan: CompiledTagPlan,
  values: readonly unknown[],
): CraftNodeChildren {
  return (plan.c ?? NO_CHILDREN).map((c) =>
    typeof c === 'number'
      ? values[c]
      : typeof c === 'string'
        ? c
        : new CompiledTagNode(c, values),
  ) as CraftNodeChildren;
}

export class CompiledTagNode extends ɵPipeableNode {
  readonly kind = 'element';
  readonly tag: string;
  readonly plan: CompiledTagPlan;
  readonly values: readonly unknown[];
  localName: string | undefined;
  private ownProps: Record<string, unknown> | undefined;
  private ownChildren: CraftNodeChildren | undefined;
  constructor(plan: CompiledTagPlan, values: readonly unknown[]) {
    super();
    this.tag = plan.t;
    this.plan = plan;
    this.values = values;
    this.localName = plan.n;
  }
  get props(): Record<string, unknown> {
    return (this.ownProps ??= planProps(this.plan, this.values));
  }
  get children(): CraftNodeChildren {
    return (this.ownChildren ??= planChildren(this.plan, this.values));
  }
  [ɵPLAIN_NODE](): CraftNode {
    const node = new ɵElementVNode(
      this.tag,
      this.props,
      this.children,
    ) as ɵElementVNode & { localName?: string };
    if (this.localName !== undefined) node.localName = this.localName;
    return node as unknown as CraftNode;
  }
}
export function ɵcompiledTag(
  plan: CompiledTagPlan,
  values: readonly unknown[],
): CraftNode {
  return new CompiledTagNode(plan, values) as unknown as CraftNode;
}

/** Everything but a client creation keeps the interpreted path. */
export function mountsCompiled(
  node: unknown,
  context: RenderContext,
): node is CompiledTagNode {
  return (
    node instanceof CompiledTagNode &&
    !context.emitHydrationKeys &&
    !context.ssr &&
    !isHydrating(context)
  );
}

interface Binding {
  readonly source: unknown;
  readonly effectRef: EffectRef;
}
/** What one compiled element owns; becomes an `ElementRenderedNode` as it is. */
export interface CompiledElement {
  readonly element: NativeElement;
  readonly plan: CompiledTagPlan;
  readonly identity: CraftRenderIdentity;
  readonly replayTarget: ɵCraftReplayTargetRecord;
  readonly children: (RenderedNode | CompiledElement)[];
  bindings: Map<string, Binding> | undefined;
  listeners: Map<string, () => void> | undefined;
  events: ElementEventOwner | undefined;
  appliedClass: string | undefined;
  /** The `asyncSlot` worn at mount: the children keep it, whatever follows. */
  slot: 'over' | 'replace' | undefined;
}

function bindProperty(
  self: CompiledElement,
  context: RenderContext,
  key: 'class' | 'style',
  source: unknown,
): void {
  const renderer = context.renderer;
  let initialized = false;
  let previous: unknown;
  const apply = (value: unknown): void => {
    if (key === 'class') {
      self.appliedClass = value ? String(value) : undefined;
      if (value) renderer.setAttribute(self.element, 'class', String(value));
      else renderer.removeAttribute(self.element, 'class');
    } else {
      renderer.removeAttribute(self.element, 'style');
      applyStyles(renderer, self.element, undefined, value, context);
    }
  };
  const equals = key === 'style' ? sameStyleValue : Object.is;
  const effectRef = createRenderEffect(
    context,
    `element-${key}-binding`,
    () => {
      const value =
        key === 'class'
          ? className(source, context)
          : resolveStyleBindingValue(source, context);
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
  (self.bindings ??= new Map()).set(key, { source, effectRef });
}

function mountElement(
  plan: CompiledTagPlan,
  values: readonly unknown[],
  parent: NativeParent,
  before: NativeNode | null,
  context: RenderContext,
  identity: CraftRenderIdentity,
  rootScope: string | undefined,
): CompiledElement {
  const renderer = context.renderer;
  const element = createNativeElement(renderer, plan.t, parent);
  insertBefore(renderer, parent, element, before);
  if (rootScope) renderer.setAttribute(element, 'data-craft-root', rootScope);
  const self: CompiledElement = {
    element,
    plan,
    identity,
    children: [],
    bindings: undefined,
    listeners: undefined,
    events: undefined,
    appliedClass: undefined,
    slot: undefined,
    replayTarget: ɵlinkCraftReplayTarget(
      domView(element),
      identity,
      context.replayTargetStable !== false,
      context.replayTargets,
    ),
  };
  let classValue: unknown, styleValue: unknown;
  let events: [string, unknown][] | undefined;
  for (const p of plan.p ?? NO_PROPERTIES) {
    const key = p[0];
    const value = p.length === 3 ? values[p[1] as number] : p[1];
    if (key === 'class') classValue = value;
    else if (key === 'style') styleValue = value;
    else {
      const event = eventNameFor(key, value);
      if (event) (events ??= []).push([event, value]);
      else if (typeof value === 'function' || isGenerator(value)) {
        const names = attributeNames(key);
        (self.bindings ??= new Map()).set(
          names.binding,
          new AttributeBinding(
            element,
            key,
            value,
            context,
            names.effect,
            plan.t === 'input' || plan.t === 'textarea',
          ),
        );
      } else if (value !== undefined)
        applyAttribute(renderer, element, key, value, context);
    }
  }
  if (classValue !== undefined) {
    if (containsRenderBinding(classValue))
      bindProperty(self, context, 'class', classValue);
    else {
      const value = className(classValue, context);
      self.appliedClass = value || undefined;
      if (value) renderer.setAttribute(element, 'class', value);
    }
  }
  if (styleValue !== undefined) {
    if (containsRenderBinding(styleValue))
      bindProperty(self, context, 'style', styleValue);
    else applyStyles(renderer, element, undefined, styleValue, context);
  }
  if (events) {
    const owner: ElementEventOwner = (self.events = {
      node: element,
      tag: plan.t,
      localName: plan.n,
      context,
      props: planProps(plan, values),
      resync: () => {
        for (const b of self.bindings?.values() ?? [])
          if (b instanceof AttributeBinding) b.resync();
      },
    });
    self.listeners = new Map();
    for (const [name] of events)
      if (!self.listeners.has(name))
        self.listeners.set(name, listenElementEvent(owner, name));
  }
  if (plan.n !== undefined)
    renderer.setAttribute(element, 'data-craft-name', plan.n);

  const slot = (self.slot =
    self.appliedClass === undefined
      ? undefined
      : ɵasyncSlotPlacementOfClass(self.appliedClass));
  if (slot) context = childContext(context, { asyncSlotPlacement: slot });
  let index = 0;
  let holes: unknown[] | undefined;
  let holeContext: RenderContext | undefined;
  for (const child of plan.c ?? NO_CHILDREN) {
    if (typeof child === 'string') {
      const text = renderer.createText(child);
      insertBefore(renderer, element, text, null);
      self.children.push(new TextRenderedNode(text, child, renderer));
      index += 1;
    } else if (typeof child === 'number') {
      const value = values[child];
      (holes ??= []).push(value);
      if (typeof value === 'function' && !('kind' in value)) {
        const text = renderer.createText('');
        insertBefore(renderer, element, text, null);
        self.children.push(
          new ReactiveTextRenderedNode(text, value as never, context),
        );
        index += 1;
        continue;
      }
      for (const node of normalizeChildren(value as CraftNodeChildren)) {
        holeContext ??= childContext(context, {
          identity,
          rootScope: undefined,
        });
        self.children.push(
          mountNode(
            node,
            element,
            null,
            childNodeContext(holeContext, node, index),
          ),
        );
        index += 1;
      }
    } else {
      self.children.push(
        mountElement(
          child,
          values,
          element,
          null,
          context,
          ɵchildCraftRenderIdentity(identity, index),
          undefined,
        ),
      );
      index += 1;
    }
  }
  if (holes)
    setCraftLocatorContentNames(
      element,
      directCraftContentNames(holes as unknown as CraftNodeChildren),
    );
  return self;
}

function isCompiled(
  child: RenderedNode | CompiledElement,
): child is CompiledElement {
  return 'plan' in child;
}

/** Same releases, same order as `ElementRenderedNode.destroy`. */
function release(
  self: CompiledElement,
  errors: unknown[] | undefined,
): unknown[] | undefined {
  ɵunlinkCraftReplayTarget(self.replayTarget);
  for (const binding of self.bindings?.values() ?? []) {
    try {
      binding.effectRef.destroy();
    } catch (error) {
      errors = keepCleanupError(errors, error);
    }
  }
  for (const dispose of self.listeners?.values() ?? []) {
    try {
      dispose();
    } catch (error) {
      errors = keepCleanupError(errors, error);
    }
  }
  for (const child of self.children) {
    errors = isCompiled(child)
      ? release(child, errors)
      : destroyRenderedChildren([child], true, errors);
  }
  return errors;
}

/** Hands an element over, DOM, effects and listeners included, for patching. */
function adopt(
  self: CompiledElement,
  values: readonly unknown[],
  context: RenderContext,
): ElementRenderedNode {
  const { slot } = self;
  // Children keep the context they were mounted with, slot included.
  const inner = childContext(context, {
    rootScope: undefined,
    ...(slot ? { asyncSlotPlacement: slot } : {}),
  });
  const rendered = new ElementRenderedNode(
    self.element,
    self.plan.t,
    context,
    undefined,
    {
      children: self.children.map((child) =>
        isCompiled(child)
          ? adopt(
              child,
              values,
              childContext(inner, { identity: child.identity }),
            )
          : child,
      ),
      props: planProps(self.plan, values),
      localName: self.plan.n,
      bindings: self.bindings,
      listeners: self.listeners,
      appliedClass: self.appliedClass,
      replayTarget: self.replayTarget,
    },
  );
  if (self.events) rendered.takeEvents(self.events);
  return rendered;
}

export class CompiledTagRenderedNode implements RenderedNode {
  readonly kind = 'element';
  private destroyed = false;
  private adopted: ElementRenderedNode | undefined;
  private readonly root: CompiledElement;
  private readonly values: readonly unknown[];
  private readonly context: RenderContext;
  constructor(
    node: CompiledTagNode,
    parent: NativeParent,
    before: NativeNode | null,
    context: RenderContext,
  ) {
    this.context = context;
    this.values = node.values;
    this.root = mountElement(
      node.plan,
      node.values,
      parent,
      before,
      context,
      context.identity,
      context.rootScope,
    );
  }
  firstNode(): NativeNode {
    return this.root.element;
  }
  lastNode(): NativeNode {
    return this.root.element;
  }
  patch(node: CraftNode): boolean {
    const next = node as unknown as ElementNodeBase<
      any,
      any,
      any,
      any,
      any,
      any,
      any,
      any
    >;
    if (
      node.kind !== 'element' ||
      next.tag !== this.root.plan.t ||
      next.localName !== this.root.plan.n
    )
      return false;
    this.adopted ??= adopt(this.root, this.values, this.context);
    return this.adopted.patch(node);
  }
  destroy(detached?: boolean): void {
    if (this.adopted) return this.adopted.destroy(detached);
    if (this.destroyed) return;
    this.destroyed = true;
    let errors = release(this.root, undefined);
    if (!detached) {
      try {
        removeNode(this.context.renderer, this.root.element);
      } catch (error) {
        errors = keepCleanupError(errors, error);
      }
    }
    throwCleanupErrors(errors);
  }
}
