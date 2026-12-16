// @vitest-environment jsdom
import type { ResourceLoaderParams } from './host/craft-compat';
import { afterEach, expect, it, vi } from 'vitest';
import { craftUnique } from './craft-unique';
import { craftUse } from './craft-use';
import { CraftTestBed } from './host/craft-test-bed';
import { insertQueryCache } from './insert-query-cache';
import { query } from './query';
import type { ResourceAttemptEvent } from './resource-attempt-events';
import {
  LocalStoragePersister,
  provideLocalStoragePersister,
  provideStoragePersister,
} from './storage-persister.service';
import type { CraftResourceRef } from './util/craft-resource-ref';

type Item = { id: string; version: number };
const storageKey = 'craft-ts-cascade-resourceById-users';

afterEach(() => {
  CraftTestBed.resetTestingModule();
  localStorage.removeItem(storageKey);
});

it.each(['on mount', 'after attachment'])(
  'cascades IDs restored %s without loading the parent, then revalidates only the changed branch',
  async (timing) => {
    CraftTestBed.configureTestingModule({
      providers: [
        provideLocalStoragePersister(),
        provideStoragePersister(function* () {
          return yield* LocalStoragePersister();
        }),
      ],
    });
    const timestamp = Date.now();
    if (timing === 'on mount') {
      localStorage.setItem(
        storageKey,
        JSON.stringify({
          timestamp,
          queryByIdValue: {
            A: { params: 'A', value: { id: 'A', version: 1 }, timestamp },
            B: { params: 'B', value: { id: 'B', version: 1 }, timestamp },
          },
        }),
      );
    }

    let version = 1;
    const parentLoader = vi.fn((id: string): Item => ({ id, version }));
    const parent = CraftTestBed.runInCraftContext(() =>
      craftUse(
        query(
          'users',
          {
            params: (): string | undefined => undefined,
            identifier: (key: string) => key,
            loader: ({ params }) => {
              if (params === undefined)
                throw new Error('Missing indexed params');
              return parentLoader(params);
            },
          },
          insertQueryCache(
            craftUnique({ storeName: 'cascade', key: 'users' }),
            {
              staleTime: 60_000,
              keepStoredFor: 120_000,
            },
          ),
        ),
      ),
    );
    const events: ResourceAttemptEvent<Item>[] = [];
    const subscription = parent.events$.subscribe((event) =>
      events.push(event),
    );
    const childLoader = vi.fn((item: Item) => item);
    const child = CraftTestBed.runInCraftContext(() =>
      craftUse(
        query('details', {
          fromResourceById: parent,
          params: (entry: CraftResourceRef<Item, string | undefined>) =>
            entry.hasValue() ? entry.value() : undefined,
          identifier: (item: Item) => item.id,
          equalParams: (a?: Item, b?: Item) => a?.version === b?.version,
          loader: ({ params }: ResourceLoaderParams<Item | undefined>) => {
            if (params === undefined) throw new Error('Missing child params');
            return childLoader(params);
          },
        }),
      ),
    );

    try {
      if (timing === 'after attachment') {
        expect(childLoader).not.toHaveBeenCalled();
        const persister = CraftTestBed.runInCraftContext(() =>
          craftUse(LocalStoragePersister()),
        );
        await persister.restorePersistedValues?.(
          ['A', 'B'].map((id) => ({
            backend: 'localStorage',
            storeName: 'cascade',
            key: 'users',
            kind: 'queryById',
            resourceId: id,
            queryParams: id,
            value: { id, version: 1 },
            timestamp,
          })),
        );
      }
      await vi.waitFor(() => {
        expect(craftUse(child.select('A')?.value())).toEqual({
          id: 'A',
          version: 1,
        });
        expect(craftUse(child.select('B')?.value())).toEqual({
          id: 'B',
          version: 1,
        });
      });
      expect(parentLoader).not.toHaveBeenCalled();
      expect(events).toEqual([]);
      expect(childLoader.mock.calls.flat()).toEqual([
        { id: 'A', version: 1 },
        { id: 'B', version: 1 },
      ]);

      const A = craftUse(parent._resourceById()).A!;
      A.reload();
      await vi.waitFor(() => expect(events).toHaveLength(2));
      expect(childLoader).toHaveBeenCalledTimes(2);

      version = 2;
      A.reload();
      await vi.waitFor(() => {
        expect(craftUse(child.select('A')?.value())).toEqual({
          id: 'A',
          version: 2,
        });
        expect(events).toHaveLength(4);
      });
      expect(craftUse(child.select('B')?.value())).toEqual({
        id: 'B',
        version: 1,
      });
      expect(childLoader.mock.calls.flat()).toEqual([
        { id: 'A', version: 1 },
        { id: 'B', version: 1 },
        { id: 'A', version: 2 },
      ]);
      expect(parentLoader.mock.calls).toEqual([['A'], ['A']]);
      expect(events).toEqual([
        { type: 'started', identifier: 'A', attemptId: 1, params: 'A' },
        {
          type: 'resolved',
          identifier: 'A',
          attemptId: 1,
          params: 'A',
          value: { id: 'A', version: 1 },
        },
        { type: 'started', identifier: 'A', attemptId: 2, params: 'A' },
        {
          type: 'resolved',
          identifier: 'A',
          attemptId: 2,
          params: 'A',
          value: { id: 'A', version: 2 },
        },
      ]);
    } finally {
      subscription.unsubscribe();
    }
  },
);
