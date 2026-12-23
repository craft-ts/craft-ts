import { describe, expect, it } from 'vitest';
import { parseOxlintReport } from './oxlint-report';

describe('parseOxlintReport', () => {
  it('names a rule as a config does', () => {
    expect(
      parseOxlintReport(
        JSON.stringify({
          diagnostics: [
            {
              message: 'throw is forbidden',
              code: 'craft-ts(no-throw)',
              severity: 'error',
              filename: 'a.ts',
              labels: [{ span: { offset: 9, length: 5, line: 2, column: 3 } }],
            },
          ],
          number_of_files: 1,
        }),
      ),
    ).toEqual([
      {
        filePath: 'a.ts',
        line: 2,
        column: 3,
        severity: 'error',
        message: 'throw is forbidden',
        ruleId: 'craft-ts/no-throw',
      },
    ]);
  });

  it('tells a failure from an empty report', () => {
    expect(parseOxlintReport('{ "diagnostics": [] }')).toEqual([]);
    expect(parseOxlintReport('Failed to parse the configuration')).toBe(
      undefined,
    );
    expect(parseOxlintReport('')).toBe(undefined);
  });
});
