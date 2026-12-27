/**
 * Builds the fixture application for production and uses it in Chromium.
 * Every wait is on a state of the page; nothing is retried.
 */
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import process from 'node:process';

import { chromium, expect } from '@playwright/test';

import { assertCraftOrigin } from './origin.mjs';
import { runOrFail } from './run.mjs';

const types = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
};

export async function buildApp({ root, consumer, env }) {
  // An inherited NODE_ENV would decide the mode instead of the build.
  const { NODE_ENV: _, ...buildEnv } = env;
  await runOrFail(
    process.execPath,
    [join(root, 'node_modules/vite/bin/vite.js'), 'build'],
    { cwd: consumer, env: buildEnv },
  );
  assertCraftOrigin(
    JSON.parse(readFileSync(join(consumer, 'modules.json'), 'utf8')),
    consumer,
    ['@craft-ts/core', '@craft-ts/component'],
    'vite build',
  );
}

/** Serves `directory` on a port the system picks. */
async function serve(directory) {
  const server = createServer(async (request, response) => {
    const path = normalize(new URL(request.url, 'http://localhost').pathname);
    const file = join(directory, path === '/' ? 'index.html' : path);
    try {
      const body = await readFile(file);
      response.writeHead(200, {
        'content-type': types[extname(file)] ?? 'application/octet-stream',
      });
      response.end(body);
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}/`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

async function useApp(page) {
  const check = expect.configure({ timeout: 15_000 });
  const count = page.locator('#count');
  const entry = page.locator('#entry');
  const rows = page.locator('li');

  await check(page.locator('#dev')).toHaveText('false');
  await check(count).toHaveText('1');

  await entry.fill('7');
  await check(count).toHaveText('7');

  await entry.fill('-5');
  await check(page.locator('#typed')).toHaveText('-5');
  await check(count).toHaveText('7');

  await check(rows).toHaveText(['1', '2', '3', '4']);
  const before = await rows.elementHandles();
  await page.locator('#reorder').click();
  await check(rows).toHaveText(['4', '2', '1', '5']);
  const after = await rows.elementHandles();
  // Rows 4, 2 and 1 moved: each has to be the node it was.
  const kept = await page.evaluate(
    ([old, now]) => [3, 1, 0].every((from, to) => old[from] === now[to]),
    [before, after],
  );
  expect(kept, 'a reordered row was recreated').toBe(true);
}

export async function checkPage({ consumer }) {
  const server = await serve(join(consumer, 'dist'));
  try {
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage();
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => {
        if (message.type() === 'error') errors.push(message.text());
      });
      await page.goto(server.url);
      try {
        await useApp(page);
      } catch (error) {
        // A blank page fails on a locator: what it logged says why.
        if (errors.length > 0) error.message += `\nPage errors: ${errors}`;
        throw error;
      }
      expect(errors, 'errors in the console').toEqual([]);
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
}
