import { createServer } from 'node:http';
import { describe, expect, it, vi } from 'vitest';
import { createHttpServer } from '@craft-ts/core/server';
import { respondWithApplication } from './node-adapter';

describe('Node adapter of the production server', () => {
  it('aborts the request signal when the client leaves', async () => {
    let received: AbortSignal | undefined;
    const application = createHttpServer({
      routes: [
        {
          method: 'GET',
          path: '/api/pending',
          handler: (request) => {
            received = request.signal;
            return new Promise<Response>(() => undefined);
          },
        },
      ],
      logger: {
        debug: () => undefined,
        info: () => undefined,
        warn: () => undefined,
        error: () => undefined,
      },
    });
    const server = createServer((request, response) => {
      void respondWithApplication(application, request, response);
    });
    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', resolve),
    );
    try {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      const client = new AbortController();
      const answer = fetch(`http://127.0.0.1:${port}/api/pending`, {
        signal: client.signal,
      }).catch(() => 'left');
      await vi.waitFor(() => expect(received).toBeDefined());

      client.abort();
      await expect(answer).resolves.toBe('left');

      await vi.waitFor(() => expect(received?.aborted).toBe(true));
    } finally {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('keeps every Set-Cookie header', async () => {
    const application = createHttpServer({
      routes: [
        {
          method: 'GET',
          path: '/api/cookies',
          handler: () => {
            const headers = new Headers();
            headers.append('set-cookie', 'session=a; Path=/; HttpOnly');
            headers.append('set-cookie', 'theme=dark; Path=/');
            return new Response('ok', { headers });
          },
        },
      ],
      logger: {
        debug: () => undefined,
        info: () => undefined,
        warn: () => undefined,
        error: () => undefined,
      },
    });
    const server = createServer((request, response) => {
      void respondWithApplication(application, request, response);
    });
    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', resolve),
    );
    try {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      const response = await fetch(`http://127.0.0.1:${port}/api/cookies`);

      expect(response.headers.getSetCookie()).toEqual([
        'session=a; Path=/; HttpOnly',
        'theme=dark; Path=/',
      ]);
    } finally {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
