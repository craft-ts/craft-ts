/**
 * `@craft-ts/component/internal` — types the declaration files of a library
 * built on Craft refer to. Every name is `ɵ`-prefixed: no stability guarantee,
 * not for application code.
 *
 * A component declared outside this package has an inferred type made of
 * these. TypeScript writes them in the library's `.d.ts` as
 * `import("@craft-ts/component/internal").ɵName<…>` rather than spelling out
 * their structure, whose `unique symbol` keys no other package can name
 * (TS4023, TS4118) and whose expansion outgrows what it serializes (TS7056).
 */
export type { HeadingProps as ɵHeadingProps } from './lib/a11y';
export type { Type as ɵType } from './lib/bridge';
export type { ComponentOf as ɵComponentOf } from './lib/component';
export type { GenericComponentOf as ɵGenericComponentOf } from './lib/generic-component';
export type { SealedGenericNode as ɵSealedGenericNode } from './lib/sealed-component';
export type {
  CheckboxInputElement as ɵCheckboxInputElement,
  CommonDomEventMethods as ɵCommonDomEventMethods,
  ElementEventHandler as ɵElementEventHandler,
  InputCallProps as ɵInputCallProps,
  InputNode as ɵInputNode,
  LoosePrimitiveProps as ɵLoosePrimitiveProps,
  NumericInputElement as ɵNumericInputElement,
  NumericInputTypes as ɵNumericInputTypes,
  OnDomEvents as ɵOnDomEvents,
  PrimitiveElementProps as ɵPrimitiveElementProps,
  TextInputElement as ɵTextInputElement,
  TextInputTypes as ɵTextInputTypes,
  TypedDomEvent as ɵTypedDomEvent,
} from './lib/hyperscript';
export type { ShownState as ɵShownState } from './lib/pending-node';
export type {
  DeclaredContent as ɵDeclaredContent,
  DeclaredContentBrand as ɵDeclaredContentBrand,
} from './lib/project';
export type {
  ComponentNode as ɵComponentNode,
  ContentDependenciesFromProps as ɵContentDependenciesFromProps,
  ElementNode as ɵElementNode,
  HeadingNode as ɵHeadingNode,
  ElementNodeChannels as ɵElementNodeChannels,
  ForNode as ɵForNode,
  PipedCraftNodeDirective as ɵPipedCraftNodeDirective,
  ProjectionNode as ɵProjectionNode,
} from './lib/render/vnode';
export type {
  ComponentCallNode as ɵComponentCallNode,
  ComponentCallProps as ɵComponentCallProps,
  ContentConditionsCheck as ɵContentConditionsCheck,
  InputBrand as ɵInputBrand,
  OutputBrand as ɵOutputBrand,
  PublicComponentProps as ɵPublicComponentProps,
  RenderableContentBrand as ɵRenderableContentBrand,
  TemplateMethodUse as ɵTemplateMethodUse,
} from './lib/types';
