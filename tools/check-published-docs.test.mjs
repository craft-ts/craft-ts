import assert from 'node:assert/strict';
import test from 'node:test';
import {
  checkPublishedLinks,
  describeBrokenLinks,
  linksOf,
  waitForPublishedLinks,
} from './check-published-docs.mjs';

const address = 'https://docs.example.test/llms.txt';
const llms = `# Docs
- [A](https://docs.example.test/a.md): first
- [B](https://docs.example.test/b.md)
- [A again](https://docs.example.test/a.md)
- [Local](/c.md)
`;

const site = (statuses) => async (url) =>
  url === address
    ? new Response(llms)
    : new Response('', { status: statuses[url] ?? 200 });

test('reads each absolute link once', () => {
  assert.deepEqual(linksOf(llms), [
    'https://docs.example.test/a.md',
    'https://docs.example.test/b.md',
  ]);
});

test('names the links that do not answer', async () => {
  const result = await checkPublishedLinks({
    address,
    request: site({ 'https://docs.example.test/b.md': 404 }),
  });
  assert.deepEqual(result, {
    checked: 2,
    broken: [{ url: 'https://docs.example.test/b.md', status: 404 }],
  });
  assert.match(describeBrokenLinks(result), /1 of 2 .*\n {2}404 .*b\.md/);
});

test('reports an index that cannot be read', async () => {
  const result = await checkPublishedLinks({
    address,
    request: async () => {
      throw new Error('offline');
    },
  });
  assert.deepEqual(result, {
    checked: 0,
    broken: [{ url: address, status: 'offline' }],
  });
});

test('asks again until the site is deployed', async () => {
  let deployed = false;
  let waits = 0;
  const result = await waitForPublishedLinks({
    address,
    request: (url) =>
      site(deployed ? {} : { 'https://docs.example.test/a.md': 404 })(url),
    wait: async () => {
      waits += 1;
      deployed = waits === 2;
    },
  });
  assert.equal(waits, 2);
  assert.deepEqual(result, { checked: 2, broken: [] });
});

test('stops asking after the last attempt', async () => {
  let waits = 0;
  const result = await waitForPublishedLinks({
    address,
    attempts: 3,
    request: site({ 'https://docs.example.test/a.md': 404 }),
    wait: async () => {
      waits += 1;
    },
  });
  assert.equal(waits, 2);
  assert.equal(result.broken.length, 1);
});
