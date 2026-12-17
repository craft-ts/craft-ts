import { describe, expect, it, vi } from 'vitest';
import { Effect } from 'effect';
import { createServer } from './server';
import { portableServerFunction } from './portable-server-function';
import { craftMiddleware } from './server-function-middleware';
import type { StandardSchemaV1 } from './standard-schema';

const textSchema: StandardSchemaV1<
  { readonly value: string },
  { readonly value: string }
> = {
  '~standard': {
    version: 1,
    vendor: 'portable-test',
    types: undefined,
    validate(value) {
      return typeof value === 'object' && value !== null && 'value' in value
        ? { value: value as { readonly value: string } }
        : { issues: [{ message: 'value expected' }] };
    },
  },
};

describe('portable server-function programs', () => {
  it('keeps the opaque program until the adapter executes it', async () => {
    const fn = portableServerFunction('portable.promise', textSchema, {
      exposure: 'client',
    })
      .handler(async ({ input }) => `${input.value}:ok`)
      .exposeErrors({});
    const server = createServer({
      functions: [fn],
      execute: (program) => program,
    });

    await expect(
      server.invoke('portable.promise', { value: 'ada' }),
    ).resolves.toBe('ada:ok');
  });
});

describe('portable server function and Effect middleware', () => {
  const effectMiddleware = craftMiddleware('portable.effect-middleware').server(
    () => Effect.succeed({ value: 'MW-VALUE', context: { x: 1 } }),
  );

  // Le défaut d'origine : `.use(...)` compilait, puis `invoke` rendait la valeur
  // du middleware (`{ value: 'MW-VALUE', context: { x: 1 } }`) à la place du
  // résultat du handler, parce que le moteur portable appelle `run({ next })` et
  // qu'un middleware Effect n'appelle jamais `next`.
  it('never answers with the middleware value instead of the handler result', async () => {
    const handler = vi.fn(async () => 'handler-result');
    const attempt = async () => {
      const fn = portableServerFunction('portable.effect-use', textSchema, {
        exposure: 'client',
      })
        // @ts-expect-error an Effect middleware cannot be used on a portable function
        .use(effectMiddleware)
        .handler(handler)
        .exposeErrors({});
      const server = createServer({ functions: [fn], execute: (p) => p });
      return server.invoke('portable.effect-use', { value: 'ada' });
    };

    await expect(attempt()).rejects.toThrow(
      /Effect middleware.*never calls next.*\.pipe\(serverLayer.*serverFunction\(/s,
    );
    expect(handler).not.toHaveBeenCalled();
  });
});
