import type { RouteHttpDepsByPath } from '@craft-ts/core/testing';

declare global {
  type DemoAppMetaData = typeof import('./app/app.routes').demoRoutes.META_DATA;

  type DemoRouteHttpDeps = RouteHttpDepsByPath<DemoAppMetaData>;
}

declare module '@craft-ts/core/testing' {
  interface CraftRouteHttpDepsRegistry {
    DemoApp: DemoRouteHttpDeps;
  }
}

export {};
