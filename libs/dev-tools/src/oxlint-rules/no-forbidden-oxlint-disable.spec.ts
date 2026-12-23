import { describe, expect, it } from 'vitest';
import { RuleLinter } from './rule-linter';
import rule from './no-forbidden-oxlint-disable.cjs';

describe('no-forbidden-oxlint-disable', () => {
  it('reports a protected rule and allows unrelated disables', async () => {
    const [result] = createOxlint().lintText(
      [
        '// oxlint-disable-next-line no-console -- temporary adapter',
        'const value = 1;',
        '// oxlint-disable-next-line no-alert',
        'const other = 2;',
      ].join('\n'),
      'fixture.ts',
    );

    expect(result.messages).toHaveLength(1);
    expect(result.messages[0]?.message).toContain(
      "The Oxlint rule 'no-console' is protected",
    );
  });

  it('reports protected rules in line and block directives', async () => {
    const [result] = createOxlint().lintText(
      [
        'const value = 1; /* oxlint-disable-line no-console */',
        '/* oxlint-disable-next-line no-console */',
        'const other = 2;',
      ].join('\n'),
      'fixture.ts',
    );

    expect(result.messages).toHaveLength(2);
    expect(
      result.messages.every((message) =>
        message.message.includes("'no-console' is protected"),
      ),
    ).toBe(true);
  });
});

function createOxlint() {
  return new RuleLinter({
    plugins: { local: { rules: { 'no-forbidden-oxlint-disable': rule } } },
    rules: {
      'local/no-forbidden-oxlint-disable': [
        'error',
        { forbiddenRules: ['no-console'] },
      ],
    },
  });
}
