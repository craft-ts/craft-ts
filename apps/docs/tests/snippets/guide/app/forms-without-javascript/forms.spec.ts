// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  process.env['FORM_SECRET'] = 'a-test-secret-that-is-long-enough-to-be-used';
});

// #region function
import type { StandardSchemaV1 } from '@craft-ts/core';
import { fileField, serverFunction } from '@craft-ts/core/server';

type Animal = { readonly name: string };

const animalInput: StandardSchemaV1<Animal, Animal> = {
  '~standard': {
    version: 1,
    vendor: 'shelter',
    validate: (value) => {
      const name =
        typeof value === 'object' &&
        value !== null &&
        'name' in value &&
        typeof value.name === 'string'
          ? value.name.trim()
          : '';
      return name.length >= 2
        ? { value: { name } }
        : { issues: [{ message: 'Two letters at least.', path: ['name'] }] };
    },
  },
};

export const addAnimal = serverFunction('animals.add', animalInput, {
  exposure: 'client',
  files: { photo: fileField({ maxBytes: 200_000, accept: ['image/png'] }) },
})
  .handler(({ input }) => ({ name: input.name }))
  .exposeErrors({});
// #endregion function

// #region forms
import {
  createServer,
  createServerForms,
  serverForm,
} from '@craft-ts/core/server';

const functions = createServer({
  functions: [addAnimal],
  runtimeOptions: { timeoutMs: 10_000, maxBodyBytes: 16_384 },
});

export const forms = createServerForms({
  server: functions,
  // Every text field of the input; files come from the function.
  forms: [serverForm(addAnimal, { name: 'text' })],
  secret: process.env['FORM_SECRET'],
  // Or `(request) => ...`, the identifier of its signed-in session.
  sessionId: 'none',
});
// #endregion forms

// #region component
import {
  craftUnique,
  createServerFunctionClient,
  CraftFieldDirective,
  formProps,
  formResult,
  insertForm,
  insertFormSubmit,
  insertNoopTypingAnchor,
  insertSelectFormTree,
  mutation,
  state,
} from '@craft-ts/core';
import {
  button,
  craftComponent,
  form,
  input,
  p,
  provideCraftRootComponent,
} from '@craft-ts/component';

const addAnimalClient = createServerFunctionClient<typeof addAnimal>(
  craftUnique('animals.add'),
);

const AnimalForm = craftComponent('AnimalForm', function* () {
  const attributes = yield* formProps(addAnimalClient, { files: true });
  const refused = yield* formResult(addAnimalClient);

  const add = yield* mutation('add', {
    method: (draft: { name: string; photo: File | undefined }) => draft,
    loader: function* ({ params: { name, photo } }) {
      return photo ? yield* addAnimalClient({ name, photo }) : undefined;
    },
  });
  const animal = yield* state(
    'animal',
    {
      name: refused?.values.name ?? '',
      photo: undefined as File | undefined,
    },
    insertForm(
      insertFormSubmit(add),
      insertSelectFormTree('name', insertNoopTypingAnchor),
    ),
  );
  return form(
    'animal',
    {
      ...attributes,
      *submit(event) {
        event.preventDefault();
        yield* animal.form.submit();
      },
    },
    [
      input('name', { name: 'name' }).pipe(
        CraftFieldDirective(animal.form.selectName()),
      ),
      p(refused?.errors.fields.name?.join(' ') ?? ''),
      input('photo', {
        name: 'photo',
        type: 'file',
        change: (event) =>
          animal.form.photo.set(
            event.target instanceof HTMLInputElement
              ? (event.target.files?.item(0) ?? undefined)
              : undefined,
          ),
      }),
      button('add', { type: 'submit' }, 'Add'),
    ],
  );
});

export const config = {
  providers: [provideCraftRootComponent(AnimalForm)],
};
// #endregion component

// #region page
import { renderCraft } from '@craft-ts/component';

// Nothing of the server state is sent to the browser.
const securityPolicy = { transfer: { mode: 'allowlist', allow: [] } } as const;

export async function showForm(request: Request) {
  const page = await forms.page(request);
  const { pathname, search } = new URL(request.url);
  const { html } = await renderCraft({
    config,
    url: pathname + search,
    form: page.form,
    securityPolicy,
  });
  return new Response(documentShell(html), {
    headers: page.headers({ 'content-type': 'text/html; charset=utf-8' }),
  });
}
// #endregion page

// #region post
import { createHttpServer } from '@craft-ts/core/server';

export const application = createHttpServer({
  routes: [
    {
      method: 'POST',
      path: forms.path,
      maxBodyBytes: (request) => forms.bodyLimit(request),
      refuseBeforeBody: forms.refuseBeforeBody,
      async handler(request, context) {
        const outcome = await forms.handle(request);
        if (outcome.type !== 'invalid') return outcome.response;
        const { html } = await renderCraft({
          config,
          url: outcome.path,
          form: outcome.page.form,
          securityPolicy,
          cspNonce: context.cspNonce,
        });
        return new Response(documentShell(html), {
          status: outcome.status,
          headers: outcome.page.headers({
            'content-type': 'text/html; charset=utf-8',
          }),
        });
      },
    },
  ],
});
// #endregion post

function documentShell(html: string) {
  return `<!doctype html><html lang="en"><body>${html}</body></html>`;
}

const ORIGIN = 'https://shelter.example';

async function submit(name: string) {
  const shown = await showForm(new Request(`${ORIGIN}/animals/new`));
  const html = await shown.text();
  const action = /action="([^"]+)"/.exec(html)?.[1] ?? '';
  const token = /name="craft-token"[^>]*value="([^"]+)"/.exec(html)?.[1] ?? '';
  const cookie = (shown.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
  const body = new FormData();
  body.set('craft-token', token);
  body.set('name', name);
  body.set(
    'photo',
    new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], 'rex.png', {
      type: 'image/png',
    }),
  );
  const response = await application.handle(
    new Request(`${ORIGIN}${action}`, {
      method: 'POST',
      headers: { origin: ORIGIN, cookie },
      body,
    }),
  );
  return { shown, response };
}

describe('guide/app/forms-without-javascript.md', () => {
  it('keeps the page of the form out of caches', async () => {
    const { shown } = await submit('Rex');
    expect(shown.headers.get('cache-control')).toBe('private, no-store');
  });

  it('redirects to the page of the form once the function ran', async () => {
    const { response } = await submit('Rex');
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe('/animals/new');
  });

  it('renders the refusal of the schema with the typed text', async () => {
    const { response } = await submit('R');
    expect(response.status).toBe(422);
    const html = await response.text();
    expect(html).toContain('Two letters at least.');
    expect(html).toContain('value="R"');
  });
});
