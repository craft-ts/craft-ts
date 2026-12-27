// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createServer } from '../src/lib/server';
import { createHttpServer } from '../src/lib/http-server';
import { craftException } from '../src/lib/craft-exception';
import { serverFunction } from '../src/lib/server-function';
import { fileField } from '../src/lib/server-function-files';
import {
  createServerForms,
  serverForm,
  type ServerFormsOptions,
} from '../src/lib/server-form';
import type { StandardSchemaV1 } from '../src/lib/standard-schema';

type Animal = {
  readonly name: string;
  readonly password: string;
  readonly tags?: readonly string[];
};

const animalSchema: StandardSchemaV1<Animal, Animal> = {
  '~standard': {
    version: 1,
    vendor: 'security-test',
    types: undefined,
    validate: (value) => {
      const animal = value as Animal;
      return animal.name.length >= 2
        ? { value: animal }
        : {
            issues: [
              // A schema that quotes what it received.
              { message: `"${animal.name}" is too short`, path: ['name'] },
              {
                message: `bad password ${animal.password}`,
                path: ['password'],
              },
            ],
          };
    },
  },
};

const ran = vi.fn();

const addAnimal = serverFunction('animals.add', animalSchema, {
  exposure: 'client',
})
  .handler(({ input }) => {
    ran(input);
    if (input.name === 'taken') {
      return craftException(
        { _tag: 'NameTaken', scope: 'ServerFunction' },
        undefined,
      );
    }
    if (input.name === 'boom') throw new Error('secret internal detail');
    return 'ok';
  })
  .exposeErrors({
    NameTaken: () => ({ code: 'NAME_TAKEN', status: 409 }),
  });

const captionSchema: StandardSchemaV1<
  { caption: string },
  { caption: string }
> = {
  '~standard': {
    version: 1,
    vendor: 'security-test',
    types: undefined,
    validate: (value) => ({ value: value as { caption: string } }),
  },
};

const addPhoto = serverFunction('animals.photo', captionSchema, {
  exposure: 'client',
  files: { photo: fileField({ maxBytes: 1_000, accept: ['image/png'] }) },
})
  .handler(({ input, files }) => {
    ran(input, files.photo.size);
    return 'ok';
  })
  .exposeErrors({});

const forms_ = [
  serverForm(addAnimal, { name: 'text', password: 'password', tags: 'list' }),
  serverForm(addPhoto, { caption: 'text' }),
];

const SECRET = 'a-test-secret-that-is-long-enough-to-be-used';
const OLD_SECRET = 'an-older-secret-that-is-also-long-enough-here';
const ORIGIN = 'https://craft.test';

function setup(options: Partial<ServerFormsOptions> = {}) {
  return createServerForms({
    server: createServer({ functions: [addAnimal, addPhoto] }),
    forms: forms_,
    secret: SECRET,
    sessionId: (request) => request.headers.get('x-test-session') ?? undefined,
    ...options,
  });
}

type Forms = ReturnType<typeof setup>;

/** What a browser holds after it loaded the page: the cookie and the token. */
async function visit(
  forms: Forms,
  path = '/animals/new?from=list',
  functionId = 'animals.add',
  headers: Record<string, string> = {},
) {
  const page = await forms.page(new Request(`${ORIGIN}${path}`, { headers }));
  const token = await page.form.token(functionId);
  const response = page.headers();
  return {
    token,
    cookie: response.get('set-cookie')?.split(';')[0] ?? '',
    headers: response,
  };
}

type Post = {
  readonly fields?: Readonly<Record<string, string | readonly string[]>>;
  readonly cookie?: string;
  readonly token?: string;
  readonly id?: string;
  readonly headers?: Readonly<Record<string, string>>;
};

const VALID = { name: 'Ada', password: 'hunter2-secret' };

function post({
  fields = VALID,
  cookie,
  token,
  id = 'animals.add',
  headers = { origin: ORIGIN },
}: Post): Request {
  const body = new URLSearchParams();
  if (token !== undefined) body.append('craft-token', token);
  for (const [name, value] of Object.entries(fields)) {
    for (const item of [value].flat()) body.append(name, item);
  }
  return new Request(`${ORIGIN}/__server-forms?craft-function=${id}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      ...(cookie ? { cookie } : {}),
      ...headers,
    },
    body: body.toString(),
  });
}

async function refused(forms: Forms, request: Request, status = 403) {
  ran.mockClear();
  const outcome = await forms.handle(request);
  expect(outcome.type).toBe('refused');
  if (outcome.type !== 'refused') return;
  expect(outcome.response.status).toBe(status);
  expect(outcome.response.headers.get('cache-control')).toBe(
    'private, no-store',
  );
  expect(ran).not.toHaveBeenCalled();
}

afterEach(() => {
  vi.useRealTimers();
  ran.mockClear();
});

describe('startup', () => {
  it('refuses a missing or short secret, current or previous', () => {
    for (const secret of [undefined, '', 'short']) {
      expect(() => setup({ secret })).toThrow(/CRAFT_FORM_SECRET/);
    }
    expect(() => setup({ previousSecrets: ['short'] })).toThrow(
      /CRAFT_FORM_SECRET/,
    );
  });
});

describe('the form token (P8)', () => {
  it('accepts its own token and redirects to the signed path with 303', async () => {
    const forms = setup();
    const { token, cookie } = await visit(forms);

    const outcome = await forms.handle(post({ token, cookie }));

    expect(outcome.type).toBe('redirect');
    if (outcome.type !== 'redirect') return;
    expect(outcome.response.status).toBe(303);
    expect(outcome.response.headers.get('location')).toBe(
      '/animals/new?from=list',
    );
    expect(ran).toHaveBeenCalledWith({ ...VALID, tags: [] });
  });

  it('keeps the cookie of the visitor, hardened', async () => {
    const forms = setup();
    const first = await visit(forms);
    expect(first.headers.get('set-cookie')).toMatch(
      /^__Host-craft-form=[\w-]{40,}; Path=\/; HttpOnly; Secure; SameSite=Lax$/,
    );
    const again = await visit(forms, '/x', 'animals.add', {
      cookie: first.cookie,
    });
    expect(again.headers.get('set-cookie')).toBeNull();
  });

  it('refuses an absent, altered or garbage token', async () => {
    const forms = setup();
    const { token, cookie } = await visit(forms);
    const [version, expires, path, page, mac] = token.split('.');

    await refused(forms, post({ cookie }));
    for (const altered of [
      '',
      'garbage',
      `${version}.${expires}.${path}.${page}.${mac?.[0] === 'A' ? 'B' : 'A'}${mac?.slice(1)}`,
      `${version}.${Number(expires) + 1}.${path}.${page}.${mac}`,
      // Another return path under the same signature.
      `${version}.${expires}.${btoa('/admin').replace(/=+$/, '')}.${page}.${mac}`,
      `v1.${expires}.${path}.${page}.${mac}`,
      `${token}.more`,
    ]) {
      await refused(forms, post({ cookie, token: altered }));
    }
  });

  it('refuses an expired token', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2030-01-01T00:00:00Z'));
    const forms = setup({ tokenTtlMs: 60_000 });
    const { token, cookie } = await visit(forms);
    vi.setSystemTime(new Date('2030-01-01T00:01:01Z'));

    await refused(forms, post({ token, cookie }));
  });

  it('binds the token to the cookie, the session and the function', async () => {
    const forms = setup();
    const mine = await visit(forms, '/a', 'animals.add', {
      'x-test-session': 'alice',
    });
    const other = await visit(forms);
    const session = (id: string) => ({
      origin: ORIGIN,
      'x-test-session': id,
    });

    await refused(
      forms,
      post({ token: mine.token, headers: session('alice') }),
    );
    await refused(
      forms,
      post({
        token: mine.token,
        cookie: other.cookie,
        headers: session('alice'),
      }),
    );
    await refused(forms, post({ ...mine, headers: session('mallory') }));
    await refused(forms, post({ ...mine, headers: { origin: ORIGIN } }));
    await refused(
      forms,
      post({
        ...mine,
        id: 'animals.photo',
        headers: session('alice'),
      }),
      // A function that takes files does not read an urlencoded body.
      415,
    );
    const photo = await visit(forms, '/a', 'animals.photo');
    await refused(forms, post({ token: photo.token, cookie: photo.cookie }));
    expect(
      (await forms.handle(post({ ...mine, headers: session('alice') }))).type,
    ).toBe('redirect');
  });

  it('accepts a previous secret for verification only, and drops a retired one', async () => {
    const before = setup({ secret: OLD_SECRET });
    const { token, cookie } = await visit(before);

    const rotating = setup({ previousSecrets: [OLD_SECRET] });
    expect((await rotating.handle(post({ token, cookie }))).type).toBe(
      'redirect',
    );
    const signedNow = await visit(rotating);
    await refused(
      before,
      post({ token: signedNow.token, cookie: signedNow.cookie }),
    );
    await refused(setup(), post({ token, cookie }));
  });

  it('gives a new cookie at sign-in, which retires the old token', async () => {
    const forms = setup();
    const { token } = await visit(forms);
    const rotated = forms.rotate().split(';')[0] as string;

    await refused(forms, post({ token, cookie: rotated }));
  });

  it('keeps token and typed values out of logs', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map(
      (level) => vi.spyOn(console, level).mockImplementation(() => undefined),
    );
    const forms = setup();
    const { token, cookie } = await visit(forms);
    await forms.handle(post({ token, cookie }));
    await forms.handle(post({ token: `${token}x`, cookie }));
    await forms.handle(
      post({ token, cookie, fields: { ...VALID, name: 'boom' } }),
    );

    const written = JSON.stringify(spies.map((spy) => spy.mock.calls));
    expect(written).not.toContain(token);
    expect(written).not.toContain(VALID.password);
    for (const spy of spies) spy.mockRestore();
  });
});

describe('the return path (P9)', () => {
  it.each([
    '//site.test',
    '/\\site.test',
    'https://site.test/',
    'site',
    '/a\nb',
    '/a\tb',
    '/a\u0000b',
    '/a\u007fb',
    '',
  ])('never signs %j', async (returnPath) => {
    const forms = setup();
    const page = await forms.page(new Request(`${ORIGIN}/a`), { returnPath });
    await expect(page.form.token('animals.add')).rejects.toThrow(
      /CRAFT_FORM_RETURN_PATH/,
    );
  });

  it.each(['/%2F%2Fsite.test', '/%5Csite.test', '/.%2e/%2e%2e//x'])(
    'keeps the encoded form %s on this origin',
    async (path) => {
      const forms = setup();
      const visited = await visit(forms, path).catch((error: Error) => error);
      // Refused at signing is as good.
      if (visited instanceof Error) {
        expect(visited.message).toMatch(/CRAFT_FORM_RETURN_PATH/);
        return;
      }
      const { token, cookie } = visited;
      const outcome = await forms.handle(post({ token, cookie }));
      expect(outcome.type).toBe('redirect');
      if (outcome.type !== 'redirect') return;
      const location = outcome.response.headers.get('location') ?? '';
      expect(location.startsWith('//')).toBe(false);
      expect(new URL(location, ORIGIN).origin).toBe(ORIGIN);
    },
  );

  it('ignores Referer and parameters that ask for another place', async () => {
    const forms = setup();
    const { token, cookie } = await visit(forms, '/a');
    const request = post({
      token,
      cookie,
      headers: { origin: ORIGIN, referer: `${ORIGIN}/elsewhere` },
    });
    const outcome = await forms.handle(
      new Request(`${request.url}&return=//site.test`, request),
    );

    expect(outcome.type).toBe('redirect');
    if (outcome.type !== 'redirect') return;
    expect(outcome.response.headers.get('location')).toBe('/a');
  });
});

describe('origin, also required', () => {
  it.each([
    ['absent', {}],
    ['null', { origin: 'null' }],
    ['foreign', { origin: 'https://evil.test' }],
    ['cross-site', { origin: ORIGIN, 'sec-fetch-site': 'cross-site' }],
    ['same-site', { 'sec-fetch-site': 'same-site' }],
  ])('refuses a %s origin with a valid token', async (_, headers) => {
    const forms = setup();
    const { token, cookie } = await visit(forms);

    await refused(forms, post({ token, cookie, headers }));
  });

  it('accepts same-origin metadata alone, and an allowed origin', async () => {
    const forms = setup({ allowedOrigins: ['https://front.test'] });
    const { token, cookie } = await visit(forms);
    for (const headers of [
      { 'sec-fetch-site': 'same-origin' },
      { origin: 'https://front.test' },
    ] as Record<string, string>[]) {
      expect((await forms.handle(post({ token, cookie, headers }))).type).toBe(
        'redirect',
      );
    }
  });

  it("still requires the token when the server's origin checks are off", async () => {
    const forms = setup({
      server: createServer({
        functions: [addAnimal, addPhoto],
        security: { mode: 'off' },
      }),
    });
    await refused(forms, post({}));
  });
});

describe('what is read', () => {
  it('refuses other content types and multipart for a function without files', async () => {
    const forms = setup();
    const { token, cookie } = await visit(forms);
    for (const type of [
      'application/json',
      'text/plain',
      'multipart/form-data; boundary=x',
    ]) {
      await refused(
        forms,
        post({
          token,
          cookie,
          headers: { origin: ORIGIN, 'content-type': type },
        }),
        415,
      );
    }
  });

  it('refuses a function that is not a form, and a method that is not POST', async () => {
    const forms = setup();
    const { token, cookie } = await visit(forms);
    await refused(forms, post({ token, cookie, id: 'animals.none' }), 400);
    await refused(forms, new Request(`${ORIGIN}/__server-forms`), 405);
    await expect(
      (await forms.page(new Request(ORIGIN))).form.token('animals.none'),
    ).rejects.toThrow(/CRAFT_FORM_UNKNOWN/);
  });

  it('refuses a body over the limit', async () => {
    const forms = setup({
      server: createServer({
        functions: [addAnimal, addPhoto],
        runtimeOptions: { maxBodyBytes: 500 },
      }),
    });
    const { token, cookie } = await visit(forms);
    await refused(
      forms,
      post({
        token,
        cookie,
        fields: { ...VALID, name: 'x'.repeat(1_000) },
      }),
      413,
    );
  });

  it('refuses an unknown or a repeated field', async () => {
    const forms = setup();
    const { token, cookie } = await visit(forms);
    for (const fields of [
      { ...VALID, admin: 'true' },
      { ...VALID, __proto__x: '1' },
      { ...VALID, name: ['Ada', 'Bob'] },
      { ...VALID, 'craft-token': token },
    ] as Post['fields'][]) {
      await refused(forms, post({ token, cookie, fields }), 400);
    }
  });

  it('gives a list even for one value', async () => {
    const forms = setup();
    const { token, cookie } = await visit(forms);
    await forms.handle(
      post({ token, cookie, fields: { ...VALID, tags: 'cat' } }),
    );
    expect(ran).toHaveBeenCalledWith({ ...VALID, tags: ['cat'] });
  });

  it('reads the files of a multipart form, and drops an empty file input', async () => {
    const forms = setup();
    const { token, cookie } = await visit(forms, '/p', 'animals.photo');
    const send = (file: File) => {
      const body = new FormData();
      body.append('craft-token', token);
      body.append('caption', 'a\r\nb');
      body.append('photo', file);
      return forms.handle(
        new Request(`${ORIGIN}/__server-forms?craft-function=animals.photo`, {
          method: 'POST',
          headers: { cookie, origin: ORIGIN },
          body,
        }),
      );
    };

    const sent = await send(
      new File([new Uint8Array(10)], 'a.png', { type: 'image/png' }),
    );
    expect(sent.type).toBe('redirect');
    expect(ran).toHaveBeenCalledWith({ caption: 'a\nb' }, 10);

    const empty = await send(
      new File([], '', { type: 'application/octet-stream' }),
    );
    expect(empty.type).toBe('invalid');
    if (empty.type !== 'invalid') return;
    expect(empty.status).toBe(422);
    expect(empty.page.form.result?.errors.fields['photo']).toHaveLength(1);
    expect(empty.page.form.result?.values).toEqual({ caption: 'a\nb' });
  });
});

describe('a refused input', () => {
  it('returns 422 with the errors and the texts, never the password', async () => {
    const forms = setup();
    const { token, cookie } = await visit(forms, '/a');
    const password = 'correct horse';

    const outcome = await forms.handle(
      post({
        token,
        cookie,
        fields: { name: '"', password, tags: ['<b>', "'"] },
      }),
    );

    expect(outcome.type).toBe('invalid');
    if (outcome.type !== 'invalid') return;
    expect(outcome.status).toBe(422);
    expect(outcome.path).toBe('/a');
    expect(outcome.page.form.result).toEqual({
      functionId: 'animals.add',
      status: 422,
      errors: {
        form: [],
        fields: {
          name: ['""" is too short'],
          password: ['Invalid value.'],
        },
      },
      values: { name: '"', tags: ['<b>', "'"] },
    });
    expect(JSON.stringify(outcome.page.form.result)).not.toContain(password);
    expect(JSON.stringify(outcome.page.form.result)).not.toContain(token);
    // A token signed again keeps the path the first one carried.
    const retry = await outcome.page.form.token('animals.add');
    expect(outcome.page.headers().get('cache-control')).toBe(
      'private, no-store',
    );
    const again = await forms.handle(post({ token: retry, cookie }));
    expect(again.type).toBe('redirect');
    if (again.type !== 'redirect') return;
    expect(again.response.headers.get('location')).toBe('/a');
  });

  it('shows an exposed business error with its status', async () => {
    const forms = setup();
    const { token, cookie } = await visit(forms);
    const outcome = await forms.handle(
      post({ token, cookie, fields: { ...VALID, name: 'taken' } }),
    );

    expect(outcome.type).toBe('invalid');
    if (outcome.type !== 'invalid') return;
    expect(outcome.status).toBe(409);
    expect(outcome.page.form.result?.error).toEqual({
      _tag: 'NameTaken',
      code: 'NAME_TAKEN',
    });
  });

  it('says nothing of an unexpected failure', async () => {
    const forms = setup();
    const { token, cookie } = await visit(forms);
    const outcome = await forms.handle(
      post({ token, cookie, fields: { ...VALID, name: 'boom' } }),
    );

    expect(outcome.type).toBe('refused');
    if (outcome.type !== 'refused') return;
    expect(outcome.response.status).toBe(500);
    expect(await outcome.response.text()).not.toContain('secret internal');
  });
});

describe('caching (P10)', () => {
  it('keeps a page that holds a token out of every cache', async () => {
    const forms = setup();
    expect((await visit(forms)).headers.get('cache-control')).toBe(
      'private, no-store',
    );
    const without = await forms.page(new Request(ORIGIN));
    expect(
      without.headers({ 'cache-control': 'public' }).get('cache-control'),
    ).toBe('public');
    const holding = await forms.page(new Request(ORIGIN));
    await holding.form.token('animals.add');
    expect(
      holding.headers({ 'cache-control': 'public' }).get('cache-control'),
    ).toBe('private, no-store');
  });
});

describe('the headers of a page, read once it is rendered', () => {
  it('refuses to sign a token after they were read', async () => {
    const page = await setup().page(new Request(`${ORIGIN}/a`));
    page.headers({ 'cache-control': 'public, max-age=600' });

    await expect(page.form.token('animals.add')).rejects.toThrow(
      /CRAFT_FORM_HEADERS_READ/,
    );
  });
});

describe('the page of a form and the path to return to', () => {
  it('renders the page again on a refusal, and redirects to the return path', async () => {
    const forms = setup();
    const page = await forms.page(new Request(`${ORIGIN}/animals/new`), {
      returnPath: '/animals?added=1',
    });
    const token = await page.form.token('animals.add');
    const cookie = page.headers().get('set-cookie')?.split(';')[0] ?? '';

    const refusal = await forms.handle(
      post({ token, cookie, fields: { ...VALID, name: 'x' } }),
    );
    expect(refusal.type).toBe('invalid');
    if (refusal.type !== 'invalid') return;
    expect(refusal.path).toBe('/animals/new');

    // The token signed again for that page carries both paths.
    const retry = await refusal.page.form.token('animals.add');
    const second = await forms.handle(
      post({ token: retry, cookie, fields: { ...VALID, name: 'x' } }),
    );
    expect(second.type === 'invalid' && second.path).toBe('/animals/new');
    const sent = await forms.handle(post({ token: retry, cookie }));
    expect(
      sent.type === 'redirect' && sent.response.headers.get('location'),
    ).toBe('/animals?added=1');
  });

  it('refuses a token whose page path was changed', async () => {
    const forms = setup();
    const { token, cookie } = await visit(forms, '/a');
    const parts = token.split('.');
    parts[3] = btoa('/admin').replace(/=+$/, '');

    await refused(forms, post({ cookie, token: parts.join('.') }));
  });

  it.each(['//site.test', '///site.test/a', '/.//site.test'])(
    'signs the address %s of a page as a path of this origin',
    async (path) => {
      const forms = setup();
      const { token, cookie } = await visit(forms, path);

      const outcome = await forms.handle(post({ token, cookie }));

      expect(outcome.type).toBe('redirect');
      if (outcome.type !== 'redirect') return;
      const location = outcome.response.headers.get('location') ?? '';
      expect(location).toMatch(/^\/site\.test/);
    },
  );
});

describe('a password quoted by a message', () => {
  // Annoté et non `satisfies` : un littéral `types: undefined` ferait inférer
  // `never` pour l'entrée de la fonction serveur.
  const accountSchema: StandardSchemaV1<
    { name: string; password: string },
    { name: string; password: string }
  > = {
    '~standard': {
      version: 1,
      vendor: 'security-test',
      validate: (value) => {
        const account = value as { name: string; password: string };
        return account.name === 'schema'
          ? {
              issues: [
                {
                  message: `"${account.password.trim().toLowerCase()}" is too common`,
                  path: ['password'],
                },
              ],
            }
          : { value: account };
      },
    },
  };
  const quoting = serverFunction('account.login', accountSchema, {
    exposure: 'client',
  })
    .handler(({ input }) =>
      craftException(
        { _tag: 'Refused', scope: 'ServerFunction' },
        input.password,
      ),
    )
    .exposeErrors({
      Refused: () => ({
        code: 'REFUSED',
        status: 422,
        message: 'refused: HUNTER2-SECRET',
      }),
    });

  it.each([
    ['a schema that normalised it', 'schema', ' Hunter2 -Secret '],
    ['an exposed business error', 'business', 'Hunter2-Secret'],
  ])('does not come back through %s', async (_, name, password) => {
    const forms = createServerForms({
      server: createServer({ functions: [quoting] }),
      forms: [serverForm(quoting, { name: 'text', password: 'password' })],
      secret: SECRET,
      sessionId: 'none',
    });
    const { token, cookie } = await visit(forms, '/a', 'account.login');

    const outcome = await forms.handle(
      post({ token, cookie, id: 'account.login', fields: { name, password } }),
    );

    expect(outcome.type).toBe('invalid');
    if (outcome.type !== 'invalid') return;
    const shown = JSON.stringify(outcome.page.form.result)
      .toLowerCase()
      .replaceAll(' ', '');
    expect(shown).not.toContain('hunter2-secret');
  });
});

describe('the session of a token', () => {
  it('is an explicit choice', () => {
    for (const sessionId of [undefined, 'anonymous']) {
      expect(() =>
        setup({ sessionId } as unknown as Partial<ServerFormsOptions>),
      ).toThrow(/CRAFT_FORM_SESSION/);
    }
  });

  it('is not bound with "none": the cookie is what retires a token', async () => {
    const forms = setup({ sessionId: 'none' });
    const { token, cookie } = await visit(forms);

    const outcome = await forms.handle(
      post({
        token,
        cookie,
        headers: { origin: ORIGIN, 'x-test-session': 'bob' },
      }),
    );

    expect(outcome.type).toBe('redirect');
  });
});

describe('an unexpected failure', () => {
  function served(forms: Forms, logs: unknown[]) {
    return createHttpServer({
      loggerSink: (entry) => logs.push(entry),
      routes: [
        {
          method: 'POST',
          path: forms.path,
          handler: async (request) => {
            const outcome = await forms.handle(request);
            return outcome.type === 'invalid'
              ? new Response(null, { status: outcome.status })
              : outcome.response;
          },
        },
      ],
    });
  }

  it('is written to the log of the server, without what was sent', async () => {
    const forms = setup();
    const { token, cookie } = await visit(forms);
    const logs: unknown[] = [];

    const response = await served(forms, logs).handle(
      post({ token, cookie, fields: { ...VALID, name: 'boom' } }),
    );

    expect(response.status).toBe(500);
    expect(logs).toContainEqual(
      expect.objectContaining({
        level: 'error',
        event: 'craft.form.failed',
        functionId: 'animals.add',
        error: 'Error',
      }),
    );
    const written = JSON.stringify(logs);
    for (const value of [
      token,
      cookie.split('=')[1] as string,
      VALID.password,
      'secret internal',
    ]) {
      expect(written).not.toContain(value);
    }
  });

  it('is written to the console without createHttpServer', async () => {
    const written = vi
      .spyOn(console, 'log')
      .mockImplementation(() => undefined);
    const errors = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    const forms = setup();
    const { token, cookie } = await visit(forms);

    await forms.handle(
      post({ token, cookie, fields: { ...VALID, name: 'boom' } }),
    );

    expect(
      JSON.stringify([...written.mock.calls, ...errors.mock.calls]),
    ).toContain('craft.form.failed');
    written.mockRestore();
    errors.mockRestore();
  });
});

describe('a form mounted in createHttpServer', () => {
  function upload(
    signal: AbortSignal,
    headers: Record<string, string> = { origin: ORIGIN },
  ) {
    return new Request(
      `${ORIGIN}/__server-forms?craft-function=animals.photo`,
      {
        method: 'POST',
        signal,
        duplex: 'half',
        headers: {
          'content-type': 'multipart/form-data; boundary=x',
          ...headers,
        },
        // A body that never ends.
        body: new ReadableStream(),
      } as RequestInit,
    );
  }

  function served() {
    const forms = setup({
      server: createServer({
        functions: [addAnimal, addPhoto],
        bodyLimits: { 'animals.photo': 3_000_000 },
      }),
    });
    const handled = vi.fn();
    const app = createHttpServer({
      loggerSink: () => undefined,
      routes: [
        {
          method: 'POST',
          path: forms.path,
          maxBodyBytes: (request) => forms.bodyLimit(request),
          refuseBeforeBody: forms.refuseBeforeBody,
          handler: async (request) => {
            handled();
            const outcome = await forms.handle(request);
            return outcome.type === 'invalid'
              ? new Response(null, { status: outcome.status })
              : outcome.response;
          },
        },
      ],
    });
    return { app, handled };
  }

  const soon = (response: Promise<Response>) =>
    Promise.race([
      response.then(({ status }) => status),
      new Promise((resolve) => setTimeout(() => resolve('waiting'), 200)),
    ]);

  it('refuses without a cookie before reading the body', async () => {
    const { app, handled } = served();
    const abort = new AbortController();

    expect(await soon(app.handle(upload(abort.signal)))).toBe(403);
    expect(handled).not.toHaveBeenCalled();
    abort.abort();
  });

  it('gives no upload slot to what it refuses', async () => {
    const { app } = served();
    const abort = new AbortController();
    const cookie = `__Host-craft-form=${'A'.repeat(43)}`;
    const refusedUploads = [1, 2, 3, 4].map(() =>
      app.handle(upload(abort.signal)),
    );

    expect(
      await soon(app.handle(upload(abort.signal, { origin: ORIGIN, cookie }))),
    ).toBe('waiting');
    abort.abort();
    await Promise.all(refusedUploads);
  });
});
