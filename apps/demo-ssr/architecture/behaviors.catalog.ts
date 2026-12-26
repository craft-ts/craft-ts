// Generated. Do not edit: the architecture suite rewrites it with `vitest -u`.
export const behaviorCatalog = {
  "version": 1,
  "behaviors": [
    {
      "id": "guard:ssr:legacy-static.canActivate",
      "kind": "guard",
      "file": "apps/demo-ssr/src/app/app.routes.ts"
    },
    {
      "id": "method:ssrAnimalPageView.chooseAnimalPhoto",
      "kind": "method",
      "file": "apps/demo-ssr/src/app/pages/animal-page.ts"
    },
    {
      "id": "method:ssrAnimalPageView.submitAnimal",
      "kind": "method",
      "file": "apps/demo-ssr/src/app/pages/animal-page.ts"
    },
    {
      "id": "method:ssrUploadPageView.choosePhoto",
      "kind": "method",
      "file": "apps/demo-ssr/src/app/pages/upload-page.ts"
    },
    {
      "id": "method:ssrUploadPageView.submit",
      "kind": "method",
      "file": "apps/demo-ssr/src/app/pages/upload-page.ts"
    },
    {
      "id": "mutation:ssrAnimalPageView.addAnimal#success",
      "kind": "mutation",
      "file": "apps/demo-ssr/src/app/pages/animal-page.ts"
    },
    {
      "id": "mutation:ssrUploadPageView.upload#success",
      "kind": "mutation",
      "file": "apps/demo-ssr/src/app/pages/upload-page.ts"
    },
    {
      "id": "route:ssr:",
      "kind": "route",
      "file": "apps/demo-ssr/src/app/app.routes.ts"
    },
    {
      "id": "route:ssr:**",
      "kind": "route",
      "file": "apps/demo-ssr/src/app/app.routes.ts"
    },
    {
      "id": "route:ssr:client-only",
      "kind": "route",
      "file": "apps/demo-ssr/src/app/app.routes.ts"
    },
    {
      "id": "route:ssr:data",
      "kind": "route",
      "file": "apps/demo-ssr/src/app/app.routes.ts"
    },
    {
      "id": "route:ssr:fallback",
      "kind": "route",
      "file": "apps/demo-ssr/src/app/app.routes.ts"
    },
    {
      "id": "route:ssr:form-without-js",
      "kind": "route",
      "file": "apps/demo-ssr/src/app/app.routes.ts"
    },
    {
      "id": "route:ssr:legacy-static",
      "kind": "route",
      "file": "apps/demo-ssr/src/app/app.routes.ts"
    },
    {
      "id": "route:ssr:request",
      "kind": "route",
      "file": "apps/demo-ssr/src/app/app.routes.ts"
    },
    {
      "id": "route:ssr:static",
      "kind": "route",
      "file": "apps/demo-ssr/src/app/app.routes.ts"
    },
    {
      "id": "route:ssr:upload",
      "kind": "route",
      "file": "apps/demo-ssr/src/app/app.routes.ts"
    },
    {
      "id": "server-function:demo.add-animal",
      "kind": "server-function",
      "file": "apps/demo-ssr/src/app/animal/add-animal.fn-client.ts"
    },
    {
      "id": "server-function:demo.upload-avatar",
      "kind": "server-function",
      "file": "apps/demo-ssr/src/app/upload/avatar.fn-client.ts"
    }
  ]
} as const;
export type BehaviorCatalogType = typeof behaviorCatalog;
