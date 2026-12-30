// @vitest-environment jsdom
import { startCraft, provideCraftRootComponent } from '@craft-ts/component';
import { describe, expect, it, onTestFinished, vi } from 'vitest';

// #region copy-link
import { copyText } from '@craft-ts/browser';
import { button, craftComponent } from '@craft-ts/component';
import {
  craftComputed,
  craftGen,
  craftMethod,
  craftService,
  craftSleep,
  mutation,
  query,
  state,
  withProviders,
} from '@craft-ts/core';

const { ShareLink, provideShareLink } = craftService(
  { name: 'shareLink', providedIn: 'toProvide' },
  function* () {
    const link = yield* state('link', 'https://example.com');
    const copy = yield* mutation('copy', {
      method: (text: string) => ({ text }),
      loader: craftGen(function* ({ params }) {
        return yield* copyText(params.text);
      }),
    });
    // Loads for two seconds after each successful copy.
    const confirmation = yield* query('confirmation', {
      params: function* () {
        return (yield* copy.status()) === 'resolved'
          ? yield* copy.value()
          : undefined;
      },
      loader: craftGen(function* () {
        yield* craftSleep(2_000);
        return true;
      }),
    });
    yield* craftComputed('label', function* () {
      const failure = (yield* copy.exceptions()).loader?._tag;
      if (failure) {
        // One message per tag: a missing one does not compile.
        const messages: Record<typeof failure, string> = {
          CLIPBOARD_UNAVAILABLE: 'Copy is not available here',
          CLIPBOARD_DENIED: 'Copy refused by the browser',
          CLIPBOARD_WRITE_FAILED: 'Copy failed',
        };
        return messages[failure];
      }
      const copied =
        (yield* copy.status()) === 'resolved' &&
        (yield* confirmation.status()) === 'loading';
      return copied ? 'Copied' : 'Copy link';
    });
    yield* craftMethod('share', function* () {
      yield* copy.mutate(yield* link());
    });
  },
);

export const CopyLink = craftComponent('CopyLink', () =>
  button('copy', { type: 'button', click: ShareLink.share }, ShareLink.label),
).pipe(withProviders(() => [provideShareLink()]));
// #endregion copy-link

// #region copy-test
import { provideCraftBrowser } from '@craft-ts/browser';
import { createFakeBrowser } from '@craft-ts/browser/testing';

function start(browser: ReturnType<typeof createFakeBrowser>) {
  document.body.replaceChildren(document.createElement('craft-root'));
  const app = startCraft({
    config: {
      providers: [
        provideCraftRootComponent(CopyLink),
        // No global is replaced.
        ...provideCraftBrowser({ environment: browser.environment }),
      ],
    },
  });
  onTestFinished(() => app.destroy());
  return document.querySelector('button')!;
}

describe('CopyLink', () => {
  it('writes the link and says so', async () => {
    const browser = createFakeBrowser();
    const share = start(browser);

    share.click();

    await vi.waitFor(() => expect(share.textContent).toBe('Copied'));
    expect(browser.clipboardWrites).toEqual(['https://example.com']);
  });

  it.each([
    ['unavailable', 'Copy is not available here'],
    ['denied', 'Copy refused by the browser'],
    [{ rejects: new TypeError('defect') }, 'Copy failed'],
  ] as const)('shows the failure of a %o clipboard', async (answer, label) => {
    const share = start(createFakeBrowser({ clipboard: answer }));

    share.click();

    await vi.waitFor(() => expect(share.textContent).toBe(label));
  });
});
// #endregion copy-test
