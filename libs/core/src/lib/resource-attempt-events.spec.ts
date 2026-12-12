import { afterEach, describe, expect, it, vi } from 'vitest';
import { asyncProcess } from './async-process';
import { craftException } from './craft-exception';
import { signal } from './host/craft-compat';
import { CraftTestBed } from './host/craft-test-bed';
import { craftUse } from './craft-use';
import { mutation } from './mutation';
import { query } from './query';
import type { ResourceAttemptEvent } from './resource-attempt-events';

const refusal = craftException({ _tag: 'Refused' }, {});

describe('resource events$', () => {
  afterEach(() => CraftTestBed.resetTestingModule());

  it('reports the same business refusal twice and never replays to new subscribers', async () => {
    const resource = CraftTestBed.runInCraftContext(() =>
      craftUse(
        mutation('charge', {
          method: (card: string) => card,
          loader: async () => refusal,
        }),
      ),
    );
    const events: ResourceAttemptEvent[] = [];
    const subscription = resource.events$.subscribe((event) =>
      events.push(event),
    );
    resource.mutate('same card');
    await vi.waitFor(() => expect(events).toHaveLength(2));
    resource.mutate('same card');
    await vi.waitFor(() => expect(events).toHaveLength(4));
    expect(events).toEqual([
      { type: 'started', attemptId: 1 },
      { type: 'failed', attemptId: 1, error: refusal },
      { type: 'started', attemptId: 2 },
      { type: 'failed', attemptId: 2, error: refusal },
    ]);
    const late = vi.fn();
    resource.events$.subscribe(late).unsubscribe();
    expect(late).not.toHaveBeenCalled();
    subscription.unsubscribe();
  });

  it('attaches the identifier to events from an indexed query', async () => {
    const resource = CraftTestBed.runInCraftContext(() =>
      craftUse(
        query('lookup', {
          method: (key: string) => key,
          identifier: (key: string) => key,
          loader: async ({ params }) => ({ label: params.toUpperCase() }),
        }),
      ),
    );
    const events: ResourceAttemptEvent<{ label: string } | undefined>[] = [];
    resource.events$.subscribe((event) => events.push(event));
    resource.call('a');
    await vi.waitFor(() =>
      expect(events).toEqual([
        { type: 'started', attemptId: 1, identifier: 'a' },
        {
          type: 'resolved',
          attemptId: 1,
          identifier: 'a',
          value: { label: 'A' },
        },
      ]),
    );
  });

  it('settles a streaming attempt on the first item without treating later items as attempts', async () => {
    const items = signal({ value: { label: 'first' } });
    const request = signal<string | undefined>(undefined);
    const resource = CraftTestBed.runInCraftContext(() =>
      craftUse(
        query('streamed', {
          params: () => request(),
          stream: () => items,
        }),
      ),
    );
    const events: ResourceAttemptEvent<{ label: string } | undefined>[] = [];
    resource.events$.subscribe((event) => events.push(event));
    request.set('a');
    await vi.waitFor(() =>
      expect(events).toEqual([
        { type: 'started', attemptId: 1 },
        { type: 'resolved', attemptId: 1, value: { label: 'first' } },
      ]),
    );
    items.set({ value: { label: 'second' } });
    await vi.waitFor(() =>
      expect(craftUse(resource.value())).toEqual({ label: 'second' }),
    );
    expect(events).toHaveLength(2);
  });

  it('does not publish the obsolete result of a superseded asyncProcess', async () => {
    const finishes = new Map<string, (value: string) => void>();
    const process = CraftTestBed.runInCraftContext(() =>
      craftUse(
        asyncProcess('lookup', {
          method: (key: string) => key,
          loader: ({ params }) =>
            new Promise<{ label: string }>((resolve) =>
              finishes.set(params, (label) => resolve({ label })),
            ),
        }),
      ),
    );
    const events: ResourceAttemptEvent<{ label: string } | undefined>[] = [];
    process.events$.subscribe((event) => events.push(event));
    process.method('first');
    process.method('second');
    finishes.get('first')?.('obsolete');
    finishes.get('second')?.('published');
    await vi.waitFor(() =>
      expect(events).toEqual([
        { type: 'started', attemptId: 1 },
        { type: 'started', attemptId: 2 },
        { type: 'resolved', attemptId: 2, value: { label: 'published' } },
      ]),
    );
  });
});
