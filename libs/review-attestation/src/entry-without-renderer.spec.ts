import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
// eslint-disable-next-line @nx/enforce-module-boundaries -- The entry-point check reads the shared import-graph walker from workspace tooling.
import {
  CRAFT_RENDERER_PACKAGE,
  packagesOfEntry,
} from '../../../tools/entry-imports.mjs';

/**
 * Producing a style attestation — the scenario matrix, the layout digest, the
 * observations handed to `@craft-ts/attest` — must not require the CraftTS
 * renderer. The review UI (`./review`) is a CraftTS application and is the one
 * documented exception; it is not reachable from the main entry.
 */
const sourceRoot = dirname(fileURLToPath(import.meta.url));
const main = join(sourceRoot, 'index.ts');

describe('@craft-ts/style-testing without the CraftTS renderer', () => {
  it('the main entry reaches neither @craft-ts/component nor @craft-ts/core', () => {
    const offenders = [...packagesOfEntry(main, { typesToo: true })]
      .filter(([name]) => CRAFT_RENDERER_PACKAGE.test(name))
      .map(([name, file]) => `${name} (from ${relative(sourceRoot, file)})`);
    expect(offenders).toEqual([]);
  });

  it('the main entry loads only the style vocabulary and the contrast maths', () => {
    expect(
      [...packagesOfEntry(main).keys()]
        .filter((name) => !name.startsWith('node:'))
        .sort(),
    ).toEqual(['@craft-ts/dev-tools/contrast', '@craft-ts/style']);
  });
});
