import type { StandardSchemaV1 } from '@standard-schema/spec';
import { craftUnique } from './craft-unique';
import { fileField } from './server-function-files';
import { serverFunction } from './server-function';
import { createServerFunctionClient } from './server-function-client';
import { serverForm } from './server-form';
import { formProps, formResult } from './server-form-client';

declare function schema<Value>(): StandardSchemaV1<Value, Value>;

function typeChecks() {
  const add = serverFunction(
    'types.add',
    schema<{ name: string; secret?: string; tags: readonly string[] }>(),
    { exposure: 'client' },
  )
    .handler(() => 'ok')
    .exposeErrors({});
  const photo = serverFunction('types.photo', schema<{ caption: string }>(), {
    exposure: 'client',
    files: { photo: fileField({ maxBytes: 1, accept: ['image/png'] }) },
  })
    .handler(() => 'ok')
    .exposeErrors({});
  const nested = serverFunction(
    'types.nested',
    schema<{ owner: { name: string } }>(),
    { exposure: 'client' },
  )
    .handler(() => 'ok')
    .exposeErrors({});
  const numbered = serverFunction('types.number', schema<{ age: number }>(), {
    exposure: 'client',
  })
    .handler(() => 'ok')
    .exposeErrors({});

  serverForm(add, { name: 'text', secret: 'password', tags: 'list' });
  serverForm(photo, { caption: 'text' });
  // @ts-expect-error every text field is declared
  serverForm(add, { name: 'text', tags: 'list' });
  // @ts-expect-error a list is not a single text
  serverForm(add, { name: 'text', secret: 'password', tags: 'text' });
  // @ts-expect-error files come from the function, not from the fields
  serverForm(photo, { caption: 'text', photo: 'text' });
  // @ts-expect-error nested input
  serverForm(nested, { owner: 'text' });
  // @ts-expect-error numeric input
  serverForm(numbered, { age: 'text' });

  const addClient = createServerFunctionClient<typeof add>(
    craftUnique('types.add'),
  );
  const photoClient = createServerFunctionClient<typeof photo>(
    craftUnique('types.photo'),
  );
  const nestedClient = createServerFunctionClient<typeof nested>(
    craftUnique('types.nested'),
  );
  const numberedClient = createServerFunctionClient<typeof numbered>(
    craftUnique('types.number'),
  );

  formProps(addClient);
  formProps(photoClient, { files: true });
  // @ts-expect-error a form with a file says so
  formProps(photoClient);
  // @ts-expect-error no file to send
  formProps(addClient, { files: true });
  // @ts-expect-error nested input
  formProps(nestedClient);
  // @ts-expect-error numeric input
  formProps(numberedClient);

  const read = formResult(addClient).next().value;
  if (typeof read === 'object') {
    const name: string | undefined = read.values.name;
    const tags: readonly string[] | undefined = read.values.tags;
    // @ts-expect-error not a field of the input
    void read.errors.fields.unknown;
    void [name, tags];
  }
}

it('types the fields of a form', () => {
  expect(typeChecks).toBeInstanceOf(Function);
});
