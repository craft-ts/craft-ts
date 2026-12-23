import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { findTypeChecker } from './local-binary.js';

const directories: string[] = [];
afterEach(async () => {
  for (const directory of directories.splice(0))
    await rm(directory, { recursive: true, force: true });
});

async function project(manifest: object, commands: string[]): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'craft-local-binary-'));
  directories.push(root);
  await mkdir(join(root, 'node_modules/.bin'), { recursive: true });
  await mkdir(join(root, 'apps/shop'), { recursive: true });
  await writeFile(join(root, 'package.json'), JSON.stringify(manifest));
  for (const command of commands)
    await writeFile(join(root, 'node_modules/.bin', command), '');
  return root;
}

it('type-checks with tsrs a project that depends on it, from a subfolder too', async () => {
  const root = await project({ devDependencies: { tsrs: '7.1.0' } }, [
    'tsc',
    'tsrs',
  ]);
  const tsrs = join(root, 'node_modules/.bin/tsrs');

  expect(findTypeChecker(root)).toBe(tsrs);
  expect(findTypeChecker(join(root, 'apps/shop'))).toBe(tsrs);
});

it('keeps tsc when tsrs is only there because of the dev-tools', async () => {
  const root = await project(
    { devDependencies: { '@craft-ts/dev-tools': '1.0.0' } },
    ['tsc', 'tsrs'],
  );

  expect(findTypeChecker(root)).toBe(join(root, 'node_modules/.bin/tsc'));
});

it('falls back to tsc when tsrs is not installed', async () => {
  const root = await project({ devDependencies: { tsrs: '7.1.0' } }, ['tsc']);

  expect(findTypeChecker(root)).toBe(join(root, 'node_modules/.bin/tsc'));
});
