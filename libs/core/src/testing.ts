/**
 * `@craft-ts/core/testing` — the test harness: `CraftTestBed`, the service
 * test helpers and the typed HTTP mocks of a route. Import it from specs and
 * end-to-end tests, never from application code.
 */
export {
  CraftTestBed,
  type CraftComponentFixture,
} from './lib/host/craft-test-bed';
export * from './lib/setup-craft-service-test';
export * from './lib/setup-craft-service-testing-by-register';
export * from './lib/mock-http-request-for-route';
