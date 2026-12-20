// @vitest-environment jsdom
import {
  craftComputed,
  craftSignal as signal,
  query,
  settled,
} from '@craft-ts/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  asyncStateNode,
  craftComponent,
  div,
  noFeedback,
  p,
  span,
} from '../index';
import { renderCraftComponent } from './testing';
import { slotted } from './async-slot.fixture';

const delay = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

async function mount(root: unknown) {
  const mounted = await (
    renderCraftComponent as unknown as (component: unknown) => Promise<{
      nativeElement: HTMLElement;
      flush: () => Promise<void>;
      destroy: () => void;
    }>
  )(root);
  const settle = async (ms = 100) => {
    await vi.advanceTimersByTimeAsync(ms);
    await mounted.flush();
  };
  return { ...mounted, settle };
}

const text = (element: Element, selector: string) =>
  element.querySelector(selector)?.textContent ?? null;

describe('a computed answers for the resources it read', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.replaceChildren();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('follows the phase of a source read with settled(...)', async () => {
    const search = signal('ada');
    const root = craftComponent('computedSettled', function* () {
      const users = yield* query('users', {
        params: () => search(),
        loader: async ({ params }) => {
          await delay(100);
          return [{ name: `user ${params}` }];
        },
      });
      const label = yield* craftComputed('label', function* () {
        return (yield* settled(users))[0].name;
      });
      return div([
        div({ 'data-testid': 'state' }, [
          slotted(
            asyncStateNode(label, {
              loading: () => p('Chargement…'),
              reloading: () => p('Actualisation…'),
            }),
          ),
        ]),
        span({ 'data-testid': 'label' }, label),
      ]);
    });
    const { nativeElement, settle, destroy } = await mount(root);
    try {
      expect(text(nativeElement, '[data-testid=state]')).toBe('Chargement…');
      await settle();
      expect(text(nativeElement, '[data-testid=state]')).toBe('');
      expect(text(nativeElement, '[data-testid=label]')).toBe('user ada');

      search.set('grace');
      await settle(1);
      expect(text(nativeElement, '[data-testid=state]')).toBe('Actualisation…');
      await settle();
      expect(text(nativeElement, '[data-testid=state]')).toBe('');
      expect(text(nativeElement, '[data-testid=label]')).toBe('user grace');
    } finally {
      destroy();
    }
  });

  it('follows the phase of a source read raw, with value()', async () => {
    const root = craftComponent('computedRaw', function* () {
      const users = yield* query('users', {
        params: () => 'ada' as const,
        loader: async () => {
          await delay(100);
          return [{ name: 'Ada' }];
        },
      });
      const label = yield* craftComputed('label', function* () {
        return (yield* users.value())?.[0]?.name ?? '';
      });
      return div([
        div({ 'data-testid': 'state' }, [
          slotted(asyncStateNode(label, { loading: () => p('Chargement…') })),
        ]),
        span({ 'data-testid': 'label' }, label),
      ]);
    });
    const { nativeElement, settle, destroy } = await mount(root);
    try {
      expect(text(nativeElement, '[data-testid=state]')).toBe('Chargement…');
      await settle();
      expect(text(nativeElement, '[data-testid=state]')).toBe('');
      expect(text(nativeElement, '[data-testid=label]')).toBe('Ada');
    } finally {
      destroy();
    }
  });

  it('aggregates every source, through a computed of a computed', async () => {
    const root = craftComponent('computedAggregate', function* () {
      const fast = yield* query('fast', {
        params: () => 'a' as const,
        loader: async () => {
          await delay(50);
          return 'fast';
        },
      });
      const slow = yield* query('slow', {
        params: () => 'b' as const,
        loader: async () => {
          await delay(200);
          return 'slow';
        },
      });
      const both = yield* craftComputed('both', function* () {
        return `${(yield* fast.value()) ?? ''}+${(yield* slow.value()) ?? ''}`;
      });
      const shout = yield* craftComputed('shout', function* () {
        return (yield* both()).toUpperCase();
      });
      return div([
        div({ 'data-testid': 'state' }, [
          slotted(
            asyncStateNode(shout, {
              busy: () => p('Chargement…'),
            }),
          ),
        ]),
        span({ 'data-testid': 'label' }, shout),
      ]);
    });
    const { nativeElement, settle, destroy } = await mount(root);
    try {
      expect(text(nativeElement, '[data-testid=state]')).toBe('Chargement…');
      await settle(100);
      // `fast` is done, `slow` is not: the aggregated phase is still loading.
      expect(text(nativeElement, '[data-testid=state]')).toBe('Chargement…');
      await settle(200);
      expect(text(nativeElement, '[data-testid=state]')).toBe('');
      expect(text(nativeElement, '[data-testid=label]')).toBe('FAST+SLOW');
    } finally {
      destroy();
    }
  });

  it('wears the aggregated phase through observePhase', async () => {
    const root = craftComponent('computedPhase', function* () {
      const users = yield* query('users', {
        params: () => 'ada' as const,
        loader: async () => {
          await delay(100);
          return [{ name: 'Ada' }];
        },
      });
      const label = yield* craftComputed('label', function* () {
        return (yield* users.value())?.[0]?.name ?? '';
      });
      return div([
        slotted(asyncStateNode(label, { busy: noFeedback('Observed only.') })),
        div({ 'data-testid': 'box', observePhase: label }, [span(label)]),
      ]);
    });
    const { nativeElement, settle, destroy } = await mount(root);
    try {
      const box = () => nativeElement.querySelector('[data-testid=box]');
      expect(box()?.getAttribute('data-async-phase')).toBe('loading');
      await settle();
      expect(box()?.getAttribute('data-async-phase')).toBe('resolved');
    } finally {
      destroy();
    }
  });
});
