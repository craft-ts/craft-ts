import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dependencyProblems } from './check-dependencies.mjs';

test('accepts a package declared in any section, at a range holding the installed version', () => {
  assert.deepEqual(
    dependencyProblems(
      {
        dependencies: { a: '^1.0.0' },
        peerDependencies: { b: '>=2 <4' },
        optionalDependencies: { c: '~3.1.0' },
      },
      { a: '1.4.0', b: '3.0.0', c: '3.1.9' },
    ),
    [],
  );
});

test('reports a missing, an unused and an outdated package', () => {
  assert.deepEqual(
    dependencyProblems(
      { dependencies: { unused: '^1.0.0', old: '^1.0.0' } },
      { missing: '1.0.0', old: '2.0.0' },
    ),
    [
      'imports "missing" without declaring it',
      'declares "unused" and never imports it',
      'declares "old" ^1.0.0, but 2.0.0 is installed',
    ],
  );
});

test('leaves alone ignored packages, workspace links and open ranges', () => {
  assert.deepEqual(
    dependencyProblems(
      { peerDependencies: { tslib: '^2.0.0', any: '*', link: 'workspace:*' } },
      { vitest: '4.0.0', any: '1.0.0', link: '0.1.0' },
      ['tslib', 'vitest'],
    ),
    [],
  );
});
