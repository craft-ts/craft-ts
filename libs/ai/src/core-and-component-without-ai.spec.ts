import { basename, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
// eslint-disable-next-line @nx/enforce-module-boundaries -- The entry-point check reads the shared import-graph walker from workspace tooling.
import {
  modulesOfEntry,
  packagesOfEntry,
} from '../../../tools/entry-imports.mjs';

/**
 * The AI overlay, the debug-session recorder, replay and guided resume live in
 * `@craft-ts/ai` so that an application importing `@craft-ts/core` or
 * `@craft-ts/component` never loads them. The only trace left in core is the
 * `debug-session-recorder` seam the runtime reports through. The checks read
 * the sources rather than a bundle, so a failure names the module at fault.
 */
const sourceRoot = dirname(fileURLToPath(import.meta.url));
const libsRoot = join(sourceRoot, '../..');

const coreAndComponentEntries = [
  'core/src/index.ts',
  'core/src/server.ts',
  'core/src/testing.ts',
  'core/src/devtools.ts',
  'core/src/internal.ts',
  'component/src/index.ts',
  'component/src/style.ts',
  'component/testing/public-api.ts',
];

/** File names of the AI modules, the core recorder seam excepted. */
const AI_MODULE =
  /^(?:ai-.*|send-context.*|guided-resume.*|debug-session-(?!recorder\.ts$).*)\.ts$/;

const aiModulesOf = (entry: string) =>
  [...modulesOfEntry(entry)]
    .filter(
      (file) =>
        AI_MODULE.test(basename(file)) ||
        file.startsWith(join(libsRoot, 'ai') + '/'),
    )
    .map((file) => relative(libsRoot, file));

describe('@craft-ts/core and @craft-ts/component without the AI tooling', () => {
  it.each(coreAndComponentEntries)('%s loads no AI module', (entry) => {
    expect(aiModulesOf(join(libsRoot, entry))).toEqual([]);
  });

  it.each(coreAndComponentEntries)(
    '%s never imports @craft-ts/ai, not even for a type',
    (entry) => {
      const packages = packagesOfEntry(join(libsRoot, entry), {
        typesToo: true,
      });
      expect(
        [...packages.keys()].filter((name) => name.startsWith('@craft-ts/ai')),
      ).toEqual([]);
    },
  );

  it('sees the AI modules from the @craft-ts/ai entry', () => {
    // Guards the guard: a walker or a pattern that found nothing would make
    // every check above pass for the wrong reason.
    expect(aiModulesOf(join(sourceRoot, 'index.ts'))).toEqual(
      expect.arrayContaining([
        'ai/src/lib/send-context-session.ts',
        'ai/src/lib/send-context-to-ai.ts',
        'ai/src/lib/ai-send-context-chat.ts',
        'ai/src/lib/guided-resume.ts',
        'ai/src/lib/debug-session-replay.ts',
      ]),
    );
  });
});
