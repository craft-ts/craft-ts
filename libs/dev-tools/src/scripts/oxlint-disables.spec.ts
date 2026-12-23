import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it } from 'vitest';
import { scanOxlintDisables } from './oxlint-disables';

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(
    directories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true })),
  );
});

describe('scanOxlintDisables', () => {
  it('finds directives, preserves source, and ignores string literals', async () => {
    const root = await mkdtemp(join(tmpdir(), 'craft-oxlint-disables-'));
    directories.push(root);
    await mkdir(join(root, 'nested'));
    await writeFile(
      join(root, 'nested', 'example.ts'),
      [
        "const label = 'oxlint-disable no-warning-comments';",
        '// oxlint-disable-next-line @typescript-eslint/no-explicit-any -- legacy API',
        'const value: any = input;',
        '/* oxlint-disable-line no-console */ console.log(value);',
      ].join('\n'),
    );

    const result = scanOxlintDisables({ rootDir: root });

    expect(result).toHaveLength(2);
    expect(result[0]).toMatchObject({
      filePath: 'nested/example.ts',
      line: 2,
      highlightLine: 3,
      directive: 'disable-next-line',
      rule: '@typescript-eslint/no-explicit-any',
      reason: 'legacy API',
    });
    expect(result[1]).toMatchObject({
      line: 4,
      highlightLine: 4,
      directive: 'disable-line',
      rule: 'no-console',
    });
    expect(result[0]?.source).toContain('const value: any = input;');
  });

  it('reads comments only, keys by rule and ordinal, and keeps blanket directives', async () => {
    const root = await mkdtemp(join(tmpdir(), 'craft-oxlint-disables-'));
    directories.push(root);
    await writeFile(
      join(root, 'rule.spec.ts'),
      [
        "const fixture = '// oxlint-disable-next-line craft-ts/no-raw-class';",
        // A bare token scan loses its place after `${` and would read this.
        'const card = (prefix) => `${prefix}// oxlint-disable-next-line no-console -- in a string\\nx`;',
        '/* oxlint-disable */',
        'import a from "a";',
        '// oxlint-disable-next-line craft-ts/no-raw-class -- vendor widget',
        "div({ class: 'vendor' });",
        '// oxlint-disable-next-line craft-ts/no-raw-class, no-console',
        "div({ class: 'other' });",
      ].join('\n'),
    );

    const result = scanOxlintDisables({ rootDir: root });

    expect(result.map((entry) => entry.subject)).toEqual([
      'oxlint-disable:rule.spec.ts:*:1',
      'oxlint-disable:rule.spec.ts:craft-ts/no-raw-class:1',
      'oxlint-disable:rule.spec.ts:craft-ts/no-raw-class:2',
      'oxlint-disable:rule.spec.ts:no-console:1',
    ]);
    expect(result[1]).toMatchObject({ line: 5, reason: 'vendor widget' });
    expect(result[2]?.reason).toBeUndefined();
  });

  it('does not scan agent worktrees inside the project', async () => {
    const root = await mkdtemp(join(tmpdir(), 'craft-oxlint-disables-'));
    directories.push(root);
    await mkdir(join(root, '.claude', 'worktrees'), { recursive: true });
    await writeFile(
      join(root, '.claude', 'worktrees', 'ignored.ts'),
      '// oxlint-disable-next-line no-console\nconsole.log("ignored");',
    );
    await writeFile(
      join(root, 'kept.ts'),
      '// oxlint-disable-next-line no-console\nconsole.log("kept");',
    );

    const result = scanOxlintDisables({ rootDir: root });

    expect(result).toHaveLength(1);
    expect(result[0]?.filePath).toBe('kept.ts');
  });
});
