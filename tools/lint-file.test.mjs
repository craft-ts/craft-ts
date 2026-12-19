import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groupByProject, owningDirectory } from './lint-file.mjs';

const configs = new Set([
  'libs/core',
  'libs/style-testing',
  'libs/style-testing/attestation-app',
]);
const hasConfig = (directory) => configs.has(directory);

test('a file belongs to the nearest project config above it', () => {
  assert.equal(
    owningDirectory('libs/core/src/lib/craft-router.ts', hasConfig),
    'libs/core',
  );
  assert.equal(
    owningDirectory('libs/style-testing/src/a.ts', hasConfig),
    'libs/style-testing',
  );
  // A project nested in another one is linted with its own config.
  assert.equal(
    owningDirectory(
      'libs/style-testing/attestation-app/src/review-app.model.ts',
      hasConfig,
    ),
    'libs/style-testing/attestation-app',
  );
});

test('a file outside every project falls back to the root config', () => {
  assert.equal(owningDirectory('tools/check-unsafe-casts.mjs', hasConfig), '.');
  assert.equal(owningDirectory('eslint.config.mjs', hasConfig), '.');
});

test('groups the files by project, with paths relative to it', () => {
  assert.deepEqual(
    [
      ...groupByProject(
        [
          'libs/core/src/a.ts',
          'tools/x.mjs',
          'libs/core/src/b.ts',
          'libs/style-testing/attestation-app/src/c.ts',
        ],
        hasConfig,
      ),
    ],
    [
      ['libs/core', ['src/a.ts', 'src/b.ts']],
      ['.', ['tools/x.mjs']],
      ['libs/style-testing/attestation-app', ['src/c.ts']],
    ],
  );
});
