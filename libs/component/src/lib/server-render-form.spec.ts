// @vitest-environment node
import {
  craftUnique,
  createServerFunctionClient,
  formProps,
  formResult,
} from '@craft-ts/core';
import {
  createServer,
  createServerForms,
  serverForm,
  serverFunction,
} from '@craft-ts/core/server';
import type { StandardSchemaV1 } from '@standard-schema/spec';
import { describe, expect, it } from 'vitest';
import {
  craftComponent,
  form,
  input,
  option,
  p,
  provideCraftRootComponent,
  renderCraft,
  select,
  textarea,
} from '../index';

type Animal = { name: string; story: string; kind: string; password: string };

const animalSchema: StandardSchemaV1<Animal, Animal> = {
  '~standard': {
    version: 1,
    vendor: 'test',
    validate: () => ({
      issues: [{ message: 'Name <taken>', path: ['name'] }],
    }),
  },
};

const addAnimal = serverFunction('animals.add', animalSchema, {
  exposure: 'client',
})
  .handler(() => 'ok')
  .exposeErrors({});

const addAnimalClient = createServerFunctionClient<typeof addAnimal>(
  craftUnique('animals.add'),
);

const forms = createServerForms({
  sessionId: 'none',
  server: createServer({ functions: [addAnimal] }),
  forms: [
    serverForm(addAnimal, {
      name: 'text',
      story: 'text',
      kind: 'text',
      password: 'password',
    }),
  ],
  secret: 'a-test-secret-that-is-long-enough-to-be-used',
});

const App = craftComponent('FormApp', function* () {
  const props = yield* formProps(addAnimalClient);
  const result = yield* formResult(addAnimalClient);
  return form({ ...props }, [
    p(result?.errors.fields.name?.join(' ') ?? ''),
    input({ name: 'name', value: result?.values.name ?? '' }),
    textarea({ name: 'story', value: result?.values.story ?? '' }),
    select({ name: 'kind', value: result?.values.kind ?? '' }, [
      option({ value: 'cat' }, 'Cat'),
      option({ value: 'dog' }, 'Dog'),
    ]),
    input({ name: 'password', type: 'password' }),
  ]);
});

const config = { providers: [provideCraftRootComponent(App)] };
const ORIGIN = 'https://craft.test';

describe('server render of a form that works without JavaScript', () => {
  it('adds the token, then renders a refused input again, escaped', async () => {
    const page = await forms.page(new Request(`${ORIGIN}/animals`));
    const first = await renderCraft({ config, form: page.form });
    const token = /name="craft-token" type="hidden" value="([^"]+)"/.exec(
      first.html,
    )?.[1];
    const cookie = page.headers().get('set-cookie')?.split(';')[0] ?? '';
    expect(first.html).toContain(
      'action="/__server-forms?craft-function=animals.add"',
    );
    expect(first.html).not.toContain('__CRAFT_FORM__');
    expect(token).toBeDefined();
    expect(JSON.stringify(first.snapshot)).not.toContain(token);

    const outcome = await forms.handle(
      new Request(`${ORIGIN}/__server-forms?craft-function=animals.add`, {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          origin: ORIGIN,
          cookie,
        },
        body: new URLSearchParams({
          'craft-token': token ?? '',
          name: '"><script>alert(1)</script>',
          story: '\n</textarea><b>',
          kind: 'dog',
          password: 'hunter2-secret',
        }),
      }),
    );

    expect(outcome.type).toBe('invalid');
    if (outcome.type !== 'invalid') return;
    const second = await renderCraft({
      config,
      url: `${ORIGIN}${outcome.path}`,
      form: outcome.page.form,
    });

    expect(outcome.status).toBe(422);
    expect(second.html).toContain('data-path="/animals"');
    expect(second.html).toContain('Name &lt;taken&gt;');
    expect(second.html).not.toContain('<script>alert');
    expect(second.html).not.toContain('</textarea><b>');
    // The first line break of a textarea is eaten by the parser: one more.
    expect(second.html).toContain('>\n\n&lt;/textarea&gt;&lt;b&gt;</textarea>');
    expect(second.html).toMatch(/<option[^>]* selected[^>]*value="dog"/);
    expect(second.html).not.toContain('hunter2-secret');
    expect(second.html).toContain('name="craft-token"');
    const result = /<script id="__CRAFT_FORM__"[^>]*>(.*?)<\/script>/s.exec(
      second.html,
    )?.[1];
    expect(JSON.parse(result ?? 'null')).toEqual(outcome.page.form.result);
  });

  it('fails clearly without the context of a request', async () => {
    await expect(renderCraft({ config })).rejects.toThrow(
      /CRAFT_FORM_CONTEXT_MISSING/,
    );
  });
});
