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
 * Writes `text` to the clipboard. Run it from a `mutation` or `asyncProcess`
 * loader, started by a user gesture.
 *
 * Fails with `CLIPBOARD_UNAVAILABLE` (server, insecure context, old browser) or
 * `CLIPBOARD_DENIED` (the browser refused the write). The text is not recorded
 * by this package, and nothing is written while a replay is under way.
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
    catchTag('CRAFT_PROMISE_REJECTED', function* () {
      return craftException({ _tag: 'CLIPBOARD_DENIED', scope: 'copyText' });
    }),
  );
}
