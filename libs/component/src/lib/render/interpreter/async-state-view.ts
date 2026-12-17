import type { CraftSettledReadNotice } from '@craft-ts/core';
import type { AsyncStateHandlerSet } from '../vnode';

export type StateView =
  | { readonly kind: 'none' | 'technical' }
  | { readonly kind: 'idle' | 'loading' | 'reloading' }
  | {
      readonly kind: 'exception';
      readonly tag: string;
      readonly exception: Parameters<
        NonNullable<AsyncStateHandlerSet['exception']>[string]
      >[0];
      /** The source still holds the value it had before it failed. */
      readonly hasValue: boolean;
    };

/** Where a source stands, read from the signals it reports through. */
export function viewOf(notice: CraftSettledReadNotice): StateView {
  const status = notice.status();
  const value = notice.value();
  if (notice.hasException?.() || status === 'exception') {
    const exception = notice.exceptions?.().list[0];
    // A technical failure has no business exception: nothing to show here.
    if (!exception) return { kind: 'technical' };
    return {
      kind: 'exception',
      tag: exception._tag,
      exception,
      hasValue: value !== undefined,
    };
  }
  if (value === undefined) {
    return { kind: status === 'idle' ? 'idle' : 'loading' };
  }
  return status === 'loading' || status === 'reloading'
    ? { kind: 'reloading' }
    : { kind: 'none' };
}
