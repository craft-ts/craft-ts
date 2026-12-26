import { describe, expectTypeOf, it } from 'vitest';
import { serverFunction, type ServerFunctionInput } from './server-function';
import { createServerFunctionFactory } from './server-function';
import {
  serverFunctionContract,
  type ServerFunctionContractInput,
} from './server-function-contract';
import { createServerFunctionClient } from './server-function-client';
import { fileField, type ServerFunctionFile } from './server-function-files';
import { portableServerFunction } from './portable-server-function';
import type { StandardSchemaV1 } from './standard-schema';

// Des valeurs réelles : les déclarations ci-dessous s’exécutent aussi.
const schema: StandardSchemaV1<{ name: string }, { name: string }> = {
  '~standard': {
    version: 1,
    vendor: 'types-test',
    validate: (value) => ({ value: value as { name: string } }),
  },
};
declare const file: File;

const declaration = {
  photo: fileField({ maxBytes: 10 }),
  scan: fileField({ maxBytes: 10, optional: true }),
  album: fileField({ maxBytes: 10, multiple: true, maxFiles: 3 }),
};

const addPhoto = serverFunction('animals.add', schema, {
  exposure: 'client',
  files: declaration,
})
  .handler(({ input, files }) => {
    expectTypeOf(input).toEqualTypeOf<{ name: string }>();
    expectTypeOf(files.photo).toEqualTypeOf<ServerFunctionFile>();
    expectTypeOf(files.scan).toEqualTypeOf<ServerFunctionFile | undefined>();
    expectTypeOf(files.album).toEqualTypeOf<readonly ServerFunctionFile[]>();
    // @ts-expect-error no such file is declared.
    files.other;
    return 'ok';
  })
  .exposeErrors({});

const plain = serverFunction('animals.list', schema, { exposure: 'client' })
  .handler((context) => {
    // @ts-expect-error a function without files has no `files`.
    context.files;
    return 'ok';
  })
  .exposeErrors({});

const contract = serverFunctionContract({
  id: 'animals.contract',
  input: schema,
  exposure: 'client',
  files: { photo: fileField({ maxBytes: 10 }) },
});

describe('server function files: types', () => {
  it('adds the declared files to what the caller sends', () => {
    type Input = ServerFunctionInput<typeof addPhoto>;
    expectTypeOf<Input['name']>().toEqualTypeOf<string>();
    expectTypeOf<Input['photo']>().toEqualTypeOf<File>();
    expectTypeOf<Input['scan']>().toEqualTypeOf<File | undefined>();
    expectTypeOf<Input['album']>().toEqualTypeOf<readonly File[]>();
    expectTypeOf<
      ServerFunctionContractInput<typeof contract>['photo']
    >().toEqualTypeOf<File>();

    const client = createServerFunctionClient<typeof addPhoto>('animals.add');
    const calls = () => {
      client({ name: 'Ada', photo: file, album: [file] });
      // @ts-expect-error the required file is missing.
      client({ name: 'Ada', album: [file] });
      // @ts-expect-error a text is not a file.
      client({ name: 'Ada', photo: 'cat.png', album: [file] });
    };
    expectTypeOf(calls).toBeFunction();
  });

  it('leaves a function without files unchanged', () => {
    expectTypeOf<ServerFunctionInput<typeof plain>>().toEqualTypeOf<{
      name: string;
    }>();
  });

  it('refuses a key declared twice and a list without a bound', () => {
    const declarations = () => {
      serverFunction('animals.twice', schema, {
        exposure: 'client',
        // @ts-expect-error `name` is already a key of the input.
        files: { name: fileField({ maxBytes: 10 }) },
      });
      serverFunctionContract({
        id: 'animals.twice-contract',
        input: schema,
        exposure: 'client',
        // @ts-expect-error `name` is already a key of the input.
        files: { name: fileField({ maxBytes: 10 }) },
      });
      // @ts-expect-error `multiple` requires `maxFiles`.
      fileField({ maxBytes: 10, multiple: true });
    };
    expectTypeOf(declarations).toBeFunction();
  });

  it('carries the declaration through a factory', () => {
    const create = createServerFunctionFactory([]);
    const made = create('animals.factory', schema, {
      exposure: 'client',
      files: { photo: fileField({ maxBytes: 10 }) },
    })
      .handler(({ files }) => {
        expectTypeOf(files.photo).toEqualTypeOf<ServerFunctionFile>();
        return 'ok';
      })
      .exposeErrors({});
    expectTypeOf<
      ServerFunctionInput<typeof made>['photo']
    >().toEqualTypeOf<File>();
  });

  it('keeps the files of a contract given to a portable function', () => {
    const portable = portableServerFunction(contract)
      .handler(({ files }) => {
        expectTypeOf(files.photo).toEqualTypeOf<ServerFunctionFile>();
        // @ts-expect-error no such file is declared.
        files.other;
        return 'ok';
      })
      .exposeErrors({});
    expectTypeOf<
      ServerFunctionInput<typeof portable>['photo']
    >().toEqualTypeOf<File>();
  });

  it('keeps the files of a contract given to a server function', () => {
    const made = serverFunction(contract)
      .handler(({ files }) => {
        expectTypeOf(files.photo).toEqualTypeOf<ServerFunctionFile>();
        return 'ok';
      })
      .exposeErrors({});
    expectTypeOf<
      ServerFunctionInput<typeof made>['photo']
    >().toEqualTypeOf<File>();
  });
});
