/**
 * Vitest setup file: every test root shows its async indicators at once and
 * drops them with the data (`after: 0`, `minimum: 0`).
 *
 * Smart loading waits `after` ms before an indicator appears, which is right
 * for a user and wrong for a spec that asserts « busy » right after a click. A
 * spec whose subject IS the tiers provides its own `provideAsyncTimings(...)`
 * on the component under test, which wins over this root default.
 * Left out of the published build: it imports vitest.
 *
 *   setupFiles: ['@craft-ts/core/instant-async-timings-setup'],
 */
import { provideAsyncTimings } from './lib/async-timings';
import { ɵregisterCraftTestProviders } from './lib/craft-test-providers';

ɵregisterCraftTestProviders([provideAsyncTimings({ after: 0, minimum: 0 })]);
