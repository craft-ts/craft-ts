/**
 * A route that renders its handler's component instead of activating. What
 * matters most here is what does NOT prove it: a route cannot be told broken
 * from intentional by what it does, only by what it is declared to do.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  behaviorObligationsReport,
  buildBehaviorCatalog,
} from './behavior-catalog.ts';
import {
  behaviorStepMatches,
  type BehaviorTraceLike,
} from './behavior-proofs.ts';
import {
  analyzeDependencyGraph,
  type DependencyGraph,
} from './dependency-graph.ts';

const dir = mkdtempSync(join(tmpdir(), 'craft-route-renders-'));
let graph: DependencyGraph;

beforeAll(() => {
  writeFileSync(
    join(dir, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: { strict: true },
      files: ['app.routes.ts'],
    }),
  );
  writeFileSync(
    join(dir, 'app.routes.ts'),
    `
    declare function craftRoutes(name: string, routes: unknown[]): unknown;
    declare function craftRoute(path: string, def: object, handlers?: object): object;
    declare function craftExceptionHandler(handler: Function): object;
    export const routes = craftRoutes('shop', [
      // Never activates: its report is always empty.
      craftRoute('quiet', { loadComponent: () => null }, {
        REPORT_EMPTY: craftExceptionHandler(function* ({ renderComponent }) {
          return renderComponent({ loadComponent: () => null });
        }),
        NOT_AUTHENTICATED: craftExceptionHandler(function* ({ redirectUrl }) {
          return redirectUrl('/login');
        }),
      }),
      // Activates, and renders a page of its own for a missing product.
      { path: 'product', loadComponent: () => null, handleExceptions: {
        'PRODUCT_NOT_FOUND': craftExceptionHandler(function* (context) {
          return context.renderComponent({ loadComponent: () => null });
        }),
      } },
      craftRoute('cart', { loadComponent: () => null }),
    ]);
    `,
  );
  graph = analyzeDependencyGraph({
    rootDir: dir,
    tsConfigFilePath: 'tsconfig.json',
  });
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const routeRenders = { 'route:shop:quiet': 'REPORT_EMPTY' };

/** A step as `ɵrecordRouteActivationProof` of `@craft-ts/core` writes it. */
const visit = (
  path: string,
  detail: Record<string, unknown>,
): BehaviorTraceLike => ({
  steps: [
    {
      key: `route-activation:${path}`,
      kind: 'route',
      detail: { behavior: `shop:${path}`, ...detail },
    },
  ],
});
const rendered = (path: string, exception: string) =>
  visit(path, { outcome: 'failed', exception, rendered: true });

const report = (
  traces: Record<string, BehaviorTraceLike>,
  declared: Readonly<Record<string, string>> = routeRenders,
) =>
  behaviorObligationsReport(graph, {
    sourceRoots: ['.'],
    base: undefined,
    routeRenders: declared,
    traces,
  });

const unproven = (path: string) =>
  expect.stringContaining(`'route:shop:${path}' has no proof`);

describe('a route that renders instead of activating', () => {
  it('is read by the graph, in the third argument or in handleExceptions', () => {
    expect(
      Object.fromEntries(
        graph.nodes
          .filter((node) => node.kind === 'route')
          .map((node) => [node.label, node.details?.['renderedExceptions']]),
      ),
    ).toEqual({
      'shop:quiet': ['REPORT_EMPTY'],
      'shop:product': ['PRODUCT_NOT_FOUND'],
      'shop:cart': undefined,
    });
  });

  it('carries the declared exception in the catalog, and only there', () => {
    const { catalog } = buildBehaviorCatalog(graph, {
      sourceRoots: ['.'],
      routeRenders,
    });
    expect(catalog.behaviors.map((entry) => [entry.id, entry.renders])).toEqual(
      [
        ['route:shop:cart', undefined],
        ['route:shop:product', undefined],
        ['route:shop:quiet', 'REPORT_EMPTY'],
      ],
    );
    expect(behaviorStepMatches(catalog).get('route:shop:quiet')).toMatchObject({
      renders: 'REPORT_EMPTY',
    });
  });

  it('is proven by the render the catalog declares', () => {
    const { proofs, violations } = report({
      quiet: rendered('quiet', 'REPORT_EMPTY'),
    });
    expect(proofs).toEqual({ quiet: ['route:shop:quiet'] });
    expect(violations).not.toContainEqual(unproven('quiet'));
  });

  it.each([
    // A crash, an undeclared exception or a handler component that does not
    // load: the runtime says neither `exception` nor `rendered`.
    ['fails without rendering', visit('quiet', { outcome: 'failed' })],
    [
      'throws the exception without rendering',
      visit('quiet', { outcome: 'failed', exception: 'REPORT_EMPTY' }),
    ],
    ['renders for another exception', rendered('quiet', 'NOT_AUTHENTICATED')],
    ['is never visited', { steps: [] }],
  ])('stays unproven when it %s', (_, trace) => {
    const { proofs, violations } = report({ quiet: trace });
    expect(proofs).toEqual({ quiet: [] });
    expect(violations).toContainEqual(unproven('quiet'));
  });

  it('still owes its activation when it is not declared, whatever it renders', () => {
    const { proofs, violations } = report(
      {
        missing: rendered('product', 'PRODUCT_NOT_FOUND'),
        quiet: rendered('quiet', 'REPORT_EMPTY'),
      },
      {},
    );
    expect(proofs).toEqual({ missing: [], quiet: [] });
    expect(violations).toContainEqual(unproven('product'));
    expect(violations).toContainEqual(unproven('quiet'));
  });

  it('refuses the declaration a test contradicts', () => {
    const { proofs, violations } = report(
      {
        found: visit('product', { outcome: 'activated' }),
        missing: rendered('product', 'PRODUCT_NOT_FOUND'),
      },
      { 'route:shop:product': 'PRODUCT_NOT_FOUND' },
    );
    expect(proofs['found']).toEqual([]);
    expect(violations).toContainEqual(
      expect.stringContaining("but it activated in 'found'"),
    );
  });

  it.each([
    ['whose handler renders nothing', 'route:shop:quiet', 'NOT_AUTHENTICATED'],
    ['without a handler for it', 'route:shop:cart', 'REPORT_EMPTY'],
  ])('refuses a declaration on a route %s', (_, id, tag) => {
    const path = id.slice('route:shop:'.length);
    const { proofs, violations } = report(
      { visit: rendered(path, tag) },
      { [id]: tag },
    );
    expect(proofs).toEqual({ visit: [] });
    expect(violations).toContainEqual(
      expect.stringContaining(`routeRenders['${id}'] says`),
    );
    expect(violations).toContainEqual(unproven(path));
  });

  it('refuses a declaration that names no route', () => {
    expect(
      report({}, { 'route:shop:gone': 'REPORT_EMPTY' }).violations,
    ).toContainEqual(expect.stringContaining('names no routed page'));
  });
});
