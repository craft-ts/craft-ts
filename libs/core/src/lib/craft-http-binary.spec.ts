// @vitest-environment node
import { CraftTestBed } from './host/craft-test-bed';
import { craftUse } from './craft-use';
import { vi } from 'vitest';
import {
  CraftBinaryHttpClient,
  CraftHttpClient,
  craftHttpClient,
  response,
  responseArrayBuffer,
  responseBlob,
} from './craft-http-client';
import { craftService } from './craft-service';
import { craftExpose } from './craft-primitive-gen';

const bytes = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0xff]);
const calls: { url: string; init: RequestInit }[] = [];
let status = 200;
let body: BodyInit = bytes;

const { Files } = craftHttpClient({ name: 'Files', baseUrl: '/api' });

beforeEach(() => {
  CraftTestBed.resetTestingModule();
  CraftTestBed.configureTestingModule({});
  calls.length = 0;
  status = 200;
  body = bytes;
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    calls.push({ url: String(url), init });
    return new Response(body, {
      status,
      headers: { 'content-type': 'image/png' },
    });
  });
});
afterEach(() => vi.unstubAllGlobals());

const bytesOf = async (value: unknown) =>
  Array.from(
    new Uint8Array(
      value instanceof ArrayBuffer
        ? value
        : await (value as Blob).arrayBuffer(),
    ),
  );

describe('binary requests and responses', () => {
  it('sends a raw body with post and patch, without a JSON content type', async () => {
    const form = new FormData();
    form.append('photo', new Blob([bytes]));
    const { Upload } = craftService(
      { name: 'Upload', providedIn: 'global' },
      function* () {
        const post = yield* CraftBinaryHttpClient.post(({ response }) => ({
          url: '/a',
          payload: form,
          success: response<string>(),
        }));
        const patch = yield* CraftBinaryHttpClient.patch(({ response }) => ({
          url: '/b',
          payload: new Blob([bytes]),
          success: response<string>(),
        }));
        const named = yield* Files.postBinary(({ response }) => ({
          url: '/c',
          payload: form,
          success: response<string>(),
        }));
        const namedPatch = yield* Files.patchBinary(({ response }) => ({
          url: '/d',
          payload: form,
          success: response<string>(),
        }));
        yield* craftExpose('post', post);
        yield* craftExpose('patch', patch);
        yield* craftExpose('named', named);
        yield* craftExpose('namedPatch', namedPatch);
      },
    );

    await CraftTestBed.runInCraftContext(async () => {
      const api = craftUse(Upload());
      await api.post();
      await api.patch();
      await api.named();
      await api.namedPatch();
    });

    expect(calls.map(({ url, init }) => [url, init.method])).toEqual([
      ['/a', 'POST'],
      ['/b', 'PATCH'],
      ['/api/c', 'POST'],
      ['/api/d', 'PATCH'],
    ]);
    expect(calls[0]?.init.body).toBe(form);
    expect(calls[1]?.init.body).toBeInstanceOf(Blob);
    for (const { init } of calls) {
      expect(new Headers(init.headers).has('content-type')).toBe(false);
    }
  });

  it('reads the response as the request declares it', async () => {
    const { Download } = craftService(
      { name: 'Download', providedIn: 'global' },
      function* () {
        const blob = yield* CraftHttpClient.get(() => ({
          url: '/image',
          success: responseBlob(),
        }));
        const buffer = yield* CraftHttpClient.post(
          ({ responseArrayBuffer }) => ({
            url: '/render',
            payload: { id: 1 },
            success: responseArrayBuffer(),
          }),
        );
        yield* craftExpose('blob', blob);
        yield* craftExpose('buffer', buffer);
      },
    );

    await CraftTestBed.runInCraftContext(async () => {
      const api = craftUse(Download());
      const blob = await api.blob();
      const buffer = await api.buffer();

      expect(blob).toBeInstanceOf(Blob);
      expect((blob as Blob).type).toBe('image/png');
      expect(await bytesOf(blob)).toEqual(Array.from(bytes));
      expect(buffer).toBeInstanceOf(ArrayBuffer);
      expect(await bytesOf(buffer)).toEqual(Array.from(bytes));
    });
  });

  it('still parses the body of an error response', async () => {
    status = 404;
    body = JSON.stringify({ code: 'NOPE' });
    const { Download } = craftService(
      { name: 'Download', providedIn: 'global' },
      function* () {
        const blob = yield* CraftHttpClient.get(() => ({
          url: '/image',
          success: responseBlob(),
        }));
        yield* craftExpose('blob', blob);
      },
    );

    await CraftTestBed.runInCraftContext(async () => {
      const result = await craftUse(Download()).blob();
      expect(result).toMatchObject({
        _tag: 'HttpError',
        payload: { error: { status: 404, error: { code: 'NOPE' } } },
      });
    });
  });
});

describe('binary request types', () => {
  it('types the response and refuses a file nested in a JSON payload', () => {
    // Types only: never run.
    void function* <Data extends { name: string }>(data: Data) {
      const request = yield* CraftHttpClient.get(() => ({
        url: '/image',
        success: responseBlob(),
      }));
      expectTypeOf(request).returns.resolves.toExtend<
        Blob | { _tag: string }
      >();
      const raw = yield* CraftHttpClient.get(() => ({
        url: '/image',
        success: responseArrayBuffer(),
      }));
      expectTypeOf(raw).returns.resolves.toExtend<
        ArrayBuffer | { _tag: string }
      >();

      const file = new File([], 'a');
      // @ts-expect-error the file is sent as {}
      yield* CraftHttpClient.post(({ response }) => ({
        url: '/upload',
        payload: { file },
        success: response<string>(),
      }));
      // @ts-expect-error nested in a list
      yield* CraftHttpClient.patch(({ response }) => ({
        url: '/upload',
        payload: { items: [{ file }] },
        success: response<string>(),
      }));
      // @ts-expect-error a file that may be there
      yield* CraftHttpClient.put(({ response }) => ({
        url: '/upload',
        payload: { file: file as File | null },
        success: response<string>(),
      }));
      // @ts-expect-error request sends JSON too
      yield* CraftHttpClient.request(({ response }) => ({
        method: 'post',
        url: '/upload',
        payload: new FormData(),
        success: response<string>(),
      }));
      // @ts-expect-error and nested
      yield* Files.request(({ response }) => ({
        method: 'post',
        url: '/upload',
        payload: { file },
        success: response<string>(),
      }));

      // A generic payload and a request without one still compile.
      yield* CraftHttpClient.post(({ response }) => ({
        url: '/save',
        payload: { data, when: new Date(), ids: new Set<number>() },
        success: response<string>(),
      }));
      yield* CraftHttpClient.request(() => ({
        method: 'get',
        url: '/save',
        success: response<string>(),
      }));
    };
  });
});
