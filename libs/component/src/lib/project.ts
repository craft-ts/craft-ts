import type {
  ComponentNode,
  CraftNodeChildren,
  CraftNodeChildrenDependencies,
  ProjectionNode,
} from './render/vnode';
import { isGeneratorFunction, isYieldableValue } from '@craft-ts/core';
import { CRAFT_NODE, currentCraftRenderContext } from './render/vnode';
import {
  CONTENT_DECLARATION_CONTEXT,
  CONTENT_OUTPUT,
  CONTENT_RENDERABLE,
  type InputValue,
  type RenderableContent,
} from './types';

type ContentOutput<Value> = Value extends (...args: any[]) => infer Output
  ? Output
  : never;

type RenderableContentOutput<Value> =
  ContentOutput<Value> extends CraftNodeChildren
    ? ContentOutput<Value>
    : CraftNodeChildren;

/** What {@link content} returns: the content, its declaration context and its output. */
export type DeclaredContent<Output extends CraftNodeChildren> =
  RenderableContent<Output> & DeclaredContentBrand<Output>;

/** See {@link DeclaredContent}; named for declaration files. */
export interface DeclaredContentBrand<Output> {
  readonly [CONTENT_DECLARATION_CONTEXT]: unknown;
  readonly [CONTENT_OUTPUT]: Output;
}

/** Brands deferred DOM content and records the context it was declared in. */
export function content<Output extends CraftNodeChildren>(
  renderer: () => Output,
): DeclaredContent<Output> {
  // A renderer shared by several declarations (a module-level helper) keeps one
  // context per declaration.
  const declared = Object.hasOwn(renderer, CONTENT_DECLARATION_CONTEXT)
    ? () => renderer()
    : renderer;
  Object.defineProperty(declared, CONTENT_DECLARATION_CONTEXT, {
    value: currentCraftRenderContext(),
    enumerable: false,
    configurable: false,
    writable: false,
  });
  return declared as RenderableContent<Output> & {
    readonly [CONTENT_RENDERABLE]: true;
    readonly [CONTENT_DECLARATION_CONTEXT]: unknown;
    readonly [CONTENT_OUTPUT]: Output;
  };
}

type ProjectedComponentNode = ComponentNode<any, any>;

function isComponentUnit(value: unknown): value is ProjectedComponentNode {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as { readonly kind?: unknown }).kind === 'component'
  );
}

/** Renders deferred DOM content or an existing component invocation. */
export function renderContent<Value extends RenderableContent>(
  value: Value | InputValue<Value>,
): ProjectionNode<
  CraftNodeChildrenDependencies<RenderableContentOutput<Value>>,
  RenderableContentOutput<Value>
>;
export function renderContent<Value extends ProjectedComponentNode>(
  value: Value | InputValue<Value>,
): ProjectionNode<CraftNodeChildrenDependencies<Value>, Value>;
export function renderContent<
  SlotName extends string,
  Value extends RenderableContent,
>(
  slotName: SlotName,
  value: Value | InputValue<Value>,
): ProjectionNode<
  CraftNodeChildrenDependencies<RenderableContentOutput<Value>>,
  RenderableContentOutput<Value>
>;
export function renderContent(
  slotNameOrValue:
    | string
    | RenderableContent
    | ProjectedComponentNode
    | InputValue<RenderableContent | ProjectedComponentNode>,
  maybeValue?:
    | RenderableContent
    | ProjectedComponentNode
    | InputValue<RenderableContent | ProjectedComponentNode>,
): ProjectionNode {
  const named = typeof slotNameOrValue === 'string';
  const slotName = named ? slotNameOrValue : undefined;
  const value = (named ? maybeValue : slotNameOrValue) as
    | RenderableContent
    | ProjectedComponentNode
    | InputValue<RenderableContent | ProjectedComponentNode>;
  const isYieldableReader =
    isGeneratorFunction(value) || isYieldableValue(value);
  const declarationContext = isComponentUnit(value)
    ? (value.declarationContext ?? currentCraftRenderContext())
    : typeof value === 'function' && !isYieldableReader
      ? ((
          value as Partial<Record<typeof CONTENT_DECLARATION_CONTEXT, unknown>>
        )[CONTENT_DECLARATION_CONTEXT] ?? currentCraftRenderContext())
      : currentCraftRenderContext();

  return {
    kind: 'projection',
    [CRAFT_NODE]: true,
    render: () =>
      (isComponentUnit(value) || isYieldableReader ? value : value()) as
        | ProjectedComponentNode
        | CraftNodeChildren,
    ...(slotName ? { slotName } : {}),
    declarationContext,
  };
}
