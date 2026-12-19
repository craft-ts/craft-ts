import { describe, expect, expectTypeOf, it } from 'vitest';
import type { Server } from './server';
import {
  createEngineFixture,
  createEngineServer,
  SECRET,
  database,
  type Pause,
} from './server-function-engine.fixture';

/**
 * Characterization of the server middleware engine, written before it is
 * rewritten. Every assertion goes through `createServer` — `handle` for what a
 * browser sees, `invoke` for what a caller in the same process sees — so the
 * same file must pass, untouched, on the next engine. The only code that names
 * the engine is `server-function-engine.fixture.ts`.
 *
 * Already pinned elsewhere, and not repeated here:
 * - `server-function-middleware.spec.ts`: `yield*` hands back the business
 *   value; a middleware yielded after it was `.use`d runs once; a failing
 *   middleware short-circuits before the handler; `flattenMiddlewares` rejects
 *   two implementations of one id.
 * - `demo-with-server-function.spec.ts`: a forged request without client
 *   context is refused with its own code.
 * - `security-runtime.spec.ts`: an untagged `throw` in a handler is hidden.
 */

type Deferred = {
  readonly promise: Promise<void>;
  readonly resolve: () => void;
};

function deferred(): Deferred {
  let resolve: () => void = () => undefined;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

/**
 * Order is controlled by hand, never by a timer: a body that reaches
 * `pause(who, point)` stays suspended until the test calls `release`, and
 * `release` itself waits for the body to get there.
 */
function createPauses() {
  const slots = new Map<string, { reached: Deferred; released: Deferred }>();
  const slot = (who: string, point: string) => {
    const key = `${who}/${point}`;
    let found = slots.get(key);
    if (!found) {
      found = { reached: deferred(), released: deferred() };
      slots.set(key, found);
    }
    return found;
  };
  const pause: Pause = (who, point) => {
    const { reached, released } = slot(who, point);
    reached.resolve();
    return released.promise;
  };
  return {
    pause,
    /** Waits until the body is suspended there, then lets it go on. */
    async release(who: string, point: string) {
      const { reached, released } = slot(who, point);
      await reached.promise;
      released.resolve();
    },
    /** Lets a body through before it even gets there. */
    open(who: string, point: string) {
      slot(who, point).released.resolve();
    },
  };
}

/** For the bodies that never wait. */
const immediate: Pause = async () => undefined;

const GENERIC_FAILURE = {
  error: {
    code: 'CRAFT_SERVER_FUNCTION_INTERNAL',
    message: 'The server function failed.',
  },
};

function post(server: Server, body: unknown): Promise<Response> {
  return server.handle(
    new Request('https://craft.test/__server-functions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  );
}

/** Every way two sequences of steps can be interleaved, order kept in each. */
function interleavings<Step>(
  first: readonly Step[],
  second: readonly Step[],
): readonly (readonly [0 | 1, Step])[][] {
  if (first.length === 0) return [second.map((step) => [1, step] as const)];
  if (second.length === 0) return [first.map((step) => [0, step] as const)];
  return [
    ...interleavings(first.slice(1), second).map((rest) => [
      [0, first[0]] as const,
      ...rest,
    ]),
    ...interleavings(first, second.slice(1)).map((rest) => [
      [1, second[0]] as const,
      ...rest,
    ]),
  ];
}

describe('server middleware engine: two requests at once', () => {
  // 13. The most important one: what a request reads after it waited must be
  // what it read before, whatever the other one did meanwhile.
  it('never mixes the handshake, the context or the middleware value of two interleaved requests', async () => {
    const identities = ['ada', 'grace'] as const;
    const steps = ['start', 'middleware', 'handler'] as const;
    const orders = interleavings(steps, steps);
    expect(orders).toHaveLength(20);

    for (const order of orders) {
      const label = order
        .map(([who, step]) => `${identities[who]}:${step}`)
        .join(' ');
      const pauses = createPauses();
      const fixture = createEngineFixture(pauses.pause);
      const server = createEngineServer([fixture.isolation.exposeErrors({})]);

      const responses: Promise<Response>[] = [];
      for (const [who, step] of order) {
        const identity = identities[who];
        if (step === 'start') {
          responses[who] = post(server, {
            id: 'engine.isolation',
            input: { tag: `request-${identity}` },
            context: { userId: identity },
          });
        } else {
          await pauses.release(identity, step);
        }
      }

      for (const [index, identity] of identities.entries()) {
        const response = await responses[index];
        expect(response.status, label).toBe(200);
        expect(await response.json(), label).toEqual({
          tag: `request-${identity}`,
          handshakeBefore: identity,
          handshakeAfter: identity,
          contextBefore: identity,
          contextAfter: identity,
          middleware: { before: identity, after: identity },
        });
      }
    }
  });
});

describe('server middleware engine: what a handler and a middleware receive', () => {
  // 1. Three channels that must stay apart: the business value `yield*` hands
  // back, the context a middleware publishes, and the context the handler sees.
  it('hands the value to whoever yields the middleware and the published context to the handler, apart', async () => {
    const fixture = createEngineFixture(immediate);
    const server = createEngineServer([fixture.channels.exposeErrors({})]);

    const response = await post(server, {
      id: 'engine.channels',
      input: { tag: 'x' },
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      // `yield*` rewards the value, never the `{ value, context }` envelope.
      yielded: {
        publisher: 'MW-VALUE',
        overrider: 'OVERRIDER-VALUE',
        valueOnly: 'VALUE-ONLY',
      },
      // The context holds what was published, in declared order: the last
      // writer of a key wins, and a middleware with no context adds nothing.
      context: { fromPublisher: 1, shared: 'overrider' },
    });
  });
});

describe('server middleware engine: client context and handshakes', () => {
  // 2. A declared handshake is validated, then read as what the schema made of
  // it. (A request with no context at all is also pinned, on the demo, by
  // `demo-with-server-function.spec.ts`; it is repeated here for this chain.)
  it('hands a declared handshake to the middleware and the handler, validated', async () => {
    const fixture = createEngineFixture(immediate);
    const server = createEngineServer([fixture.handshake.exposeErrors({})]);

    const response = await post(server, {
      id: 'engine.handshake',
      input: { tag: 'x' },
      // `isAdmin` is not part of the agreement: the schema drops it.
      context: { userId: 'ada', isAdmin: true },
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      fromHandler: { userId: 'ada' },
      fromMiddleware: { userId: 'ada' },
    });
  });

  it.each([
    ['absent', undefined, /CRAFT_SERVER_FUNCTION_CLIENT_CONTEXT_INVALID/],
    ['not an object', 'ada', /CRAFT_SERVER_FUNCTION_CLIENT_CONTEXT_INVALID/],
    [
      'of the wrong shape',
      { userId: 42 },
      /CRAFT_SERVER_FUNCTION_CLIENT_CONTEXT_INVALID.*handshake "engine\.claimed-user"/s,
    ],
  ])(
    'refuses a declared handshake that is %s, before any body runs',
    async (_name, context, message) => {
      const fixture = createEngineFixture(immediate);
      const server = createEngineServer([fixture.handshake.exposeErrors({})]);

      const response = await post(server, {
        id: 'engine.handshake',
        input: { tag: 'x' },
        ...(context === undefined ? {} : { context }),
      });

      expect(response.status).toBe(400);
      const body = (await response.json()) as { error: { message: string } };
      expect(body.error.message).toMatch(message);
      expect(fixture.trace).toEqual([]);
    },
  );

  // 3. Reading a handshake that no middleware declared. The message is not
  // pinned: only that it is refused, that the handler never runs, and that the
  // browser learns nothing.
  it('refuses to read a handshake nothing declared', async () => {
    const fixture = createEngineFixture(immediate);
    const server = createEngineServer([
      fixture.undeclaredHandshake.exposeErrors({}),
    ]);

    await expect(
      server.invoke('engine.undeclared-handshake', { tag: 'x' }),
    ).rejects.toThrow();
    expect(fixture.trace).toEqual(['undeclared-reader']);

    const response = await post(server, {
      id: 'engine.undeclared-handshake',
      input: { tag: 'x' },
      context: { userId: 'ada' },
    });
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual(GENERIC_FAILURE);
  });
});

describe('server middleware engine: the chain', () => {
  // 4. Nothing declares a cycle (a dependency list is fixed before the
  // middleware that holds it exists), so the only cycle is the one two bodies
  // make by yielding each other.
  it('refuses two middleware that wait for each other, and never reaches the handler', async () => {
    const fixture = createEngineFixture(immediate);
    const server = createEngineServer([fixture.cyclic.exposeErrors({})]);

    await expect(server.invoke('engine.cyclic', { tag: 'x' })).rejects.toThrow(
      /cyclic/i,
    );
    expect(fixture.trace).toEqual(['cycle-a', 'cycle-b']);
  });

  // 5. A middleware two others depend on runs once, before both.
  it('runs the middleware shared by a diamond once, before the two that depend on it', async () => {
    const fixture = createEngineFixture(immediate);
    const server = createEngineServer([fixture.diamond.exposeErrors({})]);

    const response = await post(server, {
      id: 'engine.diamond',
      input: { tag: 'x' },
    });

    expect(await response.json()).toBe('shared-value');
    expect(fixture.trace).toEqual([
      'shared',
      'left:shared-value',
      'right:shared-value',
      'top:left-value+right-value',
      'handler',
    ]);
  });

  // 6. The same instance given twice, or given and then reached as a dependency.
  it('runs an instance given to .use more than once only once', async () => {
    const fixture = createEngineFixture(immediate);
    const server = createEngineServer([fixture.sameTwice.exposeErrors({})]);

    const response = await post(server, {
      id: 'engine.same-twice',
      input: { tag: 'x' },
    });

    expect(await response.json()).toBe('shared-value');
    expect(fixture.trace).toEqual(['shared', 'left:shared-value', 'handler']);
  });

  // 12. Two implementations of one id: refused when the function is declared.
  // (`flattenMiddlewares` itself is pinned by `server-function-middleware.spec.ts`.)
  it.each(['declareTwinsDirectly', 'declareTwinsThroughDependencies'] as const)(
    'refuses two different middleware with one id when the function is declared (%s)',
    (declare) => {
      const fixture = createEngineFixture(immediate);
      expect(() => fixture[declare]()).toThrow(
        /Duplicate middleware id "engine\.twin"/,
      );
    },
  );

  // 11. A dependency asked of a runtime that was never given one.
  it('says which function asked for a dependency when the server has no runtime', async () => {
    const fixture = createEngineFixture(immediate);
    const bare = createEngineServer([fixture.needsRuntime.exposeErrors({})]);

    await expect(
      bare.invoke('engine.needs-runtime', { tag: 'x' }),
    ).rejects.toThrow(/"engine\.needs-runtime".*DI.*resolver/s);
    expect(fixture.trace).toEqual([]);

    // The same function, with a runtime, hands the dependency to the middleware.
    const provided = createEngineServer(
      [fixture.needsRuntime.exposeErrors({})],
      {
        runtime: {
          resolve: (token) =>
            (token === database ? 'resolved' : undefined) as never,
        },
      },
    );
    await expect(
      provided.invoke('engine.needs-runtime', { tag: 'x' }),
    ).resolves.toBeUndefined();
    expect(fixture.trace).toEqual(['handler']);
  });
});

describe('server middleware engine: failures', () => {
  // 7. A tagged failure of a middleware, projected by `exposeErrors`.
  it('projects a tagged failure of a middleware through exposeErrors, and runs nothing after it', async () => {
    const fixture = createEngineFixture(immediate);
    const received: unknown[] = [];
    const server = createEngineServer([
      fixture.middlewareFails.exposeErrors({
        AdminRequired: (payload) => {
          received.push(payload);
          return {
            code: 'ADMIN_REQUIRED',
            status: 403,
            payload: { authenticatedUserId: payload.authenticatedUserId },
          };
        },
      }),
    ]);

    const response = await post(server, {
      id: 'engine.middleware-fails',
      input: { tag: 'x' },
    });

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: {
        _tag: 'AdminRequired',
        code: 'ADMIN_REQUIRED',
        message: 'The request could not be completed.',
        authenticatedUserId: 'u-9',
      },
    });
    // The callback sees the failure's own fields; the response carries only
    // what the callback chose to return.
    expect(received).toEqual([
      expect.objectContaining({
        authenticatedUserId: 'u-9',
        internalNote: 'row 42 of the users table',
      }),
    ]);
    expect(fixture.trace).toEqual(['admin-gate']);
  });

  // 8. A tagged failure of the handler, once the middleware all succeeded.
  it('projects a tagged failure of the handler after its middleware succeeded', async () => {
    const fixture = createEngineFixture(immediate);
    const server = createEngineServer([
      fixture.handlerFails.exposeErrors({
        ItemMissing: ({ itemId }) => ({
          code: 'ITEM_MISSING',
          status: 404,
          message: `No item ${itemId}.`,
          payload: { itemId },
        }),
      }),
    ]);

    const response = await post(server, {
      id: 'engine.handler-fails',
      input: { tag: 'x' },
    });

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({
      error: {
        _tag: 'ItemMissing',
        code: 'ITEM_MISSING',
        message: 'No item i-1.',
        itemId: 'i-1',
      },
    });
    expect(fixture.trace).toEqual(['first', 'second', 'handler']);
  });

  // 9. Whatever an untagged failure carries, the browser gets none of it.
  describe.each(['sync', 'late', 'rejected'] as const)(
    'a middleware that fails with an untagged error (%s)',
    (kind) => {
      it('answers a generic 500 and repeats nothing of the original message', async () => {
        const fixture = createEngineFixture(immediate);
        const server = createEngineServer([
          fixture.explodes[kind].exposeErrors({}),
        ]);

        const response = await post(server, {
          id: `engine.explodes-${kind}`,
          input: { tag: 'x' },
        });

        expect(response.status).toBe(500);
        const text = await response.text();
        expect(JSON.parse(text)).toEqual(GENERIC_FAILURE);
        expect(text).not.toContain(SECRET);
        expect(text).not.toContain('hunter2');
        expect(fixture.trace).toEqual([]);
      });

      it('still rejects the caller who is in the same process', async () => {
        const fixture = createEngineFixture(immediate);
        const server = createEngineServer([
          fixture.explodes[kind].exposeErrors({}),
        ]);

        await expect(
          server.invoke(`engine.explodes-${kind}`, { tag: 'x' }),
        ).rejects.toThrow();
      });
    },
  );

  // 10. A cycle is the application's mistake, not the browser's business.
  it('answers a generic 500 for a cycle, and never names it to the browser', async () => {
    const fixture = createEngineFixture(immediate);
    const server = createEngineServer([fixture.cyclic.exposeErrors({})]);

    const response = await post(server, {
      id: 'engine.cyclic',
      input: { tag: 'x' },
    });

    expect(response.status).toBe(500);
    const text = await response.text();
    expect(JSON.parse(text)).toEqual(GENERIC_FAILURE);
    expect(text).not.toMatch(/cycl/i);
    expect(text).not.toContain('engine.cycle');
  });
});

describe('server middleware engine: the same middleware asked several times at once', () => {
  // 15. Two requests ask a middleware that is still suspended for the other.
  it.each([
    ['declared with .use', 'engine.declared-slow', 'declaredSlow'],
    ['yielded without .use', 'engine.lazy-slow', 'lazySlow'],
  ] as const)(
    'is no cycle when two requests ask for a middleware %s',
    async (_name, id, key) => {
      const pauses = createPauses();
      const fixture = createEngineFixture(pauses.pause);
      const server = createEngineServer([fixture[key].exposeErrors({})]);

      const a = post(server, { id, input: { tag: 'a' } });
      const b = post(server, { id, input: { tag: 'b' } });
      await pauses.release('a', 'slow');
      await pauses.release('b', 'slow');

      for (const [response, tag] of [
        [await a, 'a'],
        [await b, 'b'],
      ] as const) {
        expect(response.status).toBe(200);
        expect(await response.json()).toBe(`slow-for-${tag}`);
      }
    },
  );

  // 14. One request, two reads of the same suspended middleware. First the
  // control, which works: the reads follow one another.
  it('runs a middleware once when one request reads it twice in a row', async () => {
    const pauses = createPauses();
    const fixture = createEngineFixture(pauses.pause);
    const server = createEngineServer([
      fixture.sequentialReads.exposeErrors({}),
    ]);
    pauses.open('one', 'slow');

    await expect(
      server.invoke('engine.sequential-reads', { tag: 'one' }),
    ).resolves.toEqual({ once: 'slow-for-one', twice: 'slow-for-one' });
    expect(fixture.trace.filter((name) => name === 'slow:one')).toHaveLength(1);
  });

  // 14. KNOWN DEFECT, pinned as a failing test on purpose. Today the second read
  // finds the first one still running and dies with `Cyclic middleware
  // execution`, though nothing waits on anything. The rewrite of the engine
  // must make this test pass: when it does, Vitest reports it as unexpectedly
  // passing, and `it.fails` must become `it`.
  it.fails(
    'lets two overlapping reads of one request share one run of the middleware',
    async () => {
      const pauses = createPauses();
      const fixture = createEngineFixture(pauses.pause);
      const server = createEngineServer([
        fixture.concurrentReads.exposeErrors({}),
      ]);
      pauses.open('one', 'slow');

      await expect(
        server.invoke('engine.concurrent-reads', { tag: 'one' }),
      ).resolves.toEqual({ once: 'slow-for-one', twice: 'slow-for-one' });
      expect(fixture.trace.filter((name) => name === 'slow:one')).toHaveLength(
        1,
      );
    },
  );

  // Measured, not assumed: yielding a middleware needs a chain to run it in,
  // and a function with no `.use(...)` at all has none. The types do not say
  // so, and the message is the engine's own (not pinned): only that the call is
  // refused. A rewrite that makes this work is free to turn this test around.
  it('refuses a handler that yields a middleware when the function has no chain', async () => {
    const pauses = createPauses();
    const fixture = createEngineFixture(pauses.pause);
    const server = createEngineServer([
      fixture.readsWithoutChain.exposeErrors({}),
    ]);
    pauses.open('one', 'slow');

    await expect(
      server.invoke('engine.reads-without-chain', { tag: 'one' }),
    ).rejects.toThrow();
  });
});

describe('server middleware engine: exposeErrors types', () => {
  // 16. The policy has to name every failure the chain can raise, the
  // middleware's as much as the handler's, and nothing else.
  it('asks for the failures of the whole chain and refuses a key nothing raises', () => {
    const { bothFail } = createEngineFixture(immediate);

    bothFail.exposeErrors({
      AdminRequired: (payload) => {
        expectTypeOf(payload.authenticatedUserId).toEqualTypeOf<string>();
        expectTypeOf(payload.internalNote).toEqualTypeOf<string>();
        return { code: 'ADMIN_REQUIRED' };
      },
      ItemMissing: (payload) => {
        expectTypeOf(payload.itemId).toEqualTypeOf<string>();
        return { code: 'ITEM_MISSING' };
      },
    });

    // @ts-expect-error the failure of the handler is missing.
    bothFail.exposeErrors({
      AdminRequired: () => ({ code: 'ADMIN_REQUIRED' }),
    });
    // @ts-expect-error the failure of the middleware is missing.
    bothFail.exposeErrors({ ItemMissing: () => ({ code: 'ITEM_MISSING' }) });
    bothFail.exposeErrors({
      AdminRequired: () => ({ code: 'ADMIN_REQUIRED' }),
      ItemMissing: () => ({ code: 'ITEM_MISSING' }),
      // @ts-expect-error nothing in the chain fails with this tag.
      NoSuchFailure: () => ({ code: 'NO_SUCH_FAILURE' }),
    });
  });
});
