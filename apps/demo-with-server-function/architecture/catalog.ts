// Generated. Do not edit.
export const architectureCatalog = {
  "version": 1,
  "graphHash": "7f88288b3813c24d",
  "routes": [
    "",
    "access-denied",
    "authenticated-list",
    "effect-middleware",
    "portable",
    "session-required",
    "session-revoked",
    "simple-list",
    "users-not-found"
  ],
  "services": [
    "ClaimedUserId",
    "ClientSession",
    "CraftFieldCheckboxControl",
    "CraftFieldValueControl",
    "CraftLogServerUrl",
    "CurrentSession",
    "CurrentUser",
    "GlobalPersisterHandlerService",
    "MiddlewareExecutionScope",
    "ServerFunctionTransport",
    "StoragePersister",
    "StorageService",
    "UserRepository",
    "appShellView",
    "craftRouterOutletState",
    "effectServerMiddlewareDemoView",
    "portableServerFunctionDemoView",
    "publicProductsDemoView",
    "serverFunctionDemoView",
    "simpleListDemoView"
  ],
  "components": [
    "AnonymousComponent@setupCraftDirectiveTemplateTestImpl/synthetic",
    "AnonymousComponent@statusPage",
    "AnonymousComponent@withDynamicProviders/operator/craftDirective(withDynamicProviders)/template",
    "AppShell",
    "CraftRouterOutlet",
    "EffectServerMiddlewareDemo",
    "PortableServerFunctionDemo",
    "PublicProductsDemo",
    "ServerFunctionDemo",
    "SimpleListDemo",
    "craftPending"
  ],
  "primitives": [
    "accessDenied",
    "auditId",
    "clearAllCache",
    "currentUser",
    "currentUserQuery",
    "filter",
    "hasProducts",
    "hasServerError",
    "hasUsersClientEffectServerMiddlewareDemo",
    "hasUsersClientPortableServerFunctionDemo",
    "hasUsersClientServerFunctionDemo",
    "isAdmin",
    "isEmpty",
    "isEmptyClientEffectServerMiddlewareDemo",
    "isEmptyClientPortableServerFunctionDemo",
    "normalizedFilter",
    "notFoundClientServerFunctionDemo",
    "notFoundClientSimpleListDemo",
    "notFoundMessage",
    "portableUsers",
    "productsQuery",
    "requestDetail",
    "requestTitle",
    "resultCount",
    "resultCountClientPortableServerFunctionDemo",
    "scannedCount",
    "searchInputClientPortableServerFunctionDemo",
    "searchInputClientServerFunctionDemo",
    "searchInputClientSimpleListDemo",
    "serverError",
    "serverErrorText",
    "setEffectMiddlewareFilter",
    "setPortableSearchInputClientPortableServerFunctionDemo",
    "setSearchInputClientServerFunctionDemo",
    "setSearchInputClientSimpleListDemo",
    "submitSearchClientPortableServerFunctionDemo",
    "submitSearchClientServerFunctionDemo",
    "submitSearchClientSimpleListDemo",
    "users",
    "usersFilter",
    "usersQueryClientEffectServerMiddlewareDemo",
    "usersQueryClientPortableServerFunctionDemo",
    "usersQueryClientServerFunctionDemo",
    "usersQueryClientSimpleListDemo"
  ],
  "sources": [
    "signalSource (signalSource)",
    "source$ (source$)"
  ],
  "serverFunctionFamilies": [
    "demo.products.list",
    "demo.users.authenticated-list",
    "demo.users.effect-middleware-list",
    "demo.users.list",
    "demo.users.portable-list"
  ],
  "httpEndpoints": [],
  "uniques": [
    "\"demo.products.list\"",
    "\"demo.users.effect-middleware-list\"",
    "\"demo.users.list\"",
    "\"demo.users.portable-list\""
  ],
  "providers": [
    "ClaimedUserId",
    "appShellView",
    "craftRouterOutletState",
    "effectServerMiddlewareDemoView",
    "portableServerFunctionDemoView",
    "publicProductsDemoView",
    "serverFunctionDemoView",
    "simpleListDemoView"
  ],
  "routeProviders": {},
  "componentProviders": {
    "AppShell": [
      "appShellView"
    ],
    "EffectServerMiddlewareDemo": [
      "effectServerMiddlewareDemoView"
    ],
    "PortableServerFunctionDemo": [
      "portableServerFunctionDemoView"
    ],
    "PublicProductsDemo": [
      "publicProductsDemoView"
    ],
    "ServerFunctionDemo": [
      "serverFunctionDemoView"
    ],
    "SimpleListDemo": [
      "simpleListDemoView"
    ],
    "CraftRouterOutlet": [
      "craftRouterOutletState"
    ]
  },
  "providedOn": {
    "ClaimedUserId": [
      {
        "kind": "app-config",
        "name": "appConfig",
        "file": "apps/demo-with-server-function/src/client/app.config.ts"
      }
    ],
    "appShellView": [
      {
        "kind": "component",
        "name": "AppShell",
        "file": "apps/demo-with-server-function/src/client/app-shell.ts"
      }
    ],
    "effectServerMiddlewareDemoView": [
      {
        "kind": "component",
        "name": "EffectServerMiddlewareDemo",
        "file": "apps/demo-with-server-function/src/client/effect-server-middleware-demo.ts"
      }
    ],
    "portableServerFunctionDemoView": [
      {
        "kind": "component",
        "name": "PortableServerFunctionDemo",
        "file": "apps/demo-with-server-function/src/client/portable-server-function-demo.ts"
      }
    ],
    "publicProductsDemoView": [
      {
        "kind": "component",
        "name": "PublicProductsDemo",
        "file": "apps/demo-with-server-function/src/client/public-products-demo.ts"
      }
    ],
    "serverFunctionDemoView": [
      {
        "kind": "component",
        "name": "ServerFunctionDemo",
        "file": "apps/demo-with-server-function/src/client/server-function-demo.ts"
      }
    ],
    "simpleListDemoView": [
      {
        "kind": "component",
        "name": "SimpleListDemo",
        "file": "apps/demo-with-server-function/src/client/simple-list-demo.ts"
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
      "CurrentSession": [
        "apps/demo-with-server-function/src/shared/authenticated-user.ts",
        "apps/demo-with-server-function/src/shared/authenticated-user.ts"
      ],
      "CurrentUser": [
        "apps/demo-with-server-function/src/shared/authenticated-user.ts",
        "apps/demo-with-server-function/src/shared/authenticated-user.ts"
      ],
      "MiddlewareExecutionScope": [
        "libs/core/src/lib/server-function-middleware.ts",
        "libs/core/src/lib/server-function-middleware.ts"
      ],
      "UserRepository": [
        "apps/demo-with-server-function/src/server/database.ts",
        "apps/demo-with-server-function/src/server/database.ts"
      ]
    },
    "components": {},
    "routes": {}
  },
  "browserBoundaryServices": [],
  "scopes": {
    "appShellView": "toProvide",
    "ClientSession": "global",
    "effectServerMiddlewareDemoView": "toProvide",
    "portableServerFunctionDemoView": "toProvide",
    "publicProductsDemoView": "toProvide",
    "serverFunctionDemoView": "toProvide",
    "simpleListDemoView": "toProvide",
    "ClaimedUserId": "abstract",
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
