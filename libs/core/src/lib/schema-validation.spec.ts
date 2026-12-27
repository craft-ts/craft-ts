import {
  computed,
  ResourceStreamItem,
  Signal,
  signal,
} from './host/craft-compat';
import { vi } from 'vitest';
import { asyncProcess } from './async-process';
import { craftMethod } from './craft-method';
import { craftService } from './craft-service';
import { craftUse } from './craft-use';
import { mutation } from './mutation';
import { query } from './query';
import { state } from './state';
import { provideCraftSchemaValidationPolicy } from './schema-validation';
import type { YieldableReactiveValue } from './reactive-read';
import {
  flushCraftTest,
  setupCraftServiceTest,
} from './setup-craft-service-test';
import type { CraftInjector } from './host/craft-injector';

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

describe('Standard Schema validation', () => {
  beforeEach(() => vi.useRealTimers());

  const boot = () => setupCraftServiceTest();
  const settle = (injector: CraftInjector) => flushCraftTest(injector);

  it('validates and transforms state values', () => {
    const numberSchema = schema<unknown, number>((value) =>
      typeof value === 'number'
        ? { value: value * 2 }
        : { issues: [{ message: 'number expected' }] },
    );

    const { injector } = boot();
    const value = injector.run(() =>
      craftUse(
        state('value', {
          $self: 2,
          schema: numberSchema,
        }),
      ),
    );

    expect(craftUse(value())).toBe(4);
    expect(craftUse(value.hasSchema())).toBe(true);
    expectTypeOf(value.hasSchema).toMatchTypeOf<YieldableReactiveValue<true>>();
  });

  it('specializes hasSchema to false without a schema', () => {
    const { injector } = boot();
    const value = injector.run(() => craftUse(state('value', 1)));

    expect(
      craftUse(
        (value as typeof value & { hasSchema: Signal<false> }).hasSchema(),
      ),
    ).toBe(false);
  });

  it('uses the schema output type for state values', () => {
    const labelSchema = schema<number, string>((value) =>
      typeof value === 'number'
        ? { value: `value-${value}` }
        : { issues: [{ message: 'number expected' }] },
    );

    const { injector } = boot();
    const label = injector.run(() =>
      craftUse(
        state('label', {
          $self: 1,
          schema: labelSchema,
        }),
      ),
    );

    expect(craftUse(label())).toBe('value-1');
    expectTypeOf(label).toMatchTypeOf<Signal<string>>();
  });

  it('keeps the last valid state and exposes the parse exception', () => {
    const numberSchema = schema<number, number>((value) =>
      typeof value === 'number' && value >= 0
        ? { value }
        : { issues: [{ message: 'positive number expected' }] },
    );
    const source = signal(1);

    const { injector } = boot();
    const value = injector.run(() =>
      craftUse(
        state('value', {
          $self: source,
          schema: numberSchema,
        }),
      ),
    );

    expect(craftUse(value())).toBe(1);
    source.set(-1);

    expect(craftUse(value())).toBe(1);
    expect(craftUse(value.exceptions()).parse.state?._tag).toBe(
      'SCHEMA_VALIDATION_ERROR',
    );
  });

  it('validates the writes of a state insertion and keeps the parse exception', () => {
    const numberSchema = schema<number, number>((value) =>
      typeof value === 'number' && value >= 0
        ? { value }
        : { issues: [{ message: 'positive number expected' }] },
    );

    const { injector } = boot();
    const value = injector.run(() =>
      craftUse(
        state('value', { $self: 1, schema: numberSchema }, function* ({ set }) {
          yield* craftMethod('write', (next: number) => set(next));
        }),
      ),
    );

    craftUse(value.write(-1));
    expect(craftUse(value())).toBe(1);
    expect(craftUse(value.hasException())).toBe(true);
    expect(craftUse(value.exceptions()).parse.state?._tag).toBe(
      'SCHEMA_VALIDATION_ERROR',
    );

    craftUse(value.write(2));
    expect(craftUse(value())).toBe(2);
    expect(craftUse(value.hasException())).toBe(false);
  });

  it('validates a query method argument and passes its output to the method', async () => {
    const inputSchema = schema<string, string>((value) =>
      typeof value === 'string'
        ? { value: value.trim() }
        : { issues: [{ message: 'string expected' }] },
    );

    const { injector } = boot();
    const search = injector.run(() =>
      craftUse(
        query('search', {
          methodSchema: inputSchema,
          method: (input) => ({ term: input }),
          loader: async ({ params }) => [params.term],
        }),
      ),
    );

    search.call('  craft  ');
    await settle(injector);

    expect(craftUse(search.value())).toEqual(['craft']);
    expect(craftUse(search.hasSchema())).toBe(true);
    expectTypeOf(search.hasSchema).toMatchTypeOf<
      YieldableReactiveValue<true>
    >();
    expectTypeOf(search.call).parameter(0).toEqualTypeOf<string>();
  });

  it('validates reactive query params independently', async () => {
    const paramsSchema = schema<{ page: number }, { page: number }>((value) =>
      value && typeof value === 'object' && 'page' in value
        ? { value: { page: Number(value.page) } }
        : { issues: [{ message: 'params expected' }] },
    );

    const { injector } = boot();
    const products = injector.run(() =>
      craftUse(
        query('products', {
          paramsSchema,
          params: () => ({ page: 2 }),
          loader: async ({ params }) => [params.page],
        }),
      ),
    );

    await settle(injector);

    expect(craftUse(products.value())).toEqual([2]);
  });

  it('validates loader results and local resource writes independently', async () => {
    const resultSchema = schema<unknown, string[]>((value) =>
      Array.isArray(value) && value.every((item) => typeof item === 'string')
        ? { value }
        : { issues: [{ message: 'string array expected' }] },
    );

    const { injector } = boot();
    const products = injector.run(() =>
      craftUse(
        query('products', {
          loaderSchema: resultSchema,
          method: (term: string) => term,
          loader: async () => ['server'],
        }),
      ),
    );

    products.call('craft');
    await settle(injector);
    const writableProducts = products as typeof products & {
      set(value: string[]): void;
    };
    writableProducts.set(['local']);
    expect(craftUse(products.value())).toEqual(['local']);

    writableProducts.set([123] as unknown as string[]);
    expect(craftUse(products.value())).toEqual(['local']);
    const parseExceptions = products.exceptions as unknown as Signal<{
      parse: { loader?: { payload: { value: unknown } } };
    }>;
    expect(craftUse(parseExceptions()).parse.loader?.payload.value).toEqual([
      123,
    ]);
  });

  it('validates stream values and keeps the stream reactive', async () => {
    const values = signal<ResourceStreamItem<string[]>>({ value: ['first'] });
    const resultSchema = schema<unknown, string[]>((value) =>
      Array.isArray(value) && value.every((item) => typeof item === 'string')
        ? { value }
        : { issues: [{ message: 'string array expected' }] },
    );

    const { injector } = boot();
    const live = injector.run(() =>
      craftUse(
        query('live', {
          loaderSchema: resultSchema,
          method: (channel: string) => channel,
          stream: async () => values,
        }),
      ),
    );

    live.call('craft');
    await settle(injector);
    expect(craftUse(live.value())).toEqual(['first']);

    values.set({ value: ['second'] });
    await settle(injector);
    expect(craftUse(live.value())).toEqual(['second']);
  });

  it('validates resources with identifiers', async () => {
    const resultSchema = schema<unknown, { id: string }>((value) =>
      value && typeof value === 'object' && 'id' in value
        ? { value: { id: String(value.id) } }
        : { issues: [{ message: 'resource expected' }] },
    );

    const { injector } = boot();
    const users = injector.run(() =>
      craftUse(
        query('users', {
          loaderSchema: resultSchema,
          method: (id: string) => id,
          identifier: (id: string) => id,
          loader: async ({ params }) => ({ id: params }),
        }),
      ),
    );

    users.call('user-1');
    await settle(injector);

    const usersWithSelect = users as typeof users & {
      select(
        id: string,
      ): { value: Signal<{ id: string } | undefined> } | undefined;
    };
    expect(craftUse(usersWithSelect.select('user-1')?.value())).toEqual({
      id: 'user-1',
    });
  });

  it('validates mutation method arguments', async () => {
    const inputSchema = schema<{ id: string }, { id: string }>((value) =>
      value && typeof value === 'object' && 'id' in value
        ? { value: { id: String(value.id) } }
        : { issues: [{ message: 'input expected' }] },
    );

    const { injector } = boot();
    const save = injector.run(() =>
      craftUse(
        mutation('save', {
          methodSchema: inputSchema,
          method: (input) => input,
          loader: async ({ params }) => params.id,
        }),
      ),
    );

    save.mutate({ id: 'user-1' });
    await settle(injector);

    expect(craftUse(save.value())).toBe('user-1');
  });

  it('validates asyncProcess method arguments', async () => {
    const inputSchema = schema<string, string>((value) =>
      typeof value === 'string'
        ? { value: value.trim() }
        : { issues: [{ message: 'string expected' }] },
    );

    const { injector } = boot();
    const load = injector.run(() =>
      craftUse(
        asyncProcess('load', {
          methodSchema: inputSchema,
          method: (input) => input,
          loader: async ({ params }) => params.toUpperCase(),
        }),
      ),
    );

    load.method(' craft ');
    await settle(injector);

    expect(craftUse(load.value())).toBe('CRAFT');
    expect(craftUse(load.hasSchema())).toBe(true);
    expectTypeOf(load.hasSchema).toMatchTypeOf<YieldableReactiveValue<true>>();
  });

  it('reports a refusal under both the parse stage and its public scope, then lifts it', async () => {
    const term = schema<string, string>((value) =>
      value === 'ok' || value === 'fine'
        ? { value }
        : { issues: [{ message: 'refused' }] },
    );

    const { injector } = boot();
    const search = injector.run(() =>
      craftUse(
        mutation('search', {
          methodSchema: term,
          method: (input) => input,
          loader: async ({ params }) => params,
        }),
      ),
    );

    // Not part of the public type of this overload: read it as the other
    // parse tests of this file do.
    const parseStage = () =>
      craftUse(
        (
          search.exceptions as unknown as Signal<{
            parse: { method?: { scope: string } };
          }>
        )(),
      ).parse;

    search.mutate('no');
    await settle(injector);

    const refused = craftUse(search.exceptions());
    expect(refused.params?._tag).toBe('SCHEMA_VALIDATION_ERROR');
    expect(refused.params?.scope).toBe('params');
    expect(parseStage().method?.scope).toBe('parse');
    expectTypeOf(refused.params?._tag).toEqualTypeOf<
      'SCHEMA_VALIDATION_ERROR' | undefined
    >();

    search.mutate('ok');
    await settle(injector);

    const accepted = craftUse(search.exceptions());
    expect(accepted.params).toBeUndefined();
    expect(parseStage().method).toBeUndefined();
  });

  it('reports a refused stream item and lifts it with the next accepted one', async () => {
    const values = signal<ResourceStreamItem<string>>({ value: 'ok' });
    const term = schema<unknown, string>((value) =>
      value === 'ok' || value === 'fine'
        ? { value }
        : { issues: [{ message: 'refused' }] },
    );

    const { injector } = boot();
    const live = injector.run(() =>
      craftUse(
        mutation('live', {
          loaderSchema: term,
          method: (channel: string) => channel,
          stream: async () => values,
        }),
      ),
    );

    live.mutate('craft');
    await settle(injector);
    expect(craftUse(live.value())).toBe('ok');

    values.set({ value: 'no' });
    await settle(injector);
    expect(craftUse(live.value())).toBe('ok');
    expect(craftUse(live.exceptions()).loader?.scope).toBe('loader');

    values.set({ value: 'fine' });
    await settle(injector);
    expect(craftUse(live.value())).toBe('fine');
    expect(craftUse(live.exceptions()).loader).toBeUndefined();
  });

  it('allows a local policy to accept invalid values', () => {
    const numberSchema = schema<number, number>(() => ({
      issues: [{ message: 'always invalid' }],
    }));
    const { injector } = boot();
    const value = injector.run(() =>
      craftUse(
        state('value', {
          $self: 1,
          schema: numberSchema,
          schemaValidationPolicy: () => ({ action: 'accept' }),
        }),
      ),
    );

    expect(craftUse(value())).toBe(1);
  });

  it('uses the injected policy and exposes the full validation context', () => {
    const contexts: Array<{
      primitive: string;
      name: string;
      stage: string;
      operation: string;
    }> = [];
    const numberSchema = schema<number, number>(() => ({
      issues: [{ message: 'always invalid' }],
    }));

    const { SchemaHost } = craftService(
      { name: 'SchemaHost', providedIn: 'global' },
      function* () {
        // Nothing to expose.
      },
    );
    const { injector } = setupCraftServiceTest(
      SchemaHost,
      {},
      {
        providers: [
          provideCraftSchemaValidationPolicy((context) => {
            contexts.push({
              primitive: context.primitive,
              name: context.name,
              stage: context.stage,
              operation: context.operation,
            });
            return { action: 'reject' };
          }),
        ],
      },
    );

    injector.run(() =>
      craftUse(
        state('value', {
          $self: 1,
          schema: numberSchema,
        }),
      ),
    );

    expect(contexts).toContainEqual({
      primitive: 'state',
      name: 'value',
      stage: 'state',
      operation: 'initial',
    });
  });

  it('keeps derived state reactive under schema validation', () => {
    const source = signal(2);
    const numberSchema = schema<number, number>((value) =>
      typeof value === 'number' && value >= 0
        ? { value }
        : { issues: [{ message: 'non-negative number expected' }] },
    );

    const { injector } = boot();
    const total = injector.run(() =>
      craftUse(
        state('total', {
          $self: computed(() => source() * 2),
          schema: numberSchema,
        }),
      ),
    );

    expect(craftUse(total())).toBe(4);
    source.set(3);
    expect(craftUse(total())).toBe(6);
  });

  it.each(['development', 'production'])(
    'refuses an invalid value by default in %s',
    (mode) => {
      vi.stubEnv('NODE_ENV', mode);
      try {
        const positive = schema<number, number>((value) =>
          typeof value === 'number' && value >= 0
            ? { value }
            : { issues: [{ message: 'positive number expected' }] },
        );
        const source = signal(1);
        const { injector } = boot();
        const total = injector.run(() =>
          craftUse(
            state('total', {
              $self: computed(() => source()),
              schema: positive,
            }),
          ),
        );
        expect(craftUse(total())).toBe(1);

        source.set(-1);

        expect(craftUse(total())).toBe(1);
        expect(craftUse(total.exceptions()).parse.state?._tag).toBe(
          'SCHEMA_VALIDATION_ERROR',
        );
      } finally {
        vi.unstubAllEnvs();
      }
    },
  );
});
