// Loads the internal entry's declarations wherever the root's are loaded: a
// library built on Craft then names the types its inferred declarations need
// through `@craft-ts/component/internal`. Type-only, so nothing of it reaches
// the JavaScript.
export type {} from './internal';
export * from './lib/assert-defined-input';
export {
  craftComponentRouteData,
  type CraftMountRef,
  craftPendingComponentRouteData,
  loadCraftComponent,
  mountCraftComponent,
  mountCraftComponentOnHost,
  provideCraftComponent,
  provideCraftGlobalErrorComponent,
  provideCraftPendingComponent,
  provideCraftRootComponent,
  provideCraftRouteLoadErrorComponent,
} from './lib/bridge';
export {
  bootstrapCraft,
  bootstrapCraftOnHost,
  type BootstrapCraftOnHostOptions,
  type CraftAppRef,
} from './lib/bootstrap';
export * from './lib/server-render';
export * from './lib/hydrate';
export * from './lib/start';
export * from './lib/render/hydration';
export { createStringDomAdapter } from './lib/render/string-dom';
export {
  createCraftTestHost,
  craftTestFind,
  craftTestGet,
  craftTestFindAll,
  craftTestMarkup,
  craftTestText,
  type CraftTestAnchor,
  type CraftTestElement,
  type CraftTestEvent,
  type CraftTestFragment,
  type CraftTestHost,
  type CraftTestNode,
  type CraftTestText,
} from './lib/render/test-host';
export {
  CRAFT_TEXT_ELEMENTS,
  createCraftTextHost,
  textUi,
  type CraftTextBoxProps,
  type CraftTextColor,
  type CraftTextElement,
  type CraftTextHost,
  type CraftTextLineProps,
} from './lib/render/text-host';
export {
  createCraftTerminalHost,
  type CraftTerminalHost,
  type CraftTerminalHostOptions,
  type CraftTerminalInput,
  type CraftTerminalOutput,
} from './lib/render/terminal-host';
// Registers Craft's default pending loader and lazy-route recovery host.
// Side-effect only: the router resolves them through the generated services.
import './lib/craft-defaults';
export { craftComponent } from './lib/component';
export {
  callProps,
  craftGenericComponent,
  type GenericComponentScope,
} from './lib/generic-component';
export { assertContextSatisfied } from './lib/context-obligations';
export * from './lib/sealed-component';
// The `ɵ…Within` guards are the renderer's own: they hold a URL to the origins
// of the injected policy and stay out of the public surface.
export {
  CraftDomSecurityError,
  assertCraftAttributeName,
  assertCraftTagName,
  isCraftBlockedElement,
  isCraftMultiUrlAttribute,
  isCraftResourceUrlAttribute,
  isCraftSafeHtml,
  isCraftUnsafeHtml,
  isCraftUrlAttribute,
  safeLocalImageUrl,
  safeResourceUrl,
  safeUrl,
  safeUrlList,
  sanitizedHtml,
  unsafeHtml,
} from './lib/security';
export type {
  CraftSafeHtml,
  CraftSanitizeHtmlOptions,
  CraftUnsafeHtml,
  CraftUrlOptions,
} from './lib/security';
export * from './lib/composition';
export * from './lib/catch-node';
export {
  CraftUnhandledPendingError,
  PENDING_NODE_DIRECTIVE,
  isPendingDirective,
  pendingNode,
  type PendingDirective,
  type PendingOptions,
  type PendingResidualSources,
} from './lib/pending-node';
export type { AsyncPhaseSource } from './lib/async-phase';
export {
  asyncStateNode,
  noFeedback,
  type NoFeedback,
  type AsyncStateHandlers,
  type AsyncStateObserveHandlers,
  type AsyncStateSource,
  type AsyncStateTimingOptions,
} from './lib/async-state-node';
export type { AsyncTiming } from './lib/async-presence';
export * from './lib/field-error-node';
export * from './lib/match-node';
export * from './lib/directive';
export {
  eventAction,
  type EventActionOptions,
  type EventActions,
} from './lib/event-action';
export * from './lib/craft-router-outlet';
export * from './lib/defer-node';
export * from './lib/for-node';
export * from './lib/for-scheduling';
export * from './lib/if-node';
export { content, renderContent } from './lib/project';
export * from './lib/portal-node';
export * from './lib/template';
export {
  a,
  area,
  article,
  aside,
  button,
  canvas,
  caption,
  circle,
  type ClassValue,
  customElement,
  defs,
  details,
  dialog,
  div,
  type ElementAttributes,
  type ElementProps,
  type ElementTagName,
  ellipse,
  fieldset,
  figcaption,
  figure,
  footer,
  foreignObject,
  form,
  g,
  h,
  h1,
  h2,
  h3,
  h4,
  h5,
  h6,
  header,
  type HostProps,
  i,
  iframe,
  img,
  input,
  type InputTagHelper,
  kbd,
  label,
  legend,
  li,
  line,
  linearGradient,
  main,
  nav,
  ol,
  option,
  p,
  path,
  polygon,
  polyline,
  pre,
  rect,
  type RequiredAltTagHelper,
  section,
  select,
  small,
  source,
  span,
  stop,
  strong,
  type StyleValue,
  summary,
  svg,
  svgText,
  table,
  type AnchorTagHelper,
  type CraftIncompleteLink,
  type TagHelper,
  tbody,
  td,
  textarea,
  th,
  thead,
  tr,
  tspan,
  ul,
  video,
  use,
  type YieldableRenderCallback,
} from './lib/hyperscript';
export {
  heading,
  headingRoot,
  headingSection,
  liveRegion,
  skipLink,
} from './lib/a11y';
export { handleNavigations } from './lib/handle-navigations';
export {
  renameNavigations,
  type RenameNavigations,
} from './lib/rename-navigations';
export * from './lib/a11y-control';
export * from './lib/testing';
export { craftScene } from './lib/craft-scene';
export type { CraftSceneOptions } from './lib/craft-scene';
export * from './lib/testing-stability';
export * from './lib/loop-guard-banner';
export type {
  CraftLocatorResult,
  CraftTemplateLocatorApi,
  LocatorCriteria,
  LocatorCriteriaFor,
  LocatorContentNamesFor,
  MaybeDefined,
  StaticLocatorCriteria,
  TemplateLocatorCandidates,
} from './lib/locator';
export * from './lib/template-contract';
export type {
  ComponentFactory,
  ComponentTemplate,
  CraftDirective,
  CraftComponent,
  HostRequiredLogic,
  HostTemplate,
  Input,
  InputValue,
  Output,
  PropsOf,
  TemplateDecorator,
  DirectiveTransforms,
  ComponentMeta,
  DirectiveMeta,
  CraftDirectiveTemplateDependencies,
  ComponentTemplateOf,
  ComponentTemplateNameOf,
  TemplateChildren,
  YieldableTemplateCallback,
  YieldableTemplateContext,
  TemplateMethodUse,
  ComponentNameOf,
  ComponentInitializationExceptionsOf,
  ComponentFieldExceptionsOf,
  ComponentInitializationExceptionCodes,
  ContentSlot,
  ContentRequirement,
  ContentRequirementOf,
  ContentRequirementsOfContext,
  ContentSelector,
  ContentSelectorCondition,
  RequiredContent,
  RenderableContent,
  KeyedComponentNode,
  CraftTemplate,
  ContentDependencies,
  PropsFromFactory,
  CraftInputExceptionsCarrier,
  ComponentInputExceptionsOf,
} from './lib/types';
export type {
  TemplateRenderAvailableActionWhen,
  TemplateRendersNamedElementWhen,
  TemplateRendersStateWhen,
} from './lib/template-contract';
export type {
  CraftNode,
  CraftNodeChild,
  CraftNodeChildren,
  CraftNodeChildrenDependencies,
  CraftNodeDependencies,
  IfNode,
  CatchNode,
  MatchNode,
  TemplateNode,
  SealedTemplateOutput,
} from './lib/render/vnode';
