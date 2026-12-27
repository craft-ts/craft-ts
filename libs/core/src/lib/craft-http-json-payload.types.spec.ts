import { describe, it } from 'vitest';
import { CraftHttpClient, craftHttpClient } from './craft-http-client';

declare const form: FormData;
declare const blob: Blob;
declare const buffer: ArrayBuffer;
declare const search: URLSearchParams;
declare const maybeForm: FormData | null;
declare const stream: ReadableStream<Uint8Array>;
declare const anything: any;
declare const unknownBody: unknown;

const { Named } = craftHttpClient({ name: 'Named', baseUrl: '/api' });

describe('a JSON payload', () => {
  it('refuses a binary body', () => {
    // Types only: never run.
    void function* () {
      // @ts-expect-error FormData is sent as {}
      yield* CraftHttpClient.post(({ response }) => ({
        url: '/upload',
        payload: form,
        success: response<string>(),
      }));
      // @ts-expect-error Blob is sent as {}
      yield* CraftHttpClient.put(({ response }) => ({
        url: '/upload',
        payload: blob,
        success: response<string>(),
      }));
      // @ts-expect-error ArrayBuffer is sent as {}
      yield* CraftHttpClient.patch(({ response }) => ({
        url: '/upload',
        payload: buffer,
        success: response<string>(),
      }));
      // @ts-expect-error URLSearchParams is sent as {}
      yield* CraftHttpClient.post(({ response }) => ({
        url: '/upload',
        payload: search,
        success: response<string>(),
      }));
      // @ts-expect-error it may be a FormData
      yield* CraftHttpClient.post(({ response }) => ({
        url: '/upload',
        payload: maybeForm,
        success: response<string>(),
      }));
      // @ts-expect-error a stream is sent as {}
      yield* Named.post(({ response }) => ({
        url: '/upload',
        payload: stream,
        success: response<string>(),
      }));
    };
  });

  it('accepts what JSON can carry, and the binary client', () => {
    void function* <Data extends { name: string }>(data: Data) {
      for (const payload of [anything, unknownBody, null]) {
        yield* CraftHttpClient.post(({ response }) => ({
          url: '/save',
          payload,
          success: response<string>(),
        }));
      }
      yield* CraftHttpClient.post(({ response }) => ({
        url: '/save',
        payload: {},
        success: response<string>(),
      }));
      yield* CraftHttpClient.post(({ response }) => ({
        url: '/save',
        payload: { when: new Date(), tags: ['a'], bytes: 3 },
        success: response<string>(),
      }));
      // A helper generic over its data still compiles.
      yield* CraftHttpClient.post(({ response }) => ({
        url: '/save',
        payload: data,
        success: response<string>(),
      }));
      yield* Named.putBinary(({ response }) => ({
        url: '/upload',
        payload: blob,
        success: response<string>(),
      }));
    };
  });
});
