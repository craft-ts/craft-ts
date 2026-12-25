import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '../../..');

const plugin = createRequire(import.meta.url)(
  join(repoRoot, 'libs/dev-tools/src/oxlint-rules/index.cjs'),
);
const rules = Object.keys(plugin.rules);
/** `craft-ts/<name>` also names a preset, e.g. `craft-ts/a11y`. */
const known = new Set([...rules, ...Object.keys(plugin.configs)]);

/** Mentions that are right although the rule does not exist. */
const ALLOWED = new Set([
  // The migration guide names the rule a release removed.
  'apps/docs/resources/migration.md: prefer-inline-route-providers',
  // Stale: to be replaced by `prefer-craft-http-transport`, then removed here.
  'apps/docs/learn/04-compose.md: prefer-craft-http-client',
]);

const markdownFiles = (directory: string): string[] =>
  readdirSync(join(repoRoot, directory), { withFileTypes: true }).flatMap(
    (entry) => {
      const path = join(directory, entry.name);
      if (entry.name === 'node_modules' || entry.name.startsWith('.'))
        return [];
      if (entry.isDirectory()) return markdownFiles(path);
      return entry.name.endsWith('.md') ? [path] : [];
    },
  );

describe('Oxlint rule names in the documentation and the skills', () => {
  it('only names rules the plugin exports', () => {
    const unknown = ['apps/docs', 'packages/mcp']
      .flatMap(markdownFiles)
      .flatMap((file) =>
        [
          ...readFileSync(join(repoRoot, file), 'utf8').matchAll(
            // Not the `@craft-ts/<package>` names, nor paths.
            /(?<![@\w./-])craft-ts\/([a-z][a-z0-9-]*)/g,
          ),
        ]
          .map((match) => `${file}: ${match[1]}`)
          .filter((mention) => !known.has(mention.split(': ')[1])),
      );

    expect(unknown.filter((mention) => !ALLOWED.has(mention))).toEqual([]);
  });

  it('documents every rule of the plugin on the Oxlint rules page', () => {
    const page = readFileSync(
      join(repoRoot, 'apps/docs/guide/routing/oxlint-rules.md'),
      'utf8',
    );

    expect(rules.filter((rule) => !page.includes(rule))).toEqual([]);
  });
});
