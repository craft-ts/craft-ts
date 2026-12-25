// @vitest-environment node
/**
 * Fonctions serveur : ce qui est refusé avant et pendant la lecture d’un corps,
 * et ce qu’une trace garde d’un fichier.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  CraftInjector,
  executeCraftHttpTrace,
  provideCraftHttpTrace,
  serverFunctionContract,
  type StandardSchemaV1,
} from '@craft-ts/core';
import {
  createServer,
  fileField,
  portableServerFunction,
  serverFunction,
} from '@craft-ts/core/server';

const text: StandardSchemaV1<unknown, string> = {
  '~standard': {
    version: 1,
    vendor: 'edge-cases',
    validate: (value) =>
      typeof value === 'string'
        ? { value }
        : { issues: [{ message: 'text expected' }] },
  },
};

const note = serverFunction('notes.save', text, { exposure: 'client' })
  .handler(({ input }) => input.length)
  .exposeErrors({});
const report = serverFunction('reports.import', text, { exposure: 'client' })
  .handler(({ input }) => input.length)
  .exposeErrors({});

const functions = () =>
  createServer({
    functions: [note, report],
    runtimeOptions: { maxBodyBytes: 100 },
    bodyLimits: { 'reports.import': 1_000 },
    uploads: { maxConcurrent: 1 },
  });

// Une fonction à fichiers reçoit un objet : les fichiers s’y ajoutent.
const fields: StandardSchemaV1<unknown, object> = {
  '~standard': {
    version: 1,
    vendor: 'edge-cases',
    validate: (value) => ({ value: value as object }),
  },
};

const album = portableServerFunction(
  serverFunctionContract({
    id: 'users.album',
    input: fields,
    exposure: 'client',
    files: {
      cover: fileField({ maxBytes: 10 }),
      others: fileField({
        maxBytes: 10,
        multiple: true,
        maxFiles: 2,
        optional: true,
      }),
    },
  }),
)
  .handler(({ files }) => files.cover.size + files.others.length)
  .exposeErrors({});

const avatar = serverFunction('users.avatar', fields, {
  exposure: 'client',
  files: { photo: fileField({ maxBytes: 10, accept: ['image/png'] }) },
})
  .handler(({ files }) => files.photo.declaredName)
  .exposeErrors({});

type Part = readonly [name: string, value: string | File];

const png = (size: number, name = 'a.png', type = 'image/png') =>
  new File([new Uint8Array(size)], name, { type });

function multipart(
  id: string,
  form: FormData,
  headers: Record<string, string> = { origin: 'https://craft.test' },
): Request {
  // Un flux d’octets, comme le reçoit un serveur : undici lève un rejet non
  // géré quand le corps d’une requête tirée d’un `FormData` est annulé.
  const source = new Response(form);
  return new Request('https://craft.test/__server-functions', {
    method: 'POST',
    headers: {
      'x-craft-function-id': id,
      'content-type': source.headers.get('content-type') ?? '',
      ...headers,
    },
    body: new ReadableStream<Uint8Array>(
      {
        async pull(controller) {
          controller.enqueue(new Uint8Array(await source.arrayBuffer()));
          controller.close();
        },
      },
      { highWaterMark: 0 },
    ),
    duplex: 'half',
  } as RequestInit);
}

async function upload(
  parts: readonly Part[],
  headers: Record<string, string> = { origin: 'https://craft.test' },
) {
  const form = new FormData();
  form.append(
    'craft-request',
    JSON.stringify({ id: 'users.avatar', input: {} }),
  );
  for (const [name, value] of parts) form.append(name, value);
  const request = multipart('users.avatar', form, headers);
  const response = await createServer({ functions: [avatar] }).handle(request);
  return { status: response.status, body: await response.text() };
}

function call(
  id: string,
  {
    body = JSON.stringify({ id, input: 'x'.repeat(500) }),
    announced = id,
    headers = {},
  }: {
    body?: BodyInit;
    announced?: string;
    headers?: Record<string, string>;
  } = {},
): Request {
  return new Request('https://craft.test/__server-functions', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-craft-function-id': announced,
      ...headers,
    },
    body,
    ...(body instanceof ReadableStream ? { duplex: 'half' } : {}),
  });
}

describe('[SEC] fonctions serveur : protections du chemin HTTP', () => {
  it('[SEC-01] limite propre à une fonction : elle seule accepte le corps plus lourd — (sans source publique : cas dérivé du comportement attendu)', async () => {
    const server = functions();
    expect((await server.handle(call('reports.import'))).status).toBe(200);
    expect((await server.handle(call('notes.save'))).status).toBe(413);
  });

  it('[SEC-02] un appel ne gagne pas la limite d’une autre fonction en la désignant dans l’en-tête — (sans source publique : cas dérivé du comportement attendu)', async () => {
    const response = await functions().handle(
      call('notes.save', { announced: 'reports.import' }),
    );
    expect(response.status).toBe(400);
  });

  it('[SEC-03] origine étrangère : le gros corps n’est pas lu — (sans source publique : cas dérivé du comportement attendu)', async () => {
    const pull = vi.fn();
    const response = await functions().handle(
      call('reports.import', {
        body: new ReadableStream({ pull }, { highWaterMark: 0 }),
        headers: { origin: 'https://evil.test' },
      }),
    );
    expect(response.status).toBe(403);
    expect(pull).not.toHaveBeenCalled();
  });

  it('[SEC-04] envois lourds simultanés bornés : 503, les appels ordinaires passent — (sans source publique : cas dérivé du comportement attendu)', async () => {
    const server = functions();
    let release: () => void = () => undefined;
    const slow = new ReadableStream<Uint8Array>({
      start(controller) {
        release = () => {
          controller.enqueue(
            new TextEncoder().encode(
              JSON.stringify({ id: 'reports.import', input: 'x' }),
            ),
          );
          controller.close();
        };
      },
    });
    const first = server.handle(call('reports.import', { body: slow }));
    expect((await server.handle(call('reports.import'))).status).toBe(503);
    const ordinary = JSON.stringify({ id: 'notes.save', input: 'x' });
    expect(
      (await server.handle(call('notes.save', { body: ordinary }))).status,
    ).toBe(200);
    release();
    expect((await first).status).toBe(200);
  });

  it('[SEC-05] multipart refusé tant qu’aucune fonction ne déclare de fichier — (sans source publique : cas dérivé du comportement attendu)', async () => {
    const response = await functions().handle(
      call('notes.save', {
        headers: { 'content-type': 'multipart/form-data; boundary=x' },
      }),
    );
    expect(response.status).toBe(415);
  });

  it('[SEC-06] une trace HTTP ne garde ni le contenu ni le nom d’un fichier — (sans source publique : cas dérivé du comportement attendu)', async () => {
    const recorded: unknown[] = [];
    const injector = CraftInjector.create({
      providers: [
        provideCraftHttpTrace((context, next) => {
          recorded.push(context.payload);
          return next();
        }),
      ],
    });
    const photo = new File(['contenu-secret'], 'jean-dupont.png', {
      type: 'image/png',
    });
    await executeCraftHttpTrace(
      injector,
      { method: 'POST', url: '/upload', payload: { photo } },
      async () => 'envoyé',
    );
    expect(recorded).toEqual([
      {
        photo: {
          craftFile: true,
          declaredName: '[REDACTED]',
          declaredType: 'image/png',
          size: 14,
        },
      },
    ]);
  });

  it('[SEC-07] envoi de fichier sans `Origin` ni `Sec-Fetch-Site` : refusé sans lire — (sans source publique : cas dérivé du comportement attendu)', async () => {
    expect((await upload([['photo', png(1)]], {})).status).toBe(403);
  });

  it('[SEC-08] la limite d’un envoi vient de `files` : un octet de plus que `maxBytes` est refusé — (sans source publique : cas dérivé du comportement attendu)', async () => {
    expect((await upload([['photo', png(10)]])).status).toBe(200);
    expect((await upload([['photo', png(11)]])).status).toBe(413);
  });

  it('[SEC-09] partie de fichier non déclarée : refusée sans reprendre le nom choisi par l’envoyeur — (sans source publique : cas dérivé du comportement attendu)', async () => {
    const refused = await upload([
      ['photo', png(1)],
      ['jean-dupont', png(1)],
    ]);
    expect(refused.status).toBe(400);
    expect(refused.body).not.toContain('jean-dupont');
  });

  it('[SEC-10] partie JSON en double : envoi refusé — (sans source publique : cas dérivé du comportement attendu)', async () => {
    const refused = await upload([
      ['craft-request', '{}'],
      ['photo', png(1)],
    ]);
    expect(refused.status).toBe(400);
  });

  it('[SEC-11] type déclaré hors `accept` : refusé — (sans source publique : cas dérivé du comportement attendu)', async () => {
    const gif = png(1, 'a.gif', 'image/gif');
    expect((await upload([['photo', gif]])).status).toBe(415);
  });

  it('[SEC-12] le nom déclaré parvient tel quel au code, qui choisit seul le nom stocké — (sans source publique : cas dérivé du comportement attendu)', async () => {
    const received = await upload([['photo', png(1, '../../x.png')]]);
    expect(received.body).toContain('../../x.png');
  });

  it('[SEC-13] envoi de très nombreuses petites parties : coupé avant l’analyse, sans lire le reste — (sans source publique : cas dérivé du comportement attendu)', async () => {
    const parse = vi.spyOn(Response.prototype, 'formData');
    const many = Array.from({ length: 50 }, () => ['a', 'x'] as const);
    const refused = await upload(many);
    expect(refused.body).toContain('CRAFT_SERVER_FUNCTION_MULTIPART_INVALID');
    // L’appel à `formData` reçoit un flux coupé : il échoue sans rien rendre.
    await expect(parse.mock.results[0]?.value).rejects.toThrow();
    parse.mockRestore();
  });

  it('[SEC-14] liste de fichiers vide envoyée avec un autre fichier : l’appel est accepté — (sans source publique : cas dérivé du comportement attendu)', async () => {
    const form = new FormData();
    form.append(
      'craft-request',
      JSON.stringify({ id: 'users.album', input: { others: [] } }),
    );
    form.append('cover', png(1));
    const response = await createServer({ functions: [album] }).handle(
      multipart('users.album', form),
    );
    expect(response.status).toBe(200);
  });

  it('[SEC-15] fonction portable issue d’un contrat avec `files` : le handler reçoit les fichiers — (sans source publique : cas dérivé du comportement attendu)', async () => {
    const form = new FormData();
    form.append(
      'craft-request',
      JSON.stringify({ id: 'users.album', input: {} }),
    );
    form.append('cover', png(3));
    form.append('others', png(1));
    const response = await createServer({ functions: [album] }).handle(
      multipart('users.album', form),
    );
    expect(await response.json()).toBe(4);
  });
});
