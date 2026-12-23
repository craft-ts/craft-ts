import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { packageEntryPoints, workspaceRoot } from './package-entry-points';

/**
 * The README files are the first code a reader copies, and they are not
 * pages of the documentation site: nothing imported them from a tested
 * snippet, so they drifted to a `craftComponent` signature that no longer
 * existed. This test type-checks every TypeScript block of the root README and
 * of the libs/* and packages/* READMEs against the workspace sources.
 *
 * A package import resolves to the entry point its manifest publishes (the
 * `exports` field), so a README cannot import a subpath readers do not get.
 *
 * A block that is deliberately partial opts out with an explicit annotation on
 * its fence — ```ts no-check — so an exclusion is visible where it is made.
 */

const tscBin = join(workspaceRoot, 'node_modules/.bin/tsrs');

const TS_LANGS = new Set(['ts', 'typescript', 'mts', 'cts']);
const NO_CHECK = /(^|\s)no-check(\s|$)/;

type ReadmeBlock = {
  /** README path relative to the workspace root. */
  readonly readme: string;
  /** 1-based line of the opening fence. */
  readonly fenceLine: number;
  readonly code: string;
  readonly checked: boolean;
};

const readmePaths = (): string[] => {
  const nested = ['libs', 'packages'].flatMap((dir) =>
    readdirSync(join(workspaceRoot, dir), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => `${dir}/${entry.name}/README.md`)
      .filter((path) => existsSync(join(workspaceRoot, path))),
  );
  return ['README.md', ...nested.sort()];
};

/** TypeScript fenced blocks of one Markdown file, CommonMark fences only. */
const extractTypeScriptBlocks = (
  readme: string,
  markdown: string,
): ReadmeBlock[] => {
  const blocks: ReadmeBlock[] = [];
  let open:
    | { fence: string; fenceLine: number; lang: string; meta: string }
    | undefined;
  let body: string[] = [];

  markdown.split('\n').forEach((line, index) => {
    if (open) {
      const close = /^\s{0,3}(`{3,}|~{3,})\s*$/.exec(line)?.[1];
      if (
        close &&
        close[0] === open.fence[0] &&
        close.length >= open.fence.length
      ) {
        if (TS_LANGS.has(open.lang)) {
          blocks.push({
            readme,
            fenceLine: open.fenceLine,
            code: body.join('\n'),
            checked: !NO_CHECK.test(open.meta),
          });
        }
        open = undefined;
        body = [];
        return;
      }
      body.push(line);
      return;
    }

    const match = /^\s{0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (!match) return;
    const [, fence = '', info = ''] = match;
    // A backtick fence's info string cannot contain a backtick: such a line is
    // inline code (```` ```ts ````), not a fence.
    if (fence[0] === '`' && info.includes('`')) return;
    const lang = /^\s*([\w-]*)/.exec(info)?.[1]?.toLowerCase() ?? '';
    open = {
      fence,
      fenceLine: index + 1,
      lang,
      meta: info.trim().slice(lang.length),
    };
  });

  return blocks;
};

const allBlocks = readmePaths().flatMap((readme) =>
  extractTypeScriptBlocks(
    readme,
    readFileSync(join(workspaceRoot, readme), 'utf8'),
  ),
);

/**
 * The base `paths`, made absolute, then every entry point a manifest declares
 * in `exports`: what a reader imports is what the README is checked against.
 */
const snippetPaths = (): Record<string, string[]> => {
  const basePath = join(workspaceRoot, 'tsconfig.base.json');
  const { config } = ts.readConfigFile(basePath, ts.sys.readFile);
  const basePaths = (config?.compilerOptions?.paths ?? {}) as Record<
    string,
    string[]
  >;
  const paths = Object.fromEntries(
    Object.entries(basePaths).map(([specifier, targets]) => [
      specifier,
      targets.map((target) => resolve(dirname(basePath), target)),
    ]),
  );
  for (const { specifier, source } of packageEntryPoints()) {
    paths[specifier] = [source];
  }
  return paths;
};

const snippetFileName = (block: ReadmeBlock) =>
  `${block.readme.replaceAll('/', '__')}.L${block.fenceLine}.ts`;

/** Rewrites `file(line,col): error` onto the README line it came from. */
const mapDiagnostics = (
  output: string,
  byFile: ReadonlyMap<string, ReadmeBlock>,
): string[] =>
  output
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => {
      const match = /([^/\\\s]+\.L\d+\.ts)\((\d+),(\d+)\): (.*)$/.exec(line);
      const block = match ? byFile.get(match[1] ?? '') : undefined;
      if (!match || !block) return line.trim();
      const readmeLine = block.fenceLine + Number(match[2]);
      return `${block.readme}:${readmeLine}:${match[3]} ${match[4]}`;
    });

describe('README TypeScript blocks', () => {
  it('finds the README examples', () => {
    expect(
      allBlocks.filter(({ readme }) => readme === 'README.md'),
    ).not.toEqual([]);
  });

  it(
    'type-check against the workspace API',
    () => {
      const checked = allBlocks.filter(({ checked }) => checked);
      const tmpRoot = join(workspaceRoot, 'tmp');
      mkdirSync(tmpRoot, { recursive: true });
      // Inside the workspace so `paths`, node_modules and the base tsconfig
      // resolve exactly as they do for the libraries; `tmp` is ignored.
      const dir = mkdtempSync(join(tmpRoot, 'readme-snippets-'));
      const byFile = new Map<string, ReadmeBlock>();

      try {
        for (const block of checked) {
          const name = snippetFileName(block);
          byFile.set(name, block);
          // Each block is its own module, as it is in the reader's project.
          writeFileSync(join(dir, name), `${block.code}\nexport {};\n`);
        }
        writeFileSync(
          join(dir, 'tsconfig.json'),
          JSON.stringify(
            {
              extends: join(workspaceRoot, 'tsconfig.base.json'),
              compilerOptions: {
                noEmit: true,
                paths: snippetPaths(),
                types: ['node', 'vite/client'],
                erasableSyntaxOnly: false,
              },
              files: [...byFile.keys()],
            },
            null,
            2,
          ),
        );

        let output = '';
        try {
          execFileSync(tscBin, ['-p', dir, '--noEmit', '--pretty', 'false'], {
            cwd: workspaceRoot,
            encoding: 'utf8',
            stdio: 'pipe',
          });
        } catch (error) {
          const failure = error as { stdout?: string; stderr?: string };
          output = `${failure.stdout ?? ''}${failure.stderr ?? ''}`;
          if (output.trim() === '') throw error;
        }

        expect(mapDiagnostics(output, byFile)).toEqual([]);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
    10 * 60_000,
  );
});
