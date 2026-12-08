import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
// eslint-disable-next-line @nx/enforce-module-boundaries -- The entry-point check reads the shared import-graph walker from workspace tooling.
import {
  CRAFT_RENDERER_PACKAGE,
  packagesOfEntry,
  specifiersOfSource,
} from '../../../tools/entry-imports.mjs';

/**
 * `@craft-ts/style` must work in an application that has no CraftTS renderer:
 * classes, static extraction and CSS emission, nothing else. The checks read
 * the sources rather than a bundle, so a failure names the file at fault.
 */
const sourceRoot = dirname(fileURLToPath(import.meta.url));
const main = join(sourceRoot, 'index.ts');
const vite = join(sourceRoot, 'plugin/vite.ts');

const rendererImports = (packages: Map<string, string>) =>
  [...packages]
    .filter(([name]) => CRAFT_RENDERER_PACKAGE.test(name))
    .map(([name, file]) => `${name} (from ${relative(sourceRoot, file)})`);

const sourcesOf = (directory: string): string[] =>
  readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return sourcesOf(path);
    return entry.name.endsWith('.ts') && !entry.name.endsWith('.spec.ts')
      ? [path]
      : [];
  });

describe('@craft-ts/style without the CraftTS renderer', () => {
  it('the main entry never loads @craft-ts/component or @craft-ts/core at run time', () => {
    expect(rendererImports(packagesOfEntry(main))).toEqual([]);
  });

  it('the main entry loads no package at all at run time', () => {
    // The vocabulary is plain data and pure functions: whatever it imports
    // lands in every browser bundle that styles a single element.
    expect([...packagesOfEntry(main).keys()]).toEqual([]);
  });

  it('the main entry does not even need the renderer types', () => {
    // A type-only import still has to resolve in the consumer's typecheck: an
    // application without @craft-ts/core would see every class typed `any`.
    expect(rendererImports(packagesOfEntry(main, { typesToo: true }))).toEqual(
      [],
    );
  });

  it('the vite entry emits CSS with nothing but Node and Vite', () => {
    expect(rendererImports(packagesOfEntry(vite, { typesToo: true }))).toEqual(
      [],
    );
    expect(
      [...packagesOfEntry(vite).keys()].filter(
        (name) => !name.startsWith('node:'),
      ),
    ).toEqual(['vite']);
  });

  it('no published source file imports the renderer', () => {
    const offenders = sourcesOf(sourceRoot).flatMap((file) =>
      specifiersOfSource(file, readFileSync(file, 'utf8'))
        .filter((specifier) => CRAFT_RENDERER_PACKAGE.test(specifier.text))
        .map(
          (specifier) => `${relative(sourceRoot, file)} → ${specifier.text}`,
        ),
    );
    expect(offenders).toEqual([]);
  });

  it('sees a renderer import when there is one', () => {
    // Guards the guard: a parser that found nothing would make every check
    // above pass for the wrong reason.
    expect(
      specifiersOfSource(
        'probe.ts',
        "import type { ChannelsOf } from '@craft-ts/core';\nexport { div } from '@craft-ts/component';\ntype T = import('@craft-ts/core').CraftChannels;",
      ),
    ).toEqual([
      { text: '@craft-ts/core', runtime: false },
      { text: '@craft-ts/component', runtime: true },
      { text: '@craft-ts/core', runtime: false },
    ]);
  });
});
