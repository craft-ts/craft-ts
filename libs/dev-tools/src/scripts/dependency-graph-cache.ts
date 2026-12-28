import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, readdirSync, realpathSync } from 'node:fs';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  compilerOverride,
  nativeCompilerPackage,
  Node,
  type CallExpression,
  type FileReadObserver,
  type SourceFile,
} from './graph-ast.js';
import {
  analyzeDependencyGraph,
  dependencyGraphSourceFiles,
  prepareDependencyGraph,
  type AnalyzeDependencyGraphOptions,
  type DependencyGraph,
} from './dependency-graph.js';
import {
  collectRouteNavigations,
  craftRouterImportNames,
  createRouteNavigationCollector,
  findRouteNavigationCalls,
} from './route-path-param-navigation.js';

type CacheStatus = 'hit' | 'miss' | 'disabled' | 'unavailable';
type RouteNavigationCacheStats = { hits: number; misses: number };
type LoadedDependencyGraph = {
  graph: DependencyGraph;
  cache: CacheStatus;
  routeNavigations?: RouteNavigationCacheStats;
};
type RouteNavigationSpan = readonly [start: number, width: number];

const cacheVersion = 'craft-dependency-graph-v4';
const sha = (content: string | Buffer): string =>
  createHash('sha256').update(content).digest('hex');
const slashes = (path: string): string => path.replaceAll('\\', '/');

function defaultCacheDirectory(): string {
  return (
    process.env['CRAFT_GRAPH_CACHE_DIR'] ||
    join(
      process.env['XDG_CACHE_HOME'] || join(homedir(), '.cache'),
      'craft-ts',
      'graph',
    )
  );
}

/** Relative names let independent checkouts share the same analyser build. */
function analyserFingerprint(): string {
  const sourceDir = fileURLToPath(new URL('../', import.meta.url));
  const modules = readdirSync(sourceDir, {
    recursive: true,
    withFileTypes: true,
  })
    .filter(
      (entry) =>
        entry.isFile() &&
        /\.[cm]?[jt]s$/.test(entry.name) &&
        !/\.(spec|test|fixture)\./.test(entry.name),
    )
    .map((entry) => join(entry.parentPath, entry.name))
    .sort()
    .map((path) => [
      slashes(path.slice(sourceDir.length)),
      sha(readFileSync(path)),
    ]);
  return sha(
    JSON.stringify([
      process.version,
      process.platform,
      process.arch,
      // Carries the exact version of the compiler.
      sha(readFileSync(nativeCompilerPackage)),
      compilerOverride(),
      modules,
    ]),
  );
}

/** The compiler also reads config inheritance and package metadata. */
function recordReads() {
  const contents = new Map<string, string>();
  const links = new Map<string, string>();
  const observer: FileReadObserver = {
    read: (path, text) => void contents.set(path, sha(text)),
    link: (path, target) => {
      if (path !== target) links.set(path, target);
    },
  };
  return { observer, contents, links };
}

function relocateGraph(
  graph: DependencyGraph,
  rootDir: string,
): DependencyGraph {
  if (graph.rootDir === rootDir) return graph;
  const original = graph.rootDir;
  const originalPosix = slashes(original);
  const targetPosix = slashes(rootDir);
  // Ids and edge details can embed source locations, including in object keys.
  const relocate = (value: string) => {
    if (value === original) return rootDir;
    const portable = value.replaceAll(
      `${originalPosix}/`,
      () => `${targetPosix}/`,
    );
    return original === originalPosix
      ? portable
      : portable.replaceAll(`${original}\\`, () => `${rootDir}\\`);
  };
  return JSON.parse(JSON.stringify(graph), (_key: string, value: unknown) => {
    if (typeof value === 'string') return relocate(value);
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      return Object.fromEntries(
        Object.entries(value).map(([key, item]) => [relocate(key), item]),
      );
    }
    return value;
  }) as DependencyGraph;
}

async function readCacheEntry(path: string): Promise<unknown> {
  try {
    const { digest, payload } = JSON.parse(await readFile(path, 'utf8'));
    if (typeof payload === 'string' && sha(payload) === digest) {
      return JSON.parse(payload);
    }
  } catch {
    // Missing or invalid entries are recomputed.
  }
  return undefined;
}

async function readCachedGraph(
  path: string,
): Promise<DependencyGraph | undefined> {
  const graph = (await readCacheEntry(path)) as DependencyGraph | undefined;
  return graph?.version === 1 &&
    typeof graph.rootDir === 'string' &&
    Array.isArray(graph.nodes) &&
    Array.isArray(graph.edges)
    ? graph
    : undefined;
}

async function writeCacheEntry(
  path: string,
  directory: string,
  value: object,
): Promise<void> {
  const payload = JSON.stringify(value);
  const temporary = `${path}.${randomUUID()}.tmp`;
  await mkdir(directory, { recursive: true, mode: 0o700 });
  try {
    await writeFile(
      temporary,
      JSON.stringify({ digest: sha(payload), payload }),
      { mode: 0o600 },
    );
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
}

function isRouteNavigationSpan(value: unknown): value is RouteNavigationSpan {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    Number.isSafeInteger(value[0]) &&
    value[0] >= 0 &&
    Number.isSafeInteger(value[1]) &&
    value[1] > 0
  );
}

async function prepareCachedRouteNavigations(
  sourceFiles: readonly SourceFile[],
  directory: string,
  analyser: string,
) {
  const callsByFile = new Map<SourceFile, readonly CallExpression[]>();
  const stats: RouteNavigationCacheStats = { hits: 0, misses: 0 };
  await Promise.all(
    sourceFiles.map(async (sourceFile) => {
      const routerNames = craftRouterImportNames(sourceFile);
      if (routerNames.size === 0) return;
      const key = sha(
        JSON.stringify([
          analyser,
          sourceFile.getScriptKind(),
          sourceFile.getFullText(),
        ]),
      );
      const path = join(directory, `${key}.json`);
      const stored = await readCacheEntry(path);
      if (Array.isArray(stored) && stored.every(isRouteNavigationSpan)) {
        const calls = stored.map(([start, width]) =>
          sourceFile.getDescendantAtStartWithWidth(start, width),
        );
        if (calls.every(Node.isCallExpression)) {
          stats.hits++;
          callsByFile.set(sourceFile, calls);
          return;
        }
      }

      stats.misses++;
      const calls = findRouteNavigationCalls(sourceFile, routerNames);
      callsByFile.set(sourceFile, calls);
      try {
        // Store syntax positions only. Symbol resolution and route ownership
        // still run against the current program and the newly assembled graph.
        await writeCacheEntry(
          path,
          directory,
          calls.map((call) => [call.getStart(), call.getWidth()]),
        );
      } catch {
        // Analysis can continue without a writable cache.
      }
    }),
  );
  return {
    collector: createRouteNavigationCollector(
      (sourceFile) => callsByFile.get(sourceFile) ?? [],
    ),
    stats,
  };
}

export async function loadDependencyGraphForCommand(
  options: AnalyzeDependencyGraphOptions,
  {
    enabled = true,
    cacheDirectory = defaultCacheDirectory(),
  }: {
    readonly enabled?: boolean;
    readonly cacheDirectory?: string;
  } = {},
): Promise<LoadedDependencyGraph> {
  // Unknown collectors may read inputs outside the TypeScript program.
  const collectors = options.collectors ?? [];
  if (
    !enabled ||
    collectors.some((collector) => collector !== collectRouteNavigations)
  ) {
    return { graph: analyzeDependencyGraph(options), cache: 'disabled' };
  }

  const files = recordReads();
  const prepared = prepareDependencyGraph(options, files.observer);
  try {
    return await loadPreparedGraph(options, prepared, files, cacheDirectory);
  } finally {
    prepared.project.close();
  }
}

async function loadPreparedGraph(
  options: AnalyzeDependencyGraphOptions,
  prepared: ReturnType<typeof prepareDependencyGraph>,
  files: ReturnType<typeof recordReads>,
  cacheDirectory: string,
): Promise<LoadedDependencyGraph> {
  const collectors = options.collectors ?? [];
  const { project, rootDir, tsConfigFilePath } = prepared;
  const root = slashes(rootDir);
  const roots = new Set([root]);
  try {
    roots.add(slashes(realpathSync(rootDir)));
  } catch {
    // An absolute tsconfig can be analysed before its output root exists.
  }
  const literalRoots = [...roots, rootDir].map((path) =>
    JSON.stringify(path).slice(1, -1),
  );
  const relativeKey = (path: string): string => {
    const normalized = slashes(path);
    for (const workspaceRoot of roots) {
      if (normalized === workspaceRoot) return '.';
      if (normalized.startsWith(`${workspaceRoot}/`)) {
        return `./${normalized.slice(workspaceRoot.length + 1)}`;
      }
    }
    return normalized;
  };
  const fingerprint = (analyser: string): string => {
    const sources = project.getProgramFiles();
    // Where a source literally mentions its checkout, keep the cached graph
    // local so that rebasing cannot rewrite the user's code or proof excerpts.
    const embeddedRoot = sources.some(({ text, mapping = '' }) =>
      [text, mapping].some(
        (content) =>
          content.includes(rootDir) ||
          literalRoots.some((path) => content.includes(path)),
      ),
    );
    const inputs = [
      cacheVersion,
      analyser,
      embeddedRoot ? root : undefined,
      relativeKey(tsConfigFilePath),
      dependencyGraphSourceFiles(prepared, options).map((file) =>
        relativeKey(file.getFilePath()),
      ),
      options.middlewareCapabilities,
      collectors.map((collector) => collector.name),
      sources.map((file) => [
        relativeKey(file.fileName),
        sha(file.text),
        // Lines can move in what was written while `text` stays the same.
        ...(file.mapping === undefined ? [] : [sha(file.mapping)]),
      ]),
      [...files.contents]
        .map(([path, digest]) => [relativeKey(path), digest])
        .sort(),
      [...files.links]
        .map(([path, target]) => [relativeKey(path), relativeKey(target)])
        .sort(),
    ];
    return sha(JSON.stringify(inputs));
  };
  let analyser: string;
  let key: string;
  try {
    analyser = analyserFingerprint();
    key = fingerprint(analyser);
  } catch {
    return {
      graph: analyzeDependencyGraph(options, prepared),
      cache: 'unavailable',
    };
  }
  const directory = resolve(cacheDirectory);
  const path = join(directory, `${key}.json`);
  const cached = await readCachedGraph(path);
  if (cached) return { graph: relocateGraph(cached, rootDir), cache: 'hit' };

  const routeNavigations =
    collectors.length > 0
      ? await prepareCachedRouteNavigations(
          dependencyGraphSourceFiles(prepared, options),
          join(directory, 'route-navigations'),
          analyser,
        )
      : undefined;
  const graph = analyzeDependencyGraph(
    routeNavigations
      ? {
          ...options,
          collectors: collectors.map(() => routeNavigations.collector),
        }
      : options,
    prepared,
  );
  const result = routeNavigations
    ? { graph, routeNavigations: routeNavigations.stats }
    : { graph };
  // If analysis lazily consulted other files, this invocation's initial
  // fingerprint did not cover the entire calculation.
  try {
    if (fingerprint(analyser) !== key)
      return { ...result, cache: 'unavailable' };
    await writeCacheEntry(path, directory, graph);
    return { ...result, cache: 'miss' };
  } catch {
    return { ...result, cache: 'unavailable' };
  }
}
