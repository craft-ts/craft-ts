import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
// eslint-disable-next-line @nx/enforce-module-boundaries -- The entry-point check reads the shared import-graph walker from workspace tooling.
import { packagesOfEntry } from '../../../tools/entry-imports.mjs';

/**
 * The register is subject-agnostic: it stores a judgement and decides whether
 * it still holds, for an application built with anything. It loads Node's
 * standard library and nothing else.
 */
const entry = join(dirname(fileURLToPath(import.meta.url)), 'index.ts');

describe('@craft-ts/attest', () => {
  it('loads no package beyond Node, at run time or for its types', () => {
    expect(
      [...packagesOfEntry(entry, { typesToo: true }).keys()].filter(
        (name) => !name.startsWith('node:'),
      ),
    ).toEqual([]);
  });
});
