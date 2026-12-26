import { readFileSync, writeFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import {
  affectedDemoGraph,
  affectedReportPath,
  createAffectedRuleChecks,
  type GraphRuleScope,
} from './affected';
import {
  assertCraftComputedPure,
  assertCraftEffectNoImperativeSync,
  assertCraftEffectNoNetwork,
  assertCraftUnique,
  assertDeclarativeArchitecture,
  architectureReport,
  assertHttpEndpointUnique,
  assertInsertSelectUnique,
  interactiveElementNamedViolations,
  assertMutationHasReactOn,
  assertNoDependencyCycles,
  assertPersistedPrimitiveHasUnique,
  assertQueryMutationHasServerState,
  assertResourceParamsPreferQueryParams,
  assertQueryParamsRouteOwnership,
  assertRouteComponentsInSeparateFiles,
  assertRouteDiProofs,
  assertLazyRouteTargetsStayLazy,
  noExclusiveLink,
  routePathParamNavigationFindings,
} from '@craft-ts/dev-tools';
import { loadDemoArchitectureGraph } from './load-graph';
import { architectureWaiverList } from './waivers';
import {
  behaviorCatalogToTypeScript,
  behaviorCoverage,
  behaviorObligationsReport,
  findBehaviorTestFiles,
  readBehaviorCatalogAtBase,
  readBehaviorMutantOutcomes,
  readBehaviorProofIndex,
  readLayoutProofIndex,
  readBehaviorProofIndexAtBase,
  writeBehaviorCoverage,
} from '@craft-ts/dev-tools/behavior-catalog';
import { behaviorWaiverList } from './behavior-waivers';

/**
 * The graph is loaded once for the whole suite. Keep all graph assertions in
 * this file so Vitest does not rebuild the TypeScript graph in every worker.
 * Run with `npx nx architecture demo`.
 */
describe('demo architecture', () => {
  let graph: Awaited<ReturnType<typeof loadDemoArchitectureGraph>>;
  let affected: ReturnType<typeof affectedDemoGraph> | undefined;
  let scopedRules: ReturnType<typeof createAffectedRuleChecks> | undefined;
  const request = affectedReportPath
    ? (JSON.parse(readFileSync(affectedReportPath, 'utf8')) as {
        changedFiles: string[];
        planOnly: boolean;
        scopedOnly: boolean;
      })
    : undefined;

  const it = test.runIf(!request?.scopedOnly);

  function checkScope(
    scope: GraphRuleScope,
    assertion: (input: typeof graph.graph) => void,
  ) {
    if (scopedRules) scopedRules.check(scope, graph.graph, assertion);
    else assertion(graph.graph);
  }

  beforeAll(async () => {
    graph = await loadDemoArchitectureGraph();
    if (request) {
      affected = affectedDemoGraph(graph.graph, request.changedFiles);
      if (!request.planOnly && process.env['NX_SKIP_NX_CACHE'] !== 'true') {
        scopedRules = createAffectedRuleChecks(graph.graph.rootDir);
      }
    }
  }, 360_000);

  if (request) {
    test('reports the affected graph', () => {
      expect(affected).toBeDefined();
    });

    afterAll(() => {
      if (affected && affectedReportPath) {
        writeFileSync(
          affectedReportPath,
          JSON.stringify({ ...affected, rules: scopedRules?.results ?? {} }),
        );
      }
    });
  }

  it('indexes current demo routes', () => {
    expect(
      graph.route('query/:userId', 'apps/demo/src/app/app.routes.ts').kind,
    ).toBe('route');
    expect(
      graph.route(
        'craft/lazy-layout/:teamId',
        'apps/demo/src/app/app.routes.ts',
      ).kind,
    ).toBe('route');
  });

  it('uses pathParams for route-scoped same-route parameter updates', () => {
    expect(routePathParamNavigationFindings(graph.graph)).toEqual([]);
  });

  it('indexes the users HTTP endpoint', () => {
    expect(graph.httpEndpoint('GET', 'users').label).toBe('GET users');
    expect(graph.usingHttp().map((node) => node.label)).toEqual(
      expect.arrayContaining(['UsersApiOnError']),
    );
  });

  it('looks up a persisted unique identity', () => {
    expect(
      graph.unique('{"key":"user-query","storeName":"demo-app"}').kind,
    ).toBe('unique');
  });

  test('requires craftUnique identities to appear once', () => {
    checkScope('craft-unique', assertCraftUnique);
  });

  test('owns each HTTP endpoint once', () => {
    checkScope('http-endpoint', assertHttpEndpointUnique);
  });

  it('keeps craftComputed free of methods and source$ writes', () => {
    assertCraftComputedPure(graph.graph);
  });

  test('forbids depends-on cycles', () => {
    checkScope('dependency-cycles', assertNoDependencyCycles);
  });

  it('requires a DI proof on every routed component and app-config error screen', () => {
    assertRouteDiProofs(graph.graph);
  });

  it('keeps route definitions separate from page components', () => {
    assertRouteComponentsInSeparateFiles(graph.graph);
  });

  it('keeps lazy route modules outside the eager application import graph', () => {
    assertLazyRouteTargetsStayLazy(graph.graph, {
      entryPoints: ['apps/demo/src/main.ts'],
    });
  });

  it('requires a query to react to each mutation, except pedagogical orphans', () => {
    assertMutationHasReactOn(graph.graph, {
      allow: [
        'addTodo',
        'removeTodo',
        'submitted',
        'issue',
        'saveProfile',
        'sendContextToAi',
        // Effect UI auth example: the session state reacts to the sign-in
        // result itself, there is no read-side query to refresh.
        'signIn',
      ],
    });
  });

  it('requires query and mutation loaders to use server state', () => {
    assertQueryMutationHasServerState(graph.graph, {
      allow: [
        'users',
        // This page is a focused pendingNode example with a deterministic local fixture.
        'usersComponentPendingNodeDemo',
        // The loading lab simulates variable latency and a recoverable failure locally.
        'dailySales',
        'dailyVolume',
        'packingEstimate',
        'recentOrders',
        'activityFeed',
        'dispatchOrder',
        'issue',
        'user',
        'add',
        'remove',
        'todos',
        'updateUserName',
        'query',
        'userQuery',
        'addTodo',
        'removeTodo',
        'toggleTodo',
        'deleteTodo',
        'searchQuery',
        'submitted',
        'usersQuery',
        'slowAccess',
        'slowReport',
        'quietReport',
        'viewTransitionAccess',
        'auth',
        'saveProfile',
        'profileQuery',
        // Effect UI examples: in-memory fixtures with a simulated latency,
        // so the whole example runs without a server.
        'posts',
        'people',
        'transfer',
        'signIn',
        // Entity cache example: an in-memory fixture with a simulated latency.
        'entityUsersRequest',
        'entityUserRequest',
        'renameEntityUser',
      ],
    });
  });

  it('keeps resource params URL-backed unless intentionally local', () => {
    assertResourceParamsPreferQueryParams(graph.graph, {
      // The debounced search input is intentionally ephemeral: asyncProcess
      // owns the debounce before the query receives its server params.
      allow: [
        {
          // How far the visitor has scrolled is local to this panel.
          name: 'activityLimit',
          file: 'apps/demo/src/app/examples/component/loading-feed.ts',
        },
        {
          // A per-visit refresh counter has no navigable meaning.
          name: 'dashboardRevision',
          file: 'apps/demo/src/app/examples/component/loading-lab.ts',
        },
        {
          name: 'searchInput',
          file: 'apps/demo/src/app/examples/primitives/debounced-web-search/debounced-web-search.ts',
        },
        {
          // Teaches binding local state into a function-scoped service.
          name: 'userId',
          file: 'apps/demo/src/app/examples/craft-service/craft-service-user-detail.ts',
        },
        {
          // The search box is ephemeral like the debounced
          // web search; the query's loader waits before it fetches.
          name: 'search',
          file: 'apps/demo/src/app/examples/effect-ui/posts.ts',
        },
        {
          // The picked file is a browser object, it cannot
          // live in the URL.
          name: 'file',
          file: 'apps/demo/src/app/examples/effect-ui/file-preview.ts',
        },
      ],
    });
  });

  it('keeps query params route-owned outside the primitive examples', () => {
    assertQueryParamsRouteOwnership(graph.graph, {
      // These pages demonstrate the primitive directly before route ownership
      // is introduced in the route-focused example.
      allow: [
        {
          name: 'pagination',
          file: 'apps/demo/src/app/examples/primitives/list-with-pagination/list-with-pagination.ts',
        },
        {
          name: 'pagination',
          file: 'apps/demo/src/app/examples/primitives/granular-mutation/granular-mutation.ts',
        },
        {
          name: 'modeQueryParams',
          file: 'apps/demo/src/app/examples/primitives/exceptions/exception-query-params.ts',
        },
      ],
    });
  });

  test('requires craftUnique on every persisted primitive', () => {
    checkScope('persisted-primitive', assertPersistedPrimitiveHasUnique);
  });

  it('can opt in to review injection helpers inside function wrappers', () => {
    expect(
      architectureReport(graph.graph).warnings.some(
        (entry) => entry.rule === 'fn-wrapper-di',
      ),
    ).toBe(false);

    const findings = architectureReport(graph.graph, {
      severity: { 'fn-wrapper-di': 'warn' },
    }).warnings.find((entry) => entry.rule === 'fn-wrapper-di');
    expect(findings?.messages).toEqual(
      expect.arrayContaining([
        expect.stringContaining('provideFnWrapper@correlation-id-plugin.ts'),
        expect.stringContaining('provideFnWrapper@function-registry-entry.ts'),
      ]),
    );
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

  // `loading-orders-tsrx.tsrx` rewrites `loading-orders.ts` to compare the two
  // syntaxes: same service, same controls, on a route of its own. The two rules
  // that count call sites and control names read the graph without this copy.
  const withoutTsrxTwin = () => {
    const nodes = graph.graph.nodes.filter(
      (node) => !node.filePath?.endsWith('/loading-orders-tsrx.tsrx'),
    );
    const ids = new Set(nodes.map((node) => node.id));
    return {
      ...graph.graph,
      nodes,
      edges: graph.graph.edges.filter(
        (edge) => ids.has(edge.from) && ids.has(edge.to),
      ),
    };
  };

  it('requires a unique literal data-craft-name on every interactive element', () => {
    const duplicatesAllowedAcrossIndependentDemos = new Set([
      'reload',
      'decrement',
      'increment',
      'reset',
      'TodoNameToAddInput',
      'AddTodoButton',
      'AddTodoForm',
      'RemoveTodoButton',
      'UpdateUserName',
      'PageSize',
      'PreviousPage',
      'NextPage',
      'NameInput',
      'UpdateUserNameButton',
      'PreviousUser',
      'NextUser',
      'GoToNextUser',
      'GoToPreviousUser',
      'success',
      'color',
    ]);
    const violations = interactiveElementNamedViolations(
      withoutTsrxTwin(),
    ).filter(
      (violation) =>
        violation.kind !== 'duplicate' ||
        !duplicatesAllowedAcrossIndependentDemos.has(violation.label),
    );
    expect(violations).toEqual([]);
  });

  it('keeps the app declarative', () => {
    assertDeclarativeArchitecture(withoutTsrxTwin(), {
      waivers: architectureWaiverList,
      allow: [
        'addTodo',
        'removeTodo',
        'submitted',
        'issue',
        'saveProfile',
        'sendContextToAi',
      ],
    });
  });

  it('keeps exclusive feature branches from linking', () => {
    const userList = graph.component('ListWithPagination');
    const userMutation = graph.component('MutationDemoComponent');
    noExclusiveLink(userList, userMutation);
  });

  test.skipIf(request !== undefined)(
    'lists what a user can trigger, and lets no new behaviour arrive without its test',
    async () => {
      const rootDir = graph.graph.rootDir;
      const appDir = `${rootDir}/apps/demo`;
      const report = behaviorObligationsReport(graph.graph, {
        sourceRoots: ['apps/demo/src'],
        // A quiet day: the report is always empty, so the route renders the
        // empty report and never activates. That render is what it owes.
        routeRenders: { 'route:slowPage:quiet': 'REPORT_EMPTY' },
        base: readBehaviorCatalogAtBase({
          rootDir,
          catalogPath: 'apps/demo/architecture/behaviors.catalog.ts',
        }),
        // Each loading feedback owes a browser test showing that it does not
        // move the layout (`expectStableLayout`, in apps/demo/e2e).
        layoutFeedback: true,
        waivers: behaviorWaiverList,
        testFiles: findBehaviorTestFiles(rootDir, ['apps/demo/src']),
        // The unit tests leave their proofs in an index out of git (`nx test`
        // runs first); at the base, the index main's last CI run published.
        traces: {
          ...readBehaviorProofIndex(appDir),
          // The layout proofs the e2e tests left (`.craft/layout-proofs/`).
          ...readLayoutProofIndex(appDir),
        },
        baseTraces: readBehaviorProofIndexAtBase(appDir),
      });
      // Read by the log server for the dashboard's coverage page.
      writeBehaviorCoverage(
        appDir,
        behaviorCoverage(report, {
          app: 'demo',
          waivers: behaviorWaiverList,
          mutants: readBehaviorMutantOutcomes(appDir),
        }),
      );
      // Rewritten with `vitest -u`; in CI a stale catalog fails here.
      await expect
        .soft(behaviorCatalogToTypeScript(report.catalog))
        .toMatchFileSnapshot('./behaviors.catalog.ts');
      expect(report.violations).toEqual([]);
    },
  );
});
