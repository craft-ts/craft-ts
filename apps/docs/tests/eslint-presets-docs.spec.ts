import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '../../..');

/** The presets the plugin really exports: the source this page is checked against. */
const exported = Object.keys(
  createRequire(import.meta.url)(
    join(repoRoot, 'libs/dev-tools/src/eslint-rules/index.cjs'),
  ).configs,
);

/**
 * Words that sit before "preset" without naming one ("an ESLint preset", "the
 * preset"). The list is closed on purpose: a word that is neither an exported
 * preset nor listed here fails the guard, so a removed preset cannot go on
 * being named and a new non-name word has to be admitted here, on sight.
 */
const NOT_A_PRESET_NAME = new Set([
  'a',
  'an',
  'the',
  'this',
  'that',
  'these',
  'those',
  'each',
  'every',
  'any',
  'no',
  'one',
  'same',
  'new',
  'eslint',
  'plugin',
  'runtime',
  'image',
  'aa',
  'accessibility',
]);

type PresetMention = { readonly name: string; readonly line: number };

/**
 * The presets a page names, in the two forms the documentation uses:
 * `configs.<name>` in code, and `<name> preset(s)` in prose, including a list
 * ("the recommended and Effect presets", "`a`, `b` or `c` presets").
 */
const presetMentions = (markdown: string): PresetMention[] => {
  const lineAt = (index: number) => markdown.slice(0, index).split('\n').length;
  const mentions: PresetMention[] = [];

  for (const match of markdown.matchAll(/\bconfigs\.([A-Za-z0-9]+)/g)) {
    mentions.push({ name: match[1], line: lineAt(match.index) });
  }

  const prose =
    /((?:[`\w-]+(?:\s*,\s*|\s+(?:and|or)\s+))*[`\w-]+)\s+presets?\b/g;
  for (const match of markdown.matchAll(prose)) {
    const words = match[1]
      .split(/\s*,\s*|\s+(?:and|or)\s+/)
      .map((word) => word.replaceAll('`', '').trim())
      .filter((word) => !NOT_A_PRESET_NAME.has(word.toLowerCase()));
    for (const name of words) {
      mentions.push({ name, line: lineAt(match.index) });
    }
  }
  return mentions;
};

const markdownFiles = (directory: string): string[] =>
  readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.md'))
    .map((entry) => join(entry.parentPath, entry.name))
    .filter((file) => !/node_modules|\.vitepress/.test(file));

const pages = [
  ...markdownFiles(join(repoRoot, 'apps/docs')),
  join(repoRoot, 'README.md'),
  ...readdirSync(join(repoRoot, 'libs'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => join(repoRoot, 'libs', entry.name, 'README.md'))
    .filter((file) => {
      try {
        readFileSync(file);
        return true;
      } catch {
        return false;
      }
    }),
];

const isExported = (name: string) =>
  exported.some((preset) => preset.toLowerCase() === name.toLowerCase());

describe('ESLint presets named by the documentation', () => {
  it('names only presets the plugin exports', () => {
    const unknown = pages.flatMap((file) =>
      presetMentions(readFileSync(file, 'utf8'))
        .filter(({ name }) => !isExported(name))
        .map(
          ({ name, line }) =>
            `${relative(repoRoot, file)}:${line} names the preset "${name}"`,
        ),
    );

    // The message carries the cause the source gives: the presets that exist.
    expect(unknown, `the plugin exports only: ${exported.join(', ')}`).toEqual(
      [],
    );
  });

  it('reads the pages it claims to guard', () => {
    const named = new Set(
      pages.flatMap((file) =>
        presetMentions(readFileSync(file, 'utf8')).map(({ name }) =>
          name.toLowerCase(),
        ),
      ),
    );

    // A pattern that stopped matching would pass the check above for nothing.
    for (const preset of ['recommended', 'plainfrontend']) {
      expect(named, `no page names the ${preset} preset`).toContain(preset);
    }
    expect(pages.length).toBeGreaterThan(100);
  });

  it('finds the preset that no longer exists, in each form the pages use', () => {
    expect(
      presetMentions('enabled in the recommended and Effect presets.').map(
        ({ name }) => name,
      ),
    ).toEqual(['recommended', 'Effect']);
    expect(
      presetMentions('inherited by the Effect\npreset and generated apps').map(
        ({ name }) => name,
      ),
    ).toEqual(['Effect']);
    expect(
      presetMentions('`recommended`, `plainFrontend` or `effect` presets').map(
        ({ name }) => name,
      ),
    ).toEqual(['recommended', 'plainFrontend', 'effect']);
    expect(
      presetMentions('spread craftRules.configs.effect.rules').map(
        ({ name }) => name,
      ),
    ).toEqual(['effect']);
    // Prose that names no preset stays unflagged.
    expect(presetMentions('an ESLint preset, the preset, this preset')).toEqual(
      [],
    );
  });
});
