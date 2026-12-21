import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { parseSource, readJsonc, walk } from './oxc.mjs';

test('reads a tsconfig with comments and trailing commas', () => {
  const directory = mkdtempSync(join(tmpdir(), 'oxc-'));
  const file = join(directory, 'tsconfig.json');
  writeFileSync(
    file,
    `{
  // a comment
  "references": [{ "path": "./lib", },], /* another */
}`,
  );
  assert.deepEqual(readJsonc(file), { references: [{ path: './lib' }] });
});

test('refuses a tsconfig that is not JSON', () => {
  const directory = mkdtempSync(join(tmpdir(), 'oxc-'));
  const file = join(directory, 'tsconfig.json');
  writeFileSync(file, '{ "references": ');
  assert.throws(() => readJsonc(file), /tsconfig\.json/);
});

test('walks every node and every comment of a source', () => {
  const { program, comments } = parseSource(
    'a.ts',
    'const a: any = 1; // note',
  );
  const types = [];
  walk(program, (node) => {
    types.push(node.type);
  });
  assert.ok(types.includes('TSAnyKeyword'));
  assert.equal(comments.length, 1);
});
