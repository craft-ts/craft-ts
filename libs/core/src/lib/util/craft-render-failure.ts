import type { CraftSsrRuntime } from '../craft-ssr';

/**
 * Fails the server render under way with `error`: a navigation broke and the
 * application has nothing to show for it. Does nothing elsewhere.
 *
 * @internal
 */
export function ɵfailCraftRender(
  runtime: CraftSsrRuntime | null,
  error: unknown,
): void {
  runtime?.track('navigation failure', Promise.reject<unknown>(error));
}
