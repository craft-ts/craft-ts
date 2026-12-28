import { describe, expect, test } from 'vitest';
import {
  interactiveElementNamedViolations,
  type DependencyGraph,
} from '@craft-ts/dev-tools';
import { withoutTsrxTwin } from './tsrx-twins';

const unnamed = (page: string) => ({
  id: page,
  kind: 'template-element' as const,
  label: 'button',
  filePath: `apps/demo/src/app/examples/tsrx/${page}.tsrx`,
  details: { tag: 'button', missing: true },
});

describe('the .tsrx twin pages', () => {
  const graph = {
    rootDir: '.',
    nodes: ['loading-orders-tsrx', 'task-board-tsrx', 'third-page'].map(
      unnamed,
    ),
    edges: [{ from: 'third-page', to: 'task-board-tsrx', kind: 'depends-on' }],
  } as unknown as DependencyGraph;

  test('leaves out the two named copies, and checks a third page', () => {
    const filtered = withoutTsrxTwin(graph);

    expect(
      interactiveElementNamedViolations(filtered).map((found) => found.id),
    ).toEqual(['third-page']);
    expect(filtered.edges).toEqual([]);
  });
});
