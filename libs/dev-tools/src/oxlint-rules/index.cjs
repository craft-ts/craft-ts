const appStartRegistryMatch = require('./app-start-registry-match.cjs');
const globalExceptionRegistryMatch = require('./global-exception-registry-match.cjs');
const craftMethodNameMatch = require('./craft-method-name-match.cjs');
const craftComputedNameMatch = require('./craft-computed-name-match.cjs');
const craftPrimitiveNameMatch = require('./craft-primitive-name-match.cjs');
const noCraftServiceReturn = require('./no-craft-service-return.cjs');
const noInsertionReturn = require('./no-insertion-return.cjs');
const noDuplicateCraftServiceExposure = require('./no-duplicate-craft-service-exposure.cjs');
const noMutableCraftServiceClosureState = require('./no-mutable-craft-service-closure-state.cjs');
const noImplicitCraftState = require('./no-implicit-craft-state.cjs');
const noReexposedCraftServiceUtility = require('./no-reexposed-craft-service-utility.cjs');
const requireCraftServiceInputScope = require('./require-craft-service-input-scope.cjs');
const preferDirectCraftServiceExposure = require('./prefer-direct-craft-service-exposure.cjs');
const preferQueryInlineServiceRead = require('./prefer-query-inline-service-read.cjs');
const preferRouteParamCodec = require('./prefer-route-param-codec.cjs');
const preferCraftComputedForReactiveGenerator = require('./prefer-craft-computed-for-reactive-generator.cjs');
const preferCraftComputedForReactiveArrayLength = require('./prefer-craft-computed-for-reactive-array-length.cjs');
const preferComputedLocalDependency = require('./prefer-computed-local-dependency.cjs');
const craftSourceNameMatch = require('./craft-source-name-match.cjs');
const craftSignalSourceNameMatch = require('./craft-signal-source-name-match.cjs');
const noMultipleSourceEmissions = require('./no-multiple-source-emissions.cjs');
const noCraftComputedSideEffects = require('./no-craft-computed-side-effects.cjs');
const provideHostNameMatchComponent = require('./provide-host-name-match-component.cjs');
const preferCraftHttpTransport = require('./prefer-craft-http-transport.cjs');
const noCraftServiceComponentSameFile = require('./no-craft-service-component-same-file.cjs');
const noTemplateElementsInCraftService = require('./no-template-elements-in-craft-service.cjs');
const maxCraftDeclarationsPerFile = require('./max-craft-declarations-per-file.cjs');
const maxCraftComponentLines = require('./max-craft-component-lines.cjs');
const noRawCssValue = require('./no-raw-css-value.cjs');
const noRawClass = require('./no-raw-class.cjs');
const noFreeHas = require('./no-free-has.cjs');
const noInlineStyle = require('./no-inline-style.cjs');
const noComponentCss = require('./no-component-css.cjs');
const noForbiddenOxlintDisable = require('./no-forbidden-oxlint-disable.cjs');
const preferHoverAxis = require('./prefer-hover-axis.cjs');
const styleFileBoundary = require('./style-file-boundary.cjs');
const preferBrowserBoundaries = require('./prefer-browser-boundaries.cjs');
const preferBoundaryShortcut = require('./prefer-boundary-shortcut.cjs');
const requireComponentMonitoring = require('./require-component-monitoring.cjs');
const requirePrimitiveGeneratorUnwrap = require('./require-primitive-generator-unwrap.cjs');
const requireYieldableTemplateMethod = require('./require-yieldable-template-method.cjs');
const requireCraftMethodForYieldableCallback = require('./require-craft-method-for-yieldable-callback.cjs');
const requireYieldableReactiveRead = require('./require-yieldable-reactive-read.cjs');
const requireYieldableInsertionWrite = require('./require-yieldable-insertion-write.cjs');
const preferDirectYieldableCallback = require('./prefer-direct-yieldable-callback.cjs');
const preferDotNotationInEventBinding = require('./prefer-dot-notation-in-event-binding.cjs');
const preferDirectYieldableDestructuring = require('./prefer-direct-yieldable-destructuring.cjs');
const preferDeepYieldableForItem = require('./prefer-deep-yieldable-for-item.cjs');
const noCraftUseInTemplate = require('./no-craft-use-in-template.cjs');
const noCraftUse = require('./no-craft-use.cjs');
const noCraftComponentReturnType = require('./no-craft-component-return-type.cjs');
const preferDeferNodePick = require('./prefer-defer-node-pick.cjs');
const noReservedComponentInputName = require('./no-reserved-component-input-name.cjs');
const requireCraftComponentForExportedNodeFactory = require('./require-craft-component-for-exported-node-factory.cjs');
const noRawCraftRouterUrl = require('./no-raw-craft-router-url.cjs');
const noManualCraftRouting = require('./no-manual-craft-routing.cjs');
const preferCraftRouteOverPageState = require('./prefer-craft-route-over-page-state.cjs');
const noTypeAssertionsInTemplate = require('./no-type-assertions-in-template.cjs');
const noRawForIndex = require('./no-raw-for-index.cjs');
const noPositionalFormBindingInKeyedRow = require('./no-positional-form-binding-in-keyed-row.cjs');
const noCraftComputedInComponent = require('./no-craft-computed-in-component.cjs');
const noComponentPrimitiveRead = require('./no-component-primitive-read.cjs');
const noComponentServiceBinding = require('./no-component-service-binding.cjs');
const noExplicitCraftTemplateReturnType = require('./no-explicit-craft-template-return-type.cjs');
const noExtractedCraftComponentParts = require('./no-extracted-craft-component-parts.cjs');
const noGenericCraftComponent = require('./no-generic-craft-component.cjs');
const noAmbientTsrxModule = require('./no-ambient-tsrx-module.cjs');
const requireDirectCraftComponentTemplate = require('./require-direct-craft-component-template.cjs');
const requireFixedComponentProviderList = require('./require-fixed-component-provider-list.cjs');
const preferStableDynamicProviders = require('./prefer-stable-dynamic-providers.cjs');
const noTypeAssertionsInCraftCode = require('./no-type-assertions-in-craft-code.cjs');
const noEphemeralTemplateFormState = require('./no-ephemeral-template-form-state.cjs');
const requireFormForInputAction = require('./require-form-for-input-action.cjs');
const requireCraftFieldsInSubmittedForms = require('./require-craft-fields-in-submitted-forms.cjs');
const requireAssertExhaustiveRouteExceptions = require('./require-assert-exhaustive-route-exceptions.cjs');
const requirePendingComponentDiCheck = require('./require-pending-component-di-check.cjs');
const requireCraftExceptionHandler = require('./require-craft-exception-handler.cjs');
const requireExceptionComponentDiCheck = require('./require-exception-component-di-check.cjs');
const requireChildRouteMountCheck = require('./require-child-route-mount-check.cjs');
const requireLazyLoadWithRetry = require('./require-lazy-load-with-retry.cjs');
const requireCascadeRouteDiCheck = require('./require-cascade-route-di-check.cjs');
const craftComponentNameMatch = require('./craft-component-name-match.cjs');
const craftDirectiveNameMatch = require('./craft-directive-name-match.cjs');
const templateElementNameUnique = require('./template-element-name-unique.cjs');
const preferCraftTemplateBlocks = require('./prefer-craft-template-blocks.cjs');
const requireCraftComputedForDynamicTemplateLookup = require('./require-craft-computed-for-dynamic-template-lookup.cjs');
const noImperativeCraftResourceTrigger = require('./no-imperative-craft-resource-trigger.cjs');
const noImperativeCraftMethodActions = require('./no-imperative-craft-method-actions.cjs');
const noImperativeStreamActions = require('./no-imperative-stream-actions.cjs');
const noExternalStateTransition = require('./no-external-state-transition.cjs');
const noExternalStateMutator = require('./no-external-state-mutator.cjs');
const noImportedStateActions = require('./no-imported-state-actions.cjs');
const noStateFacade = require('./no-state-facade.cjs');
const noEventOnlyCraftMethod = require('./no-event-only-craft-method.cjs');
const noReactiveNavigation = require('./no-reactive-navigation.cjs');
const preferResourceReload = require('./prefer-resource-reload.cjs');
const noDelayRelayPrimitive = require('./no-delay-relay-primitive.cjs');
const noYieldStarNullishFallback = require('./no-yield-star-nullish-fallback.cjs');
const preferSettledResourceRead = require('./prefer-settled-resource-read.cjs');
const preferResourceDefaultValue = require('./prefer-resource-default-value.cjs');
const preferResourceStatusFlags = require('./prefer-resource-status-flags.cjs');
const noMirroredResourceValue = require('./no-mirrored-resource-value.cjs');
const actionsOnlyFromGestures = require('./actions-only-from-gestures.cjs');
const noSequentialPrimitiveActions = require('./no-sequential-primitive-actions.cjs');
const noUntrackedInputRead = require('./no-untracked-input-read.cjs');
const preferInsertStateReactOnMutation = require('./prefer-insert-state-react-on-mutation.cjs');
const preferInsertEntityCache = require('./prefer-insert-entity-cache.cjs');
const noRemoteWorkInCraftMethod = require('./no-remote-work-in-craft-method.cjs');
const noTypeAssertionsInResourceLoader = require('./no-type-assertions-in-resource-loader.cjs');
const noExplicitResourceLoaderType = require('./no-explicit-resource-loader-type.cjs');
const noImperativeTemplateActionChain = require('./no-imperative-template-action-chain.cjs');
const noDomClosestInTemplateHandler = require('./no-dom-closest-in-template-handler.cjs');
const preferQueryParamsForFilterState = require('./prefer-query-params-for-filter-state.cjs');
const noImperativeStorageInCraftMethod = require('./no-imperative-storage-in-craft-method.cjs');
const noImperativeStorageInAsyncProcess = require('./no-imperative-storage-in-async-process.cjs');
const noTransitionActions = require('./no-transition-actions.cjs');
const requireCraftResourceTriggerYield = require('./require-craft-resource-trigger-yield.cjs');
const noEarlyReadInComponentInputs = require('./no-early-read-in-component-inputs.cjs');
const requireEmitOutput = require('./require-emit-output.cjs');
const noDirectTemporalGlobals = require('./no-direct-temporal-globals.cjs');
const noRecursiveCraftSchedule = require('./no-recursive-craft-schedule.cjs');
const noDirectRandomGlobals = require('./no-direct-random-globals.cjs');
const requirePrimitiveDerivedProperty = require('./require-primitive-derived-property.cjs');
const noAsyncAwait = require('./no-async-await.cjs');
const requireLoopSleepOrStop = require('./require-loop-sleep-or-stop.cjs');
const requireGeneratorResourceLoader = require('./require-generator-resource-loader.cjs');
const noDeadAbortCheckInQueryLoader = require('./no-dead-abort-check-in-query-loader.cjs');
const noRedundantCraftAwait = require('./no-redundant-craft-await.cjs');
const requirePrimitiveContext = require('./require-primitive-context.cjs');
const noThrow = require('./no-throw.cjs');
const noRenderWrites = require('./no-render-writes.cjs');
const requireReactiveTemplateBindings = require('./require-reactive-template-bindings.cjs');
const requireSettledTemplateRead = require('./require-settled-template-read.cjs');
const preferNamedHtmlHelpers = require('./prefer-named-html-helpers.cjs');
const imgHasAlt = require('./img-has-alt.cjs');
const controlHasAccessibleName = require('./control-has-accessible-name.cjs');
const labelHasAssociatedControl = require('./label-has-associated-control.cjs');
const noNoninteractiveElementInteractions = require('./no-noninteractive-element-interactions.cjs');
const anchorHasHref = require('./anchor-has-href.cjs');
const preferCraftRouterLink = require('./prefer-craft-router-link.cjs');
const buttonHasType = require('./button-has-type.cjs');
const requireInteractiveLocalName = require('./require-interactive-local-name.cjs');
const iframeHasTitle = require('./iframe-has-title.cjs');
const headingHasContent = require('./heading-has-content.cjs');
const preferRelativeHeading = require('./prefer-relative-heading.cjs');
const requireRouteHeadingOutline = require('./require-route-heading-outline.cjs');
const requireOutletHeadingSection = require('./require-outlet-heading-section.cjs');
const noHeadingLevelSkip = require('./no-heading-level-skip.cjs');
const noPositiveTabindex = require('./no-positive-tabindex.cjs');
const validAria = require('./valid-aria.cjs');
const roleHasRequiredAria = require('./role-has-required-aria.cjs');
const targetBlankNoopener = require('./target-blank-noopener.cjs');
const requireListenerCleanup = require('./require-listener-cleanup.cjs');
const noMutationBoundToState = require('./no-mutation-bound-to-state.cjs');
const noAttemptParamsReplay = require('./no-attempt-params-replay.cjs');
const noEventStartedTimer = require('./no-event-started-timer.cjs');
const noDelayedTransition = require('./no-delayed-transition.cjs');
const serverFunctionClientMatch = require('./server-function-client-match.cjs');
const requireServerFunctionCodec = require('./require-server-function-codec.cjs');
const noServerFunctionOutsideResource = require('./no-server-function-outside-resource.cjs');
const noInvalidInsertionPipe = require('./no-invalid-insertion-pipe.cjs');
const noRedundantPrimitiveInsertion = require('./no-redundant-primitive-insertion.cjs');
const noReusedPrimitiveMethod = require('./no-reused-primitive-method.cjs');
const onOnlyInInsertions = require('./on-only-in-insertions.cjs');
const preferCraftLongPress = require('./prefer-craft-long-press.cjs');
const requireCraftReplayTrigger = require('./require-craft-replay-trigger.cjs');
const preferCraftPointerGestures = require('./prefer-craft-pointer-gestures.cjs');
const noExplicitCraftInsertionType = require('./no-explicit-craft-insertion-type.cjs');
const noCraftPrimitiveTypeAssertion = require('./no-craft-primitive-type-assertion.cjs');
const preferInsertDeepYieldable = require('./prefer-insert-deep-yieldable.cjs');
const preferQueryMethodOverStateTrigger = require('./prefer-query-method-over-state-trigger.cjs');
const noInjectionToken = require('./no-injection-token.cjs');
const noAuthoredCraftToken = require('./no-authored-craft-token.cjs');
const noManualRouteProviderList = require('./no-manual-route-provider-list.cjs');
const noWidenedRouteProviderContext = require('./no-widened-route-provider-context.cjs');
const requireRouteSecurityPolicy = require('./require-route-security-policy.cjs');
const requireServerFunctionTimeout = require('./require-server-function-timeout.cjs');
const noAuthTokenInLocalStorage = require('./no-auth-token-in-local-storage.cjs');
const noRawUserUrl = require('./no-raw-user-url.cjs');
const noUnsafeTransferState = require('./no-unsafe-transfer-state.cjs');
const noUnsafeHtml = require('./no-unsafe-html.cjs');
const noTrustForwardedHeaders = require('./no-trust-forwarded-headers.cjs');
const noEffectImportInFrontend = require('./no-effect-import-in-frontend.cjs');
const requireI18nText = require('./require-i18n-text.cjs');
const noI18nComposition = require('./no-i18n-composition.cjs');
const noDirectCraftReactivity = require('./no-direct-craft-reactivity.cjs');
const e2eSessionContract = require('./e2e-session-contract.cjs');
const e2eUserFacingLocators = require('./e2e-user-facing-locators.cjs');
const noSpyOnSystemUnderTest = require('./no-spy-on-system-under-test.cjs');
const requireCatchTagExhaustiveReaction = require('./require-catch-tag-exhaustive-reaction.cjs');
const recommendedRules = require('./recommended-config.cjs');
const securityRules = require('./security-config.cjs');

const plugin = {
  meta: { name: 'craft-ts' },
  rules: {
    'e2e-session-contract': e2eSessionContract,
    'e2e-user-facing-locators': e2eUserFacingLocators,
    'no-spy-on-system-under-test': noSpyOnSystemUnderTest,
    'app-start-registry-match': appStartRegistryMatch,
    'global-exception-registry-match': globalExceptionRegistryMatch,
    'craft-method-name-match': craftMethodNameMatch,
    'craft-computed-name-match': craftComputedNameMatch,
    ...craftPrimitiveNameMatch,
    'no-craft-service-return': noCraftServiceReturn,
    'no-insertion-return': noInsertionReturn,
    'no-duplicate-craft-service-exposure': noDuplicateCraftServiceExposure,
    'no-mutable-craft-service-closure-state': noMutableCraftServiceClosureState,
    'no-implicit-craft-state': noImplicitCraftState,
    'no-reexposed-craft-service-utility': noReexposedCraftServiceUtility,
    'require-craft-service-input-scope': requireCraftServiceInputScope,
    'prefer-direct-craft-service-exposure': preferDirectCraftServiceExposure,
    'prefer-query-inline-service-read': preferQueryInlineServiceRead,
    'prefer-route-param-codec': preferRouteParamCodec,
    'prefer-craft-computed-for-reactive-generator':
      preferCraftComputedForReactiveGenerator,
    'prefer-craft-computed-for-reactive-array-length':
      preferCraftComputedForReactiveArrayLength,
    'prefer-computed-local-dependency': preferComputedLocalDependency,
    'craft-source-name-match': craftSourceNameMatch,
    'craft-signal-source-name-match': craftSignalSourceNameMatch,
    'no-multiple-source-emissions': noMultipleSourceEmissions,
    'no-craft-computed-side-effects': noCraftComputedSideEffects,
    'provide-host-name-match-component': provideHostNameMatchComponent,
    'prefer-craft-http-transport': preferCraftHttpTransport,
    'no-craft-service-component-same-file': noCraftServiceComponentSameFile,
    'no-template-elements-in-craft-service': noTemplateElementsInCraftService,
    'max-craft-declarations-per-file': maxCraftDeclarationsPerFile,
    'max-craft-component-lines': maxCraftComponentLines,
    'no-raw-css-value': noRawCssValue,
    'no-raw-class': noRawClass,
    'no-free-has': noFreeHas,
    'no-inline-style': noInlineStyle,
    'no-component-css': noComponentCss,
    'no-forbidden-oxlint-disable': noForbiddenOxlintDisable,
    'prefer-hover-axis': preferHoverAxis,
    'style-file-boundary': styleFileBoundary,
    'prefer-browser-boundaries': preferBrowserBoundaries,
    'prefer-boundary-shortcut': preferBoundaryShortcut,
    'require-component-monitoring': requireComponentMonitoring,
    'require-primitive-generator-unwrap': requirePrimitiveGeneratorUnwrap,
    'require-yieldable-template-method': requireYieldableTemplateMethod,
    'require-craft-method-for-yieldable-callback':
      requireCraftMethodForYieldableCallback,
    'require-yieldable-reactive-read': requireYieldableReactiveRead,
    'require-yieldable-insertion-write': requireYieldableInsertionWrite,
    'prefer-direct-yieldable-callback': preferDirectYieldableCallback,
    'prefer-dot-notation-in-event-binding': preferDotNotationInEventBinding,
    'prefer-direct-yieldable-destructuring': preferDirectYieldableDestructuring,
    'prefer-deep-yieldable-for-item': preferDeepYieldableForItem,
    'no-craft-use-in-template': noCraftUseInTemplate,
    'no-craft-use': noCraftUse,
    'no-craft-component-return-type': noCraftComponentReturnType,
    'prefer-defer-node-pick': preferDeferNodePick,
    'no-reserved-component-input-name': noReservedComponentInputName,
    'require-craft-component-for-exported-node-factory':
      requireCraftComponentForExportedNodeFactory,
    'no-raw-craft-router-url': noRawCraftRouterUrl,
    'no-manual-craft-routing': noManualCraftRouting,
    'prefer-craft-route-over-page-state': preferCraftRouteOverPageState,
    'no-type-assertions-in-template': noTypeAssertionsInTemplate,
    'no-raw-for-index': noRawForIndex,
    'no-positional-form-binding-in-keyed-row':
      noPositionalFormBindingInKeyedRow,
    'no-craft-computed-in-component': noCraftComputedInComponent,
    'no-component-primitive-read': noComponentPrimitiveRead,
    'no-component-service-binding': noComponentServiceBinding,
    'no-explicit-craft-template-return-type': noExplicitCraftTemplateReturnType,
    'no-extracted-craft-component-parts': noExtractedCraftComponentParts,
    'require-direct-craft-component-template':
      requireDirectCraftComponentTemplate,
    'require-fixed-component-provider-list': requireFixedComponentProviderList,
    'no-generic-craft-component': noGenericCraftComponent,
    'no-ambient-tsrx-module': noAmbientTsrxModule,
    'prefer-stable-dynamic-providers': preferStableDynamicProviders,
    'no-type-assertions-in-craft-code': noTypeAssertionsInCraftCode,
    'no-ephemeral-template-form-state': noEphemeralTemplateFormState,
    'require-form-for-input-action': requireFormForInputAction,
    'require-craft-fields-in-submitted-forms':
      requireCraftFieldsInSubmittedForms,
    'require-assert-exhaustive-route-exceptions':
      requireAssertExhaustiveRouteExceptions,
    'require-pending-component-di-check': requirePendingComponentDiCheck,
    'require-craft-exception-handler': requireCraftExceptionHandler,
    'require-catch-tag-exhaustive-reaction': requireCatchTagExhaustiveReaction,
    'require-exception-component-di-check': requireExceptionComponentDiCheck,
    'require-child-route-mount-check': requireChildRouteMountCheck,
    'require-lazy-load-with-retry': requireLazyLoadWithRetry,
    'require-cascade-route-di-check': requireCascadeRouteDiCheck,
    'craft-component-name-match': craftComponentNameMatch,
    'craft-directive-name-match': craftDirectiveNameMatch,
    'template-element-name-unique': templateElementNameUnique,
    'prefer-craft-template-blocks': preferCraftTemplateBlocks,
    'require-craft-computed-for-dynamic-template-lookup':
      requireCraftComputedForDynamicTemplateLookup,
    'no-imperative-craft-resource-trigger': noImperativeCraftResourceTrigger,
    'no-imperative-craft-method-actions': noImperativeCraftMethodActions,
    'no-imperative-stream-actions': noImperativeStreamActions,
    'no-external-state-transition': noExternalStateTransition,
    'no-external-state-mutator': noExternalStateMutator,
    'no-imported-state-actions': noImportedStateActions,
    'no-state-facade': noStateFacade,
    'no-event-only-craft-method': noEventOnlyCraftMethod,
    'no-remote-work-in-craft-method': noRemoteWorkInCraftMethod,
    'no-type-assertions-in-resource-loader': noTypeAssertionsInResourceLoader,
    'no-explicit-resource-loader-type': noExplicitResourceLoaderType,
    'no-imperative-template-action-chain': noImperativeTemplateActionChain,
    'no-dom-closest-in-template-handler': noDomClosestInTemplateHandler,
    'prefer-query-params-for-filter-state': preferQueryParamsForFilterState,
    'no-imperative-storage-in-craft-method': noImperativeStorageInCraftMethod,
    'no-imperative-storage-in-async-process': noImperativeStorageInAsyncProcess,
    'no-transition-actions': noTransitionActions,
    'require-craft-resource-trigger-yield': requireCraftResourceTriggerYield,
    'no-early-read-in-component-inputs': noEarlyReadInComponentInputs,
    'require-emit-output': requireEmitOutput,
    'no-direct-temporal-globals': noDirectTemporalGlobals,
    'no-recursive-craft-schedule': noRecursiveCraftSchedule,
    'no-direct-random-globals': noDirectRandomGlobals,
    'require-primitive-derived-property': requirePrimitiveDerivedProperty,
    'no-async-await': noAsyncAwait,
    'require-loop-sleep-or-stop': requireLoopSleepOrStop,
    'require-generator-resource-loader': requireGeneratorResourceLoader,
    'no-dead-abort-check-in-query-loader': noDeadAbortCheckInQueryLoader,
    'no-redundant-craft-await': noRedundantCraftAwait,
    'require-primitive-context': requirePrimitiveContext,
    'no-throw': noThrow,
    'no-render-writes': noRenderWrites,
    'require-reactive-template-bindings': requireReactiveTemplateBindings,
    'require-settled-template-read': requireSettledTemplateRead,
    'prefer-named-html-helpers': preferNamedHtmlHelpers,
    'img-has-alt': imgHasAlt,
    'control-has-accessible-name': controlHasAccessibleName,
    'label-has-associated-control': labelHasAssociatedControl,
    'no-noninteractive-element-interactions':
      noNoninteractiveElementInteractions,
    'anchor-has-href': anchorHasHref,
    'prefer-craft-router-link': preferCraftRouterLink,
    'button-has-type': buttonHasType,
    'require-interactive-local-name': requireInteractiveLocalName,
    'iframe-has-title': iframeHasTitle,
    'heading-has-content': headingHasContent,
    'prefer-relative-heading': preferRelativeHeading,
    'require-route-heading-outline': requireRouteHeadingOutline,
    'require-outlet-heading-section': requireOutletHeadingSection,
    'no-heading-level-skip': noHeadingLevelSkip,
    'no-positive-tabindex': noPositiveTabindex,
    'valid-aria': validAria,
    'role-has-required-aria': roleHasRequiredAria,
    'target-blank-noopener': targetBlankNoopener,
    'require-listener-cleanup': requireListenerCleanup,
    'no-mutation-bound-to-state': noMutationBoundToState,
    'no-attempt-params-replay': noAttemptParamsReplay,
    'no-event-started-timer': noEventStartedTimer,
    'no-delayed-transition': noDelayedTransition,
    'server-function-client-match': serverFunctionClientMatch,
    'require-server-function-codec': requireServerFunctionCodec,
    'no-server-function-outside-resource': noServerFunctionOutsideResource,
    'no-invalid-insertion-pipe': noInvalidInsertionPipe,
    'no-redundant-primitive-insertion': noRedundantPrimitiveInsertion,
    'no-reused-primitive-method': noReusedPrimitiveMethod,
    'on-only-in-insertions': onOnlyInInsertions,
    'prefer-craft-long-press': preferCraftLongPress,
    'require-craft-replay-trigger': requireCraftReplayTrigger,
    'prefer-craft-pointer-gestures': preferCraftPointerGestures,
    'no-explicit-craft-insertion-type': noExplicitCraftInsertionType,
    'no-craft-primitive-type-assertion': noCraftPrimitiveTypeAssertion,
    'prefer-insert-deep-yieldable': preferInsertDeepYieldable,
    'prefer-query-method-over-state-trigger': preferQueryMethodOverStateTrigger,
    'no-injection-token': noInjectionToken,
    'no-authored-craft-token': noAuthoredCraftToken,
    'no-manual-route-provider-list': noManualRouteProviderList,
    'no-widened-route-provider-context': noWidenedRouteProviderContext,
    'require-route-security-policy': requireRouteSecurityPolicy,
    'require-server-function-timeout': requireServerFunctionTimeout,
    'no-auth-token-in-local-storage': noAuthTokenInLocalStorage,
    'no-raw-user-url': noRawUserUrl,
    'no-unsafe-transfer-state': noUnsafeTransferState,
    'no-unsafe-html': noUnsafeHtml,
    'no-trust-forwarded-headers': noTrustForwardedHeaders,
    'no-effect-import-in-frontend': noEffectImportInFrontend,
    'require-i18n-text': requireI18nText,
    'no-i18n-composition': noI18nComposition,
    'no-direct-craft-reactivity': noDirectCraftReactivity,
    'no-direct-temporal-globals': noDirectTemporalGlobals,
    'no-reactive-navigation': noReactiveNavigation,
    'prefer-resource-reload': preferResourceReload,
    'no-delay-relay-primitive': noDelayRelayPrimitive,
    'no-yield-star-nullish-fallback': noYieldStarNullishFallback,
    'prefer-settled-resource-read': preferSettledResourceRead,
    'prefer-resource-default-value': preferResourceDefaultValue,
    'prefer-resource-status-flags': preferResourceStatusFlags,
    'no-mirrored-resource-value': noMirroredResourceValue,
    'actions-only-from-gestures': actionsOnlyFromGestures,
    'no-sequential-primitive-actions': noSequentialPrimitiveActions,
    'no-untracked-input-read': noUntrackedInputRead,
    'prefer-insert-state-react-on-mutation': preferInsertStateReactOnMutation,
    'prefer-insert-entity-cache': preferInsertEntityCache,
  },
};

const a11yRuleSeverity = {
  'craft-ts/prefer-named-html-helpers': 'error',
  'craft-ts/img-has-alt': 'error',
  'craft-ts/control-has-accessible-name': 'error',
  'craft-ts/label-has-associated-control': 'error',
  'craft-ts/no-noninteractive-element-interactions': 'error',
  'craft-ts/anchor-has-href': 'error',
  'craft-ts/button-has-type': 'error',
  'craft-ts/require-interactive-local-name': 'error',
  'craft-ts/iframe-has-title': 'error',
  'craft-ts/heading-has-content': 'error',
  'craft-ts/prefer-relative-heading': 'error',
  'craft-ts/require-route-heading-outline': 'error',
  'craft-ts/require-outlet-heading-section': 'error',
  'craft-ts/no-heading-level-skip': 'error',
  'craft-ts/no-positive-tabindex': 'error',
  'craft-ts/valid-aria': 'error',
  'craft-ts/role-has-required-aria': 'error',
  'craft-ts/target-blank-noopener': 'error',
};

// Advisory review for any CraftTS code. Changes can affect resource or route behavior.
const declarativeRules = {
  'craft-ts/no-reactive-navigation': 'warn',
  'craft-ts/prefer-resource-reload': 'warn',
  'craft-ts/no-delay-relay-primitive': 'warn',
  'craft-ts/prefer-resource-default-value': 'warn',
  'craft-ts/prefer-settled-resource-read': 'warn',
  'craft-ts/prefer-resource-status-flags': 'warn',
  'craft-ts/no-mirrored-resource-value': 'warn',
  'craft-ts/actions-only-from-gestures': 'warn',
  'craft-ts/no-sequential-primitive-actions': 'warn',
  'craft-ts/no-untracked-input-read': 'warn',
};

/** A preset brings the plugin along: extending it is all a config has to do. */
const jsPlugins = [{ name: 'craft-ts', specifier: __filename }];

plugin.configs = {
  e2e: {
    jsPlugins,
    rules: {
      'craft-ts/e2e-session-contract': 'error',
      // A test that finds elements as a user does survives a restyling.
      'craft-ts/e2e-user-facing-locators': 'error',
    },
  },
  recommended: {
    jsPlugins,
    rules: { ...recommendedRules, ...securityRules },
  },
  // Apply only to frontend sources using the plain runtime (not the server).
  plainFrontend: {
    jsPlugins,
    rules: {
      ...recommendedRules,
      ...securityRules,
      'craft-ts/no-effect-import-in-frontend': 'error',
    },
  },
  a11y: {
    jsPlugins,
    rules: a11yRuleSeverity,
  },
  declarative: {
    jsPlugins,
    rules: declarativeRules,
  },
  // Conservé pour activer le préréglage seul, sur un projet qui ne prend pas
  // `recommended` (une lib partagée, un dossier d'outillage).
  security: {
    jsPlugins,
    rules: securityRules,
  },
  /**
   * The design-system rules alone, as `recommended` carries them: for a project
   * that does not take `recommended` (the SSR demo, a library) but whose
   * components must still be styled through `@craft-ts/style` only.
   */
  style: {
    jsPlugins,
    rules: Object.fromEntries(
      [
        'craft-ts/no-raw-css-value',
        'craft-ts/no-raw-class',
        'craft-ts/no-inline-style',
        'craft-ts/no-component-css',
        'craft-ts/no-forbidden-oxlint-disable',
        'craft-ts/no-free-has',
        'craft-ts/style-file-boundary',
      ].map((rule) => [rule, recommendedRules[rule]]),
    ),
  },
  i18n: {
    jsPlugins,
    rules: {
      'craft-ts/require-i18n-text': 'error',
      'craft-ts/no-i18n-composition': 'error',
    },
  },
  /**
   * What the static contrast analysis needs to be able to see.
   *
   * Deliberately **not** in `recommended`. What the rule protects is a
   * *claim*. Once a project runs `style:check`, a `:hover` typed into a string
   * is invisible to it — so the run comes back clean on styles nobody proved,
   * which is worse than not running the check at all. It is therefore `error`
   * here and absent everywhere else: the preset comes on with typed CSS, and
   * typed CSS is what makes the claim.
   */
  typedCss: {
    jsPlugins,
    rules: {
      'craft-ts/prefer-hover-axis': 'error',
    },
  },
};

module.exports = plugin;
