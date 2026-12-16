import { describe, expect, it } from 'vitest';
import {
  analyzeDependencyGraph,
  architectureReport,
  collectSchemaAxisBindings,
} from '@craft-ts/dev-tools';

// #region example
export function checkSchemaBoundAxes(tsConfigFilePath: string) {
  const graph = analyzeDependencyGraph({
    tsConfigFilePath,
    collectors: [collectSchemaAxisBindings],
  });

  return architectureReport(graph, {
    severity: { 'state-axis-schema-bound': 'error' },
    waivers: [
      {
        rule: 'state-axis-schema-bound',
        target: 'axis:src/shell.style.ts#drawerState',
        reason: 'Opened by the user; no data drives it.',
      },
    ],
  });
}
// #endregion example

describe('guide/testing/architecture/state-axis-schema-bound.md #example', () => {
  it('keeps the documented report type-safe', () => {
    expect(checkSchemaBoundAxes).toEqual(expect.any(Function));
  });
});
