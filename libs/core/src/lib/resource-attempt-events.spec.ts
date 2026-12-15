import { afterEach, describe, expect, it, vi } from 'vitest';
import { asyncProcess } from './async-process';
import { craftException } from './craft-exception';
import { signal } from './host/craft-compat';
import { CraftTestBed } from './host/craft-test-bed';
import { craftUse } from './craft-use';
import { craftMethod } from './craft-method';
import { createServerPlatform, provideCraftPlatform } from './craft-platform';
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
        { type: 'cancelled', attemptId: 1, reason: 'params' },
        { type: 'started', attemptId: 2 },
        { type: 'resolved', attemptId: 2, value: { label: 'published' } },
      ]),
    );
  });

  /** Deferred loader: the test decides when each attempt settles. */
  const deferred = () => {
    const pending = new Map<
      string,
      { resolve(v: { key: string }): void; reject(e: unknown): void }
    >();
    const load = (key: string) =>
      new Promise<{ key: string }>((resolve, reject) =>
        pending.set(key, { resolve, reject }),
      );
    return { pending, load };
  };

  it('reports the attempt a second call replaced, with its reason', async () => {
    const { pending, load } = deferred();
    const resource = CraftTestBed.runInCraftContext(() =>
      craftUse(
        mutation('replace', {
          method: (key: string) => key,
          loader: ({ params }) => load(params),
        }),
      ),
    );
    const events: ResourceAttemptEvent[] = [];
    resource.events$.subscribe((event) => events.push(event));
    resource.mutate('a');
    resource.mutate('b');
    pending.get('b')?.resolve({ key: 'B' });
    await vi.waitFor(() =>
      expect(events).toEqual([
        { type: 'started', attemptId: 1 },
        { type: 'cancelled', attemptId: 1, reason: 'params' },
        { type: 'started', attemptId: 2 },
        { type: 'resolved', attemptId: 2, value: { key: 'B' } },
      ]),
    );
  });

  it('reports each way an attempt is cancelled with its own reason', () => {
    const { load } = deferred();
    const resource = CraftTestBed.runInCraftContext(() =>
      craftUse(
        asyncProcess(
          'paths',
          {
            method: (key: string) => key,
            loader: ({ params }) => load(params),
          },
          function* ({ resource, set }) {
            yield* craftMethod('put', (value: { key: string }) => set(value));
            yield* craftMethod('cancel', () => resource.cancelLoading());
          },
        ),
      ),
    );
    const events: ResourceAttemptEvent[] = [];
    resource.events$.subscribe((event) => events.push(event));
    const reasons = () =>
      events.flatMap((e) => (e.type === 'cancelled' ? [e.reason] : []));

    resource.method('a');
    resource.cancel();
    expect(reasons()).toEqual(['cancelLoading']);

    resource.method('b');
    resource.put({ key: 'local' });
    expect(reasons()).toEqual(['cancelLoading', 'set']);

    resource.method('c');
    resource.method('d');
    expect(reasons()).toEqual(['cancelLoading', 'set', 'params']);

    CraftTestBed.resetTestingModule();
    expect(reasons()).toEqual(['cancelLoading', 'set', 'params', 'destroy']);
  });

  it('gives every started attempt exactly one terminal event, whatever ends it', async () => {
    const { pending, load } = deferred();
    const resource = CraftTestBed.runInCraftContext(() =>
      craftUse(
        mutation('lifecycle', {
          method: (key: string) => key,
          loader: ({ params }) => load(params),
        }),
      ),
    );
    const events: ResourceAttemptEvent[] = [];
    resource.events$.subscribe((event) => events.push(event));

    // resolved, failed, superseded (twice in a row), then left in flight.
    resource.mutate('ok');
    pending.get('ok')?.resolve({ key: 'OK' });
    await vi.waitFor(() => expect(events).toHaveLength(2));
    resource.mutate('ko');
    pending.get('ko')?.reject(new Error('boom'));
    await vi.waitFor(() => expect(events).toHaveLength(4));
    resource.mutate('x');
    resource.mutate('y');
    resource.mutate('z');
    // `z` is still in flight when the injector goes away.
    CraftTestBed.resetTestingModule();

    const terminal = (e: ResourceAttemptEvent) => e.type !== 'started';
    const started = events.filter((e) => e.type === 'started');
    expect(started).toHaveLength(5);
    for (const { attemptId } of started) {
      const outcomes = events.filter(
        (e) => e.attemptId === attemptId && terminal(e),
      );
      expect(outcomes, `attempt ${attemptId}`).toHaveLength(1);
    }
    // No terminal event without its `started`, and `started` always comes first.
    for (const [index, event] of events.entries()) {
      if (!terminal(event)) continue;
      const startIndex = events.findIndex(
        (e) => e.type === 'started' && e.attemptId === event.attemptId,
      );
      expect(startIndex).toBeGreaterThanOrEqual(0);
      expect(startIndex).toBeLessThan(index);
    }
    expect(
      events.filter((e) => e.type === 'cancelled').map((e) => e.reason),
    ).toEqual(['params', 'params', 'destroy']);
  });

  it('cancels the attempt of an indexed entry that is destroyed, with its identifier', async () => {
    const { load } = deferred();
    const resource = CraftTestBed.runInCraftContext(() =>
      craftUse(
        query('indexed', {
          method: (key: string) => key,
          identifier: (key: string) => key,
          loader: ({ params }) => load(params),
        }),
      ),
    );
    const events: ResourceAttemptEvent[] = [];
    resource.events$.subscribe((event) => events.push(event));
    resource.call('a');
    resource.call('b');
    resource.select('a')?.cancelLoading();
    expect(events).toEqual([
      { type: 'started', attemptId: 1, identifier: 'a' },
      { type: 'started', attemptId: 2, identifier: 'b' },
      {
        type: 'cancelled',
        attemptId: 1,
        identifier: 'a',
        reason: 'cancelLoading',
      },
    ]);
    CraftTestBed.resetTestingModule();
    expect(events.at(-1)).toEqual({
      type: 'cancelled',
      attemptId: 2,
      identifier: 'b',
      reason: 'destroy',
    });
  });

  it('reports the attempt a server request abort left in flight', () => {
    const request = new AbortController();
    CraftTestBed.configureTestingModule({
      providers: [
        provideCraftPlatform(createServerPlatform({ signal: request.signal })),
      ],
    });
    const { load } = deferred();
    const process = CraftTestBed.runInCraftContext(() =>
      craftUse(
        asyncProcess('request', {
          method: (key: string) => key,
          loader: ({ params }) => load(params),
        }),
      ),
    );
    const events: ResourceAttemptEvent[] = [];
    process.events$.subscribe((event) => events.push(event));
    process.method('a');
    request.abort();
    expect(events).toEqual([
      { type: 'started', attemptId: 1 },
      { type: 'cancelled', attemptId: 1, reason: 'requestAborted' },
    ]);
  });
});
