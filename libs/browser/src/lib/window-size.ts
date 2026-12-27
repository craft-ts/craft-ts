import type { NamedCraftPrimitiveGen } from '@craft-ts/core';
import type { ɵTrackedCraftComputed } from '@craft-ts/core/internal';
import {
  ɵcraftBrowserSource,
  type CraftBrowserChannel,
} from './browser-source';

/** `window.innerWidth` and `innerHeight`, in CSS pixels. */
export type CraftWindowSize = Readonly<{ width: number; height: number }>;

// The same two events and the same measure as the viewport steps of a debug
// session, so that the recorded size and the size a replay resizes to agree.
const EVENTS = ['resize', 'orientationchange'] as const;

const windowChannel: CraftBrowserChannel = {
  key: 'window-size',
  record: true,
  // A window being dragged resizes on every frame. Same interval as the
  // viewport steps of a debug session.
  recordSampleMs: 80,
  open: (environment) => {
    if (
      environment.innerWidth === undefined ||
      environment.innerHeight === undefined ||
      !environment.addEventListener
    )
      return null;
    return {
      read: () => ({
        width: environment.innerWidth ?? 0,
        height: environment.innerHeight ?? 0,
      }),
      subscribe: (onChange) => {
        for (const type of EVENTS)
          environment.addEventListener?.(type, onChange);
        return () => {
          for (const type of EVENTS)
            environment.removeEventListener?.(type, onChange);
        };
      },
    };
  },
};

function selectSize(data: unknown): CraftWindowSize | undefined {
  return typeof data === 'object' &&
    data !== null &&
    'width' in data &&
    'height' in data &&
    typeof data.width === 'number' &&
    typeof data.height === 'number'
    ? { width: data.width, height: data.height }
    : undefined;
}

/**
 * The size of the window, followed live. Read-only. One listener per
 * application; a resize that leaves the size unchanged updates nothing.
 *
 * `server` is rendered on the server and during the first hydration pass. For a
 * layout that only changes style, prefer the breakpoints of `@craft-ts/style`.
 *
 * ```ts
 * const size = yield* windowSize('size', {
 *   server: { width: 1280, height: 800 },
 * });
 * ```
 */
export function windowSize<const Name extends string>(
  name: Name,
  options: Readonly<{ server: CraftWindowSize }>,
): NamedCraftPrimitiveGen<
  Name,
  ɵTrackedCraftComputed<Name, CraftWindowSize, never>
> {
  return ɵcraftBrowserSource(name, {
    server: options.server,
    channel: windowChannel,
    select: selectSize,
  });
}
