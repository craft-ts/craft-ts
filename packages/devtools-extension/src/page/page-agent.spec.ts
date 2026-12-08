import { afterEach, describe, expect, it } from 'vitest';
import { cartPrimitives, createFakeHook } from '../testing/fake-hook';
import { createFakeWindow, settle, type FakeWindow } from '../testing/fakes';
import { EXTENSION_SOURCE, PAGE_SOURCE, postToPage } from '../shared/protocol';
import { startPageAgent } from './page-agent';

const fromPage = (own: FakeWindow, type: string) =>
  own.posted.filter(
    (message) =>
      (message as { source?: unknown; type?: unknown }).source ===
        PAGE_SOURCE && (message as { type?: unknown }).type === type,
  ) as Record<string, unknown>[];

describe('the page agent', () => {
  const stops: (() => void)[] = [];
  afterEach(() => stops.splice(0).forEach((stop) => stop()));
  const start = (own: FakeWindow) => {
    stops.push(
      startPageAgent(own, { pollMs: 10_000, debounceMs: 1, now: () => 1000 }),
    );
  };

  it('says whether the page holds a CraftTS hook, and reads nothing until asked', async () => {
    const own = createFakeWindow();
    const fake = createFakeHook(cartPrimitives(1));
    start(own);
    await settle();
    expect(fromPage(own, 'hello').at(-1)).toMatchObject({ detected: false });

    fake.installOn(own);
    postToPage(own, { type: 'ping' });
    await settle();
    expect(fromPage(own, 'hello').at(-1)).toMatchObject({
      detected: true,
      url: 'http://localhost:4200/cart',
    });
    expect(fromPage(own, 'snapshot')).toEqual([]);
    expect(fake.listeners.size).toBe(0);
  });

  it('posts a cloneable snapshot on connect, then the timeline of what changed', async () => {
    const own = createFakeWindow();
    const fake = createFakeHook(cartPrimitives(1, 'loading'));
    fake.installOn(own);
    start(own);
    postToPage(own, { type: 'connect' });
    await settle();

    const [first] = fromPage(own, 'snapshot');
    expect(first?.['primitives']).toContainEqual(
      expect.objectContaining({ name: 'count', value: 1 }),
    );
    // A missing value and a method's absent value are told apart.
    expect(first?.['primitives']).toContainEqual(
      expect.objectContaining({ name: 'pay', value: { $t: 'undefined' } }),
    );
    expect(first?.['primitives']).toContainEqual(
      expect.not.objectContaining({ name: 'add', value: expect.anything() }),
    );
    // The first snapshot is the baseline, not a burst of events.
    expect(fromPage(own, 'events')).toEqual([]);

    const next = cartPrimitives(2, 'resolved').filter((p) => p.name !== 'pay');
    next.push({
      id: 'component:Checkout#2 / state:coupon#1',
      kind: 'state',
      name: 'coupon',
      hostTags: ['component:Checkout#2'],
      value: 'XMAS',
    });
    fake.set(next);
    await settle();

    const events = fromPage(own, 'events').flatMap(
      (message) => message['events'] as Record<string, unknown>[],
    );
    expect(events).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: 'changed',
          name: 'count',
          preview: '2',
        }),
        expect.objectContaining({
          type: 'changed',
          name: 'isOdd',
          preview: 'false',
        }),
        expect.objectContaining({
          type: 'status',
          name: 'products',
          previousStatus: 'loading',
          status: 'resolved',
        }),
        expect.objectContaining({ type: 'registered', name: 'coupon' }),
        expect.objectContaining({
          type: 'released',
          name: 'pay',
          kind: 'mutation',
        }),
      ]),
    );
    expect(events).toHaveLength(5);
    expect(events.map((event) => event['seq'])).toEqual([1, 2, 3, 4, 5]);
  });

  it('ignores a command from another frame or without the extension tag', async () => {
    const own = createFakeWindow();
    const iframe = createFakeWindow('http://localhost:4200/ad');
    createFakeHook(cartPrimitives(1)).installOn(own);
    start(own);
    own.receiveFrom(iframe, { source: EXTENSION_SOURCE, type: 'connect' });
    own.receiveFrom(own, { source: 'someone-else', type: 'connect' });
    own.receiveFrom(own, { type: 'connect' });
    await settle();
    expect(fromPage(own, 'snapshot')).toEqual([]);
  });

  it('stops reading on disconnect and starts over on a new connect', async () => {
    const own = createFakeWindow();
    const fake = createFakeHook(cartPrimitives(1));
    fake.installOn(own);
    start(own);
    postToPage(own, { type: 'connect' });
    await settle();
    expect(fake.listeners.size).toBe(1);

    postToPage(own, { type: 'disconnect' });
    await settle();
    expect(fake.listeners.size).toBe(0);
    fake.set(cartPrimitives(5), false);

    postToPage(own, { type: 'connect' });
    postToPage(own, { type: 'connect' });
    await settle();
    // One subscription however many connects, and a fresh full snapshot.
    expect(fake.listeners.size).toBe(1);
    expect(fromPage(own, 'snapshot').at(-1)?.['primitives']).toContainEqual(
      expect.objectContaining({ name: 'count', value: 5 }),
    );
    expect(fromPage(own, 'events')).toEqual([]);
  });

  it('survives a hook that throws while the application updates', async () => {
    const own = createFakeWindow();
    const fake = createFakeHook(cartPrimitives(1));
    fake.installOn(own);
    fake.hook.inspect = () => {
      throw new Error('mid-update');
    };
    start(own);
    postToPage(own, { type: 'connect' });
    await settle();
    expect(fromPage(own, 'snapshot')).toEqual([]);
  });
});
