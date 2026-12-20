import assert from 'node:assert/strict';
import test from 'node:test';
import { specifiersOfSource } from './entry-imports.mjs';

const read = (text, fileName = 'file.ts') =>
  specifiersOfSource(fileName, text).map(({ text: name, runtime }) => [
    name,
    runtime,
  ]);

test('flags a type-only import or export as not loaded at run time', () => {
  assert.deepEqual(
    read(`
import type { A } from 'a';
import { type B, type C } from 'b';
import { type D, e } from 'c';
import f, { type G } from 'd';
import * as h from 'e';
import {} from 'f';
import 'g';
export type { I } from 'i';
export { type J } from 'j';
export * from 'k';
export * as l from 'l';
export type * from 'm';
export const local = 1;
`),
    [
      ['a', false],
      ['b', false],
      ['c', true],
      ['d', true],
      ['e', true],
      ['f', true],
      ['g', true],
      ['i', false],
      ['j', false],
      ['k', true],
      ['l', true],
      ['m', false],
    ],
  );
});

test('finds dynamic imports and import types anywhere in the file', () => {
  assert.deepEqual(
    read(`
export async function load() {
  const module = await import('lazy');
  return module as typeof import('typed') & import('shape').Shape;
}
const dynamic = import(name);
`),
    [
      ['lazy', true],
      ['typed', false],
      ['shape', false],
    ],
  );
});

test('reads a tsx file', () => {
  assert.deepEqual(
    read(
      `import { x } from 'react';\nexport const a = <div>{x}</div>;`,
      'a.tsx',
    ),
    [['react', true]],
  );
});
