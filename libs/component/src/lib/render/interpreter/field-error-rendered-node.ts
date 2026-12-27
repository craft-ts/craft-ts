/**
 * The field-error rendered node: renders the exceptions of the fields of a
 * component and links them to their controls for assistive technologies.
 */

import { CRAFT_NODE } from '../vnode';
import {
  ɵrunCraftCleanups,
  ɵdestroyCraftOwner,
  ɵunwrapFieldExceptionSource,
  ɵcraftAppSequence,
  ɵinjectCraftAppState,
} from '@craft-ts/core/internal';
import {
  CRAFT_FIELD_EXCEPTION_SOURCE,
  type AnyCraftException,
  type CraftFieldExceptionSource,
  fieldExceptionVisibilityMatches,
} from '@craft-ts/core';
import { signal, untracked, type EffectRef } from '../../host-runtime';
import type {
  CraftNode,
  CraftNodeChildren,
  ElementNodeBase,
  FieldErrorNode,
} from '../vnode';
import type {
  FieldExceptionHandler,
  FieldExceptionHandlers,
} from '../../field-error-node';
import {
  type NativeNode,
  type NativeParent,
  type NativeElement,
  domView,
  compareTreeOrder,
  hostNode,
} from './host-nodes';
import { type RenderContext, childContext } from './render-context';
import { createRenderEffect } from './template-bindings';
import { abandonMount, type RenderedNode } from './rendered-children';
import {
  type FragmentRenderedNode,
  createFragment,
} from './fragment-rendered-nodes';

type RegisteredFieldExceptionSource = {
  readonly source: CraftFieldExceptionSource;
  readonly element?: NativeElement;
  readonly messageIds: Map<string, string>;
};

type FieldExceptionAccessibilityState = {
  readonly originalAriaInvalid: string | null;
  readonly originalAriaDescribedBy: string | null;
  readonly registrations: Set<number>;
  readonly messagesByBoundary: Map<number, readonly string[]>;
};

const fieldExceptionAccessibility = new WeakMap<
  NativeElement,
  FieldExceptionAccessibilityState
>();

// Boundary ids reach the HTML (`craft-field-exception-<id>-<n>`) and the
// pending operation ids: they count per application, so a server request
// renders the same ids whatever the process rendered before or alongside it.
const FIELD_EXCEPTION_BOUNDARY_IDS = ɵcraftAppSequence(
  'CraftFieldExceptionBoundaryIds',
);

function componentFieldExceptionSources(
  value: unknown,
  seen = new WeakSet<object>(),
  depth = 0,
): readonly CraftFieldExceptionSource[] {
  if (
    (typeof value !== 'object' || value === null) &&
    typeof value !== 'function'
  ) {
    return [];
  }
  const objectValue = value as object;
  if (seen.has(objectValue)) return [];
  seen.add(objectValue);

  const source = (
    value as Partial<Record<typeof CRAFT_FIELD_EXCEPTION_SOURCE, unknown>>
  )[CRAFT_FIELD_EXCEPTION_SOURCE];
  if (source) {
    return [ɵunwrapFieldExceptionSource(source as CraftFieldExceptionSource)];
  }
  const sources: CraftFieldExceptionSource[] = [];
  if (depth >= 4) return sources;

  for (const key of Object.keys(value)) {
    sources.push(
      ...componentFieldExceptionSources(
        (value as Record<string, unknown>)[key],
        seen,
        depth + 1,
      ),
    );
  }
  return sources;
}

function fieldExceptionHandler(
  handlers: FieldExceptionHandlers,
  path: string,
  code: string,
): FieldExceptionHandler | undefined {
  const grouped = handlers[path];
  if (typeof grouped === 'object' && grouped !== null) {
    return grouped[code];
  }
  const local = handlers[code];
  return typeof local === 'function' ? local : undefined;
}

function fieldExceptionValidatorName(
  source: CraftFieldExceptionSource,
  exception: AnyCraftException,
): string {
  const branded = (exception as { readonly __brand?: unknown }).__brand;
  if (typeof branded === 'string') return branded;
  const byValidator = source.exceptions().byValidator;
  return (
    Object.entries(byValidator).find(([, value]) => value === exception)?.[0] ??
    'unknown'
  );
}

function fieldExceptionMessageNode(
  id: string,
  children: CraftNodeChildren,
): ElementNodeBase {
  return {
    kind: 'element',
    [CRAFT_NODE]: true,
    tag: 'div',
    props: {
      id,
      role: 'alert',
      'data-field-exception': '',
    },
    children,
  };
}

export class FieldErrorRenderedNode implements RenderedNode {
  readonly kind = 'field-error';
  private readonly boundaryId: number;
  private readonly descriptor;
  private readonly sourcesVersion = signal(0);
  private readonly sources = new Set<RegisteredFieldExceptionSource>();
  private readonly componentSourceCleanups: Array<() => void>;
  private readonly view: FragmentRenderedNode;
  private readonly effectRef: EffectRef;

  private node: FieldErrorNode<any, any, any, any>;
  private readonly context: RenderContext;

  constructor(
    node: FieldErrorNode<any, any, any, any>,
    parent: NativeParent,
    before: NativeNode | null,
    context: RenderContext,
  ) {
    this.boundaryId = ɵinjectCraftAppState(
      FIELD_EXCEPTION_BOUNDARY_IDS,
      context.injector,
    ).next();
    this.node = node;
    this.context = context;
    this.descriptor = signal(node);
    this.view = createFragment(
      parent,
      before,
      this.boundaryContext(),
      [node.source],
      'craft-field-error-node',
    );
    try {
      this.componentSourceCleanups = componentFieldExceptionSources(
        context.componentContext,
      ).map((source) => this.register(source));
      this.effectRef = createRenderEffect(context, 'field-error-node', () => {
        this.node = this.descriptor();
        this.sourcesVersion();
        const fallbacks = this.renderFallbacks();
        this.view.patchChildren(
          this.node.options.position === 'before'
            ? [fallbacks, this.node.source]
            : [this.node.source, fallbacks],
        );
      });
    } catch (error) {
      abandonMount(error, context, (detached) =>
        ɵrunCraftCleanups([
          () =>
            ɵrunCraftCleanups(this.componentSourceCleanups?.splice(0) ?? []),
          () => this.view.destroy(detached),
          () =>
            ɵrunCraftCleanups(
              Array.from(
                this.sources,
                (source) => () => this.releaseAccessibility(source),
              ),
            ),
          () => this.sources.clear(),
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
    if (node.kind !== 'field-error') return false;
    this.descriptor.set(node);
    return true;
  }

  private boundaryContext(): RenderContext {
    return childContext(this.context, {
      fieldExceptionBoundary: {
        register: (source, element) => this.register(source, hostNode(element)),
      },
    });
  }

  private register(
    source: CraftFieldExceptionSource,
    element?: NativeElement,
  ): () => void {
    const rawSource = ɵunwrapFieldExceptionSource(source);
    const unregisterParent = this.context.fieldExceptionBoundary?.register(
      rawSource,
      domView(element),
    );
    const registered: RegisteredFieldExceptionSource = {
      source: rawSource,
      element,
      messageIds: new Map(),
    };
    if (element) {
      this.accessibilityState(element).registrations.add(this.boundaryId);
    }
    this.sources.add(registered);
    untracked(() => this.sourcesVersion.update((value) => value + 1));
    return () => {
      this.releaseAccessibility(registered);
      this.sources.delete(registered);
      untracked(() => this.sourcesVersion.update((value) => value + 1));
      unregisterParent?.();
    };
  }

  private orderedSources(): RegisteredFieldExceptionSource[] {
    const ordered = [...this.sources].sort((left, right) => {
      if (!left.element) return 1;
      if (!right.element) return -1;
      if (left.element === right.element) return 0;
      return compareTreeOrder(
        this.context.renderer,
        left.element,
        right.element,
      );
    });
    const seen = new Set<CraftFieldExceptionSource>();
    return ordered.filter(({ source }) => {
      if (seen.has(source)) return false;
      seen.add(source);
      return true;
    });
  }

  private activeExceptions(
    source: CraftFieldExceptionSource,
  ): readonly AnyCraftException[] {
    const visibility = this.node.options.visibility ?? 'visibleExceptions';
    if (visibility === 'visibleExceptions') {
      if (this.node.options.mode === 'first') {
        const first = source.visibleFirstLeftFailedValidation();
        if (first && this.handles(source, first)) return [first];
        return source
          .visibleExceptions()
          .list.filter((exception) => this.handles(source, exception))
          .slice(0, 1);
      }
      return source.visibleExceptions().list;
    }

    if (
      !fieldExceptionVisibilityMatches(visibility, {
        field: source.field,
        hasAttemptedSubmit: source.hasAttemptedSubmit,
      })
    ) {
      return [];
    }
    if (this.node.options.mode === 'first') {
      const first = source.firstLeftFailedValidation();
      if (first && this.handles(source, first)) return [first];
      return source
        .exceptions()
        .list.filter((exception) => this.handles(source, exception))
        .slice(0, 1);
    }
    return source.exceptions().list;
  }

  private handles(
    source: CraftFieldExceptionSource,
    exception: AnyCraftException,
  ): boolean {
    return Boolean(
      fieldExceptionHandler(this.node.handlers, source.path, exception._tag),
    );
  }

  private renderFallbacks(): CraftNodeChildren {
    const children: CraftNodeChildren[] = [];
    for (const registered of this.orderedSources()) {
      const { source } = registered;
      const activeMessageIds: string[] = [];
      const exceptions = this.activeExceptions(source);
      exceptions.forEach((exception, index) => {
        const handler = fieldExceptionHandler(
          this.node.handlers,
          source.path,
          exception._tag,
        );
        if (!handler) return;
        const validatorName = fieldExceptionValidatorName(source, exception);
        const messageKey = `${validatorName}:${exception._tag}:${index}`;
        let id = registered.messageIds.get(messageKey);
        if (!id) {
          id = `craft-field-exception-${this.boundaryId}-${registered.messageIds.size}`;
          registered.messageIds.set(messageKey, id);
        }
        activeMessageIds.push(id);
        children.push(
          fieldExceptionMessageNode(
            id,
            handler({
              field: source.field,
              path: source.path,
              runtimePath: source.runtimePath,
              validatorName,
              exception,
            }),
          ),
        );
      });
      this.applyAccessibility(registered, activeMessageIds);
    }
    return children;
  }

  private applyAccessibility(
    registered: RegisteredFieldExceptionSource,
    messageIds: readonly string[],
  ): void {
    if (!registered.element) return;
    if (messageIds.length) {
      this.accessibilityState(registered.element).messagesByBoundary.set(
        this.boundaryId,
        messageIds,
      );
    } else {
      this.accessibilityState(registered.element).messagesByBoundary.delete(
        this.boundaryId,
      );
    }
    this.reconcileAccessibility(registered.element);
  }

  private accessibilityState(
    element: NativeElement,
  ): FieldExceptionAccessibilityState {
    const existing = fieldExceptionAccessibility.get(element);
    if (existing) return existing;
    const created: FieldExceptionAccessibilityState = {
      originalAriaInvalid: this.context.renderer.attributeOf(
        element,
        'aria-invalid',
      ),
      originalAriaDescribedBy: this.context.renderer.attributeOf(
        element,
        'aria-describedby',
      ),
      registrations: new Set(),
      messagesByBoundary: new Map(),
    };
    fieldExceptionAccessibility.set(element, created);
    return created;
  }

  private reconcileAccessibility(element: NativeElement): void {
    const state = this.accessibilityState(element);
    const renderer = this.context.renderer;
    const messageIds = [...state.messagesByBoundary.values()].flat();
    if (messageIds.length) {
      renderer.setAttribute(element, 'aria-invalid', 'true');
    } else {
      if (state.originalAriaInvalid === null) {
        renderer.removeAttribute(element, 'aria-invalid');
      } else {
        renderer.setAttribute(
          element,
          'aria-invalid',
          state.originalAriaInvalid,
        );
      }
    }

    const describedBy = [
      ...(state.originalAriaDescribedBy?.split(/\s+/).filter(Boolean) ?? []),
      ...messageIds,
    ];
    if (describedBy.length) {
      renderer.setAttribute(
        element,
        'aria-describedby',
        [...new Set(describedBy)].join(' '),
      );
    } else {
      renderer.removeAttribute(element, 'aria-describedby');
    }
  }

  private releaseAccessibility(
    registered: RegisteredFieldExceptionSource,
  ): void {
    if (!registered.element) return;
    const state = this.accessibilityState(registered.element);
    state.messagesByBoundary.delete(this.boundaryId);
    state.registrations.delete(this.boundaryId);
    this.reconcileAccessibility(registered.element);
    if (!state.registrations.size) {
      fieldExceptionAccessibility.delete(registered.element);
    }
  }

  destroy(detached?: boolean): void {
    ɵdestroyCraftOwner(this, [
      () => {
        this.effectRef.destroy();
      },
      () => {
        ɵrunCraftCleanups(this.componentSourceCleanups.splice(0));
      },
      () => {
        this.view.destroy(detached);
      },
      () => {
        ɵrunCraftCleanups(
          Array.from(
            this.sources,
            (source) => () => this.releaseAccessibility(source),
          ),
        );
      },
      () => {
        this.sources.clear();
      },
    ]);
  }
}
