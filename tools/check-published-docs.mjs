#!/usr/bin/env node
/**
 * Does every link of the published `llms.txt` answer? A coding agent starts from
 * that file, and only the site once online can tell: the build has the files, the
 * host decides what it serves.
 *
 *   node tools/check-published-docs.mjs [llms.txt address]
 */
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const PUBLISHED_LLMS = 'https://craft-ts.github.io/craft/llms.txt';
const CONCURRENCY = 8;

/** The absolute links of a Markdown text, once each. */
export const linksOf = (markdown) => [
  ...new Set(
    [...markdown.matchAll(/\]\((https?:\/\/[^)\s]+)\)/g)].map(([, url]) => url),
  ),
];

const statusOf = async (url, request) => {
  try {
    const response = await request(url, {
      signal: AbortSignal.timeout(20_000),
    });
    return { ok: response.ok, status: response.status, response };
  } catch (error) {
    return { ok: false, status: String(error?.message ?? error) };
  }
};

export async function checkPublishedLinks({
  address = PUBLISHED_LLMS,
  request = fetch,
} = {}) {
  const index = await statusOf(address, request);
  if (!index.ok) {
    return { checked: 0, broken: [{ url: address, status: index.status }] };
  }
  const links = linksOf(await index.response.text());
  const broken = [];
  const queue = links.values();
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      for (const url of queue) {
        const { ok, status, response } = await statusOf(url, request);
        await response?.body?.cancel();
        if (!ok) broken.push({ url, status });
      }
    }),
  );
  return { checked: links.length, broken };
}

/** Asks again while the site deploys, and returns the last answer. */
export async function waitForPublishedLinks({
  attempts = 10,
  delay = 30_000,
  wait = (ms) => new Promise((done) => setTimeout(done, ms)),
  ...options
} = {}) {
  let result = await checkPublishedLinks(options);
  for (let attempt = 1; attempt < attempts; attempt += 1) {
    if (result.checked > 0 && result.broken.length === 0) break;
    await wait(delay);
    result = await checkPublishedLinks(options);
  }
  return result;
}

export const describeBrokenLinks = ({ checked, broken }) =>
  checked === 0 && broken.length === 0
    ? 'llms.txt has no link.'
    : [
        `${broken.length} of ${checked} links of llms.txt do not answer:`,
        ...broken.slice(0, 10).map(({ url, status }) => `  ${status} ${url}`),
        ...(broken.length > 10 ? [`  and ${broken.length - 10} more`] : []),
      ].join('\n');

if (
  process.argv[1] &&
  realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const result = await checkPublishedLinks({ address: process.argv[2] });
  if (result.checked > 0 && result.broken.length === 0) {
    console.log(`${result.checked} links of llms.txt answer.`);
  } else {
    console.error(describeBrokenLinks(result));
    process.exitCode = 1;
  }
}
