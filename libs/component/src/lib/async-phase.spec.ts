// @vitest-environment jsdom
import { craftException, craftSignal as signal, query } from '@craft-ts/core';
import {
  asyncPhase,
  craftStyles,
  num,
  opacity,
  when,
  ASYNC_PHASES,
} from '@craft-ts/style';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  asyncStateNode,
  craftComponent,
  div,
  forNode,
  p,
  span,
  ul,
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

const look = craftStyles('phaseRuntime', {
  root: [
    when(asyncPhase.loading, [opacity(num(0.4))]),
    when(asyncPhase.reloading, [opacity(num(0.55))]),
  ],
});

const phaseOf = (root: HTMLElement) =>
  root.querySelector('[data-testid="host"]')?.getAttribute('data-async-phase');

describe('asyncPhase runtime', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.replaceChildren();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('keeps the same states as the resource status of the core', () => {
    expect([...ASYNC_PHASES].sort()).toEqual(
      ['idle', 'loading', 'reloading', 'resolved', 'local', 'exception'].sort(),
    );
  });

  it('writes data-async-phase and follows loading, resolved, reloading, exception', async () => {
    const search = signal('ada');
    const fail = signal(false);
    const root = craftComponent('phaseHost', function* () {
      const users = yield* query('users', {
        params: () => search(),
        loader: async ({ params }) => {
          await delay(100);
          return fail()
            ? craftException({ _tag: 'USERS_DOWN' })
            : [{ id: params, name: `user ${params}` }];
        },
      });
      return div(
        {
          class: look.root,
          asyncPhase: users,
          'data-testid': 'host',
        },
        [
          // `asyncPhase` answers loading and reloading; a failure still needs
          // its own handler.
          slotted(
            asyncStateNode(users, {
              exception: { USERS_DOWN: () => p('Service indisponible') },
            }),
          ),
          ul([
            forNode(users.settledValue, { track: (user) => user.id }, (user) =>
              span(function* () {
                return (yield* user()).name;
              }),
            ),
          ]),
        ],
      );
    });
    const { nativeElement, settle, destroy } = await mount(root);
    try {
      expect(phaseOf(nativeElement)).toBe('loading');
      await settle();
      expect(phaseOf(nativeElement)).toBe('resolved');
      expect(nativeElement.textContent).toBe('user ada');

      search.set('grace');
      await settle(1);
      expect(phaseOf(nativeElement)).toBe('reloading');
      // The previous value stays on screen while the phase is reloading.
      expect(nativeElement.textContent).toBe('user ada');
      await settle();
      expect(phaseOf(nativeElement)).toBe('resolved');
      expect(nativeElement.textContent).toBe('user grace');

      fail.set(true);
      search.set('linus');
      await settle();
      expect(phaseOf(nativeElement)).toBe('exception');
      expect(nativeElement.textContent).toContain('Service indisponible');
    } finally {
      destroy();
    }
  });

  it('wears the most urgent phase of several resources', async () => {
    const fast = signal('a');
    const slow = signal('a');
    const root = craftComponent('phaseHostMany', function* () {
      const quick = yield* query('quick', {
        params: () => fast(),
        loader: async ({ params }) => {
          await delay(10);
          return [{ id: params }];
        },
      });
      const lazy = yield* query('lazy', {
        params: () => slow(),
        loader: async ({ params }) => {
          await delay(200);
          return [{ id: params }];
        },
      });
      return div(
        {
          class: look.root,
          asyncPhase: [quick, lazy],
          'data-testid': 'host',
        },
        [
          span(function* () {
            return String((yield* quick.value())?.[0]?.id ?? '');
          }),
          span(function* () {
            return String((yield* lazy.value())?.[0]?.id ?? '');
          }),
        ],
      );
    });
    const { nativeElement, settle, destroy } = await mount(root);
    try {
      await settle(20);
      // `quick` is settled, `lazy` has no value yet: the element is loading.
      expect(phaseOf(nativeElement)).toBe('loading');
      await settle(300);
      expect(phaseOf(nativeElement)).toBe('resolved');
      slow.set('b');
      await settle(1);
      expect(phaseOf(nativeElement)).toBe('reloading');
      await settle(300);
      expect(phaseOf(nativeElement)).toBe('resolved');
    } finally {
      destroy();
    }
  });

  it('observePhase writes the attribute without answering the phase', async () => {
    const root = craftComponent('phaseObserve', function* () {
      const users = yield* query('users', {
        params: () => 'a' as const,
        loader: async () => {
          await delay(100);
          return [{ id: 'a' }];
        },
      });
      return div([
        // Someone else answers loading; the element only wears the phase.
        slotted(asyncStateNode(users, { loading: () => p('Chargement…') })),
        span(
          { class: look.root, observePhase: users, 'data-testid': 'host' },
          function* () {
            return (yield* users.value())?.[0]?.id ?? '';
          },
        ),
      ]);
    });
    const { nativeElement, settle, destroy } = await mount(root);
    try {
      expect(phaseOf(nativeElement)).toBe('loading');
      await settle();
      expect(phaseOf(nativeElement)).toBe('resolved');
    } finally {
      destroy();
    }
  });
});
