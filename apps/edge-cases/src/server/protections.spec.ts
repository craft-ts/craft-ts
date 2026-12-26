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
  type StandardSchemaV1,
} from '@craft-ts/core';
import { createServer, serverFunction } from '@craft-ts/core/server';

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
});
