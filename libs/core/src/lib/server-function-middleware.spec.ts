import { describe, expect, it } from 'vitest';
import { craftException } from './craft-exception';
import { craftHandshake } from './craft-handshake';
import {
  craftRequestContext,
  readCraftRequestContext,
} from './craft-request-context';
import { createServer } from './server';
import {
  clientContext,
  craftMiddleware,
  flattenMiddlewares,
  type AnyCraftMiddleware,
} from './server-function-middleware';
import { serverFunction } from './server-function';
import type { StandardSchemaV1 } from './standard-schema';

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
      return value !== null &&
        typeof value === 'object' &&
        typeof (value as Record<string, unknown>)[key] === 'string'
        ? {
            value: {
              [key]: (value as Record<Key, string>)[key],
            } as Record<Key, string>,
          }
        : { issues: [{ message: `Expected a string field: ${key}` }] };
    },
  },
});

const inputSchema = stringFieldSchema('filter');
const claimedHandshake = craftHandshake(
  'test.claimed-user',
  stringFieldSchema('userId'),
);
const claimedUserContext = craftRequestContext(claimedHandshake);
const adminRequired = (payload: { authenticatedUserId: string }) =>
  craftException({ _tag: 'AdminRequired', scope: 'ServerFunction' }, payload);

describe('generator server middleware', () => {
  it('resolves dependencies and memoizes a yielded middleware', async () => {
    const trace: string[] = [];
    const token = {};
    const adminOnly = craftMiddleware('test.admin-only').server(
      ({ resolve }) => {
        const currentUser = resolve(token) as {
          readonly id: string;
          readonly role: 'admin' | 'member';
        };
        trace.push('admin');
        if (currentUser.role !== 'admin')
          return adminRequired({ authenticatedUserId: currentUser.id });
        return {
          value: currentUser,
          context: { authenticatedUser: currentUser },
        };
      },
    );
    const matchingUser = craftMiddleware('test.matching-user')
      .pipe(adminOnly, clientContext(claimedHandshake))
      .server(({ requestContext }) =>
        (function* () {
          const admin = (yield* adminOnly) as {
            readonly id: string;
            readonly role: 'admin' | 'member';
          };
          const claimed = readCraftRequestContext(
            requestContext,
            claimedUserContext,
          );
          trace.push(`match:${claimed.userId}`);
          if (claimed.userId !== admin.id)
            throw new Error('claimed user mismatch');
          return { value: admin };
        })(),
      );
    const audited = craftMiddleware('test.audit')
      .pipe(matchingUser)
      .server(() =>
        (function* () {
          const user = yield* matchingUser;
          trace.push(`audit:${user.id}`);
          return { value: user, context: { auditId: 'audit-1' } };
        })(),
      );
    const fn = serverFunction('test.users', inputSchema, { exposure: 'client' })
      .use(audited)
      .handler(({ context }) =>
        (function* () {
          const user = yield* matchingUser;
          trace.push(`handler:${user.id}`);
          return `${context.auditId}/${user.id}`;
        })(),
      )
      .exposeErrors({
        AdminRequired: (payload: { authenticatedUserId: string }) => ({
          code: 'ADMIN_REQUIRED',
          status: 403,
          payload,
        }),
      });
    const server = createServer({
      functions: [fn],
      runtime: {
        resolve: <Value>() => ({ id: 'u-1', role: 'admin' }) as Value,
      },
    });

    await expect(
      server.invoke('test.users', { filter: 'ada' }, { userId: 'u-1' }),
    ).resolves.toBe('audit-1/u-1');
    expect(trace).toEqual(['admin', 'match:u-1', 'audit:u-1', 'handler:u-1']);
  });

  it('projects a typed Craft exception returned by a middleware', async () => {
    const gate = craftMiddleware('test.gate').server(() =>
      (function* () {
        return adminRequired({ authenticatedUserId: 'u-1' });
      })(),
    );
    const fn = serverFunction('test.denied', inputSchema, {
      exposure: 'client',
    })
      .use(gate)
      .handler(() => 'unreachable')
      .exposeErrors({
        AdminRequired: ({ authenticatedUserId }) => ({
          code: 'DENIED',
          payload: { authenticatedUserId },
        }),
      });
    const server = createServer({ functions: [fn] });
    await expect(
      server.invoke('test.denied', { filter: 'x' }),
    ).rejects.toMatchObject({ _tag: 'AdminRequired' });
  });

  it('rejects duplicate implementations and a true dependency cycle', async () => {
    const first = craftMiddleware('test.duplicate').server(() => ({
      value: 1,
    }));
    const other = craftMiddleware('test.duplicate').server(() => ({
      value: 2,
    }));
    expect(() => flattenMiddlewares([first, other])).toThrow(
      'Duplicate middleware id "test.duplicate"',
    );
    const self: AnyCraftMiddleware = craftMiddleware('test.self').server(() =>
      (function* () {
        return yield* self;
      })(),
    );
    const fn = serverFunction('test.cycle', inputSchema)
      .use(self)
      .handler(() => 'unreachable')
      .exposeErrors({});
    await expect(
      createServer({ functions: [], internalFunctions: [fn] }).invoke(
        'test.cycle',
        { filter: 'x' },
      ),
    ).rejects.toThrow('Cyclic middleware execution involving "test.self".');
  });
});
