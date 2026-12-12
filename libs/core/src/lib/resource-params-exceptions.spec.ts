// A `params` or a `method` can fail two ways: by returning a `craftException`,
// or by delegating to a `craftGen` program that produces one — which throws
// through every generator above it. Both have to end on the resource's
// `exception`, in its types and when it runs. The second used to leave the
// primitive: reading the params or calling the method threw
// `CraftGenShortCircuit`.
import { describe, expect, expectTypeOf, it } from 'vitest';
import { asyncProcess } from './async-process';
import { craftException } from './craft-exception';
import { craftGen } from './craft-gen';
import { craftUse } from './craft-use';
import type { CraftInjector } from './host/craft-injector';
import { mutation } from './mutation';
import { query } from './query';
import {
  flushCraftTest,
  setupCraftServiceTest,
} from './setup-craft-service-test';

const boot = () => setupCraftServiceTest();
const settle = (injector: CraftInjector) => flushCraftTest(injector);

/** Fails with `NO_ID` when it is given nothing. */
const readId = craftGen(function* (id: string) {
  if (!id) return craftException({ _tag: 'NO_ID' });
  return id;
});

type CodeOf<Exception> = Exception extends { _tag: infer Code } ? Code : never;

describe('the exception of a program that params or method delegates to', () => {
  it('query: a generator params', async () => {
    const { injector } = boot();
    const user = injector.run(() =>
      craftUse(
        query('user', {
          params: function* () {
            return yield* readId('');
          },
          loader: function* ({ params }) {
            return { id: params };
          },
        }),
      ),
    );
    await settle(injector);

    const exception = craftUse(user.exception());
    expectTypeOf<CodeOf<typeof exception>>().toEqualTypeOf<'NO_ID'>();
    expect(exception?._tag).toBe('NO_ID');
    expect(exception?.scope).toBe('params');
    expect(craftUse(user.value())).toBeUndefined();
  });

  it('query: a craftGen program as params, with a generator loader', async () => {
    const { injector } = boot();
    const user = injector.run(() =>
      craftUse(
        query('user', {
          params: craftGen(function* () {
            return craftException({ _tag: 'NO_ID' });
          }),
          loader: function* ({ params }) {
            return { id: params };
          },
        }),
      ),
    );
    await settle(injector);

    const exception = craftUse(user.exception());
    expectTypeOf<CodeOf<typeof exception>>().toEqualTypeOf<'NO_ID'>();
    expect(exception?._tag).toBe('NO_ID');
  });

  it('query: a craftGen program as params, with an async loader', async () => {
    const { injector } = boot();
    const user = injector.run(() =>
      craftUse(
        query('user', {
          params: craftGen(function* () {
            return craftException({ _tag: 'NO_ID' });
          }),
          loader: async ({ params }) => ({ id: params }),
        }),
      ),
    );
    await settle(injector);

    const exception = craftUse(user.exception());
    expectTypeOf<CodeOf<typeof exception>>().toEqualTypeOf<'NO_ID'>();
    expect(exception?._tag).toBe('NO_ID');
  });

  it('query: a generator method', async () => {
    const { injector } = boot();
    const user = injector.run(() =>
      craftUse(
        query('user', {
          method: function* (id: string) {
            return yield* readId(id);
          },
          loader: function* ({ params }) {
            return { id: params };
          },
        }),
      ),
    );

    expect(() => user.call('')).not.toThrow();
    await settle(injector);

    const exception = craftUse(user.exception());
    expectTypeOf<CodeOf<typeof exception>>().toEqualTypeOf<'NO_ID'>();
    expect(exception?._tag).toBe('NO_ID');

    // The next call is a fresh start.
    user.call('7');
    await settle(injector);
    expect(craftUse(user.exception())).toBeUndefined();
    expect(craftUse(user.value())).toEqual({ id: '7' });
  });

  it('mutation: a generator method', async () => {
    const { injector } = boot();
    const rename = injector.run(() =>
      craftUse(
        mutation('rename', {
          method: function* (id: string) {
            return yield* readId(id);
          },
          loader: function* ({ params }) {
            return { id: params };
          },
        }),
      ),
    );

    expect(() => rename.mutate('')).not.toThrow();
    await settle(injector);

    const exception = craftUse(rename.exception());
    expectTypeOf<CodeOf<typeof exception>>().toEqualTypeOf<'NO_ID'>();
    expect(exception?._tag).toBe('NO_ID');
  });

  it('asyncProcess: a generator method', async () => {
    const { injector } = boot();
    const exportUser = injector.run(() =>
      craftUse(
        asyncProcess('exportUser', {
          method: function* (id: string) {
            return yield* readId(id);
          },
          loader: function* ({ params }) {
            return { id: params };
          },
        }),
      ),
    );

    expect(() => exportUser.method('')).not.toThrow();
    await settle(injector);

    const exception = craftUse(exportUser.exception());
    expectTypeOf<CodeOf<typeof exception>>().toEqualTypeOf<'NO_ID'>();
    expect(exception?._tag).toBe('NO_ID');
  });

  it('lets an error that is not a craft exception through', () => {
    const { injector } = boot();
    const user = injector.run(() =>
      craftUse(
        query('user', {
          method: function* (id: string) {
            if (!id) throw new Error('boom');
            return yield* readId(id);
          },
          loader: function* ({ params }) {
            return { id: params };
          },
        }),
      ),
    );

    expect(() => user.call('')).toThrow('boom');
  });
});
