// Generated. Do not edit.
export const architectureCatalog = {
  "version": 1,
  "graphHash": "610730a6283330ed",
  "routes": [
    "",
    "access",
    "effect-function",
    "i18n",
    "playground",
    "stream-interop",
    "sync-members",
    "team"
  ],
  "services": [
    "AccessPolicyService",
    "CartPricing",
    "CraftFieldCheckboxControl",
    "CraftFieldValueControl",
    "CraftLogServerUrl",
    "Database",
    "GlobalPersisterHandlerService",
    "I18nEffectService",
    "MiddlewareExecutionScope",
    "ServerFunctionTransport",
    "SessionService",
    "StoragePersister",
    "StorageService",
    "StreamInteropClock",
    "TeamContextService",
    "TodoStore",
    "craftRouterOutletState",
    "effectFunctionView",
    "effectI18nView",
    "effectLayerScopeView",
    "effectPlaygroundView",
    "effectSharedServiceView",
    "effectStreamInteropView",
    "effectSyncMembersView",
    "effectYieldView"
  ],
  "components": [
    "AnonymousComponent@setupCraftDirectiveTemplateTestImpl/synthetic",
    "AnonymousComponent@withDynamicProviders/operator/craftDirective(withDynamicProviders)/template",
    "App",
    "CraftRouterOutlet",
    "EffectFunctionComponent",
    "EffectI18nComponent",
    "EffectLayerScopeComponent",
    "EffectPlaygroundComponent",
    "EffectSharedServiceComponent",
    "EffectStreamInteropComponent",
    "EffectSyncMembersComponent",
    "EffectYieldComponent",
    "craftPending"
  ],
  "primitives": [
    "accessLabel",
    "accessQuery",
    "accessReason",
    "add",
    "addTodo",
    "clearAllCache",
    "clearTitle",
    "collected",
    "dataQuery",
    "decrement",
    "englishPressed",
    "formattedPreview",
    "frenchPressed",
    "hasData",
    "hasDecision",
    "hasProfile",
    "heading",
    "headingText",
    "increment",
    "lines",
    "linesEffectEffectSyncMembers",
    "locale",
    "memberNames",
    "placed",
    "profileName",
    "profileQuery",
    "qty",
    "quoteLabel",
    "receiptQuery",
    "removeTodoMutation",
    "setPreview",
    "setTitle",
    "shippingQuery",
    "showUnknown",
    "summary",
    "teamName",
    "teamOverviewQuery",
    "ticksText",
    "titleInput",
    "todosQuery",
    "toggleTodoMutation",
    "total",
    "totalLabel",
    "userName",
    "viewerAccess",
    "viewerName",
    "weightLabel"
  ],
  "sources": [
    "signalSource (signalSource)",
    "source$ (source$)"
  ],
  "serverFunctionFamilies": [],
  "httpEndpoints": [],
  "uniques": [],
  "providers": [
    "craftRouterOutletState",
    "effectFunctionView",
    "effectI18nView",
    "effectLayerScopeView",
    "effectPlaygroundView",
    "effectSharedServiceView",
    "effectStreamInteropView",
    "effectSyncMembersView",
    "effectYieldView"
  ],
  "routeProviders": {},
  "componentProviders": {
    "EffectSharedServiceComponent": [
      "effectSharedServiceView"
    ],
    "EffectFunctionComponent": [
      "effectFunctionView"
    ],
    "EffectI18nComponent": [
      "effectI18nView"
    ],
    "EffectPlaygroundComponent": [
      "effectPlaygroundView"
    ],
    "EffectYieldComponent": [
      "effectYieldView"
    ],
    "EffectStreamInteropComponent": [
      "effectStreamInteropView"
    ],
    "EffectSyncMembersComponent": [
      "effectSyncMembersView"
    ],
    "EffectLayerScopeComponent": [
      "effectLayerScopeView"
    ],
    "CraftRouterOutlet": [
      "craftRouterOutletState"
    ]
  },
  "providedOn": {
    "effectSharedServiceView": [
      {
        "kind": "component",
        "name": "EffectSharedServiceComponent",
        "file": "apps/demo-effect/src/app/examples/effect/effect-access-check-shared-service.ts"
      }
    ],
    "effectFunctionView": [
      {
        "kind": "component",
        "name": "EffectFunctionComponent",
        "file": "apps/demo-effect/src/app/examples/effect/effect-function.ts"
      }
    ],
    "effectI18nView": [
      {
        "kind": "component",
        "name": "EffectI18nComponent",
        "file": "apps/demo-effect/src/app/examples/effect/effect-i18n.ts"
      }
    ],
    "effectPlaygroundView": [
      {
        "kind": "component",
        "name": "EffectPlaygroundComponent",
        "file": "apps/demo-effect/src/app/examples/effect/effect-playground.ts"
      }
    ],
    "effectYieldView": [
      {
        "kind": "component",
        "name": "EffectYieldComponent",
        "file": "apps/demo-effect/src/app/examples/effect/effect-profile-lookup.ts"
      }
    ],
    "effectStreamInteropView": [
      {
        "kind": "component",
        "name": "EffectStreamInteropComponent",
        "file": "apps/demo-effect/src/app/examples/effect/effect-stream-interop.ts"
      }
    ],
    "effectSyncMembersView": [
      {
        "kind": "component",
        "name": "EffectSyncMembersComponent",
        "file": "apps/demo-effect/src/app/examples/effect/effect-sync-members.ts"
      }
    ],
    "effectLayerScopeView": [
      {
        "kind": "component",
        "name": "EffectLayerScopeComponent",
        "file": "apps/demo-effect/src/app/examples/effect/effect-team-overview-layer-scope.ts"
      }
    ],
    "craftRouterOutletState": [
      {
        "kind": "component",
        "name": "CraftRouterOutlet",
        "file": "libs/component/src/lib/craft-router-outlet.ts"
      }
    ]
  },
  "collisions": {
    "services": {
      "AccessPolicyService": [
        "apps/demo-effect/src/app/shared/access-domain.ts",
        "apps/demo-effect/src/app/shared/access-domain.ts"
      ],
      "CartPricing": [
        "apps/demo-effect/src/app/examples/effect/effect-pricing-domain.ts",
        "apps/demo-effect/src/app/examples/effect/effect-pricing-domain.ts"
      ],
      "Database": [
        "apps/demo-effect/src/app/examples/effect/effect-database.ts",
        "apps/demo-effect/src/app/examples/effect/effect-database.ts"
      ],
      "I18nEffectService": [
        "libs/i18n-effect/src/lib/i18n-effect.ts",
        "libs/i18n-effect/src/lib/i18n-effect.ts"
      ],
      "MiddlewareExecutionScope": [
        "libs/core/src/lib/server-function-middleware.ts",
        "libs/core/src/lib/server-function-middleware.ts"
      ],
      "SessionService": [
        "apps/demo-effect/src/app/shared/access-domain.ts",
        "apps/demo-effect/src/app/shared/access-domain.ts"
      ],
      "StreamInteropClock": [
        "apps/demo-effect/src/app/examples/effect/effect-stream-interop-clock.ts",
        "apps/demo-effect/src/app/examples/effect/effect-stream-interop-clock.ts"
      ],
      "TeamContextService": [
        "apps/demo-effect/src/app/shared/access-domain.ts",
        "apps/demo-effect/src/app/shared/access-domain.ts"
      ],
      "TodoStore": [
        "apps/demo-effect/src/app/examples/effect/effect-playground-domain.ts",
        "apps/demo-effect/src/app/examples/effect/effect-playground-domain.ts"
      ]
    },
    "components": {},
    "routes": {}
  },
  "browserBoundaryServices": [],
  "scopes": {
    "effectSharedServiceView": "toProvide",
    "effectFunctionView": "toProvide",
    "effectI18nView": "toProvide",
    "effectPlaygroundView": "toProvide",
    "effectYieldView": "toProvide",
    "effectStreamInteropView": "toProvide",
    "effectSyncMembersView": "toProvide",
    "effectLayerScopeView": "toProvide",
    "craftRouterOutletState": "toProvide",
    "StorageService": "abstract",
    "CraftLogServerUrl": "abstract",
    "CraftFieldCheckboxControl": "abstract",
    "CraftFieldValueControl": "abstract",
    "GlobalPersisterHandlerService": "toProvide",
    "ServerFunctionTransport": "abstract",
    "StoragePersister": "abstract"
  }
} as const;
export type ArchitectureCatalog = typeof architectureCatalog;
