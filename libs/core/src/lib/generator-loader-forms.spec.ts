// What the overloads written for a generator loader promise, checked where it
// happens: the schema stages still run, an identifier still makes a query by
// identifier, and the providers of the primitive still serve its loader.
import { describe, expect, expectTypeOf, it } from 'vitest';
import { asyncProcess } from './async-process';
import { craftException } from './craft-exception';
import { craftGen } from './craft-gen';
import { craftService } from './craft-service';
import { craftUse } from './craft-use';
import type { CraftInjector } from './host/craft-injector';
import { mutation } from './mutation';
import { query } from './query';
import {
  flushCraftTest,
  setupCraftServiceTest,
} from './setup-craft-service-test';
import { state } from './state';
import { withProviders } from './with-providers';

type TestSchema<Input, Output> = {
  '~standard': {
    version: 1;
    vendor: 'test';
    types: { input: Input; output: Output };
    validate: (
      value: unknown,
    ) =>
      | { value: Output; issues?: undefined }
      | { issues: readonly { message: string }[] };
  };
};

const schema = <Input, Output>(
  validate: TestSchema<Input, Output>['~standard']['validate'],
) =>
  ({
    '~standard': { version: 1, vendor: 'test', types: undefined, validate },
  }) as unknown as TestSchema<Input, Output>;

type User = { id: string; name: string };

/** Trims the id it is given. */
const idSchema = schema<string, string>((value) =>
  typeof value === 'string'
    ? { value: value.trim() }
    : { issues: [{ message: 'string expected' }] },
);
/** Accepts a user and upper-cases its name. */
const userSchema = schema<User, User>((value) =>
  value && typeof value === 'object' && 'name' in value
    ? {
        value: {
          ...(value as User),
          name: String(value.name).toUpperCase(),
        },
      }
    : { issues: [{ message: 'user expected' }] },
);

const loadUser = craftGen(function* (id: string) {
  if (id === 'nobody') return craftException({ _tag: 'NOT_FOUND' });
  return { id, name: 'Ada' } satisfies User;
});

const boot = () => setupCraftServiceTest();
const settle = (injector: CraftInjector) => flushCraftTest(injector);

describe('a generator loader with schema stages', () => {
  it('query: validates the method argument and the loader result', async () => {
    const { injector } = boot();
    const user = injector.run(() =>
      craftUse(
        query('user', {
          methodSchema: idSchema,
          loaderSchema: userSchema,
          paramsSchema: idSchema,
          method: (id) => id,
          loader: function* ({ params }) {
            return yield* loadUser(params);
          },
        }),
      ),
    );

    user.call('  1  ');
    await settle(injector);

    expect(craftUse(user.value())).toEqual({ id: '1', name: 'ADA' });
    expect(craftUse(user.hasSchema())).toBe(true);
    expectTypeOf(user.call).parameter(0).toEqualTypeOf<string>();
  });

  it('query: keeps the exception of the program the loader delegates to', async () => {
    const { injector } = boot();
    const user = injector.run(() =>
      craftUse(
        query('user', {
          methodSchema: idSchema,
          method: (id) => id,
          loader: function* ({ params }) {
            return yield* loadUser(params);
          },
        }),
      ),
    );

    user.call(' nobody ');
    await settle(injector);

    expect(craftUse(user.exception())?._tag).toBe('NOT_FOUND');
    expect(craftUse(user.value())).toBeUndefined();
  });

  it('query: keeps the exception the loader returns itself', async () => {
    const { injector } = boot();
    const user = injector.run(() =>
      craftUse(
        query('user', {
          params: () => '',
          loader: function* ({ params }) {
            if (!params) return craftException({ _tag: 'EMPTY_ID' });
            return { id: params, name: 'Ada' } satisfies User;
          },
        }),
      ),
    );

    await settle(injector);

    expect(craftUse(user.exception())?._tag).toBe('EMPTY_ID');
  });

  it('mutation: validates the method argument', async () => {
    const { injector } = boot();
    const rename = injector.run(() =>
      craftUse(
        mutation('rename', {
          methodSchema: idSchema,
          method: (id) => id,
          loader: function* ({ params }) {
            return yield* loadUser(params);
          },
        }),
      ),
    );

    rename.mutate('  7  ');
    await settle(injector);

    expect(craftUse(rename.value())).toEqual({ id: '7', name: 'Ada' });
  });

  it('asyncProcess: validates the loader result', async () => {
    const { injector } = boot();
    const exportUser = injector.run(() =>
      craftUse(
        asyncProcess('exportUser', {
          loaderSchema: userSchema,
          params: () => '3',
          loader: function* ({ params }) {
            return yield* loadUser(params);
          },
        }),
      ),
    );

    await settle(injector);

    expect(craftUse(exportUser.value())).toEqual({ id: '3', name: 'ADA' });
  });
});

describe('a generator loader that returns an exception itself', () => {
  const loadOrRefuse = function* ({ params }: { params: string }) {
    if (!params) return craftException({ _tag: 'EMPTY_ID' });
    return { id: params, name: 'Ada' } satisfies User;
  };

  it('mutation: keeps it on the mutation', async () => {
    const { injector } = boot();
    const rename = injector.run(() =>
      craftUse(
        mutation('rename', {
          method: (id: string) => id,
          loader: loadOrRefuse,
        }),
      ),
    );

    rename.mutate('');
    await settle(injector);
    expect(craftUse(rename.exception())?._tag).toBe('EMPTY_ID');

    rename.mutate('4');
    await settle(injector);
    expect(craftUse(rename.value())).toEqual({ id: '4', name: 'Ada' });
  });

  it('asyncProcess: keeps it on the process', async () => {
    const { injector } = boot();
    const exportUser = injector.run(() =>
      craftUse(
        asyncProcess('exportUser', {
          method: (id: string) => id,
          loader: function* ({ params }) {
            if (!params) return craftException({ _tag: 'EMPTY_ID' });
            return { id: params, name: 'Ada' } satisfies User;
          },
        }),
      ),
    );

    exportUser.method('');
    await settle(injector);
    expect(craftUse(exportUser.exception())?._tag).toBe('EMPTY_ID');
  });

  it('query by identifier: keeps it on the resource of that identifier', async () => {
    const { injector } = boot();
    const users = injector.run(() =>
      craftUse(
        query('users', {
          method: (id: string) => id,
          identifier: (id: string) => id || 'none',
          loader: loadOrRefuse,
        }),
      ),
    );

    users.call('');
    users.call('2');
    await settle(injector);
    expect(craftUse(users.select('none')!.exception())?._tag).toBe('EMPTY_ID');
    expect(craftUse(users.select('2')!.value())).toEqual({
      id: '2',
      name: 'Ada',
    });
  });
});

describe('a generator loader with an identifier', () => {
  it('query: loads one resource per identifier', async () => {
    const { injector } = boot();
    const users = injector.run(() =>
      craftUse(
        query('users', {
          method: (id: string) => id,
          identifier: (id: string) => id,
          loader: function* ({ params }) {
            return yield* loadUser(params);
          },
        }),
      ),
    );

    users.call('1');
    users.call('nobody');
    await settle(injector);

    expect(craftUse(users.select('1')!.value())).toEqual({
      id: '1',
      name: 'Ada',
    });
    expect(craftUse(users.select('nobody')!.exception())?._tag).toBe(
      'NOT_FOUND',
    );
  });
});

describe('a generator loader with the providers of its primitive', () => {
  it('query: resolves a service only the query provides', async () => {
    const { Greeting, provideGreeting } = craftService(
      { name: 'Greeting', providedIn: 'toProvide' },
      function* () {
        yield* state('text', 'Hello');
      },
    );

    // Nothing above the query provides Greeting.
    const { injector } = boot();
    const welcome = injector.run(() =>
      craftUse(
        query('welcome', {
          params: () => 'Ada',
          loader: function* ({ params }) {
            return { text: `${yield* Greeting.text()}, ${params}` };
          },
        }).pipe(withProviders(() => [provideGreeting()])),
      ),
    );

    await settle(injector);

    expect(craftUse(welcome.value())).toEqual({ text: 'Hello, Ada' });
  });
});
