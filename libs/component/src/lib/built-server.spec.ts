import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { build } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const libs = resolve(import.meta.dirname, '../../..');
const source = (path: string) => join(libs, path);
const run = promisify(execFile);

/**
 * The packages declare `sideEffects: false`: a bundler drops a module that is
 * only imported for what it does when it loads. The other specs run the sources
 * unbundled and cannot see that, so this one builds a server and runs it.
 */
describe('a server built by a bundler', () => {
  let directory: string;

  beforeAll(async () => {
    directory = await mkdtemp(join(tmpdir(), 'craft-built-server-'));
    await build({
      configFile: false,
      root: import.meta.dirname,
      logLevel: 'error',
      resolve: {
        alias: {
          '@craft-ts/core/internal': source('core/src/internal.ts'),
          '@craft-ts/core': source('core/src/index.ts'),
          '@craft-ts/style': source('style/src/index.ts'),
        },
      },
      ssr: { noExternal: true },
      build: {
        ssr: join(import.meta.dirname, 'built-server.fixture.ts'),
        outDir: directory,
        minify: false,
        rollupOptions: { output: { entryFileNames: 'server.mjs' } },
      },
    });
  }, 60_000);

  afterAll(() => rm(directory, { recursive: true, force: true }));

  /** Rejects with the server's stderr when an uncaught error ends the process. */
  async function serve(scenario: string): Promise<unknown> {
    const { stdout } = await run(
      process.execPath,
      [join(directory, 'server.mjs'), scenario],
      { timeout: 20_000 },
    );
    return JSON.parse(stdout);
  }

  it('answers one visitor whose guard outlasts the pending delay', async () => {
    expect(await serve('alone')).toContain('account of ana.');
  }, 30_000);

  it('shows the default pending component', async () => {
    expect(await serve('pending')).toBe('Loading…');
  }, 30_000);

  it('gives overlapping visitors their own data', async () => {
    const pages = (await serve('overlapping')) as string[];

    expect(pages).toHaveLength(12);
    pages.forEach((html, index) => {
      expect(html.match(/account of [^.]+\./g)).toEqual([
        `account of v${index}.`,
      ]);
    });
  }, 30_000);
});
