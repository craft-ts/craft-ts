// @vitest-environment jsdom
/** A recorded failure of a mutation is shown again by the replay. */
import {
  provideCraftDebugReplayBridge,
  provideCraftDebugSessionCapture,
} from '@craft-ts/ai';
import {
  craftComputed,
  craftException,
  craftGen,
  mutation,
  provideCorrelationIdTracking,
} from '@craft-ts/core';
import {
  button,
  craftComponent,
  div,
  p,
  provideCraftRootComponent,
  startCraft,
} from '@craft-ts/component';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { copyText, provideCraftBrowser } from '../index';
import { createFakeBrowser } from '../testing';

type Mode = 'typed' | 'params' | 'thrown' | 'copy' | 'retry';
let mode: Mode = 'typed';
let calls = 0;

const Probe = craftComponent('ReplayedFailure', function* (): any {
  const save: any = yield* mutation('save', {
    method: (text: string) =>
      mode === 'params'
        ? craftException({ _tag: 'BAD_PARAMS' }, { text })
        : { text },
    loader: craftGen(function* ({ params }: any): any {
      calls++;
      if (mode === 'typed')
        return craftException(
          { _tag: 'REFUSED' },
          { cause: new Error('password=S3CRET-message') },
        );
      if (mode === 'thrown') throw new TypeError('boom');
      if (mode === 'copy') return yield* copyText(params.text);
      if (calls === 1) return craftException({ _tag: 'BUSY' });
      return { saved: true };
    }),
  } as any);
  const outcome = yield* craftComputed('outcome', function* (): any {
    const list = (yield* save.exceptions()).list;
    const error = yield* save.error();
    return [
      yield* save.status(),
      ...list.map(
        (exception: any) =>
          `${exception._tag}:${exception.payload?.cause?.message ?? ''}`,
      ),
      ...(error ? [String(error)] : []),
    ].join('|');
  });
  return div([
    button({
      id: 'save',
      click: function* (): any {
        yield* save.mutate('text');
      },
    }),
    p(outcome),
  ]);
} as any);

class FakeSocket extends EventTarget {
  static readonly OPEN = 1;
  readonly readyState = 1;
  send(): void {
    // Nothing listens: the archive is read from the replay bridge.
  }
  close(): void {
    // Nothing to close.
  }
}

beforeEach(() => {
  vi.stubGlobal('WebSocket', FakeSocket);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

let dashboards = 0;
const cleanups: (() => void)[] = [];
const stopApplications = () => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup();
};
afterEach(() => {
  stopApplications();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function start(withArguments: boolean) {
  document.body.innerHTML = '<craft-root></craft-root>';
  const origin = `http://dashboard-${++dashboards}.test`;
  const posted: any[] = [];
  const dashboard = Object.assign(Object.create(window), {
    postMessage: (message: any) => posted.push(message),
  });
  vi.spyOn(window, 'parent', 'get').mockReturnValue(dashboard);
  const app = (startCraft as any)({
    config: {
      providers: [
        provideCraftRootComponent(Probe as any),
        ...(withArguments ? provideCorrelationIdTracking() : []),
        ...provideCraftDebugSessionCapture(
          withArguments
            ? ({
                webSocketUrl: 'ws://localhost:4999/sessions/ws',
                captureReplayArguments: true,
              } as any)
            : undefined,
        ),
        ...provideCraftDebugReplayBridge({ parentOrigins: [origin] }),
        ...provideCraftBrowser({
          environment: createFakeBrowser({ clipboard: 'denied' }).environment,
        }),
      ] as any,
    },
  });
  cleanups.push(() => app.destroy());
  const send = (data: any) => {
    const event = new MessageEvent('message', {
      data: { channel: 'craft-debug-replay', ...data },
      origin,
    });
    Object.defineProperty(event, 'source', { value: dashboard });
    window.dispatchEvent(event);
  };
  return { posted, send };
}

const shown = () => document.querySelector('p')?.textContent;
const wait = (ms = 60) => new Promise((resolve) => setTimeout(resolve, ms));

/** Records some clicks; returns what was shown and the archive as text. */
async function record(withArguments: boolean, clicks = 1) {
  calls = 0;
  const live = start(withArguments);
  await wait(10);
  for (let click = 0; click < clicks; click++) {
    document.querySelector<HTMLElement>('#save')!.click();
    await wait();
  }
  const end = shown();
  live.send({ type: 'export' });
  const archive = String(
    live.posted.find(({ type }) => type === 'export')?.session,
  );
  stopApplications();
  return { end, archive };
}

async function replay(archive: string, withArguments: boolean, steps = 4) {
  const url = location.href;
  cleanups.push(() => history.replaceState(null, '', url));
  history.replaceState(null, '', '/?craft-debug-replay=1');
  calls = 0;
  const target = start(withArguments);
  target.send({ type: 'start', session: archive });
  await wait(100);
  for (let step = 0; step < steps; step++) {
    target.send({ type: 'step' });
    await wait();
  }
  return {
    shown: shown(),
    loaderCalls: calls,
    errors: target.posted.filter(({ type }) => type === 'error'),
  };
}

it.each([
  ['typed', 'exception|REFUSED:password=S3CRET-message'],
  ['params', 'exception|BAD_PARAMS:'],
  ['thrown', 'exception|TypeError: boom'],
  ['copy', 'exception|CLIPBOARD_DENIED:Write permission denied.'],
] as const)(
  'replays a %s failure without running the loader',
  async (failure, expected) => {
    mode = failure;
    const live = await record(false);
    expect(live.end).toBe(expected);

    expect(await replay(live.archive, false)).toEqual({
      // The recording keeps the secret out, so the replay cannot show it.
      shown: expected.replace('S3CRET-message', '[REDACTED]'),
      loaderCalls: 0,
      errors: [],
    });
  },
);

// The method runs again, and its loader may answer otherwise: the copy refused
// while recording answers "copied" in a replay.
it.each(['typed', 'params', 'thrown', 'copy'] as const)(
  'shows the recorded %s failure when the arguments were captured',
  async (failure) => {
    mode = failure;
    const live = await record(true);

    const replayed = await replay(live.archive, true);

    expect(replayed.shown?.replace('[REDACTED]', 'S3CRET-message')).toBe(
      live.end,
    );
    expect(replayed.errors).toEqual([]);
  },
);

it.each([false, true])(
  'replays a failure then a successful retry (arguments=%s)',
  async (withArguments) => {
    mode = 'retry';
    const live = await record(withArguments, 2);
    expect(live.end).toBe('resolved');

    expect((await replay(live.archive, withArguments, 10)).shown).toBe(
      'resolved',
    );
  },
);

it('keeps a secret of a typed cause out of the archive', async () => {
  mode = 'typed';
  const { archive } = await record(false);

  expect(archive).toContain('password=[REDACTED]');
  expect(archive).not.toContain('S3CRET-message');
});

it('still replays an archive that recorded no failure', async () => {
  mode = 'typed';
  const { archive } = await record(false);
  const older = JSON.parse(archive);
  const isFailure = (event: any) =>
    event?.name === 'primitive-change' && event.payload.status === 'exception';
  expect(older.events.some(isFailure)).toBe(true);
  older.events = older.events.filter((event: any) => !isFailure(event));

  expect(await replay(JSON.stringify(older), false)).toEqual({
    shown: 'idle',
    loaderCalls: 0,
    errors: [],
  });
});
