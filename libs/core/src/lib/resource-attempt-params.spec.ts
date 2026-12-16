import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import { asyncProcess } from './async-process';
import { CraftTestBed } from './host/craft-test-bed';
import { craftUse } from './craft-use';
import { mutation } from './mutation';
import { on$ } from './on$';
import { query } from './query';
import { state } from './state';
import { signal } from './host/craft-compat';
import type { ResourceAttemptEvent } from './resource-attempt-events';

type Detail = { id: string; label: string };
type Order = { sku: string; quantity: number };

/** The event a listener of `resource.events$` receives. */
type EventOf<Resource extends { events$: unknown }> =
  Resource['events$'] extends {
    subscribe(listener: (event: infer E) => void): unknown;
  }
    ? E
    : never;

describe('events$ params', () => {
  afterEach(() => CraftTestBed.resetTestingModule());

  describe('typing', () => {
    it('carries the business type of the primitive, not unknown', () => {
      CraftTestBed.runInCraftContext(() => {
        const byMethod = craftUse(
          query('byMethod', {
            method: (id: string) => ({ id }),
            loader: async ({ params }) => ({ id: params.id, label: 'x' }),
          }),
        );
        expectTypeOf<EventOf<typeof byMethod>['params']>().toEqualTypeOf<{
          id: string;
        }>();

        const bySource = craftUse(
          query('bySource', {
            params: () => signal({ page: 1 })(),
            loader: async ({ params }) => ({ page: params.page }),
          }),
        );
        expectTypeOf<EventOf<typeof bySource>['params']>().toEqualTypeOf<{
          page: number;
        }>();

        const send = craftUse(
          mutation('send', {
            method: (order: Order) => order,
            loader: async () => ({ ok: true }),
          }),
        );
        expectTypeOf<EventOf<typeof send>['params']>().toEqualTypeOf<Order>();

        const process = craftUse(
          asyncProcess('process', {
            method: (key: string) => key,
            loader: async () => ({ done: true }),
          }),
        );
        expectTypeOf<
          EventOf<typeof process>['params']
        >().toEqualTypeOf<string>();
      });
    });

    it('keeps the identifier of an indexed primitive next to its typed params', () => {
      CraftTestBed.runInCraftContext(() => {
        const details = craftUse(
          query('details', {
            method: (order: Order) => order,
            identifier: (order: Order) => order.sku,
            loader: async ({ params }) => ({ sku: params.sku }),
          }),
        );
        type Event = EventOf<typeof details>;
        expectTypeOf<Event['params']>().toEqualTypeOf<Order>();
        expectTypeOf<Event['identifier']>().toEqualTypeOf<string | undefined>();
        expectTypeOf<Event['params']>().not.toBeUnknown();
      });
    });

    it('is carried by every type of event', () => {
      type Event = ResourceAttemptEvent<string, Order>;
      expectTypeOf<
        Extract<Event, { type: 'started' }>['params']
      >().toEqualTypeOf<Order>();
      expectTypeOf<
        Extract<Event, { type: 'resolved' }>['params']
      >().toEqualTypeOf<Order>();
      expectTypeOf<
        Extract<Event, { type: 'failed' }>['params']
      >().toEqualTypeOf<Order>();
      expectTypeOf<
        Extract<Event, { type: 'cancelled' }>['params']
      >().toEqualTypeOf<Order>();
    });

    it('is read-only', () => {
      const event = {} as ResourceAttemptEvent<string, Order>;
      // @ts-expect-error params describe what happened: they cannot be rewritten.
      event.params = { sku: 'x', quantity: 1 };
    });
  });

  describe('what each event says', () => {
    it('hands the params the loader received, after `method`, to every type', async () => {
      const fail = new Error('boom');
      const resource = CraftTestBed.runInCraftContext(() =>
        craftUse(
          mutation('shaped', {
            method: (sku: string) => ({ sku, quantity: sku.length }),
            loader: async ({ params }) => {
              if (params.sku === 'ko') throw fail;
              return { ok: true };
            },
          }),
        ),
      );
      const events: ResourceAttemptEvent<unknown, Order>[] = [];
      resource.events$.subscribe((event) => events.push(event));
      resource.mutate('ok');
      await vi.waitFor(() => expect(events).toHaveLength(2));
      resource.mutate('ko');
      await vi.waitFor(() => expect(events).toHaveLength(4));
      expect(events.map((e) => [e.type, e.params])).toEqual([
        ['started', { sku: 'ok', quantity: 2 }],
        ['resolved', { sku: 'ok', quantity: 2 }],
        ['started', { sku: 'ko', quantity: 2 }],
        ['failed', { sku: 'ko', quantity: 2 }],
      ]);
    });

    it('does not expose the nonce a method call is tagged with', () => {
      const resource = CraftTestBed.runInCraftContext(() =>
        craftUse(
          mutation('logout', {
            method: () => undefined,
            loader: async () => ({ ok: true }),
          }),
        ),
      );
      const events: ResourceAttemptEvent[] = [];
      resource.events$.subscribe((event) => events.push(event));
      resource.mutate(undefined);
      resource.mutate(undefined);
      const started = events.filter((e) => e.type === 'started');
      expect(started.map((e) => e.params)).toEqual([undefined, undefined]);
    });
  });

  // Case 1 — which request just came back? The answer is on the event, not in
  // whatever the current demand happens to be by the time it resolves.
  describe('which request resolved', () => {
    it('stores each response under the key of its own request, whatever the current demand is', async () => {
      // Two indexed entries in flight at once, answering in reverse order while
      // the demand has moved on: re-reading the demand would file both under `b`.
      const demand = signal('a');
      const pending = new Map<string, (detail: Detail) => void>();
      const { details, cache } = CraftTestBed.runInCraftContext(() => {
        const details = craftUse(
          query('indexedDetails', {
            method: (id: string) => id,
            identifier: (id: string) => id,
            loader: ({ params }) =>
              new Promise<Detail>((resolve) => pending.set(params, resolve)),
          }),
        );
        const cache = craftUse(
          state(
            'indexedCache',
            {} as Record<string, Detail>,
            function* ({ update }) {
              yield* on$(details.events$, function* (event) {
                if (event.type !== 'resolved') return;
                const { params, value } = event;
                yield* update((current) => ({ ...current, [params]: value }));
              });
            },
          ),
        );
        return { details, cache };
      });
      details.call('a');
      details.call('b');
      demand.set('b');
      pending.get('b')?.({ id: 'b', label: 'Bravo' });
      pending.get('a')?.({ id: 'a', label: 'Alpha' });
      await vi.waitFor(() =>
        expect(craftUse(cache())).toEqual({
          a: { id: 'a', label: 'Alpha' },
          b: { id: 'b', label: 'Bravo' },
        }),
      );
    });
  });

  // Case 2 — what is being sent? A mutation's own events say it: no `state`
  // that duplicates the parameters, no shared `source$` to feed it.
  describe('what is being sent', () => {
    it('lets an optimistic state follow the order in flight without a doubled state', async () => {
      const settle = new Map<string, (ok: boolean) => void>();
      const { placeOrder, inFlight } = CraftTestBed.runInCraftContext(() => {
        const placeOrder = craftUse(
          mutation('placeOrder', {
            method: (order: Order) => order,
            loader: ({ params }) =>
              new Promise<{ ok: boolean }>((resolve) =>
                settle.set(params.sku, (ok) => resolve({ ok })),
              ),
          }),
        );
        const inFlight = craftUse(
          state('inFlight', [] as readonly string[], function* ({ set }) {
            yield* on$(placeOrder.events$, function* (event) {
              if (event.type === 'started') {
                yield* set([event.params.sku]);
              } else {
                yield* set([]);
              }
            });
          }),
        );
        return { placeOrder, inFlight };
      });
      placeOrder.mutate({ sku: 'tea', quantity: 2 });
      await vi.waitFor(() => expect(craftUse(inFlight())).toEqual(['tea']));
      settle.get('tea')?.(true);
      await vi.waitFor(() => expect(craftUse(inFlight())).toEqual([]));
    });
  });
});
