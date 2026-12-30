/**
 * Rendered nodes that own a range of siblings between two anchors: the
 * fragment itself, and the projections, portals, templates, directives and
 * heading sections built on it.
 */

import {
  ɵrunCraftCleanups,
  ɵdestroyCraftOwner,
  ɵcurrentReserve,
  ɵonReserveChange,
  ɵregisterCraftTarget,
  ɵchildCraftRenderIdentity,
  ɵprovideCraftNavigations,
  ɵCraftNavigationNames,
} from '@craft-ts/core/internal';
import {
  executeTemplateTrace,
  isGenerator,
  runInCraftContext,
} from '@craft-ts/core';
import {
  executeCraftComponentFactory,
  ɵasGeneratorTemplate,
} from '../../factory-runtime';
import {
  createCraftChildInjector,
  type CraftInjector,
  signal,
  type EffectRef,
} from '../../host-runtime';
import { CRAFT_DIRECTIVE } from '../../types';
import {
  normalizeChildren,
  type CraftDirectiveNode,
  type CraftNode,
  type CraftNodeChildren,
  type HeadingSectionNode,
  type NavigationsNode,
  type ProjectionNode,
  type PortalNode,
  type TemplateNode,
  withCraftRenderContext,
} from '../vnode';
import {
  type NativeNode,
  type NativeParent,
  type NativeElement,
  type NativeAnchor,
  insertBefore,
  removeNode,
  detachRange,
} from './host-nodes';
import {
  type RenderContext,
  childContext,
  childNodeContext,
  lexicalContext,
  tracePhase,
  traceContext,
} from './render-context';
import {
  renderChildrenCallback,
  createRenderEffect,
  executeTemplateCallback,
  resolveTemplateContext,
  resolveProjectionValue,
} from './template-bindings';
import {
  type RenderedNode,
  keepCleanupError,
  throwCleanupErrors,
  destroyRenderedChildren,
  mountComment,
  patchRenderedChildren,
  mountNode,
  abandonMount,
} from './rendered-children';
import { allocateCraftHostName } from './component-host';
import { sameCraftDirectives } from './element-rendered-node';

function renderCraftDirectiveNode(
  node: CraftDirectiveNode<any, any, any>,
  context: RenderContext,
): CraftNodeChildren {
  let template: (...args: any[]) => unknown = () => [node.node];

  for (const directive of node.directives) {
    const decorator = directive[CRAFT_DIRECTIVE].template;
    if (decorator) {
      template = decorator(
        ɵasGeneratorTemplate(template as never) as never,
      ) as (...args: any[]) => unknown;
    }
  }

  return renderChildrenCallback(
    context,
    () => driveTemplateChildren(template(), context.injector),
    [],
    'callback',
    'directive',
  );
}

/**
 * A directive template may reach services, so what it hands back can still be a
 * running generator: drive it until children come out.
 */
function driveTemplateChildren(
  result: unknown,
  injector: CraftInjector,
): CraftNodeChildren {
  let current = result;
  while (isGenerator(current)) {
    const pending = current;
    current = executeCraftComponentFactory(
      (() => pending) as () => unknown,
      [] as [],
      injector,
    );
  }
  return current as CraftNodeChildren;
}

export class CraftDirectiveRenderedNode implements RenderedNode {
  readonly kind = 'directive';
  private readonly view: FragmentRenderedNode;
  private readonly descriptor;
  private readonly effectRef: EffectRef;
  private readonly registrationReleases: (() => void)[];
  private readonly scopedInjector: CraftInjector | undefined;

  private node: CraftDirectiveNode<any, any, any>;

  constructor(
    node: CraftDirectiveNode<any, any, any>,
    parent: NativeParent,
    before: NativeNode | null,
    context: RenderContext,
  ) {
    this.node = node;
    this.descriptor = signal(node);
    this.registrationReleases = node.directives.map((directive) =>
      ɵregisterCraftTarget(
        context.injector,
        directive,
        context.componentContext,
        allocateCraftHostName(
          context.injector,
          'directive',
          directive[CRAFT_DIRECTIVE].name,
        ),
        false,
      ),
    );
    let scopedInjector: CraftInjector | undefined;
    let view: FragmentRenderedNode | undefined;
    try {
      const transforms = node.directives.flatMap(
        (directive) => directive[CRAFT_DIRECTIVE].service ?? [],
      );
      scopedInjector = transforms.length
        ? createCraftChildInjector(
            transforms,
            context.injector as CraftInjector,
            'CraftDirectiveServiceTransforms',
          )
        : undefined;
      this.scopedInjector = scopedInjector;
      const scopedContext = scopedInjector
        ? childContext(context, { injector: scopedInjector })
        : context;
      view = createFragment(
        parent,
        before,
        scopedContext,
        [],
        'craft-directive',
      );
      this.view = view;
      this.effectRef = createRenderEffect(
        scopedContext,
        'craft-directive',
        () => {
          this.node = this.descriptor();
          this.view.patchChildren(
            renderCraftDirectiveNode(this.node, scopedContext),
          );
        },
      );
    } catch (error) {
      abandonMount(error, context, (detached) =>
        ɵrunCraftCleanups([
          () => ɵrunCraftCleanups(this.registrationReleases.splice(0)),
          () => view?.destroy(detached),
          () => scopedInjector?.destroy(),
        ]),
      );
    }
  }

  firstNode(): NativeNode {
    return this.view.firstNode();
  }

  lastNode(): NativeNode {
    return this.view.lastNode();
  }

  patch(node: CraftNode): boolean {
    if (
      node.kind !== 'directive' ||
      !sameCraftDirectives(this.node.directives, node.directives)
    ) {
      return false;
    }

    this.descriptor.set(node);
    return true;
  }

  destroy(detached?: boolean): void {
    ɵdestroyCraftOwner(this, [
      () => {
        ɵrunCraftCleanups(this.registrationReleases.splice(0));
      },
      () => {
        this.effectRef.destroy();
      },
      () => {
        this.view.destroy(detached);
      },
      () => {
        this.scopedInjector?.destroy();
      },
    ]);
  }
}

export class FragmentRenderedNode implements RenderedNode {
  readonly kind = 'fragment';
  private destroyed = false;
  private children: RenderedNode[] = [];

  /**
   * Where this fragment currently lives. A boundary can detach a range into a
   * holder fragment to hide it without destroying it, and the range keeps being
   * reconciled while detached — so every insertion has to follow the markers
   * rather than the parent captured at construction time.
   */
  private get liveParent(): NativeParent {
    const first = this.start ?? this.children[0]?.firstNode();
    return (
      (first ? this.context.renderer.parentOf(first) : null) ?? this.parent
    );
  }

  private readonly parent: NativeParent;
  // A fragment is bounded by two comments — except a single-root one (see
  // `createSingleRootFragment`), which has none while its content is one
  // element: that element is the whole range.
  private start: NativeAnchor | undefined;
  private end: NativeAnchor | undefined;
  private context: RenderContext;
  // Of a single-root fragment: the label its boundaries will carry and where
  // its first content goes.
  private readonly label: string | undefined;
  private pendingBefore: NativeNode | null = null;

  constructor(
    parent: NativeParent,
    start: NativeAnchor | undefined,
    end: NativeAnchor | undefined,
    context: RenderContext,
    initialChildren: CraftNodeChildren,
    singleRoot?: { readonly label: string; readonly before: NativeNode | null },
  ) {
    this.parent = parent;
    this.start = start;
    this.end = end;
    this.context = context;
    this.label = singleRoot?.label;
    if (singleRoot) {
      this.pendingBefore = singleRoot.before;
      return;
    }
    try {
      patchRenderedChildren(
        parent,
        this.children,
        initialChildren,
        end ?? null,
        context,
        false,
        start,
      );
    } catch (error) {
      abandonMount(error, context, (detached) => this.destroy(detached));
    }
  }

  firstNode(): NativeNode {
    return this.start ?? this.children[0]?.firstNode() ?? this.bounded().start;
  }

  lastNode(): NativeNode {
    return this.end ?? this.children[0]?.lastNode() ?? this.bounded().end;
  }

  /**
   * The two boundaries, created around the current content the first time
   * the fragment needs them: its content is no longer one element.
   */
  private bounded(): {
    readonly start: NativeAnchor;
    readonly end: NativeAnchor;
  } {
    if (this.start !== undefined && this.end !== undefined) {
      return { start: this.start, end: this.end };
    }
    const content = this.children[0];
    const first = content?.firstNode();
    const parent =
      (first ? this.context.renderer.parentOf(first) : null) ?? this.parent;
    const label = this.label ?? 'craft-fragment';
    const start = mountComment(
      parent,
      `${label}:start`,
      first ?? this.pendingBefore,
      this.context,
    );
    const end = mountComment(
      parent,
      `${label}:end`,
      content
        ? this.context.renderer.nextOf(content.lastNode())
        : this.pendingBefore,
      this.context,
    );
    this.pendingBefore = null;
    this.start = start;
    this.end = end;
    return { start, end };
  }

  /**
   * Patches a single-root fragment that still has no boundaries. True when
   * the content is, and stays, one element: mounted on the first call,
   * patched in place afterwards. Anything else gives the fragment its
   * boundaries and leaves the patch to the bounded path.
   */
  private patchSingleRoot(children: CraftNodeChildren): boolean {
    const nodes = normalizeChildren(children);
    if (nodes.length === 1) {
      const next = nodes[0];
      const current = this.children[0];
      if (current === undefined) {
        if (next.kind === 'element') {
          this.children.push(
            mountNode(
              next,
              this.parent,
              this.pendingBefore,
              childNodeContext(this.context, next, 0),
            ),
          );
          this.pendingBefore = null;
          return true;
        }
      } else if (current.patch(next)) {
        return true;
      }
    }
    this.bounded();
    return false;
  }

  patch(_node: CraftNode): boolean {
    return false;
  }

  patchChildren(children: CraftNodeChildren): void {
    if (this.end === undefined && this.patchSingleRoot(children)) return;
    this.children = patchRenderedChildren(
      this.liveParent,
      this.children,
      children,
      this.end ?? this.bounded().end,
      this.context,
      false,
      this.start,
    );
  }

  hasChildren(): boolean {
    return this.children.length > 0;
  }

  appendChildren(children: CraftNodeChildren): void {
    const nextNodes = normalizeChildren(children);
    const end = this.bounded().end;
    nextNodes.forEach((child) => {
      this.children.push(mountNode(child, this.liveParent, end, this.context));
    });
  }

  prependChildren(children: CraftNodeChildren): void {
    const nextNodes = normalizeChildren(children);
    const end = this.bounded().end;
    const before = this.children[0]?.firstNode() ?? end;
    const mounted: RenderedNode[] = [];
    for (let index = nextNodes.length - 1; index >= 0; index -= 1) {
      mounted.unshift(
        mountNode(nextNodes[index], this.liveParent, before, this.context),
      );
    }
    this.children.unshift(...mounted);
  }

  updateContext(context: RenderContext): void {
    this.context = context;
  }

  moveToParent(parent: NativeParent): void {
    const nodes: NativeNode[] = [];
    let current: NativeNode | null = this.firstNode();
    const last = this.lastNode();
    while (current) {
      nodes.push(current);
      if (current === last) break;
      current = this.context.renderer.nextOf(current);
    }
    for (const node of nodes)
      insertBefore(this.context.renderer, parent, node, null);
  }

  moveBefore(before: NativeNode): void {
    let current: NativeNode | null = this.firstNode();
    const last = this.lastNode();
    const nodes: NativeNode[] = [];
    while (current) {
      nodes.push(current);
      if (current === last) {
        break;
      }
      current = this.context.renderer.nextOf(current);
    }
    nodes.forEach((node) =>
      insertBefore(this.context.renderer, this.liveParent, node, before),
    );
  }

  destroy(detached?: boolean): void {
    if (this.destroyed) return;
    this.destroyed = true;
    let errors = destroyRenderedChildren(
      this.children.splice(0),
      detached,
      undefined,
    );
    if (!detached && this.start !== undefined && this.end !== undefined) {
      try {
        removeNode(this.context.renderer, this.start);
      } catch (error) {
        errors = keepCleanupError(errors, error);
      }
      try {
        removeNode(this.context.renderer, this.end);
      } catch (error) {
        errors = keepCleanupError(errors, error);
      }
    }
    throwCleanupErrors(errors);
  }
}

export class ProjectionRenderedNode implements RenderedNode {
  readonly kind = 'projection';
  private readonly view: FragmentRenderedNode;
  private node: ProjectionNode;
  private readonly declarationContext: RenderContext;
  private readonly projectionContext: RenderContext;
  private readonly descriptor;
  private readonly effectRef: EffectRef;

  constructor(
    node: ProjectionNode,
    parent: NativeParent,
    before: NativeNode | null,
    context: RenderContext,
  ) {
    this.node = node;
    this.descriptor = signal(node);
    this.declarationContext =
      (node.declarationContext as RenderContext | undefined) ??
      lexicalContext(context);
    this.projectionContext = childContext(this.declarationContext, {
      // The nodes were declared elsewhere, so they read their lexical context; but
      // they live here, and their hydration keys come from where they are mounted.
      // Numbered from the declarer, every slot it declares would start again at 0
      // and collide with the declarer's own nodes and with its other slots.
      identity: ɵchildCraftRenderIdentity(
        context.identity,
        'projection',
        node.slotName ?? 'slot',
      ),
    });
    this.view = createFragment(
      parent,
      before,
      this.projectionContext,
      [],
      'craft-projection',
    );
    try {
      this.effectRef = createRenderEffect(
        this.projectionContext,
        'projection',
        () => {
          this.node = this.descriptor();
          this.view.patchChildren(this.children());
        },
        () => this.view.patchChildren([]),
      );
    } catch (error) {
      abandonMount(error, context, (detached) => this.view.destroy(detached));
    }
  }

  firstNode(): NativeNode {
    return this.view.firstNode();
  }

  lastNode(): NativeNode {
    return this.view.lastNode();
  }

  patch(node: CraftNode): boolean {
    if (
      node.kind !== 'projection' ||
      node.declarationContext !== this.node.declarationContext
    ) {
      return false;
    }
    this.descriptor.set(node);
    return true;
  }

  private children(): CraftNodeChildren {
    return executeTemplateTrace(
      this.projectionContext.injector,
      traceContext(
        this.projectionContext,
        'projection',
        tracePhase(this.projectionContext),
        this.node.slotName,
      ),
      () =>
        runInCraftContext(this.declarationContext.injector, () =>
          withCraftRenderContext(
            this.declarationContext,
            () =>
              resolveProjectionValue(
                this.node.render(),
                this.projectionContext,
              ) as CraftNodeChildren,
          ),
        ),
    );
  }

  destroy(detached?: boolean): void {
    ɵdestroyCraftOwner(this, [
      () => {
        this.effectRef.destroy();
      },
      () => {
        this.view.destroy(detached);
      },
    ]);
  }
}

export class PortalRenderedNode implements RenderedNode {
  readonly kind = 'portal';
  private readonly anchor: NativeAnchor;
  private readonly descriptor;
  private readonly effectRef: EffectRef;
  private readonly context: RenderContext;
  private view: FragmentRenderedNode | undefined;
  private target: NativeElement | undefined;
  private unwatch: (() => void) | undefined;
  private away = false;

  constructor(
    node: PortalNode,
    parent: NativeParent,
    before: NativeNode | null,
    context: RenderContext,
  ) {
    this.anchor = mountComment(parent, 'craft-portal', before, context);
    const declaration =
      (node.declarationContext as RenderContext | undefined) ??
      lexicalContext(context);
    this.context = childContext(declaration, { identity: context.identity });
    this.descriptor = signal(node);
    try {
      this.effectRef = createRenderEffect(this.context, 'portal', () => {
        const current = this.descriptor();
        const renderer = this.context.renderer;
        const candidate =
          current.target === 'body'
            ? renderer.bodyOf?.(parent)
            : typeof current.target === 'function'
              ? executeTemplateCallback(current.target, [], this.context)
              : current.target;
        const target =
          typeof candidate === 'object' &&
          candidate !== null &&
          renderer.isElement(candidate as NativeNode) &&
          renderer.sameDocument?.(candidate as NativeNode, parent) !== false
            ? (candidate as NativeElement)
            : undefined;
        if (!target) {
          throw new TypeError(
            'portalNode requires a target element in the declaring document.',
          );
        }
        if (!this.view) {
          this.view = createFragment(
            target,
            null,
            this.context,
            [],
            'craft-portal-content',
          );
          if (this.context.renderer.parentOf(this.view.firstNode()) !== target)
            this.view.moveToParent(target);
        } else if (target !== this.target) {
          this.view.moveToParent(target);
        }
        this.target = target;
        this.view.patchChildren(
          renderChildrenCallback(this.context, current.render, []),
        );
      });
    } catch (error) {
      ɵrunCraftCleanups([
        () => {
          throw error;
        },
        () => this.clearContent(),
        () => removeNode(context.renderer, this.anchor),
      ]);
      throw error;
    }
    // The content lives under its target: holding the view around the anchor
    // would leave it on screen.
    const reserve = ɵcurrentReserve();
    if (reserve) {
      this.unwatch = ɵonReserveChange(reserve, (held) => this.follow(held));
    }
  }

  private follow(held: boolean): void {
    const view = this.view;
    if (!view || !this.target) return;
    if (held) {
      detachRange(this.context.renderer, view.firstNode(), view.lastNode());
      this.away = true;
    } else if (this.away) {
      view.moveToParent(this.target);
      this.away = false;
    }
  }

  firstNode(): NativeNode {
    return this.anchor;
  }
  lastNode(): NativeNode {
    return this.anchor;
  }
  patch(node: CraftNode): boolean {
    if (node.kind !== 'portal') return false;
    this.descriptor.set(node);
    return true;
  }

  private clearContent(): void {
    const view = this.view;
    this.view = undefined;
    if (!view) return;
    // The remote range must be removed even when an ancestor is detached or
    // a child cleanup throws. Also covers DOM created by an interrupted mount.
    const nodes: NativeNode[] = [];
    let current: NativeNode | null = view.firstNode();
    const end = view.lastNode();
    while (current) {
      nodes.push(current);
      if (current === end) break;
      current = this.context.renderer.nextOf(current);
    }
    try {
      // The range is taken out below, node by node: what lies inside it
      // leaves with it.
      view.destroy(true);
    } finally {
      for (const node of nodes) removeNode(this.context.renderer, node);
    }
  }

  destroy(detached?: boolean): void {
    ɵdestroyCraftOwner(this, [
      () => this.effectRef.destroy(),
      () => this.unwatch?.(),
      // The content lives under its target, not under the anchor: it is
      // taken out even when the anchor leaves with an ancestor.
      () => this.clearContent(),
      () => {
        if (!detached) removeNode(this.context.renderer, this.anchor);
      },
    ]);
  }
}

export class TemplateRenderedNode implements RenderedNode {
  readonly kind = 'template';
  private readonly view: FragmentRenderedNode;
  private node: TemplateNode;
  private readonly declarationContext: RenderContext;
  private readonly descriptor;
  private readonly effectRef: EffectRef;

  constructor(
    node: TemplateNode,
    parent: NativeParent,
    before: NativeNode | null,
    context: RenderContext,
  ) {
    this.node = node;
    this.descriptor = signal(node);
    this.declarationContext =
      (node.declarationContext as RenderContext | undefined) ??
      lexicalContext(context);
    this.view = createFragment(
      parent,
      before,
      this.declarationContext,
      [],
      'craft-template',
    );
    try {
      this.effectRef = createRenderEffect(
        this.declarationContext,
        'template',
        () => {
          this.node = this.descriptor();
          this.view.patchChildren(this.children());
        },
        () => this.view.patchChildren([]),
      );
    } catch (error) {
      abandonMount(error, context, (detached) => this.view.destroy(detached));
    }
  }

  firstNode(): NativeNode {
    return this.view.firstNode();
  }

  lastNode(): NativeNode {
    return this.view.lastNode();
  }

  patch(node: CraftNode): boolean {
    if (node.kind !== 'template' || node.template !== this.node.template) {
      return false;
    }
    this.descriptor.set(node);
    return true;
  }

  private children(): CraftNodeChildren {
    return renderChildrenCallback(this.declarationContext, this.node.template, [
      resolveTemplateContext(this.node.context, this.declarationContext),
    ]);
  }

  destroy(detached?: boolean): void {
    ɵdestroyCraftOwner(this, [
      () => {
        this.effectRef.destroy();
      },
      () => {
        this.view.destroy(detached);
      },
    ]);
  }
}

export function createFragment(
  parent: NativeParent,
  before: NativeNode | null,
  context: RenderContext,
  children: CraftNodeChildren,
  label: string,
): FragmentRenderedNode {
  const start = mountComment(parent, `${label}:start`, before, context);
  const end = mountComment(parent, `${label}:end`, before, context);
  return new FragmentRenderedNode(parent, start, end, context, children);
}

/**
 * A fragment for content that is usually one element (a component's view).
 * On a client render it creates no boundary comment as long as its content is
 * exactly one element, patched in place: two nodes fewer to create, move and
 * remove for each instance. The boundaries appear around that element as soon
 * as the content becomes empty, multiple or anything else.
 *
 * Server rendering and hydration keep the two boundaries: they are part of
 * the markup both sides agree on.
 */
export function createSingleRootFragment(
  parent: NativeParent,
  before: NativeNode | null,
  context: RenderContext,
  label: string,
): FragmentRenderedNode {
  if (context.mode !== 'create' || context.emitHydrationKeys) {
    return createFragment(parent, before, context, [], label);
  }
  return new FragmentRenderedNode(parent, undefined, undefined, context, [], {
    label,
    before,
  });
}

export class HeadingSectionRenderedNode implements RenderedNode {
  readonly kind = 'heading-section';
  private readonly view: FragmentRenderedNode;

  constructor(
    node: HeadingSectionNode,
    parent: NativeParent,
    before: NativeNode | null,
    context: RenderContext,
  ) {
    const level = node.reset ? 1 : Math.min(6, (context.headingLevel ?? 1) + 1);
    this.view = createFragment(
      parent,
      before,
      childContext(context, { headingLevel: level }),
      node.children,
      'craft-heading-section',
    );
  }

  firstNode(): NativeNode {
    return this.view.firstNode();
  }

  lastNode(): NativeNode {
    return this.view.lastNode();
  }

  patch(node: CraftNode): boolean {
    if (node.kind !== 'heading-section') return false;
    this.view.patchChildren(node.children);
    return true;
  }

  destroy(detached?: boolean): void {
    ɵdestroyCraftOwner(this, [
      () => {
        this.view.destroy(detached);
      },
    ]);
  }
}

type NavigationsTable = NavigationsNode['table'];

/**
 * A component that renders again writes its table again: the links ask for their
 * address only when an answer, or a name, is another one.
 */
function sameNavigations(one: NavigationsTable, other: NavigationsTable) {
  if (one === other) return true;
  const names = one instanceof ɵCraftNavigationNames;
  if (names !== other instanceof ɵCraftNavigationNames) return false;
  const before = navigationEntries(one);
  const after = new Map(navigationEntries(other));
  return (
    before.length === after.size &&
    before.every(([name, answer]) => after.get(name) === answer)
  );
}

function navigationEntries(
  table: NavigationsTable,
): readonly (readonly [string, unknown])[] {
  return Object.entries(
    table instanceof ɵCraftNavigationNames ? table.names : table,
  );
}

export class NavigationsRenderedNode implements RenderedNode {
  readonly kind = 'navigations';
  private readonly view: FragmentRenderedNode;
  private readonly answers: CraftInjector;
  private readonly table;

  constructor(
    node: NavigationsNode,
    parent: NativeParent,
    before: NativeNode | null,
    context: RenderContext,
  ) {
    // Read by the links below: they follow the table rendered now.
    this.table = signal(node.table, { equal: sameNavigations });
    this.answers = createCraftChildInjector(
      [ɵprovideCraftNavigations(this.table)],
      context.injector,
      'CraftNavigations',
    );
    this.view = createFragment(
      parent,
      before,
      childContext(context, { injector: this.answers }),
      node.children,
      'craft-navigations',
    );
  }

  firstNode(): NativeNode {
    return this.view.firstNode();
  }

  lastNode(): NativeNode {
    return this.view.lastNode();
  }

  patch(node: CraftNode): boolean {
    if (node.kind !== 'navigations') return false;
    this.table.set(node.table);
    this.view.patchChildren(node.children);
    return true;
  }

  destroy(detached?: boolean): void {
    ɵdestroyCraftOwner(this, [
      () => {
        this.view.destroy(detached);
      },
      () => this.answers.destroy(),
    ]);
  }
}
