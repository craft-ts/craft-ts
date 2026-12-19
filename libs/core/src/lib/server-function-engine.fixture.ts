import { craftException } from './craft-exception';
import { readCraftRequestContext } from './craft-request-context';
import { craftHandshake } from './craft-handshake';
import { craftRequestContext } from './craft-request-context';
import { createServer, type Server } from './server';
import type { ServerFunctionDependency } from './client-di-requirement';
import {
  clientContext,
  craftMiddleware,
  type AnyCraftMiddleware,
} from './server-function-middleware';
import { serverFunction } from './server-function';
import type { StandardSchemaV1 } from './standard-schema';

/**
 * The middleware engine, as the characterization spec sees it.
 *
 * The fixture uses the same generator and Promise vocabulary as the public API. The spec only builds
 * servers out of these definitions and asserts what `createServer` answers.
 * Rewriting the engine means rewriting this file; the spec must stay as it is.
 */

/** Suspends the caller until the test releases `point` for `who`. */
export type Pause = (who: string, point: string) => Promise<void>;

const stringFieldSchema = <const Key extends string>(
  key: Key,
): StandardSchemaV1<Record<Key, string>> => ({
  '~standard': {
    version: 1,
    vendor: 'craft-test',
    types: {
      input: {} as Record<Key, string>,
      output: {} as Record<Key, string>,
    },
    validate(value) {
      if (
        value !== null &&
        typeof value === 'object' &&
        typeof (value as Record<string, unknown>)[key] === 'string'
      ) {
        return {
          value: { [key]: (value as Record<Key, string>)[key] } as Record<
            Key,
            string
          >,
        };
      }
      return { issues: [{ message: `Expected a string field: ${key}` }] };
    },
  },
});

const textSchema = stringFieldSchema('tag');

/** What a browser claims about itself; validated before anything reads it. */
export const claimedUser = craftHandshake(
  'engine.claimed-user',
  stringFieldSchema('userId'),
);
const ClaimedUserContext = craftRequestContext(claimedUser);

export type AdminRequired = ReturnType<typeof adminRequired>;
const adminRequired = (payload: {
  authenticatedUserId: string;
  internalNote: string;
}) =>
  craftException({ _tag: 'AdminRequired', scope: 'ServerFunction' }, payload);

export type ItemMissing = ReturnType<typeof itemMissing>;
const itemMissing = (payload: { itemId: string }) =>
  craftException({ _tag: 'ItemMissing', scope: 'ServerFunction' }, payload);

/** A token the server runtime resolves; see `needsRuntime`. */
export const database: ServerFunctionDependency<string> = {};

/** The secret an untagged failure carries, which no response may repeat. */
export const SECRET = 'SECRET-hunter2-postgres://admin@db';

/** The async adapter for generator and promise handlers. */
export function execute(value: unknown): unknown {
  return value;
}

export function createEngineServer(
  functions: Parameters<typeof createServer>[0]['functions'],
  options: Omit<
    Parameters<typeof createServer>[0],
    'functions' | 'execute' | 'runtimeOptions'
  > = {},
): Server {
  return createServer({
    ...options,
    functions,
    execute,
    // The defaults of the registry, spelled out for `require-server-function-timeout`.
    runtimeOptions: { timeoutMs: 10_000, maxBodyBytes: 1_000_000 },
  });
}

export function createEngineFixture(pause: Pause) {
  /** Every body that runs, in the order it ran. */
  const trace: string[] = [];

  /**
   * Two identities share every definition below. Each body reads the browser's
   * handshake, the context its middleware published and the middleware value,
   * pauses, and reads all three again: whatever another request did in the
   * meantime must not show.
   */
  const identity = craftMiddleware('engine.identity')
    .pipe(clientContext(claimedUser))
    .server(({ requestContext }) =>
      (function* () {
        const before = readCraftRequestContext(
          requestContext,
          ClaimedUserContext,
        );
        yield Promise.resolve().then(() => pause(before.userId, 'middleware'));
        const after = readCraftRequestContext(
          requestContext,
          ClaimedUserContext,
        );
        return {
          value: { before: before.userId, after: after.userId },
          context: { who: before.userId },
        };
      })(),
    );

  const isolation = serverFunction('engine.isolation', textSchema, {
    exposure: 'client',
  })
    .use(identity)
    .handler(({ input, context, requestContext }) =>
      (function* () {
        const handshakeBefore = readCraftRequestContext(
          requestContext,
          ClaimedUserContext,
        );
        const contextBefore = context.who;
        yield Promise.resolve().then(() =>
          pause(handshakeBefore.userId, 'handler'),
        );
        const handshakeAfter = readCraftRequestContext(
          requestContext,
          ClaimedUserContext,
        );
        const middleware = yield* identity;
        return {
          tag: input.tag,
          handshakeBefore: handshakeBefore.userId,
          handshakeAfter: handshakeAfter.userId,
          contextBefore,
          contextAfter: context.who,
          middleware,
        };
      })(),
    );

  /** One body per line: the order in which they ran is what the spec reads. */
  const step = (name: string) => void trace.push(name);

  const definition = (id: string) =>
    serverFunction(id, textSchema, { exposure: 'client' });

  // --- the three channels: value, published context, handler context --------
  const publisher = craftMiddleware('engine.publisher').server(() => ({
    value: 'MW-VALUE',
    context: { fromPublisher: 1, shared: 'publisher' },
  }));
  const overrider = craftMiddleware('engine.overrider').server(() => ({
    value: 'OVERRIDER-VALUE',
    context: { shared: 'overrider' },
  }));
  const valueOnly = craftMiddleware('engine.value-only').server(() => ({
    value: 'VALUE-ONLY',
  }));
  const channels = definition('engine.channels')
    .use(publisher)
    .use(overrider)
    .use(valueOnly)
    .handler(({ context }) =>
      (function* () {
        const yielded = {
          publisher: yield* publisher,
          overrider: yield* overrider,
          valueOnly: yield* valueOnly,
        };
        return { yielded, context };
      })(),
    );

  // --- a handshake, declared by a middleware ---------------------------------
  const handshakeReader = craftMiddleware('engine.handshake-reader')
    .pipe(clientContext(claimedUser))
    .server(({ requestContext }) =>
      (function* () {
        step('handshake-reader');
        return {
          value: readCraftRequestContext(requestContext, ClaimedUserContext),
        };
      })(),
    );
  const handshake = definition('engine.handshake')
    .use(handshakeReader)
    .handler(({ requestContext }) =>
      (function* () {
        step('handler');
        return {
          fromHandler: readCraftRequestContext(
            requestContext,
            ClaimedUserContext,
          ),
          fromMiddleware: yield* handshakeReader,
        };
      })(),
    );

  // --- a handshake nobody declared -------------------------------------------
  const undeclaredReader = craftMiddleware('engine.undeclared-reader').server(
    ({ requestContext }) =>
      (function* () {
        step('undeclared-reader');
        return {
          value: readCraftRequestContext(requestContext, ClaimedUserContext),
        };
      })(),
  );
  const undeclaredHandshake = definition('engine.undeclared-handshake')
    .use(undeclaredReader)
    .handler(() => step('handler'));

  // --- dependencies: a diamond, and one instance given twice -----------------
  const shared = craftMiddleware('engine.shared').server(() =>
    (function* () {
      step('shared');
      return { value: 'shared-value' };
    })(),
  );
  const left = craftMiddleware('engine.left')
    .pipe(shared)
    .server(() =>
      (function* () {
        step(`left:${yield* shared}`);
        return { value: 'left-value' };
      })(),
    );
  const right = craftMiddleware('engine.right')
    .pipe(shared)
    .server(() =>
      (function* () {
        step(`right:${yield* shared}`);
        return { value: 'right-value' };
      })(),
    );
  const top = craftMiddleware('engine.top')
    .pipe(left, right)
    .server(() =>
      (function* () {
        step(`top:${yield* left}+${yield* right}`);
        return { value: 'top-value' };
      })(),
    );
  const diamond = definition('engine.diamond')
    .use(top)
    .handler(() =>
      (function* () {
        step('handler');
        return yield* shared;
      })(),
    );
  const sameTwice = definition('engine.same-twice')
    .use(shared)
    .use(shared)
    .use(left)
    .handler(() =>
      (function* () {
        step('handler');
        return yield* shared;
      })(),
    );

  // --- tagged failures --------------------------------------------------------
  const adminGate = craftMiddleware('engine.admin-gate').server(() =>
    (function* () {
      step('admin-gate');
      return adminRequired({
        authenticatedUserId: 'u-9',
        internalNote: 'row 42 of the users table',
      });
    })(),
  );
  const middlewareFails = definition('engine.middleware-fails')
    .use(adminGate)
    .handler(() => step('handler'));

  const first = craftMiddleware('engine.first').server(() =>
    (function* () {
      step('first');
      return { value: 1 };
    })(),
  );
  const second = craftMiddleware('engine.second').server(() =>
    (function* () {
      step('second');
      return { value: 2 };
    })(),
  );
  const handlerFails = definition('engine.handler-fails')
    .use(first)
    .use(second)
    .handler(() =>
      (function* () {
        step('handler');
        return itemMissing({ itemId: 'i-1' });
      })(),
    );
  /** Fails in the chain *and* in the handler: the types read both. */
  const bothFail = definition('engine.both-fail')
    .use(adminGate)
    .handler(() => itemMissing({ itemId: 'i-2' }));

  // --- untagged failures ------------------------------------------------------
  const explosive = (id: string, run: () => unknown) =>
    definition(`engine.explodes-${id}`)
      .use(craftMiddleware(`engine.explodes-${id}`).server(run))
      .handler(() => step('handler'));
  const explodes = {
    sync: explosive('sync', () => {
      throw new Error(SECRET);
    }),
    late: explosive('late', () =>
      (function* () {
        yield Promise.resolve().then(() => Promise.resolve());
        throw new Error(SECRET);
      })(),
    ),
    rejected: explosive('rejected', () =>
      Promise.resolve().then(() => Promise.reject(new Error(SECRET))),
    ),
  };

  // --- a middleware that waits for another that waits for it -----------------
  const cycleA: AnyCraftMiddleware = craftMiddleware('engine.cycle-a').server(
    () =>
      (function* () {
        step('cycle-a');
        return { value: yield* cycleB };
      })(),
  );
  const cycleB: AnyCraftMiddleware = craftMiddleware('engine.cycle-b').server(
    () =>
      (function* () {
        step('cycle-b');
        return { value: yield* cycleA };
      })(),
  );
  const cyclic = definition('engine.cyclic')
    .use(cycleA)
    .handler(() => step('handler'));

  // --- a dependency the server runtime has to provide ------------------------
  const needsRuntime = definition('engine.needs-runtime')
    .use(
      craftMiddleware('engine.needs-runtime').server(({ resolve }) => ({
        value: resolve(database),
      })),
    )
    .handler(() => step('handler'));

  // --- two implementations of one id -----------------------------------------
  const twin = (label: string) =>
    craftMiddleware('engine.twin').server(() => ({ value: label }));
  const declareTwinsDirectly = () =>
    definition('engine.twins-direct')
      .use(twin('one'))
      .use(twin('two'))
      .handler(() => step('handler'));
  const declareTwinsThroughDependencies = () =>
    definition('engine.twins-nested')
      .use(
        craftMiddleware('engine.twin-host-one')
          .pipe(twin('one'))
          .server(() => ({ value: 1 })),
      )
      .use(
        craftMiddleware('engine.twin-host-two')
          .pipe(twin('two'))
          .server(() => ({ value: 2 })),
      )
      .handler(() => step('handler'));

  // --- a middleware that suspends, requested twice ---------------------------
  const slow = craftMiddleware('engine.slow')
    .input(textSchema)
    .server(({ input }) =>
      (function* () {
        step(`slow:${input.tag}`);
        yield Promise.resolve().then(() => pause(input.tag, 'slow'));
        return { value: `slow-for-${input.tag}` };
      })(),
    );
  const readSlow = () =>
    (function* () {
      return yield* slow;
    })();
  const declaredSlow = definition('engine.declared-slow')
    .use(slow)
    .handler(() => readSlow());
  const lazySlow = definition('engine.lazy-slow')
    .use(first)
    .handler(() => readSlow());
  /** No `.use(...)` at all: there is no chain, yet the handler yields one. */
  const readsWithoutChain = definition('engine.reads-without-chain').handler(
    () => readSlow(),
  );
  const sequentialReads = definition('engine.sequential-reads')
    .use(first)
    .handler(() =>
      (function* () {
        const once = yield* slow;
        const twice = yield* slow;
        return { once, twice };
      })(),
    );
  const concurrentReads = definition('engine.concurrent-reads')
    .use(first)
    .handler(({ runMiddleware }) =>
      Promise.all([runMiddleware(slow), runMiddleware(slow)]).then(
        ([once, twice]) => ({ once, twice }),
      ),
    );

  return {
    trace,
    isolation,
    channels,
    handshake,
    undeclaredHandshake,
    diamond,
    sameTwice,
    middlewareFails,
    handlerFails,
    bothFail,
    explodes,
    cyclic,
    needsRuntime,
    declareTwinsDirectly,
    declareTwinsThroughDependencies,
    declaredSlow,
    lazySlow,
    readsWithoutChain,
    sequentialReads,
    concurrentReads,
  };
}
