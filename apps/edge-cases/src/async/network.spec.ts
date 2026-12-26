// @vitest-environment jsdom
/**
 * Réseau et onglet : `query` et `mutation` face à la reconnexion et au retour
 * de l'onglet. Sources : TanStack/query packages/query-core
 * (focusManager / onlineManager, `networkMode` des mutations).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  craftUse,
  insertDeferWhenOffline,
  insertReloadOnFocus,
  insertReloadOnReconnect,
  insertReloadOnVisible,
  mutation,
  query,
} from '@craft-ts/core';
import { inCraft } from '../support/async';

const flush = () => vi.advanceTimersByTimeAsync(0);

describe('[ASYNC] réseau et onglet', () => {
  let online = true;
  let visibility: DocumentVisibilityState = 'visible';
  const setOnline = (value: boolean) => {
    online = value;
    window.dispatchEvent(new Event(value ? 'online' : 'offline'));
  };
  const setVisibility = (value: DocumentVisibilityState) => {
    visibility = value;
    document.dispatchEvent(new Event('visibilitychange'));
  };

  beforeEach(() => {
    online = true;
    visibility = 'visible';
    vi.spyOn(window.navigator, 'onLine', 'get').mockImplementation(
      () => online,
    );
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(
      () => visibility,
    );
  });
  afterEach(() => vi.restoreAllMocks());

  it('[ASYNC-16] rechargement au retour de focus, de visibilité et à la reconnexion — TanStack queryClient.test « focusManager / onlineManager »', () =>
    inCraft(async () => {
      const onFocus = vi.fn(async () => 'focus');
      const onReconnect = vi.fn(async () => 'réseau');
      const onVisible = vi.fn(async () => 'onglet');
      craftUse(
        query(
          'focused',
          { params: () => 'x', loader: onFocus },
          insertReloadOnFocus,
        ),
      );
      craftUse(
        query(
          'reconnected',
          { params: () => 'x', loader: onReconnect },
          insertReloadOnReconnect,
        ),
      );
      craftUse(
        query(
          'visible',
          { params: () => 'x', loader: onVisible },
          insertReloadOnVisible,
        ),
      );
      const calls = () =>
        [onFocus, onReconnect, onVisible].map((fn) => fn.mock.calls.length);
      await flush();
      expect(calls()).toEqual([1, 1, 1]);

      setOnline(false);
      setVisibility('hidden');
      await flush();
      expect(calls()).toEqual([1, 1, 1]);

      setOnline(true);
      await flush();
      expect(calls()).toEqual([1, 2, 1]);

      setVisibility('visible');
      await flush();
      expect(calls()).toEqual([1, 2, 2]);

      window.dispatchEvent(new Event('focus'));
      await flush();
      expect(calls()).toEqual([2, 2, 2]);
    }));

  it('[ASYNC-19] une mutation lancée hors ligne attend, puis part à la reconnexion — TanStack mutations.test « paused »', () =>
    inCraft(async () => {
      const sent: string[] = [];
      const save = craftUse(
        mutation(
          'save',
          {
            method: (text: string) => ({ text }),
            loader: async ({ params }) => {
              sent.push(params.text);
              return params.text;
            },
          },
          insertDeferWhenOffline(),
        ),
      );
      setOnline(false);
      save.mutate('brouillon');
      await flush();
      expect(sent).toEqual([]);
      expect(craftUse(save.isDeferring())).toBe(true);

      setOnline(true);
      await flush();
      expect(sent).toEqual(['brouillon']);
      expect(craftUse(save.isDeferring())).toBe(false);
    }));
});
