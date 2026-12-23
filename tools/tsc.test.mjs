import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compilerFor, tscBinary } from './tsc.mjs';

const usesTsrs = (args, env) =>
  /tsrs[\\/]bin[\\/]tsrs$/.test(compilerFor(args, undefined, env));

test('a check that writes nothing runs on tsrs outside CI', () => {
  assert.equal(usesTsrs(['-p', 'x.json', '--noEmit'], {}), true);
});

test('CI and anything that writes files stay on TypeScript', () => {
  const typescript = tscBinary();
  assert.equal(
    compilerFor(['--noEmit'], undefined, { CI: 'true' }),
    typescript,
  );
  assert.equal(compilerFor(['-b', 'x.json'], undefined, {}), typescript);
  assert.equal(
    compilerFor(['-b', 'x.json'], undefined, { CRAFT_TSC: 'tsrs' }),
    typescript,
  );
});

test('CRAFT_TSC picks the compiler, and refuses an unknown one', () => {
  assert.equal(usesTsrs(['--noEmit'], { CI: 'true', CRAFT_TSC: 'tsrs' }), true);
  assert.equal(usesTsrs(['--noEmit'], { CRAFT_TSC: 'typescript' }), false);
  assert.throws(() => compilerFor([], undefined, { CRAFT_TSC: 'tsgo' }));
});
