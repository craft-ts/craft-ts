import assert from 'node:assert/strict';
import { join } from 'node:path';
import { describe, it } from 'node:test';

import { assertCraftOrigin } from './origin.mjs';
import { exportTargets, externalDependencies } from './packages.mjs';
import { entryImports, typeProblems } from './types.mjs';

describe('the installed packages', () => {
  it('lists every file an exports map names', () => {
    assert.deepEqual(
      exportTargets({
        './package.json': './package.json',
        '.': { types: './i.d.ts', default: './i.js' },
      }),
      ['./package.json', './i.d.ts', './i.js'],
    );
  });

  it('follows third-party dependencies and leaves optional peers out', () => {
    const manifests = {
      a: { dependencies: { b: '1' } },
      b: {},
    };
    assert.deepEqual(
      externalDependencies(
        [
          {
            dependencies: { '@craft-ts/core': '1', a: '1' },
            peerDependencies: { vite: '8' },
            peerDependenciesMeta: { vite: { optional: true } },
          },
        ],
        (name) => manifests[name],
      ),
      ['a', 'b'],
    );
  });

  it('imports one module per export of each package', () => {
    assert.equal(
      entryImports([
        {
          name: '@craft-ts/x',
          manifest: {
            exports: { './package.json': 1, '.': 1, './testing': 1 },
          },
        },
      ]),
      "export * as entry0 from '@craft-ts/x';\nexport * as entry1 from '@craft-ts/x/testing';\n",
    );
  });
});

describe('the negative witness', () => {
  const expected = `src/forgotten-provider.ts(23,28): error TS2345: no.\n  required in type '{ readonly 'services to provide': "Greeter"; }'.`;

  it('accepts the missing provider alone', () => {
    assert.deepEqual(typeProblems(2, expected), []);
  });

  it('refuses a witness that compiles', () => {
    assert.match(typeProblems(0, '')[0], /no longer reported/);
  });

  it('refuses another error in the witness', () => {
    assert.match(
      typeProblems(2, 'src/forgotten-provider.ts(1,1): error TS2307: x')[0],
      /no longer reported/,
    );
  });

  it('reports an error in a declaration', () => {
    const line = 'node_modules/@craft-ts/x/i.d.ts(1,1): error TS2835: x';
    assert.deepEqual(typeProblems(2, `${expected}\n${line}`), [line]);
  });
});

describe('the origin of what was read', () => {
  const consumer = join('/', 'tmp', 'consumer');
  const installed = join(consumer, 'node_modules', '@craft-ts', 'core', 'i.js');

  it('accepts the installed package', () => {
    assertCraftOrigin([installed], consumer, ['@craft-ts/core'], 'x');
  });

  it('refuses the old package of the workspace', () => {
    assert.throws(
      () =>
        assertCraftOrigin(
          [installed, '/repo/node_modules/@craft-ts/dev-tools/i.js'],
          consumer,
          [],
          'x',
        ),
      /outside the installed packages/,
    );
  });

  it('refuses sources, and a check that read nothing', () => {
    assert.throws(() =>
      assertCraftOrigin(['/repo/libs/core/src/index.ts'], consumer, [], 'x'),
    );
    assert.throws(
      () => assertCraftOrigin([], consumer, ['@craft-ts/core'], 'x'),
      /never read/,
    );
  });
});
