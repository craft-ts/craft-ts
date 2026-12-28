import { createHash, randomUUID } from 'node:crypto';
import {
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  writeFileSync,
  rmSync,
} from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import ts from 'typescript';
import type { DependencyGraph } from '@craft-ts/dev-tools';
// The slice helpers are internal to dev-tools: this architecture script runs on
// the workspace sources, as the vitest configs do.
// oxlint-disable-next-line @nx/enforce-module-boundaries
import {
  createSliceIndex,
  impactOf,
  portableNodeId,
} from '../../../libs/dev-tools/src/scripts/code-slice.js';

const appSources = 'apps/demo/src/';
const toPosix = (path: string) => path.split(sep).join('/');
const sha = (data: string | Buffer) =>
  createHash('sha256').update(data).digest('hex');

export const affectedReportPath = process.env['CRAFT_DEMO_AFFECTED_REPORT'];

function reverseImports(root: string) {
  const configPath = join(root, 'apps/demo/tsconfig.graph.json');
  const config = ts.readConfigFile(configPath, ts.sys.readFile);
  if (config.error) return undefined;
  const parsed = ts.parseJsonConfigFileContent(
    config.config,
    ts.sys,
    dirname(configPath),
  );
  if (parsed.errors.length) return undefined;
  const resolutionCache = ts.createModuleResolutionCache(
    root,
    (path) => path,
    parsed.options,
  );
  const sources = join(root, appSources);
  const importers = new Map<string, Set<string>>();
  let dynamicImports = false;

  for (const entry of readdirSync(sources, {
    recursive: true,
    withFileTypes: true,
  })) {
    if (!entry.isFile() || !/\.(?:ts|tsrx)$/.test(entry.name)) continue;
    const file = join(entry.parentPath, entry.name);
    const path = toPosix(relative(root, file));
    const content = readFileSync(file, 'utf8');
    // Vite resolves direct imports. Computed imports and globs can select files
    // at runtime, so the test phase uses the full suite in that case.
    if (/\bimport\s*\(|\bimport\s*\.\s*meta|\brequire\s*\(/.test(content)) {
      const ast = ts.createSourceFile(
        file,
        content,
        ts.ScriptTarget.Latest,
        true,
        // TSRX markup is not TypeScript; TSX is the closest reading of it.
        file.endsWith('.tsrx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
      );
      const visit = (node: ts.Node) => {
        if (ts.isCallExpression(node)) {
          const callee = node.expression;
          const argument = node.arguments[0];
          if (
            ((callee.kind === ts.SyntaxKind.ImportKeyword ||
              (ts.isIdentifier(callee) && callee.text === 'require')) &&
              (!argument || !ts.isStringLiteralLike(argument))) ||
            /^import\.meta\.glob(?:Eager)?$/.test(callee.getText(ast))
          )
            dynamicImports = true;
        }
        ts.forEachChild(node, visit);
      };
      visit(ast);
    }

    for (const { fileName } of ts.preProcessFile(content, true, true)
      .importedFiles) {
      // TypeScript only resolves `.tsrx` through a content mapper, which this
      // API does not run: the specifier already names the file.
      const resolved =
        fileName.startsWith('.') && fileName.endsWith('.tsrx')
          ? resolve(dirname(file), fileName)
          : ts.resolveModuleName(
              fileName,
              file,
              parsed.options,
              ts.sys,
              resolutionCache,
            ).resolvedModule?.resolvedFileName;
      if (!resolved) continue;
      const targetPath = toPosix(relative(root, resolved));
      if (!targetPath.startsWith(appSources)) continue;
      const references = importers.get(targetPath) ?? new Set<string>();
      references.add(path);
      importers.set(targetPath, references);
    }
  }
  return { importers, dynamicImports };
}

export function affectedDemoGraph(
  graph: DependencyGraph,
  changedFiles: readonly string[],
) {
  const imports = reverseImports(graph.rootDir);
  const index = createSliceIndex(graph, { readFile: () => undefined });
  const byFile = new Map<string, string[]>();
  for (const node of graph.nodes) {
    if (!node.filePath) continue;
    const file = toPosix(
      relative(graph.rootDir, resolve(graph.rootDir, node.filePath)),
    );
    const ids = byFile.get(file) ?? [];
    ids.push(node.id);
    byFile.set(file, ids);
  }

  const affected = new Set<string>();
  const files = new Set(changedFiles);
  for (const file of files) {
    const ids = byFile.get(file);
    if (ids) {
      for (const id of ids) {
        for (const dependent of impactOf(index, id)) affected.add(dependent);
      }
    } else {
      // A plain helper may have no Craft node. Follow importers until the
      // semantic graph can take over, without seeding unrelated sibling routes.
      for (const importer of imports?.importers.get(file) ?? [])
        files.add(importer);
    }
  }

  const nodes = graph.nodes.flatMap((node) => {
    if (!affected.has(node.id)) return [];
    const file = node.filePath
      ? toPosix(relative(graph.rootDir, resolve(graph.rootDir, node.filePath)))
      : undefined;
    if (file?.startsWith(appSources)) files.add(file);
    return [
      {
        id: portableNodeId(node.id, graph.rootDir),
        kind: node.kind,
        label: node.label,
        file,
        line: node.line,
      },
    ];
  });
  // Case-level selection is limited to one feature file and a route whose
  // feature the semantic graph can identify. An eager consumer that the
  // graph did not reach keeps the whole route suite in scope.
  const source = changedFiles.length === 1 ? changedFiles[0] : undefined;
  const routedFeature =
    source?.startsWith(`${appSources}app/examples/`) &&
    !source.startsWith(`${appSources}app/examples/shared/`) &&
    !/\.(?:route|routes|spec|test)\.ts$/.test(source);
  const knownConsumers =
    source &&
    imports &&
    [...(imports.importers.get(source) ?? [])].every(
      (file) => files.has(file) || /\.(?:spec|test)\.ts$/.test(file),
    );
  const narrowRouteLabels =
    routedFeature && knownConsumers
      ? [
          ...new Set(
            nodes
              .filter((node) => node.kind === 'route')
              .map((node) => node.label),
          ),
        ].sort()
      : [];

  return {
    changedFiles,
    files: [...files].sort(),
    nodes,
    narrowRouteLabels,
    fullUnitTests: !imports || imports.dynamicImports,
  };
}

export type GraphRuleScope =
  | 'craft-unique'
  | 'http-endpoint'
  | 'persisted-primitive'
  | 'dependency-cycles';

export function ruleGroups(
  graph: DependencyGraph,
  scope: GraphRuleScope,
): DependencyGraph[] {
  if (scope === 'dependency-cycles') {
    // The cycle check reads connectivity and node labels. Source positions,
    // type evidence and a node's implementation cannot change this result.
    const edges = graph.edges.flatMap((edge) =>
      edge.kind === 'depends-on'
        ? [
            {
              from: edge.from,
              to: edge.to,
              kind: edge.kind,
              evidence: 'ast' as const,
            },
          ]
        : [],
    );
    const endpoints = new Set(edges.flatMap((edge) => [edge.from, edge.to]));
    const nodes = graph.nodes.flatMap(({ id, kind, label }) =>
      endpoints.has(id) ? [{ id, kind, label }] : [],
    );
    return [{ ...graph, nodes, edges }];
  }
  const matching = graph.nodes.filter((node) => {
    switch (scope) {
      case 'craft-unique':
        return node.kind === 'unique';
      case 'http-endpoint':
        return node.kind === 'http-endpoint';
      case 'persisted-primitive':
        return (
          node.kind === 'primitive' && node.details?.['persisted'] === true
        );
    }
  });
  // The graph builder aggregates all call sites of an identity or endpoint
  // onto one node. Each such group keeps its full cross-file context.
  return matching.map((node) => ({ ...graph, nodes: [node], edges: [] }));
}

export function createAffectedRuleChecks(root: string) {
  const directory = join(root, 'dist/.demo-affected/rules');
  const implementation = [
    readFileSync(
      join(root, 'libs/dev-tools/src/scripts/architecture-graph.ts'),
    ),
    readFileSync(join(root, 'apps/demo/architecture/affected.ts')),
    readFileSync(join(root, 'apps/demo/architecture/architecture.spec.ts')),
  ].map(sha);
  const results: Partial<
    Record<GraphRuleScope, { checked: number; reused: number }>
  > = {};

  function check(
    scope: GraphRuleScope,
    graph: DependencyGraph,
    assert: (input: DependencyGraph) => void,
  ) {
    const path = join(directory, `${scope}.json`);
    let previous = new Set<string>();
    try {
      const entries: unknown = JSON.parse(readFileSync(path, 'utf8'));
      if (
        Array.isArray(entries) &&
        entries.every((entry) => typeof entry === 'string')
      ) {
        previous = new Set(entries);
      }
    } catch {
      // A missing or unreadable cache starts with an empty set of proofs.
    }

    const passes = new Set<string>();
    const failures: Error[] = [];
    const stats = { checked: 0, reused: 0 };
    for (const group of ruleGroups(graph, scope)) {
      const key = sha(
        JSON.stringify([implementation, scope, group.nodes, group.edges]),
      );
      if (previous.has(key)) {
        stats.reused++;
        passes.add(key);
        continue;
      }
      stats.checked++;
      try {
        assert(group);
        passes.add(key);
      } catch (error) {
        failures.push(error instanceof Error ? error : Error(String(error)));
      }
    }
    results[scope] = stats;
    const temporary = `${path}.${randomUUID()}.tmp`;
    try {
      mkdirSync(directory, { recursive: true });
      writeFileSync(temporary, JSON.stringify([...passes]));
      renameSync(temporary, path);
    } catch {
      // The validations are authoritative even if their passes cannot be saved.
    } finally {
      try {
        rmSync(temporary, { force: true });
      } catch {
        /* optional cache */
      }
    }
    if (failures.length)
      throw Error(failures.map((error) => error.message).join('\n'));
  }

  return { check, results };
}
