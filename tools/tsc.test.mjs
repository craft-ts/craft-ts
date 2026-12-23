import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tscBinary, typescriptBinary } from './tsc.mjs';

test('everything runs on tsrs, in CI too', () => {
  for (const env of [{}, { CI: 'true' }, { CRAFT_TSC: 'tsrs' }]) {
    assert.match(tscBinary(undefined, env), /tsrs[\\/]bin[\\/]tsrs$/);
  }
});

test('CRAFT_TSC=typescript runs the original compiler', () => {
  assert.equal(
    tscBinary(undefined, { CRAFT_TSC: 'typescript' }),
    typescriptBinary(),
  );
  assert.doesNotMatch(typescriptBinary(), /tsrs[\\/]bin/);
});

test('CRAFT_TSC refuses an unknown compiler', () => {
  assert.throws(
    () => tscBinary(undefined, { CRAFT_TSC: 'tsgo' }),
    /use "typescript" or "tsrs"/,
  );
});
