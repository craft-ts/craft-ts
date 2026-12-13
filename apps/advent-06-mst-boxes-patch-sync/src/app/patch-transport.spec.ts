import { never, share } from '@craft-ts/stream';
import { afterEach, expect, it, vi } from 'vitest';
import { broadcastChannelTransport } from './patch-transport';

afterEach(() => vi.unstubAllGlobals());

it('opens one channel for the shared subscription, closes it with the last listener, and can reconnect', () => {
  const channels: ChannelProbe[] = [];
  class ChannelProbe extends EventTarget {
    readonly close = vi.fn();
    readonly name: string;
    constructor(name: string) {
      super();
      this.name = name;
      channels.push(this);
    }
  }
  vi.stubGlobal('BroadcastChannel', ChannelProbe);

  const received = broadcastChannelTransport('boxes')
    .link(never())
    .pipe(share());
  expect(channels).toHaveLength(0);
  const first = received.subscribe({ next: () => undefined });
  const second = received.subscribe({ next: () => undefined });
  expect(channels.map(({ name }) => name)).toEqual(['boxes']);

  first.unsubscribe();
  expect(channels[0].close).not.toHaveBeenCalled();
  second.unsubscribe();
  expect(channels[0].close).toHaveBeenCalledOnce();

  const reconnected = received.subscribe({ next: () => undefined });
  expect(channels.map(({ name }) => name)).toEqual(['boxes', 'boxes']);
  reconnected.unsubscribe();
  expect(channels[0].close).toHaveBeenCalledOnce();
  expect(channels[1].close).toHaveBeenCalledOnce();
});
