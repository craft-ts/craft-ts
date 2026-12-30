/** A page left by itself: the graph says by which reaction, and what it reads. */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  analyzeDependencyGraph,
  type DependencyGraph,
} from './dependency-graph.ts';

const dir = mkdtempSync(join(tmpdir(), 'craft-navigate-when-'));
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
    declare const craftService: any;
    declare function craftRoutes(name: string, routes: unknown[]): unknown;
    declare function craftRoute(path: string, def: object): object;
    const { Checkout } = craftService(
      { name: 'Checkout', providedIn: 'global' },
      function* () { return {}; },
    );
    const { Session } = craftService(
      { name: 'Session', providedIn: 'global' },
      function* () { return {}; },
    );
    export const routes = craftRoutes('shop', [
      craftRoute('payment', {
        loadComponent: () => null,
        navigateWhen: {
          orderPaid: function* () {
            return (yield* Checkout.paidOrderId()) ? { to: 'thanks' } : undefined;
          },
          *sessionEnded() {
            return (yield* Session.isOver()) ? { to: 'login' } : undefined;
          },
        },
      }),
    ]);
    `,
  );
  graph = analyzeDependencyGraph({
    rootDir: dir,
    tsConfigFilePath: 'tsconfig.json',
  });
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('the reactions of a route', () => {
  it('are shown by their names, with the services each one reads', () => {
    const labels = new Map(graph.nodes.map((node) => [node.id, node.label]));
    expect(
      graph.edges
        .map((edge) => [labels.get(edge.from), edge.kind, labels.get(edge.to)])
        .filter((edge) => edge.some((label) => label?.includes('navigateWhen')))
        .map((edge) => edge.join(' '))
        .sort(),
    ).toEqual([
      'shop:payment contains shop:payment.navigateWhen.orderPaid',
      'shop:payment contains shop:payment.navigateWhen.sessionEnded',
      'shop:payment.navigateWhen.orderPaid depends-on Checkout',
      'shop:payment.navigateWhen.sessionEnded depends-on Session',
    ]);
  });
});
