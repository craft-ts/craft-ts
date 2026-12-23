import { beforeAll, describe, expect, it } from 'vitest';
import {
  assertCraftEffectNoImperativeSync,
  assertCraftEffectNoNetwork,
  assertDeclarativeArchitecture,
  assertInsertSelectUnique,
  assertInteractiveElementNamed,
  assertLazyRouteTargetsStayLazy,
  assertNoAppConfigRouteCycles,
  assertNoUnusedPrimitiveMethods,
  assertPersistedPrimitiveHasUnique,
  assertPrimitiveMethodsUsedOnce,
  assertQueryMutationHasServerState,
  assertResourceParamsPreferQueryParams,
  assertRouteComponentsInSeparateFiles,
  assertRouteDiProofs,
  assertRuntimeEntityNamesUnique,
} from '@craft-ts/dev-tools';
import { knownFindings } from './known-findings';
import { loadArchitectureGraph } from './load-graph';
import { architectureWaiverList } from './waivers';

type Graph = Awaited<ReturnType<typeof loadArchitectureGraph>>['graph'];

/** What an assertion reports, without the paths' root and line numbers. */
function findingsOf(assertion: () => void, rootDir: string): string[] {
  try {
    assertion();
    return [];
  } catch (error) {
    return (error as Error).message
      .split('\n')
      .map((line) =>
        line.replaceAll(`${rootDir}/`, '').replace(/(\.ts):\d+/g, '$1'),
      )
      .sort();
  }
}

describe('demo e-commerce architecture', () => {
  let graph: Graph;
  beforeAll(async () => {
    graph = (await loadArchitectureGraph()).graph;
  }, 180_000);

  it('keeps the base rules, except the waivers of waivers.ts', () => {
    expect(graph.nodes.length).toBeGreaterThan(0);
    assertDeclarativeArchitecture(graph, { waivers: architectureWaiverList });
  });

  it('keeps persisted identities, insertSelect keys and app config sound', () => {
    assertPersistedPrimitiveHasUnique(graph);
    assertInsertSelectUnique(graph);
    assertNoAppConfigRouteCycles(graph);
    assertCraftEffectNoNetwork(graph);
  });

  it('requires query and mutation loaders to use server state', () => {
    assertQueryMutationHasServerState(graph, {
      // These loaders call the server through `client/api.ts`, whose wrapper
      // the graph does not follow down to CraftHttpClient.
      allow: [
        'adminStore',
        'adminAction',
        'currentUser',
        'signOutProcess',
        'signInProcess',
        'syncServerCart',
        'placeOrderProcess',
        'searchQuery',
        'storeQuery',
      ],
    });
  });

  it('keeps resource params URL-backed unless intentionally local', () => {
    assertResourceParamsPreferQueryParams(graph, {
      // A session token must not appear in the URL.
      allow: [
        {
          name: 'currentSession',
          file: 'apps/demo-ecommerce/src/client/shop-state.ts',
        },
      ],
    });
  });

  // Exact both ways: a new finding fails, and so does a fixed one still listed.
  it.each<[keyof typeof knownFindings, (graph: Graph) => void]>([
    ['runtime-entity-names-unique', assertRuntimeEntityNamesUnique],
    ['primitive-methods-used-once', assertPrimitiveMethodsUsedOnce],
    ['no-unused-primitive-methods', assertNoUnusedPrimitiveMethods],
    ['interactive-element-named', assertInteractiveElementNamed],
    ['craft-effect-no-imperative-sync', assertCraftEffectNoImperativeSync],
    [
      'route-components-in-separate-files',
      assertRouteComponentsInSeparateFiles,
    ],
    ['route-di-proofs', assertRouteDiProofs],
    [
      'lazy-routes-stay-lazy',
      (input) =>
        assertLazyRouteTargetsStayLazy(input, {
          entryPoints: ['apps/demo-ecommerce/src/client/main.ts'],
        }),
    ],
  ])('reports nothing new for %s', (rule, assertion) => {
    expect(findingsOf(() => assertion(graph), graph.rootDir)).toEqual(
      knownFindings[rule],
    );
  });
});
