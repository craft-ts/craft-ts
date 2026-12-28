import {
  afterEach,
  beforeEach,
  describe,
  expect,
  expectTypeOf,
  it,
  vi,
} from 'vitest';
import {
  asyncProcess,
  CraftHttpClient,
  craftAwait,
  craftException,
  craftMethod,
  craftSignal,
  craftUse,
  mutation,
  query,
  response,
} from '../index';
import { CraftTestBed } from '../testing';

// A loader that returns an HTTP request behaves like one that wraps it in
// `craftAwait` first. The Oxlint rule `no-redundant-craft-await` rests on this.

type Sent = {
  signal: AbortSignal | null | undefined;
  respond: (body: unknown, status?: number) => void;
  drop: () => void;
};

const sent: Sent[] = [];

beforeEach(() => {
  sent.length = 0;
  vi.stubGlobal('fetch', (_url: string, init?: RequestInit) => {
    const signal = init?.signal;
    if (signal?.aborted) return Promise.reject(signal.reason);
    return new Promise<Response>((resolve, reject) => {
      signal?.addEventListener('abort', () => reject(signal.reason));
      sent.push({
        signal,
        respond: (body, status = 200) =>
          resolve(new Response(JSON.stringify(body), { status })),
        drop: () => reject(new TypeError('fetch failed')),
      });
    });
  });
});
afterEach(() => {
  CraftTestBed.resetTestingModule();
  vi.unstubAllGlobals();
});

const sentCount = (count: number) =>
  vi.waitFor(() => expect(sent).toHaveLength(count));
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

function* request(id: number) {
  return yield* CraftHttpClient.get(() => ({
    url: `https://shop.test/users/${id}`,
    success: response<{ id: number }>(),
    exceptions: [
      function* ({ status }) {
        return (yield* status()) === 409
          ? craftException({ _tag: 'REFUSED' })
          : undefined;
      },
    ],
  }));
}

const loaders = {
  direct: function* ({ params }: { params: number }) {
    return yield* request(params);
  },
  wrapped: function* ({ params }: { params: number }) {
    return yield* craftAwait(yield* request(params));
  },
};

type Form = keyof typeof loaders;

/** The same reads for the three primitives, whatever each one exposes. */
type Resource = {
  status: () => unknown;
  value: () => unknown;
  hasException: () => unknown;
  exceptions: () => unknown;
  error: () => unknown;
};

type Run = {
  ref: Resource;
  /** Starts the next load, which supersedes the one in flight. */
  next: () => void;
  cancel?: () => void;
};

const primitives: Record<string, (form: Form) => Run> = {
  query: (form) => {
    const id = craftSignal(1);
    const ref = craftUse(
      query(
        'comparedQuery',
        { params: id, loader: loaders[form] },
        function* ({ cancelLoading }) {
          yield* craftMethod('cancel', () => cancelLoading());
        },
      ),
    );
    return {
      ref: ref as unknown as Resource,
      next: () => id.set(2),
      cancel: () => craftUse(ref.cancel()),
    };
  },
  mutation: (form) => {
    const ref = craftUse(
      mutation('comparedMutation', {
        method: (id: number) => id,
        loader: loaders[form],
      }),
    );
    craftUse(ref.mutate(1));
    return {
      ref: ref as unknown as Resource,
      next: () => craftUse(ref.mutate(2)),
    };
  },
  asyncProcess: (form) => {
    const ref = craftUse(
      asyncProcess('comparedProcess', {
        method: (id: number) => id,
        loader: loaders[form],
      }),
    );
    craftUse(ref.method(1));
    return {
      ref: ref as unknown as Resource,
      next: () => craftUse(ref.method(2)),
    };
  },
};

function read(run: () => unknown) {
  try {
    return craftUse(run() as never) as unknown;
  } catch (error) {
    return { threw: String(error) };
  }
}

const observe = ({ ref }: Run) => ({
  status: read(() => ref.status()),
  value: read(() => ref.value()),
  hasException: read(() => ref.hasException()),
  exceptions: read(() => ref.exceptions()),
  error: read(() => ref.error()),
  aborted: sent.map(({ signal }) => signal?.aborted),
});

const scenarios: Record<string, (run: Run) => Promise<void>> = {
  'a value': async () => sent[0].respond({ id: 1 }),
  'an HTTP 422': async () => sent[0].respond({ message: 'no' }, 422),
  'a declared exception': async () => sent[0].respond({}, 409),
  'a network failure': async () => sent[0].drop(),
  'a superseded load': async (run) => {
    run.next();
    await sentCount(2);
    await settle();
    sent[0].respond({ id: 1 });
    sent[1].respond({ id: 2 });
  },
  'a destroyed owner': async () => {
    CraftTestBed.resetTestingModule();
  },
};

async function outcome(
  primitive: string,
  form: Form,
  act: (run: Run) => Promise<void>,
) {
  CraftTestBed.resetTestingModule();
  sent.length = 0;
  const run = CraftTestBed.runInCraftContext(() => primitives[primitive](form));
  await sentCount(1);
  await act(run);
  await settle();
  return observe(run);
}

describe.each(Object.keys(primitives))('%s', (primitive) => {
  it.each(Object.entries(scenarios))('%s: same outcome', async (name, act) => {
    const direct = await outcome(primitive, 'direct', act);
    const wrapped = await outcome(primitive, 'wrapped', act);
    expect(wrapped).toEqual(direct);
  });
});

it('query, cancelLoading(): same outcome', async () => {
  const cancel = async (run: Run) => run.cancel?.();
  expect(await outcome('query', 'wrapped', cancel)).toEqual(
    await outcome('query', 'direct', cancel),
  );
});

it('gives the resource the same value type', () => {
  const typed = () => {
    const direct = craftUse(
      query('directTyped', { params: () => 1, loader: loaders.direct }),
    );
    const wrapped = craftUse(
      query('wrappedTyped', { params: () => 1, loader: loaders.wrapped }),
    );
    expectTypeOf(craftUse(direct.value())).toEqualTypeOf(
      craftUse(wrapped.value()),
    );
  };
  expect(typed).toBeTypeOf('function');
});
