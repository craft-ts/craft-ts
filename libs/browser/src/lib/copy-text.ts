import { catchTag, craftAwait, craftException, craftGen } from '@craft-ts/core';
import {
  ɵcraftValueService,
  ɵisCraftReplaySession,
} from '@craft-ts/core/internal';
// Named by the emitted declaration of `copyText`, which cannot be written
// without it.
// oxlint-disable-next-line no-unused-vars
import type { ɵCRAFT_PROMISE_AWAIT_REQUEST_MARKER } from '@craft-ts/core/internal';
import { ɵinjectCraftBrowserEnvironment } from './browser-source';

// A service, so that the operation reaches the environment from a loader.
const { CraftClipboard } = ɵcraftValueService(
  { name: 'CraftClipboard', providedIn: 'global' },
  () => ({
    navigator: ɵinjectCraftBrowserEnvironment()?.navigator,
  }),
);

const writeClipboard = craftGen(function* (text: string) {
  // A replay must not overwrite what the person holds in their clipboard.
  if (ɵisCraftReplaySession()) return { copied: true as const };
  const { navigator } = yield* CraftClipboard();
  const clipboard = navigator?.clipboard;
  if (!clipboard)
    return craftException({
      _tag: 'CLIPBOARD_UNAVAILABLE',
      scope: 'copyText',
    });
  yield* craftAwait(() => clipboard.writeText(text));
  // A new object each time: a second copy is a new result.
  return { copied: true as const };
});

/**
 * Whether the browser refused the permission to write. Read from the tag and the
 * name, not with `instanceof`: the `DOMException` of another realm (an iframe)
 * is not an instance of this one.
 */
function isPermissionRefusal(cause: unknown): boolean {
  return (
    Object.prototype.toString.call(cause) === '[object DOMException]' &&
    typeof cause === 'object' &&
    cause !== null &&
    'name' in cause &&
    cause.name === 'NotAllowedError'
  );
}

/**
 * Writes `text` to the clipboard. Run it from a `mutation` or `asyncProcess`
 * loader, started by a user gesture.
 *
 * Fails with:
 *
 * - `CLIPBOARD_UNAVAILABLE`: no clipboard (server, insecure context, old
 *   browser);
 * - `CLIPBOARD_DENIED`: the browser refused the permission (`NotAllowedError`),
 *   with the refusal in `payload.cause`;
 * - `CLIPBOARD_WRITE_FAILED`: the write failed for any other reason, with that
 *   reason in `payload.cause`.
 *
 * The text is not recorded by this package, and nothing is written while a
 * replay is under way.
 *
 * ```ts
 * const copy = yield* mutation('copy', {
 *   method: (link: string) => ({ link }),
 *   loader: craftGen(function* ({ params }) {
 *     return yield* copyText(params.link);
 *   }),
 * });
 * ```
 */
export function copyText(text: string) {
  return writeClipboard(text).pipe(
    catchTag('CRAFT_PROMISE_REJECTED', function* ({ payload: { cause } }) {
      return isPermissionRefusal(cause)
        ? craftException(
            { _tag: 'CLIPBOARD_DENIED', scope: 'copyText' },
            { cause },
          )
        : craftException(
            { _tag: 'CLIPBOARD_WRITE_FAILED', scope: 'copyText' },
            { cause },
          );
    }),
  );
}
