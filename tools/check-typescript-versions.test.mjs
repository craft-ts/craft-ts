import assert from 'node:assert/strict';
import test from 'node:test';
import { majorOf, versionProblems } from './check-typescript-versions.mjs';

test('reads the major of a tsc banner or a package version', () => {
  assert.equal(majorOf('Version 7.0.2'), 7);
  assert.equal(majorOf('6.0.3'), 6);
  assert.equal(majorOf('garbage'), null);
});

test('accepts tsc 7 next to typescript 6', () => {
  assert.deepEqual(
    versionProblems({
      tscVersion: 'Version 7.0.2',
      tsgoVersion: 'Version 7.0.2',
      typescriptVersion: '6.0.3',
    }),
    [],
  );
});

test('rejects a tsc that is not 7.x', () => {
  const [problem, ...others] = versionProblems({
    tscVersion: 'Version 6.0.3',
    tsgoVersion: 'Version 7.0.2',
    typescriptVersion: '6.0.3',
  });
  assert.match(problem, /not 7\.x/);
  assert.equal(others.length, 0);
});

test('rejects a typescript package that is not 6.x', () => {
  const problems = versionProblems({
    tscVersion: 'Version 7.0.2',
    tsgoVersion: 'Version 7.0.2',
    typescriptVersion: '7.0.2',
  });
  assert.equal(problems.length, 1);
  assert.match(problems[0], /compiler API/);
});

test('accepts a 7.x tsgo and rejects one that is missing', () => {
  const problems = versionProblems({
    tscVersion: 'Version 7.0.2',
    tsgoVersion: 'Version 7.0.0-dev.20260707.2',
    typescriptVersion: '6.0.3',
  });
  assert.equal(problems.length, 0);
  const [problem, ...others] = versionProblems({
    tscVersion: 'Version 7.0.2',
    tsgoVersion: 'unreadable (spawn ENOENT)',
    typescriptVersion: '6.0.3',
  });
  assert.match(problem, /craft-tsgo/);
  assert.equal(others.length, 0);
});
