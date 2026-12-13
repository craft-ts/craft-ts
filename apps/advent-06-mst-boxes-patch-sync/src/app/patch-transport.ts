/**
 * Upstream `server.js` + `new WebSocket("ws://localhost:5001")`: a relay that
 * forwards each message to every other connection, never back to its sender.
 *
 * The port keeps that contract as an abstract service, so the app and the
 * tests choose the wire. A wire links the patches this client produces to the
 * patches the others produced: `link(outgoing)` sends every outgoing batch
 * while it is subscribed, and emits every incoming one.
 *
 * The app uses a `BroadcastChannel`: it reaches every other tab of the same
 * origin and, like the relay, does not deliver a message to the instance that
 * posted it. No server is needed.
 */
import { abstract, craftService } from '@craft-ts/core';
import {
  defer,
  filter,
  finalize,
  fromEvent,
  ignoreElements,
  map,
  merge,
  tap,
  type CraftStream,
} from '@craft-ts/stream';
import { isJsonPatchList, type JsonPatch } from './json-patch';

export type PatchBatch = readonly JsonPatch[];

export type PatchTransportApi = {
  /**
   * Upstream `socket.send` for each `outgoing` batch, and `socket.onmessage`
   * for what comes back.
   */
  readonly link: <Y>(
    outgoing: CraftStream<PatchBatch, Y>,
  ) => CraftStream<PatchBatch, Y>;
};

export const { PatchTransport, providePatchTransport } = craftService(
  { name: 'PatchTransport', providedIn: 'abstract' },
  abstract<PatchTransportApi>(),
);

/** The shared subscription owns the channel, not the service factory. */
export function broadcastChannelTransport(name: string): PatchTransportApi {
  return {
    link: (outgoing) =>
      defer(() => {
        const channel = new BroadcastChannel(name);
        return merge(
          fromEvent<MessageEvent<unknown>>(channel, 'message').pipe(
            map((event) => event.data),
            filter(isJsonPatchList),
          ),
          outgoing.pipe(
            tap((patches) => channel.postMessage(patches)),
            ignoreElements(),
          ),
        ).pipe(finalize(() => channel.close()));
      }),
  };
}
