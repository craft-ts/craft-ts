import { untracked } from './host/craft-compat';

/** Internal notification for method-triggered query loads that have settled. */
export type ɵQueryMethodInvocation = Readonly<{
  hostTags: readonly string[];
  correlationId?: string;
  outcome: 'succeeded' | 'failed';
  exception?: string;
}>;

const listeners = new Set<(event: ɵQueryMethodInvocation) => void>();

export function ɵonQueryMethodInvocation(
  listener: (event: ɵQueryMethodInvocation) => void,
): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function ɵnotifyQueryMethodInvocation(
  event: ɵQueryMethodInvocation,
): void {
  untracked(() => {
    for (const listener of listeners) listener(event);
  });
}
