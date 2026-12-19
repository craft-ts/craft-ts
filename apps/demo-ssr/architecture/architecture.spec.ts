import { beforeAll, describe, expect, it } from 'vitest';
import {
  assertCraftComputedPure,
  assertCraftEffectNoImperativeSync,
  assertCraftEffectNoNetwork,
  assertCraftUnique,
  assertDeclarativeArchitecture,
  assertHttpEndpointUnique,
  assertInsertSelectUnique,
  assertInteractiveElementNamed,
  assertLazyRouteTargetsStayLazy,
  assertMutationHasReactOn,
  assertNoDependencyCycles,
  assertNoAppConfigRouteCycles,
  assertPersistedPrimitiveHasUnique,
  assertQueryMutationHasServerState,
  assertResourceParamsPreferQueryParams,
  assertRouteComponentsInSeparateFiles,
  assertRouteDiProofs,
} from '@craft-ts/dev-tools';
import { loadArchitectureGraph } from './load-graph';
import { architectureWaiverList } from './waivers';
import {
  behaviorCatalogToTypeScript,
  behaviorCoverage,
  behaviorObligationsReport,
  findBehaviorTestFiles,
  readBehaviorCatalogAtBase,
  readBehaviorMutantOutcomes,
  readBehaviorProofIndex,
  readBehaviorProofIndexAtBase,
  writeBehaviorCoverage,
} from '@craft-ts/dev-tools';
import { behaviorWaiverList } from './behavior-waivers';

describe('demo-ssr architecture', () => {
  let graph: Awaited<ReturnType<typeof loadArchitectureGraph>>;

  beforeAll(async () => {
    graph = await loadArchitectureGraph();
  }, 180_000);

  it('loads the SSR routes and Craft components', () => {
    expect(graph.graph.version).toBe(1);
    expect(graph.route('data').kind).toBe('route');
    expect(graph.route('client-only').kind).toBe('route');
    expect(graph.component('SsrDataPage').kind).toBe('component');
  });

  it('keeps lazy route modules outside the eager application import graph', () => {
    assertLazyRouteTargetsStayLazy(graph.graph, {
      entryPoints: ['apps/demo-ssr/src/main.ts'],
    });
  });

  it('requires craftUnique identities to appear once', () => {
    assertCraftUnique(graph.graph);
  });

  it('owns each HTTP endpoint once', () => {
    assertHttpEndpointUnique(graph.graph);
  });

  it('keeps craftComputed free of methods and source$ writes', () => {
    assertCraftComputedPure(graph.graph);
  });

  it('forbids depends-on cycles', () => {
    assertNoDependencyCycles(graph.graph);
  });

  it('keeps app configuration and route modules acyclic', () => {
    assertNoAppConfigRouteCycles(graph.graph);
  });

  it('requires a DI proof on every routed component', () => {
    assertRouteDiProofs(graph.graph);
  });

  it('keeps each routed page in its own file outside the routing file', () => {
    assertRouteComponentsInSeparateFiles(graph.graph);
  });

  it('requires a query to react to each mutation', () => {
    assertMutationHasReactOn(graph.graph, { allow: ['sendContextToAi'] });
  });

  it('requires resource loaders to declare their server-state boundary', () => {
    assertQueryMutationHasServerState(graph.graph, {
      // These are deliberately local loaders: the SSR lab demonstrates the
      // renderer boundary itself rather than an HTTP client.
      allow: ['ssrData', 'deferredData', 'clientOnlyData', 'localProducts'],
    });
  });

  it('keeps resource params URL-backed', () => {
    assertResourceParamsPreferQueryParams(graph.graph);
  });

  it('requires craftUnique on every persisted primitive', () => {
    assertPersistedPrimitiveHasUnique(graph.graph);
  });

  it('keeps insertSelect keys unique on each host', () => {
    assertInsertSelectUnique(graph.graph);
  });

  it('keeps craftEffect off HTTP and mutations', () => {
    assertCraftEffectNoNetwork(graph.graph);
  });

  it('keeps craftEffect from pushing into state, sources, queries or mutations', () => {
    assertCraftEffectNoImperativeSync(graph.graph);
  });

  it('requires a unique literal data-craft-name on every interactive element', () => {
    assertInteractiveElementNamed(graph.graph);
  });

  it('keeps the SSR lab declarative', () => {
    assertDeclarativeArchitecture(graph.graph, {
      waivers: architectureWaiverList,
      allow: ['sendContextToAi'],
    });
  });

  it('lists what a user can trigger, and lets no new behaviour arrive without its test', async () => {
    const rootDir = graph.graph.rootDir;
    const appDir = `${rootDir}/apps/demo-ssr`;
    const report = behaviorObligationsReport(graph.graph, {
      sourceRoots: ['apps/demo-ssr/src'],
      base: readBehaviorCatalogAtBase({
        rootDir,
        catalogPath: 'apps/demo-ssr/architecture/behaviors.catalog.ts',
      }),
      waivers: behaviorWaiverList,
      testFiles: findBehaviorTestFiles(rootDir, ['apps/demo-ssr/src']),
      // The unit tests leave their proofs in an index out of git (`nx test`
      // runs first); at the base, the index main's last CI run published.
      traces: readBehaviorProofIndex(appDir),
      baseTraces: readBehaviorProofIndexAtBase(appDir),
    });
    // Read by the log server for the dashboard's coverage page.
    writeBehaviorCoverage(
      appDir,
      behaviorCoverage(report, {
        app: 'demo-ssr',
        waivers: behaviorWaiverList,
        mutants: readBehaviorMutantOutcomes(appDir),
      }),
    );
    // Rewritten with `vitest -u`; in CI a stale catalog fails here.
    await expect
      .soft(behaviorCatalogToTypeScript(report.catalog))
      .toMatchFileSnapshot('./behaviors.catalog.ts');
    expect(report.violations).toEqual([]);
  });
});
