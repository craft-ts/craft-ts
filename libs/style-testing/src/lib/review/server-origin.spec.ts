import { request } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { isTrustedReviewRequest, startReviewServer } from './server';

const host = 'localhost:4000';

describe('who may use the review server', () => {
  it.each([
    ['its own page', { host, origin: `http://${host}` }],
    ['a tool without an origin', { host: '127.0.0.1:4000' }],
    ['IPv6', { host: '[::1]:4000', origin: 'http://[::1]:4000' }],
    ['its own page, by the browser', { host, 'sec-fetch-site': 'same-origin' }],
  ])('accepts %s', (_name, headers) => {
    expect(isTrustedReviewRequest(headers)).toBe(true);
  });

  it.each([
    ['another site', { host, origin: 'https://evil.test' }],
    ['an opaque origin', { host, origin: 'null' }],
    ['another local port', { host, origin: 'http://localhost:5173' }],
    [
      'another site without an origin',
      { host, 'sec-fetch-site': 'cross-site' },
    ],
    [
      'a rebound domain',
      { host: 'evil.test:4000', origin: 'http://evil.test:4000' },
    ],
    ['a lookalike domain', { host: 'localhost.evil.test' }],
    ['no host', {}],
  ])(
    'refuses %s — vite « allowedHosts » and cross-origin requests',
    (_name, headers) => {
      expect(isTrustedReviewRequest(headers)).toBe(false);
    },
  );
});

describe('the running review server', () => {
  let running: Awaited<ReturnType<typeof startReviewServer>>;
  beforeAll(async () => {
    running = await startReviewServer({ port: 0, cards: [] } as never);
  });
  afterAll(() => running.close());

  it.each(['/api/close-review', '/api/iteration-handoff', '/api/open-in-ide'])(
    'refuses %s from another site',
    async (path) => {
      const status = await new Promise((resolve, reject) => {
        request(
          new URL(path, running.url),
          { method: 'POST', headers: { origin: 'https://evil.test' } },
          (response) => resolve(response.resume().statusCode),
        )
          .on('error', reject)
          .end('{}');
      });

      expect(status).toBe(403);
    },
  );
});
