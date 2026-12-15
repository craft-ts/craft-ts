// @vitest-environment node
import {
  craftService,
  craftComputed,
  query,
  settled,
  state,
} from '@craft-ts/core';
import { describe, expect, it } from 'vitest';
import {
  asyncStateNode,
  craftComponent,
  withProviders,
  div,
  p,
  pendingNode,
  provideCraftRootComponent,
  renderCraft,
  span,
} from '../index';

describe('Craft server renderer without browser globals', () => {
  it('renders state, styles and a blocking query in a Node environment', async () => {
    const { NodeSsrAppView, provideNodeSsrAppView } = craftService(
      { name: 'nodeSsrAppView', providedIn: 'toProvide' },
      function* () {
        yield* state('title', 'server');
        const result = yield* query('nodeQuery', {
          params: () => true,
          loader: async () => 'resolved in node',
        });
        yield* craftComputed('resolved', function* () {
          return yield* settled(result);
        });
      },
    );

    const app = craftComponent('NodeSsrApp', function* () {
      const { title, resolved, nodeQuery } = yield* NodeSsrAppView();
      return div([
        asyncStateNode(nodeQuery, { loading: () => p('pending') }),
        div([
          p(title),
          span(function* () {
            return String(yield* resolved());
          }),
        ]).pipe(pendingNode({ ssr: 'block' })),
      ]);
    }).pipe(withProviders(() => [provideNodeSsrAppView()]));

    expect(globalThis.document).toBeUndefined();
    const rendered = await renderCraft({
      config: { providers: [provideCraftRootComponent(app)] },
    });

    expect(rendered.rootHtml).toContain('server');
    expect(rendered.rootHtml).toContain('resolved in node');
  });
});
