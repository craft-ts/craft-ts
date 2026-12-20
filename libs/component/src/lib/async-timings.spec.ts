// @vitest-environment jsdom
import {
  mutation,
  provideAsyncTimings,
  query,
  withProviders,
  craftSignal as signal,
} from '@craft-ts/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { asyncStateNode, button, craftComponent, div, p } from '../index';
import { overlaid, slotted } from './async-slot.fixture';
import { renderCraftComponent } from './testing';

const delay = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

let counter = 0;
const TIMINGS = { after: 300, minimum: 400, slow: 3000 };

async function mount(root: unknown) {
  const mounted = await (
    renderCraftComponent as unknown as (component: unknown) => Promise<{
      nativeElement: HTMLElement;
      flush: () => Promise<void>;
      destroy: () => void;
    }>
  )(root);
  const advance = async (ms: number) => {
    await vi.advanceTimersByTimeAsync(ms);
    await mounted.flush();
  };
  return { ...mounted, advance };
}

const text = (element: Element) => element.textContent ?? '';

/** A query answering after `answerMs`, rendered with the given timing, in the given slot. */
function queryApp(
  answerMs: number,
  options: Record<string, unknown> = {},
  tag = `timingsQuery${++counter}`,
  place: typeof slotted | typeof overlaid = slotted,
) {
  return craftComponent(tag, function* () {
    const rows = yield* query('rows', {
      params: () => 'a',
      loader: async () => {
        await delay(answerMs);
        return 'DATA';
      },
    });
    return div({ 'data-testid': 'root' }, [
      place(
        asyncStateNode(rows, {
          loading: () => p('LOADING'),
          slow: () => p('SLOW'),
          ...options,
        } as never),
      ),
      p(function* () {
        return (yield* rows.settledValue()) ?? '';
      } as never),
    ]);
  }).pipe(withProviders(() => [provideAsyncTimings(TIMINGS)]));
}

describe('smart loading — tiers of an async indicator', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.replaceChildren();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows no indicator when the answer beats `after`, only the data', async () => {
    const { nativeElement, advance, destroy } = await mount(queryApp(100));
    try {
      await advance(50);
      expect(text(nativeElement)).not.toContain('LOADING');
      await advance(100);
      expect(text(nativeElement)).not.toContain('LOADING');
      expect(text(nativeElement)).toContain('DATA');
      await advance(1000);
      expect(text(nativeElement)).not.toContain('LOADING');
    } finally {
      destroy();
    }
  });

  it('shows the indicator after `after`, and holds the data until `minimum` when it replaces content', async () => {
    const { nativeElement, advance, destroy } = await mount(queryApp(350));
    try {
      await advance(299);
      expect(text(nativeElement)).not.toContain('LOADING');
      await advance(2); // 301 → indicator
      expect(text(nativeElement)).toContain('LOADING');
      await advance(60); // answer at 350, indicator since 300: only 60ms
      expect(text(nativeElement)).toContain('LOADING');
      expect(text(nativeElement)).not.toContain('DATA');
      await advance(350); // minimum (400) elapsed at 700
      expect(text(nativeElement)).not.toContain('LOADING');
      expect(text(nativeElement)).toContain('DATA');
    } finally {
      destroy();
    }
  });

  it('in an asyncSlot.overlay, data shows at once while the indicator lingers', async () => {
    // Nothing is declared on the node: the container's slot says it lies over.
    const { nativeElement, advance, destroy } = await mount(
      queryApp(350, {}, 'timingsOver', overlaid),
    );
    try {
      await advance(310);
      expect(text(nativeElement)).toContain('LOADING');
      await advance(60);
      expect(text(nativeElement)).toContain('DATA');
      expect(text(nativeElement)).toContain('LOADING');
      await advance(400);
      expect(text(nativeElement)).not.toContain('LOADING');
    } finally {
      destroy();
    }
  });

  it('timing "immediate" skips `after`', async () => {
    const { nativeElement, advance, destroy } = await mount(
      queryApp(1000, { timing: 'immediate' }, 'timingsImmediate'),
    );
    try {
      await advance(1);
      expect(text(nativeElement)).toContain('LOADING');
    } finally {
      destroy();
    }
  });

  it('keeps aria-busy immediate while the indicator is still waiting', async () => {
    const { nativeElement, advance, destroy } = await mount(
      queryApp(1000, {}, 'timingsBusy'),
    );
    try {
      await advance(1);
      expect(text(nativeElement)).not.toContain('LOADING');
      expect(nativeElement.querySelector('[aria-busy="true"]')).not.toBeNull();
    } finally {
      destroy();
    }
  });

  it('steps in the `slow` handler past `slow` ms', async () => {
    const { nativeElement, advance, destroy } = await mount(
      queryApp(10_000, {}, 'timingsSlow'),
    );
    try {
      await advance(500);
      expect(text(nativeElement)).toContain('LOADING');
      expect(text(nativeElement)).not.toContain('SLOW');
      await advance(2600);
      expect(text(nativeElement)).toContain('SLOW');
    } finally {
      destroy();
    }
  });

  it('acknowledges a mutation at once (user action)', async () => {
    const root = craftComponent('timingsMutation', function* () {
      const save = yield* mutation('save', {
        method: (name: string) => name,
        loader: async ({ params }) => {
          await delay(1000);
          return params;
        },
      });
      return div([
        button({ onClick: () => save.mutate('x') }, 'go'),
        slotted(asyncStateNode(save, { loading: () => p('SAVING') } as never)),
      ]);
    }).pipe(withProviders(() => [provideAsyncTimings(TIMINGS)]));
    const { nativeElement, advance, destroy } = await mount(root);
    try {
      nativeElement.querySelector('button')!.click();
      await advance(1);
      expect(text(nativeElement)).toContain('SAVING');
    } finally {
      destroy();
    }
  });

  it('rejects invalid timings where they are written', () => {
    expect(() => provideAsyncTimings({ after: -1 })).toThrow(
      /CRAFT_ASYNC_TIMINGS_INVALID/,
    );
    expect(() => provideAsyncTimings({ slow: Number.NaN })).toThrow(
      /CRAFT_ASYNC_TIMINGS_INVALID/,
    );
  });

  void signal;
});
