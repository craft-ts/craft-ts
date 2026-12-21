import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  compareWithBaseline,
  countWarnings,
  eslintInvocation,
  lowerBaseline,
  toBaseline,
  topFiles,
} from './check-lint-warnings.mjs';

const root = '/repo';
const warning = (ruleId) => ({ ruleId, severity: 1, message: 'm' });
const error = (ruleId) => ({ ruleId, severity: 2, message: 'm' });

test('counts the warnings of each family, by file, and nothing else', () => {
  const report = countWarnings(
    [
      {
        filePath: '/repo/libs/a/src/x.ts',
        messages: [
          warning('@typescript-eslint/no-unused-vars'),
          warning('@typescript-eslint/no-unused-vars'),
          warning('@typescript-eslint/no-non-null-assertion'),
          warning('craft-ts/no-craft-use'),
          // An error already fails the lint target: not this ceiling's business.
          error('@typescript-eslint/no-unused-vars'),
          // `any` has its own ceiling, in check-unsafe-casts.
          warning('@typescript-eslint/no-explicit-any'),
          // A warning with no rule is a parse or directive message.
          {
            ruleId: null,
            severity: 1,
            message: 'Unused eslint-disable directive',
          },
        ],
      },
      {
        filePath: '/repo/libs/a/src/y.ts',
        messages: [warning('craft-ts/no-craft-use')],
      },
      { filePath: '/repo/libs/a/src/clean.ts', messages: [] },
    ],
    root,
  );

  assert.deepEqual(report.totals, {
    'no-unused-vars': 2,
    'no-non-null-assertion': 1,
    'craft-ts': 2,
  });
  assert.deepEqual(report.files, {
    'libs/a/src/x.ts': {
      'no-unused-vars': 2,
      'no-non-null-assertion': 1,
      'craft-ts': 1,
    },
    'libs/a/src/y.ts': { 'craft-ts': 1 },
  });
});

test('the baseline keeps the non-zero totals of each project, sorted', () => {
  const none = {
    'no-unused-vars': 0,
    'no-non-null-assertion': 0,
    'craft-ts': 0,
  };
  assert.deepEqual(
    toBaseline({
      'libs/b': { totals: { ...none, 'craft-ts': 2 }, files: {} },
      'libs/a': { totals: none, files: {} },
      'apps/c': { totals: { ...none, 'no-unused-vars': 1 }, files: {} },
    }),
    { 'apps/c': { 'no-unused-vars': 1 }, 'libs/b': { 'craft-ts': 2 } },
  );
});

test('fails on any increase, reports decreases, gives a new project a ceiling of zero', () => {
  const baseline = {
    'libs/a': { 'no-unused-vars': 5, 'craft-ts': 3 },
    'libs/gone': { 'craft-ts': 1 },
  };
  const current = {
    'libs/a': { 'no-unused-vars': 6, 'craft-ts': 2 },
    'libs/new': { 'no-non-null-assertion': 1 },
  };

  assert.deepEqual(compareWithBaseline(baseline, current), {
    increases: [
      { project: 'libs/a', family: 'no-unused-vars', before: 5, now: 6 },
      {
        project: 'libs/new',
        family: 'no-non-null-assertion',
        before: 0,
        now: 1,
      },
    ],
    decreases: [
      { project: 'libs/a', family: 'craft-ts', before: 3, now: 2 },
      { project: 'libs/gone', family: 'craft-ts', before: 1, now: 0 },
    ],
  });
  assert.deepEqual(compareWithBaseline(current, current), {
    increases: [],
    decreases: [],
  });
});

test('a count that reaches the ceiling is green: only growth fails', () => {
  const baseline = { 'libs/a': { 'craft-ts': 3 } };
  assert.equal(
    compareWithBaseline(baseline, { 'libs/a': { 'craft-ts': 3 } }).increases
      .length,
    0,
  );
  assert.equal(
    compareWithBaseline(baseline, { 'libs/a': { 'craft-ts': 4 } }).increases
      .length,
    1,
  );
});

test('--update lowers a ceiling and refuses to raise one', () => {
  const baseline = { 'libs/a': { 'no-unused-vars': 5, 'craft-ts': 3 } };

  assert.deepEqual(
    lowerBaseline(baseline, { 'libs/a': { 'no-unused-vars': 4 } }),
    { baseline: { 'libs/a': { 'no-unused-vars': 4 } }, rejected: [] },
  );
  assert.deepEqual(
    lowerBaseline(baseline, {
      'libs/a': { 'no-unused-vars': 6, 'craft-ts': 1 },
    }),
    {
      rejected: [
        { project: 'libs/a', family: 'no-unused-vars', before: 5, now: 6 },
      ],
    },
  );
});

test('names the heaviest files of a family first, and only that family', () => {
  const report = {
    'libs/a': {
      totals: {},
      files: {
        'libs/a/small.ts': { 'craft-ts': 1 },
        'libs/a/big.ts': { 'craft-ts': 4, 'no-unused-vars': 9 },
        'libs/a/other.ts': { 'no-unused-vars': 2 },
      },
    },
  };
  assert.deepEqual(topFiles(report, 'libs/a', 'craft-ts'), [
    '4\tlibs/a/big.ts',
    '1\tlibs/a/small.ts',
  ]);
  assert.deepEqual(topFiles(report, 'libs/a', 'craft-ts', 1), [
    '4\tlibs/a/big.ts',
  ]);
});

test('runs ESLint as the lint target of the project does', () => {
  assert.deepEqual(
    eslintInvocation('libs/a', {
      executor: 'nx:run-commands',
      options: {
        cwd: '.',
        command: 'eslint libs/a --config libs/a/eslint.config.mjs',
        'max-warnings': -1,
      },
    }),
    { cwd: '.', args: ['--config', 'libs/a/eslint.config.mjs', 'libs/a'] },
  );
  assert.deepEqual(
    eslintInvocation('libs/a', {
      executor: 'nx:run-commands',
      options: {
        cwd: '.',
        command:
          'eslint "libs/a/e2e/**/*.ts" --config libs/a/eslint.config.mjs',
      },
    }),
    {
      cwd: '.',
      args: ['--config', 'libs/a/eslint.config.mjs', 'libs/a/e2e/**/*.ts'],
    },
  );
  assert.deepEqual(
    eslintInvocation('libs/a', {
      executor: 'nx:run-commands',
      options: { command: 'eslint .', cwd: 'libs/a' },
    }),
    { cwd: 'libs/a', args: ['.'] },
  );
  assert.deepEqual(
    eslintInvocation('libs/a', {
      executor: 'nx:run-commands',
      options: { command: 'eslint . --max-warnings 0' },
    }),
    undefined,
  );
});
