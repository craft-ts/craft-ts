import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const docsRoot = fileURLToPath(new URL('..', import.meta.url));
const repoRoot = join(docsRoot, '../..');
const learnRoot = join(docsRoot, 'learn');
const snippetsRoot = join(docsRoot, 'tests/snippets/learn');

const pages = readdirSync(learnRoot).filter((name) => name.endsWith('.md'));
const steps = readdirSync(snippetsRoot)
  .filter((name) => /^\d\d-/.test(name))
  .sort();

const read = (path: string) => readFileSync(path, 'utf8');

const sourcesOf = (step: string): Map<string, string> => {
  const root = join(snippetsRoot, step, 'src');
  return new Map(
    readdirSync(root, { recursive: true, encoding: 'utf8' })
      .filter((name) => name.endsWith('.ts'))
      .map((name) => [name, read(join(root, name))]),
  );
};

describe('learn tutorial', () => {
  // A fragment that is not meant to compile says so: ```ts no-check
  it('shows no hand-written TypeScript', () => {
    const handWritten = pages.flatMap((page) =>
      read(join(learnRoot, page))
        .split('\n')
        .flatMap((line, index) =>
          /^\s*(`{3,}|~{3,})\s*(ts|tsx|typescript)\b/.test(line) &&
          !/\bno-check\b/.test(line)
            ? [`${page}:${index + 1}`]
            : [],
        ),
    );

    expect(handWritten).toEqual([]);
  });

  it('displays every file a step adds or changes', () => {
    let previous = new Map<string, string>();
    const hidden = steps.flatMap((step) => {
      const page = read(join(learnRoot, `${step}.md`));
      const current = sourcesOf(step);
      const missing = [...current].flatMap(([name, source]) =>
        source === previous.get(name) ||
        // Stand-ins for the files `craft create` already wrote.
        /^export (\*|\{ default \}) from '(\.\.\/)+_app\//m.test(source) ||
        page.includes(`<<< @/tests/snippets/learn/${step}/src/${name}`)
          ? []
          : [`${step}: ${name}`],
      );
      previous = current;
      return missing;
    });

    expect(hidden).toEqual([]);
  });

  // One program per step: each declares its own route registry.
  it.each(steps)(
    'type-checks the app as it stands after %s',
    (step) => {
      const config = join(docsRoot, `.tsconfig.learn-${step}.json`);
      writeFileSync(
        config,
        JSON.stringify({
          extends: './tsconfig.spec.json',
          include: [`tests/snippets/learn/${step}/src/**/*.ts`],
          exclude: [],
        }),
      );
      try {
        const result = spawnSync(
          process.execPath,
          [
            'tools/tsc.mjs',
            '-p',
            relative(repoRoot, config),
            '--noEmit',
            '--pretty',
            'false',
          ],
          { cwd: repoRoot, encoding: 'utf8' },
        );
        expect(result.status, result.stdout + result.stderr).toBe(0);
      } finally {
        rmSync(config, { force: true });
      }
    },
    180_000,
  );
});
