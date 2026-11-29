import { craftUse } from './craft-use';
import type { CraftResourceStatus } from './util/craft-resource-status';

type StatusMatchable = {
  readonly matchStatus: (handlers: {
    readonly loading: (status: 'loading') => 'loading';
    readonly otherwise: (
      status: Exclude<CraftResourceStatus, 'loading'>,
    ) => Exclude<CraftResourceStatus, 'loading'>;
  }) => Iterable<unknown>;
};

/**
 * Test helper: reads the current status through the public `matchStatus`,
 * the only way left to read it, with the explicit "return the raw status"
 * handlers.
 */
export function statusOf(source: StatusMatchable): CraftResourceStatus;
export function statusOf(
  source: StatusMatchable | undefined,
): CraftResourceStatus | undefined;
export function statusOf(
  source: StatusMatchable | undefined,
): CraftResourceStatus | undefined {
  if (!source) return undefined;
  const match = source.matchStatus({
    loading: (status) => status,
    otherwise: (status) => status,
  });
  return craftUse(function* () {
    return (yield* match as Iterable<unknown>) as unknown as CraftResourceStatus;
  });
}
