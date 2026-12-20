// @vitest-environment node
import {
  withProviders,
  craftService,
  craftComputed,
  query,
  settled,
  state,
  type CraftServiceInput,
} from '@craft-ts/core';
import { describe, expect, it } from 'vitest';
import {
  asyncStateNode,
  craftComponent,
  div,
  forNode,
  p,
  pendingNode,
  provideCraftRootComponent,
  renderCraft,
  span,
  ul,
  li,
  type Input,
} from '../index';
import { slotted } from './async-slot.fixture';

describe('Craft server renderer without browser globals', () => {
  it('renders state, styles and a blocking query in a Node environment', async () => {
    const { NodeSsrAppView, provideNodeSsrAppView } = craftService(
      { name: 'nodeSsrAppView', providedIn: 'toProvide' },
      function* () {
        yield* state('title', 'server');
        const result = yield* query('nodeQuery', {
          params: () => true as const,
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
        slotted(asyncStateNode(nodeQuery, { loading: () => p('pending') })),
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

  // Ordinals differ between Node and a DOM runtime: checked where the server runs.
  it('keeps the values of list rows, even a lone one, and sends the rest', async () => {
    const { NodeRowView, provideNodeRowView } = craftService(
      { name: 'nodeRowView', providedIn: 'toProvide' },
      function* (inputs: {
        readonly $provided: { readonly label: CraftServiceInput<string> };
      }) {
        yield* state('label', yield* inputs.$provided.label());
      },
    );
    const { NodeListView, provideNodeListView } = craftService(
      { name: 'nodeListView', providedIn: 'toProvide' },
      function* () {
        yield* state('title', 'list');
      },
    );
    const row = craftComponent(
      'NodeRow',
      function* (_: { readonly label: Input<string> }) {
        const { label } = yield* NodeRowView();
        return li(function* () {
          return yield* label();
        });
      },
    ).pipe(withProviders(({ label }) => [provideNodeRowView({ label })]));
    const app = craftComponent('NodeListApp', function* () {
      const { title } = yield* NodeListView();
      return div([
        p(title),
        ul(
          forNode(['b'], { track: (item) => item }, (item) =>
            row({ label: item }),
          ),
        ),
      ]);
    }).pipe(withProviders(() => [provideNodeListView()]));

    const rendered = await renderCraft({
      config: { providers: [provideCraftRootComponent(app)] },
      securityPolicy: { transfer: { mode: 'legacy' } },
    });
    const sent = JSON.parse(
      /<script id="__CRAFT_TRANSFER__"[^>]*>(.*?)<\/script>/s.exec(
        rendered.html,
      )![1],
    );

    expect(Object.values(sent.values)).toEqual(['list']);
    expect(sent.untransferred).toEqual([
      expect.stringMatching(/component:NodeRow#\d+ .* state:label#1$/),
    ]);
  });
});
