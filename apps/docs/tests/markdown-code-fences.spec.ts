import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const docsRoot = fileURLToPath(new URL('..', import.meta.url));

const walkMarkdown = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name === 'node_modules') return [];
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return walkMarkdown(path);
    return entry.name.endsWith('.md') ? [path] : [];
  });

/** Lines of every fenced code block, with their line number. */
const codeLines = (content: string) => {
  const lines: { line: number; text: string }[] = [];
  let fence: string | undefined;
  content.split('\n').forEach((text, index) => {
    const marker = /^\s*(`{3,}|~{3,})/.exec(text)?.[1];
    if (marker && !fence) {
      fence = marker;
      return;
    }
    if (marker && fence && /^\s*(`{3,}|~{3,})\s*$/.test(text)) {
      fence = undefined;
      return;
    }
    if (fence) lines.push({ line: index + 1, text });
  });
  return lines;
};

describe('documentation code blocks', () => {
  // Outside a generator, a formatter parses `yield* x` as the identifier
  // `yield` times `x` and prints `yield * x`, which no reader can copy. The
  // Markdown override in .prettierrc keeps code blocks as written; this test
  // keeps the broken form from coming back.
  it('keep yield* delegation intact', () => {
    const broken = walkMarkdown(docsRoot).flatMap((path) =>
      codeLines(readFileSync(path, 'utf8'))
        .filter(({ text }) => /\byield \*(\s|$)/.test(text))
        .map(
          ({ line, text }) =>
            `${relative(docsRoot, path)}:${line}: ${text.trim()}`,
        ),
    );

    expect(broken).toEqual([]);
  });
});
