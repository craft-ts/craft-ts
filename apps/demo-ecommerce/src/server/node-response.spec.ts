import { createServer } from 'node:http';
import { describe, expect, it } from 'vitest';
import { writeResponseHead } from './node-response';

describe('response written by the shop’s Node adapters', () => {
  it('keeps every Set-Cookie header', async () => {
    const headers = new Headers({ 'content-type': 'text/plain' });
    headers.append('set-cookie', 'session=a; Path=/; HttpOnly');
    headers.append('set-cookie', 'theme=dark; Path=/');
    const server = createServer((_request, response) => {
      writeResponseHead(new Response('ok', { status: 201, headers }), response);
      response.end();
    });
    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', resolve),
    );
    try {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      // The raw response is the subject: no application transport here.
      // oxlint-disable-next-line craft-ts/prefer-craft-http-transport
      const response = await fetch(`http://127.0.0.1:${port}/`);

      expect(response.status).toBe(201);
      expect(response.headers.get('content-type')).toBe('text/plain');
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
