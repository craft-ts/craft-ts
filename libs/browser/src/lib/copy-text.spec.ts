// @vitest-environment jsdom
/**
 * The documented « copied » flag, derived from a mutation and a short query,
 * recorded in a debug session and run again during a replay.
 */
import {
  provideCraftDebugReplayBridge,
  provideCraftDebugSessionCapture,
} from '@craft-ts/ai';
import {
  craftComputed,
  craftGen,
  craftSleep,
  mutation,
  query,
  type Provider,
} from '@craft-ts/core';
import { ɵsetCraftReplayMode } from '@craft-ts/core/internal';
import {
  button,
  craftComponent,
  div,
  p,
  provideCraftRootComponent,
  renderCraft,
  startCraft,
} from '@craft-ts/component';
import type { Equal, Expect } from 'test-type';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { copyText, provideCraftBrowser } from '../index';
import { createFakeBrowser } from '../testing';

const TEXT = 'very-private-clipboard-text';

const Copy = craftComponent('Copy', function* () {
  const copy = yield* mutation('copy', {
    method: (text: string) => ({ text }),
    loader: craftGen(function* ({ params }) {
      return yield* copyText(params.text);
    }),
  });
  const confirmation = yield* query('confirmation', {
    params: function* () {
      return (yield* copy.status()) === 'resolved'
        ? yield* copy.value()
        : undefined;
    },
    loader: craftGen(function* () {
      yield* craftSleep(100);
      return true;
    }),
  });
  const copied = yield* craftComputed('copied', function* () {
    return (
      (yield* copy.status()) === 'resolved' &&
      (yield* confirmation.status()) === 'loading'
    );
  });
  const failure = yield* craftComputed('failure', function* () {
    return (yield* copy.exceptions()).loader?._tag ?? 'none';
  });
  return div([
    button(
      {
        click: function* () {
          yield* copy.mutate(TEXT);
        },
      },
      'copy',
    ),
    p(function* () {
      return `${(yield* copied()) ? 'copied' : 'idle'} ${yield* failure()}`;
    }),
  ]);
});

const apps: { destroy(): void }[] = [];
const shown = () => document.querySelector('p')?.textContent;
const click = () => document.querySelector('button')!.click();
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function start(providers: readonly Provider[]) {
  const app = startCraft({
    config: { providers: [provideCraftRootComponent(Copy), ...providers] },
  });
  apps.push(app);
  return app;
}

beforeEach(() => {
  document.head.replaceChildren();
  document.body.innerHTML = '<craft-root></craft-root>';
});

afterEach(() => {
  for (const app of apps.splice(0).reverse()) app.destroy();
  ɵsetCraftReplayMode(false);
  vi.restoreAllMocks();
});

describe('copyText', () => {
  it('writes the text and shows « copied » for a while, again on a second copy', async () => {
    const browser = createFakeBrowser();
    start(provideCraftBrowser({ environment: browser.environment }));
    expect(shown()).toBe('idle none');

    click();
    await vi.waitFor(() => expect(shown()).toBe('copied none'));
    expect(browser.clipboardWrites).toEqual([TEXT]);
    await wait(60);
    click();
    await wait(60);
    // More than one delay after the first copy: the second one restarted it.
    expect(shown()).toBe('copied none');
    await vi.waitFor(() => expect(shown()).toBe('idle none'));
    expect(browser.clipboardWrites).toEqual([TEXT, TEXT]);
  });

  it.each([
    ['denied', 'CLIPBOARD_DENIED'],
    ['unavailable', 'CLIPBOARD_UNAVAILABLE'],
  ] as const)('fails with a typed exception when %s', async (mode, code) => {
    const browser = createFakeBrowser({ clipboard: mode });
    start(provideCraftBrowser({ environment: browser.environment }));

    click();

    await vi.waitFor(() => expect(shown()).toBe(`idle ${code}`));
    expect(browser.clipboardWrites).toEqual([]);
  });

  it('keeps the text out of the recording', async () => {
    const posted: { type: string; session?: string }[] = [];
    const origin = 'http://dashboard.test';
    const dashboard = Object.assign(Object.create(window), {
      postMessage: (message: { type: string }) => posted.push(message),
    });
    vi.spyOn(window, 'parent', 'get').mockReturnValue(dashboard);
    const browser = createFakeBrowser();
    start([
      ...provideCraftDebugSessionCapture(),
      ...provideCraftDebugReplayBridge({ parentOrigins: [origin] }),
      ...provideCraftBrowser({ environment: browser.environment }),
    ]);
    click();
    await vi.waitFor(() => expect(shown()).toBe('copied none'));

    const event = new MessageEvent('message', {
      data: { channel: 'craft-debug-replay', type: 'export' },
      origin,
    });
    Object.defineProperty(event, 'source', { value: dashboard });
    window.dispatchEvent(event);

    const archive = posted.find(({ type }) => type === 'export')?.session;
    // The mutation is recorded, what it copied is not: not even as the
    // argument it was given.
    expect(archive).toContain('copy');
    expect(archive).not.toContain(TEXT);
  });

  it('writes nothing during a replay session', async () => {
    const browser = createFakeBrowser();
    start(provideCraftBrowser({ environment: browser.environment }));
    ɵsetCraftReplayMode(true);

    click();

    await vi.waitFor(() => expect(shown()).toBe('copied none'));
    expect(browser.clipboardWrites).toEqual([]);
  });

  it('renders on the server without touching a clipboard', async () => {
    const browser = createFakeBrowser();
    const rendered = await renderCraft({
      config: {
        providers: [
          provideCraftRootComponent(Copy),
          ...provideCraftBrowser({ environment: browser.environment }),
        ],
      },
    });
    expect(rendered.rootHtml).toContain('idle none');
    expect(browser.clipboardWrites).toEqual([]);
  });
});

// Never called: the assertions are checked by `typecheck-spec`.
function* typeAssertions() {
  const copy = yield* mutation('copy', {
    method: (text: string) => ({ text }),
    loader: craftGen(function* ({ params }) {
      return yield* copyText(params.text);
    }),
  });
  const failures = yield* copy.exceptions();
  const code = failures.loader?._tag;
  const assertion: Expect<
    Equal<typeof code, 'CLIPBOARD_DENIED' | 'CLIPBOARD_UNAVAILABLE' | undefined>
  > = true;
  // @ts-expect-error a string is required
  copyText(1);
  return assertion;
}
void typeAssertions;
