import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import {
  architectureCatalogToTypeScript,
  buildArchitectureCatalog,
} from '../architecture-graph.js';
import {
  analyzeDependencyGraph,
  type DependencyGraph,
} from '../dependency-graph.js';
import { OXLINT_CONFIG_NAMES } from '../migration-workspace.js';

export type MigrateArchitectureOptions = {
  rootDir?: string;
  tsConfigFilePath?: string;
  write?: boolean;
  check?: boolean;
  json?: boolean;
  jsonFilePath?: string;
  log?: (message: string) => void;
};

export type MigrateArchitectureResult = {
  changedFiles: string[];
  exitCode: number;
};

type ArchitectureContext = {
  appRoot: string;
  workspaceRoot: string;
  sourceGlob: string;
  projectName: string;
  nx: boolean;
  graphTsConfigRel: string;
  workspaceFromArchitecture: string;
  /** Source directory, relative to `architecture/`: where the sheets live. */
  sourceFromArchitecture: string;
  /**
   * The project styles with `@craft-ts/style`: the loader merges the style
   * dump into the graph, so the style rules run with the others.
   */
  style: boolean;
  /**
   * The app's `tsconfig.json` lists project references: only then does the
   * architecture project join them, and need to be a composite one.
   */
  referenced: boolean;
};

/** Files the project owns once written: a re-run never overwrites them. */
const USER_OWNED = new Set(['architecture/waivers.ts']);

const RULES = [
  {
    file: 'craft-unique.spec.ts',
    helper: 'assertCraftUnique',
    describe: 'assertCraftUnique',
    it: 'requires craftUnique identities to appear once',
    call: 'assertCraftUnique(graph.graph)',
  },
  {
    file: 'http-endpoint-unique.spec.ts',
    helper: 'assertHttpEndpointUnique',
    describe: 'assertHttpEndpointUnique',
    it: 'owns each HTTP endpoint once',
    call: 'assertHttpEndpointUnique(graph.graph)',
  },
  {
    file: 'craft-computed-pure.spec.ts',
    helper: 'assertCraftComputedPure',
    describe: 'assertCraftComputedPure',
    it: 'keeps craftComputed free of methods and source$ writes',
    call: 'assertCraftComputedPure(graph.graph)',
  },
  {
    file: 'primitive-method-usage.spec.ts',
    helper: 'assertPrimitiveMethodsUsedOnce',
    describe: 'assertPrimitiveMethodsUsedOnce',
    it: 'requires each exposed primitive method to have one call site',
    call: 'assertPrimitiveMethodsUsedOnce(graph.graph)',
  },
  {
    file: 'no-unused-primitive-method.spec.ts',
    helper: 'assertNoUnusedPrimitiveMethods',
    describe: 'assertNoUnusedPrimitiveMethods',
    it: 'requires every exposed primitive method to be used',
    call: 'assertNoUnusedPrimitiveMethods(graph.graph)',
  },
  {
    file: 'no-dependency-cycles.spec.ts',
    helper: 'assertNoDependencyCycles',
    describe: 'assertNoDependencyCycles',
    it: 'forbids depends-on cycles',
    call: 'assertNoDependencyCycles(graph.graph)',
  },
  {
    file: 'app-config-route-cycles.spec.ts',
    helper: 'assertNoAppConfigRouteCycles',
    describe: 'assertNoAppConfigRouteCycles',
    it: 'keeps app configuration and route modules acyclic',
    call: 'assertNoAppConfigRouteCycles(graph.graph)',
  },
  {
    file: 'route-di-proofs.spec.ts',
    helper: 'assertRouteDiProofs',
    describe: 'assertRouteDiProofs',
    it: 'requires a DI proof on every routed component and app-config error screen',
    call: 'assertRouteDiProofs(graph.graph)',
  },
  {
    file: 'lazy-route-imports.spec.ts',
    helper: 'assertLazyRouteTargetsStayLazy',
    describe: 'assertLazyRouteTargetsStayLazy',
    it: 'keeps lazy route modules outside the eager application import graph',
    call: "assertLazyRouteTargetsStayLazy(graph.graph, { entryPoints: ['main.ts'] })",
  },
  {
    file: 'mutation-react-on.spec.ts',
    helper: 'assertMutationHasReactOn',
    describe: 'assertMutationHasReactOn',
    it: 'requires a query to react to each mutation',
    call: 'assertMutationHasReactOn(graph.graph)',
  },
  {
    file: 'resource-params-query-state.spec.ts',
    helper: 'assertResourceParamsPreferQueryParams',
    describe: 'assertResourceParamsPreferQueryParams',
    it: 'keeps resource params URL-backed',
    call: 'assertResourceParamsPreferQueryParams(graph.graph)',
  },
  {
    file: 'query-params-route-ownership.spec.ts',
    helper: 'assertQueryParamsRouteOwnership',
    describe: 'assertQueryParamsRouteOwnership',
    it: 'keeps query params owned by their route',
    call: 'assertQueryParamsRouteOwnership(graph.graph)',
  },
  {
    file: 'persisted-primitive-unique.spec.ts',
    helper: 'assertPersistedPrimitiveHasUnique',
    describe: 'assertPersistedPrimitiveHasUnique',
    it: 'requires craftUnique on every persisted primitive',
    call: 'assertPersistedPrimitiveHasUnique(graph.graph)',
  },
  {
    file: 'insert-select-unique.spec.ts',
    helper: 'assertInsertSelectUnique',
    describe: 'assertInsertSelectUnique',
    it: 'keeps insertSelect keys unique on each host',
    call: 'assertInsertSelectUnique(graph.graph)',
  },
  {
    file: 'craft-effect-no-network.spec.ts',
    helper: 'assertCraftEffectNoNetwork',
    describe: 'assertCraftEffectNoNetwork',
    it: 'keeps craftEffect off HTTP and mutations',
    call: 'assertCraftEffectNoNetwork(graph.graph)',
  },
  {
    file: 'craft-effect-no-imperative-sync.spec.ts',
    helper: 'assertCraftEffectNoImperativeSync',
    describe: 'assertCraftEffectNoImperativeSync',
    it: 'keeps craftEffect from pushing into state, sources, queries or mutations',
    call: 'assertCraftEffectNoImperativeSync(graph.graph)',
  },
  {
    file: 'interactive-element-named.spec.ts',
    helper: 'assertInteractiveElementNamed',
    describe: 'assertInteractiveElementNamed',
    it: 'requires a unique literal data-craft-name on every interactive element',
    call: 'assertInteractiveElementNamed(graph.graph)',
  },
] as const;

/** The files a migration writes anew, relative to the app: all but the user's. */
export function architectureScaffoldFiles(): string[] {
  const files = buildScaffoldFiles({
    appRoot: '.',
    workspaceRoot: '.',
    sourceGlob: 'src',
    projectName: 'app',
    nx: false,
    graphTsConfigRel: 'tsconfig.graph.json',
    workspaceFromArchitecture: '..',
    sourceFromArchitecture: '../src',
    style: true,
    referenced: false,
  });
  return [...Object.keys(files), 'architecture/catalog.ts'].filter(
    (file) => !USER_OWNED.has(file),
  );
}

export async function runArchitectureMigration(
  options: MigrateArchitectureOptions = {},
): Promise<MigrateArchitectureResult> {
  const context = await resolveContext(options);
  const files = buildScaffoldFiles(context);
  const changedFiles = Object.keys(files).map((relativePath) =>
    join(context.appRoot, relativePath),
  );
  changedFiles.push(join(context.appRoot, 'architecture/catalog.ts'));
  const packagePath = findPackageJson(context.appRoot, context.workspaceRoot);
  const projectPath = join(context.appRoot, 'project.json');
  if (!context.nx && packagePath) {
    changedFiles.push(packagePath);
  }
  if (context.nx && existsSync(projectPath)) {
    changedFiles.push(projectPath);
  }
  const tsconfigPath = join(context.appRoot, 'tsconfig.json');
  if (context.referenced) changedFiles.push(tsconfigPath);
  const oxlintPath = findOxlintConfig(context.appRoot, context.workspaceRoot);
  if (oxlintPath) changedFiles.push(oxlintPath);

  if (options.write) {
    const graphConfig = files['tsconfig.graph.json'];
    if (graphConfig) {
      await mkdir(context.appRoot, { recursive: true });
      await writeFile(
        join(context.appRoot, 'tsconfig.graph.json'),
        graphConfig,
        'utf8',
      );
    }
  }

  files['architecture/catalog.ts'] = await generateCatalog(context);

  if (options.write) {
    for (const [relativePath, contents] of Object.entries(files)) {
      const fullPath = join(context.appRoot, relativePath);
      if (USER_OWNED.has(relativePath) && existsSync(fullPath)) continue;
      await mkdir(dirname(fullPath), { recursive: true });
      await writeFile(fullPath, contents, 'utf8');
    }
    if (!context.nx && packagePath) {
      await patchPackageJson(packagePath, context);
    }
    if (context.nx) {
      await patchNxProject(context);
    }
    await patchTsconfigReferences(context.appRoot);
    await patchOxlintIgnore(context.appRoot, context.workspaceRoot);
  }

  const exitCode =
    options.check && !(await scaffoldMatches(context, files)) ? 1 : 0;

  const result: MigrateArchitectureResult = {
    changedFiles,
    exitCode,
  };

  if (options.jsonFilePath) {
    const path = resolve(options.jsonFilePath);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, `${JSON.stringify(result, null, 2)}\n`, 'utf8');
  }
  const log = options.log ?? console.log;
  if (options.json) log(JSON.stringify(result, null, 2));
  else {
    log(
      `${options.write ? 'Wrote' : 'Would write'} architecture suite: ${result.changedFiles.length} file(s).`,
    );
  }

  return result;
}

async function resolveContext(
  options: MigrateArchitectureOptions,
): Promise<ArchitectureContext> {
  const rootDir = resolve(options.rootDir ?? process.cwd());
  const tsConfigFilePath = options.tsConfigFilePath
    ? resolve(options.tsConfigFilePath)
    : defaultTsConfig(rootDir);
  if (options.tsConfigFilePath && !existsSync(tsConfigFilePath)) {
    throw new Error(
      `No tsconfig at ${tsConfigFilePath}: --project is resolved from the current directory.`,
    );
  }
  const appRoot = dirname(tsConfigFilePath);
  const workspaceRoot = findWorkspaceRoot(appRoot);
  const nx = existsSync(join(appRoot, 'project.json'));
  const sourceRel = posixRelative(appRoot, rootDir);
  // The workspace root, say, holds the app rather than the app's sources.
  const holdsApp = sourceRel.startsWith('..');
  const sourceGlob = sourceRel === '.' || holdsApp ? 'src' : sourceRel;
  const sourceDir = holdsApp ? join(appRoot, 'src') : rootDir;
  const projectName = await readProjectName(appRoot, nx);
  const style = await dependsOnStyle(appRoot, workspaceRoot);
  return {
    appRoot,
    workspaceRoot,
    sourceGlob,
    projectName,
    nx,
    graphTsConfigRel: posixRelative(
      workspaceRoot,
      join(appRoot, 'tsconfig.graph.json'),
    ),
    workspaceFromArchitecture: posixRelative(
      join(appRoot, 'architecture'),
      workspaceRoot,
    ),
    sourceFromArchitecture: posixRelative(
      join(appRoot, 'architecture'),
      sourceDir,
    ),
    style,
    referenced: (await readReferences(appRoot)) !== undefined,
  };
}

/** An Nx app may have its own manifest and leave the dependencies to the root. */
async function dependsOnStyle(
  appRoot: string,
  workspaceRoot: string,
): Promise<boolean> {
  let packagePath = findPackageJson(appRoot, workspaceRoot);
  while (packagePath) {
    try {
      const pkg = JSON.parse(await readFile(packagePath, 'utf8')) as {
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
      };
      if (
        pkg.dependencies?.['@craft-ts/style'] ??
        pkg.devDependencies?.['@craft-ts/style']
      )
        return true;
    } catch {
      // A manifest that cannot be read says nothing about the dependencies.
    }
    const directory = dirname(packagePath);
    packagePath =
      directory === workspaceRoot
        ? undefined
        : findPackageJson(dirname(directory), workspaceRoot);
  }
  return false;
}

function buildScaffoldFiles(
  context: ArchitectureContext,
): Record<string, string> {
  return {
    'tsconfig.graph.json': `${JSON.stringify(
      {
        extends: './tsconfig.json',
        compilerOptions: { skipLibCheck: true },
        files: [],
        include: [`${context.sourceGlob}/**/*.ts`],
        exclude: [
          `${context.sourceGlob}/**/*.spec.ts`,
          `${context.sourceGlob}/**/*.test.ts`,
        ],
      },
      null,
      2,
    )}\n`,
    'tsconfig.architecture.json': `${JSON.stringify(
      {
        extends: './tsconfig.json',
        compilerOptions: {
          types: ['node', 'vitest/globals'],
          module: 'esnext',
          moduleResolution: 'bundler',
          // A referenced project must be composite and emit: declarations only,
          // away from the sources.
          ...(context.referenced && {
            composite: true,
            declaration: true,
            emitDeclarationOnly: true,
            noEmit: false,
            outDir: posixRelative(
              context.appRoot,
              join(
                context.workspaceRoot,
                'node_modules/.tmp',
                `${context.projectName}-architecture`,
              ),
            ),
          }),
        },
        include: ['architecture/**/*.ts'],
      },
      null,
      2,
    )}\n`,
    'vitest.architecture.config.ts': vitestConfig(context),
    'architecture/load-graph.ts': loadGraphSource(context),
    'architecture/waivers.ts': waiversSource(),
    'architecture/architecture.spec.ts': architectureSpecSource(),
    ...Object.fromEntries(
      RULES.map((rule) => [
        `architecture/rules/${rule.file}`,
        ruleSpecSource(rule, context),
      ]),
    ),
  };
}

async function generateCatalog(context: ArchitectureContext): Promise<string> {
  const header = '// Generated. Do not edit.\n';
  try {
    const graph = analyzeDependencyGraph({
      rootDir: context.workspaceRoot,
      tsConfigFilePath: context.graphTsConfigRel,
    });
    return `${header}${architectureCatalogToTypeScript(buildArchitectureCatalog(graph))}`;
  } catch {
    const empty: DependencyGraph = {
      version: 1,
      rootDir: context.workspaceRoot,
      tsConfigFilePath: join(context.workspaceRoot, context.graphTsConfigRel),
      nodes: [],
      edges: [],
    };
    return `${header}${architectureCatalogToTypeScript(buildArchitectureCatalog(empty))}`;
  }
}

function loadGraphSource(context: ArchitectureContext): string {
  if (!context.style) {
    return `import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { env } from 'node:process';
import {
  architectureCatalogToTypeScript,
  buildArchitectureCatalog,
  createArchitectureGraph,
  loadCachedDependencyGraph,
} from '@craft-ts/dev-tools';
import { architectureCatalog } from './catalog';

const workspaceRoot = resolve(import.meta.dirname, '${context.workspaceFromArchitecture}');
const catalogPath = join(import.meta.dirname, 'catalog.ts');

let cached: ReturnType<typeof createArchitectureGraph> | undefined;

export async function loadArchitectureGraph() {
  if (cached) return cached;
  // Read back from the cache as long as neither the program nor the analyser
  // changed. NX_SKIP_NX_CACHE=true builds it again.
  const { graph } = await loadCachedDependencyGraph(
    {
      rootDir: workspaceRoot,
      tsConfigFilePath: '${context.graphTsConfigRel}',
    },
    { enabled: env['NX_SKIP_NX_CACHE'] !== 'true' },
  );
  writeFileSync(
    catalogPath,
    \`// Generated. Do not edit.\\n\${architectureCatalogToTypeScript(buildArchitectureCatalog(graph))}\`,
  );
  cached = createArchitectureGraph(graph, architectureCatalog);
  return cached;
}
`;
  }
  return `import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { env } from 'node:process';
import {
  architectureCatalogToTypeScript,
  buildArchitectureCatalog,
  createArchitectureGraph,
  loadCachedDependencyGraph,
  mergeStyleDump,
} from '@craft-ts/dev-tools';
import { loadStyleDump } from '@craft-ts/style/vite';
import { architectureCatalog } from './catalog';

const workspaceRoot = resolve(import.meta.dirname, '${context.workspaceFromArchitecture}');
const sourceDir = resolve(import.meta.dirname, '${context.sourceFromArchitecture}');
const catalogPath = join(import.meta.dirname, 'catalog.ts');

/** Where an installed package keeps its sources, whatever the node_modules layout. */
const require = createRequire(import.meta.url);
const packageSource = (name: string): string =>
  join(dirname(require.resolve(\`\${name}/package.json\`)), 'src');

let cached: ReturnType<typeof createArchitectureGraph> | undefined;

export async function loadArchitectureGraph() {
  if (cached) return cached;
  // Read back from the cache as long as neither the program nor the analyser
  // changed. NX_SKIP_NX_CACHE=true builds it again.
  const { graph } = await loadCachedDependencyGraph(
    {
      rootDir: workspaceRoot,
      tsConfigFilePath: '${context.graphTsConfigRel}',
    },
    { enabled: env['NX_SKIP_NX_CACHE'] !== 'true' },
  );
  writeFileSync(
    catalogPath,
    \`// Generated. Do not edit.\\n\${architectureCatalogToTypeScript(buildArchitectureCatalog(graph))}\`,
  );
  // The sheets are evaluated in Node by the code the build plugin runs —
  // this app's, and by default those @craft-ts/component ships — so the style
  // rules read the picture the build emits. The catalog stays built from the
  // code graph alone: the style dump must not move its hash.
  const styleDump = await loadStyleDump(sourceDir, {
    alias: { '@craft-ts/style': join(packageSource('@craft-ts/style'), 'index.js') },
  });
  cached = createArchitectureGraph(
    mergeStyleDump(graph, styleDump),
    architectureCatalog,
  );
  return cached;
}
`;
}

function waiversSource(): string {
  return `import { defineArchitectureWaivers } from '@craft-ts/dev-tools';
import { architectureCatalog } from './catalog';

/**
 * Deliberate bypasses of the architecture rules, each with its reason:
 * \`{ rule, target, reason }\`.
 *
 * Review Attest lists every entry for a decision. A waiver that no longer
 * waives anything fails the check: remove it when the code it excused is gone.
 */
export const architectureWaiverList = defineArchitectureWaivers(
  architectureCatalog,
  [],
);
`;
}

function architectureSpecSource(): string {
  return `import { beforeAll, describe, expect, it } from 'vitest';
import { assertArchitecture } from '@craft-ts/dev-tools';
import { loadArchitectureGraph } from './load-graph';
import { architectureWaiverList } from './waivers';

/**
 * App-specific lookups. Common architecture rules live in \`rules/\`.
 */
describe('architecture', () => {
  let graph: Awaited<ReturnType<typeof loadArchitectureGraph>>;

  beforeAll(async () => {
    graph = await loadArchitectureGraph();
  }, 180_000);

  it('loads the architecture graph', () => {
    expect(graph.graph.version).toBe(1);
  });

  it('keeps the base rules, the style rules included', () => {
    assertArchitecture(graph.graph, { waivers: architectureWaiverList });
  });
});
`;
}

function ruleSpecSource(
  rule: (typeof RULES)[number],
  context: ArchitectureContext,
): string {
  const call =
    rule.file === 'lazy-route-imports.spec.ts'
      ? `assertLazyRouteTargetsStayLazy(graph.graph, { entryPoints: ['${posixRelative(context.workspaceRoot, join(context.appRoot, context.sourceGlob, 'main.ts'))}'] })`
      : rule.call;
  return `import { beforeAll, describe, it } from 'vitest';
import { ${rule.helper} } from '@craft-ts/dev-tools';
import { loadArchitectureGraph } from '../load-graph';

describe('${rule.describe}', () => {
  let graph: Awaited<ReturnType<typeof loadArchitectureGraph>>;

  beforeAll(async () => {
    graph = await loadArchitectureGraph();
  }, 180_000);

  it('${rule.it}', () => {
    ${call};
  });
});
`;
}

function vitestConfig(context: ArchitectureContext): string {
  if (context.nx) {
    const cacheRel = posixRelative(
      context.appRoot,
      join(
        context.workspaceRoot,
        'node_modules',
        '.vite',
        `${context.projectName}-architecture`,
      ),
    );
    return `/// <reference types="vitest" />
import { defineConfig } from 'vite';

export default defineConfig(() => ({
  root: import.meta.dirname,
  cacheDir: ${JSON.stringify(cacheRel)},
  plugins: [],
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    name: ${JSON.stringify(`${context.projectName}-architecture`)},
    watch: false,
    globals: true,
    environment: 'node',
    testTimeout: 180_000,
    hookTimeout: 180_000,
    include: ['architecture/**/*.spec.ts'],
    // Every spec file reads the same graph: one process that keeps its modules
    // loads it once for the whole run.
    isolate: false,
    maxWorkers: 1,
  },
}));
`;
  }
  return `/// <reference types="vitest" />
import { defineConfig } from 'vite';

export default defineConfig(() => ({
  root: import.meta.dirname,
  cacheDir: ${JSON.stringify(`node_modules/.vite/${context.projectName}-architecture`)},
  test: {
    name: ${JSON.stringify(`${context.projectName}-architecture`)},
    watch: false,
    globals: true,
    environment: 'node',
    testTimeout: 180_000,
    hookTimeout: 180_000,
    include: ['architecture/**/*.spec.ts'],
    // Every spec file reads the same graph: one process that keeps its modules
    // loads it once for the whole run.
    isolate: false,
    maxWorkers: 1,
  },
}));
`;
}

function defaultTsConfig(rootDir: string): string {
  for (const name of ['tsconfig.app.json', 'tsconfig.json']) {
    const candidate = join(rootDir, name);
    if (existsSync(candidate)) return candidate;
    const parent = join(dirname(rootDir), name);
    if (existsSync(parent)) return parent;
  }
  return join(rootDir, 'tsconfig.json');
}

function findWorkspaceRoot(appRoot: string): string {
  let current = appRoot;
  while (true) {
    if (
      existsSync(join(current, 'nx.json')) ||
      existsSync(join(current, 'angular.json'))
    ) {
      return current;
    }
    const parent = dirname(current);
    if (parent === current) return appRoot;
    current = parent;
  }
}

async function readProjectName(appRoot: string, nx: boolean): Promise<string> {
  if (nx) {
    try {
      const project = JSON.parse(
        await readFile(join(appRoot, 'project.json'), 'utf8'),
      ) as { name?: string };
      if (project.name) return sanitizeName(project.name);
    } catch {
      /* fall through */
    }
  }
  try {
    const pkg = JSON.parse(
      await readFile(join(appRoot, 'package.json'), 'utf8'),
    ) as { name?: string };
    if (pkg.name) return sanitizeName(pkg.name);
  } catch {
    /* fall through */
  }
  return sanitizeName(appRoot.split(/[\\/]/).at(-1) ?? 'app');
}

function sanitizeName(name: string): string {
  return name.replace(/^@.*\//, '').replace(/[^a-zA-Z0-9._-]/g, '-');
}

function posixRelative(from: string, to: string): string {
  const value = relative(from, to).split('\\').join('/');
  return value === '' ? '.' : value;
}

async function patchNxProject(context: ArchitectureContext): Promise<void> {
  const projectPath = join(context.appRoot, 'project.json');
  if (!existsSync(projectPath)) return;
  const project = JSON.parse(await readFile(projectPath, 'utf8')) as {
    targets?: Record<string, unknown>;
  };
  const cwd = posixRelative(context.workspaceRoot, context.appRoot);
  project.targets = {
    ...project.targets,
    architecture: {
      executor: 'nx:run-commands',
      options: {
        command: 'npx vitest run --config vitest.architecture.config.ts',
        cwd,
      },
      inputs: [
        '{projectRoot}/src/**/*.ts',
        '{projectRoot}/architecture/**/*.ts',
        '{projectRoot}/tsconfig.graph.json',
        '{projectRoot}/tsconfig.architecture.json',
      ],
      cache: true,
    },
    'typecheck-architecture': {
      executor: 'nx:run-commands',
      options: {
        cwd,
        command: 'tsc -p tsconfig.architecture.json --noEmit --pretty false',
      },
      inputs: [
        '{projectRoot}/tsconfig.json',
        '{projectRoot}/tsconfig.architecture.json',
        '{projectRoot}/architecture/**/*.ts',
      ],
      cache: true,
    },
  };
  await writeFile(projectPath, `${JSON.stringify(project, null, 2)}\n`, 'utf8');
}

async function patchPackageJson(
  packagePath: string,
  context: ArchitectureContext,
): Promise<void> {
  const pkg = JSON.parse(await readFile(packagePath, 'utf8')) as {
    scripts?: Record<string, string>;
  };
  const fromPkg = dirname(packagePath);
  const vitestConfig = posixRelative(
    fromPkg,
    join(context.appRoot, 'vitest.architecture.config.ts'),
  );
  const architectureTsconfig = posixRelative(
    fromPkg,
    join(context.appRoot, 'tsconfig.architecture.json'),
  );
  pkg.scripts = {
    ...pkg.scripts,
    architecture: `vitest run --config ${vitestConfig}`,
    'typecheck-architecture': `tsc -p ${architectureTsconfig} --noEmit --pretty false`,
  };
  await writeFile(packagePath, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');
}

async function scaffoldMatches(
  context: ArchitectureContext,
  files: Record<string, string>,
): Promise<boolean> {
  for (const [relativePath, contents] of Object.entries(files)) {
    const fullPath = join(context.appRoot, relativePath);
    if (!existsSync(fullPath)) return false;
    if (
      relativePath === 'architecture/catalog.ts' ||
      relativePath === 'architecture/architecture.spec.ts' ||
      USER_OWNED.has(relativePath)
    ) {
      continue;
    }
    const actual = await readFile(fullPath, 'utf8');
    if (normalize(actual) !== normalize(contents)) return false;
  }
  if (context.nx) {
    const projectPath = join(context.appRoot, 'project.json');
    if (!existsSync(projectPath)) return false;
    const project = JSON.parse(await readFile(projectPath, 'utf8')) as {
      targets?: Record<string, { options?: { command?: string } }>;
    };
    return Boolean(project.targets?.['architecture']?.options?.command);
  }
  const packagePath = findPackageJson(context.appRoot, context.workspaceRoot);
  if (!packagePath) return false;
  const pkg = JSON.parse(await readFile(packagePath, 'utf8')) as {
    scripts?: Record<string, string>;
  };
  return (
    pkg.scripts?.['architecture']?.includes('vitest.architecture.config.ts') ===
    true
  );
}

function normalize(value: string): string {
  return value.replace(/\r\n/g, '\n');
}

/** The references of the app's `tsconfig.json`, `undefined` when it has none. */
async function readReferences(
  appRoot: string,
): Promise<{ path: string }[] | undefined> {
  const tsconfigPath = join(appRoot, 'tsconfig.json');
  if (!existsSync(tsconfigPath)) return undefined;
  try {
    const parsed = JSON.parse(await readFile(tsconfigPath, 'utf8')) as {
      references?: { path: string }[];
    };
    return parsed.references;
  } catch {
    return undefined;
  }
}

async function patchTsconfigReferences(appRoot: string): Promise<void> {
  const references = await readReferences(appRoot);
  if (
    !references ||
    references.some((ref) => ref.path === './tsconfig.architecture.json')
  ) {
    return;
  }
  const tsconfigPath = join(appRoot, 'tsconfig.json');
  const text = await readFile(tsconfigPath, 'utf8');
  await writeFile(
    tsconfigPath,
    appendReference(text, './tsconfig.architecture.json'),
    'utf8',
  );
}

/** Adds one entry to the `references` array, leaving the rest of the text. */
function appendReference(text: string, path: string): string {
  const opening = /"references"\s*:\s*\[/.exec(text);
  if (!opening) return text;
  const start = opening.index + opening[0].length;
  // Strings are skipped whole: a bracket in a path does not close the array.
  const tokens = /"(?:\\.|[^"\\])*"|\[|\]/g;
  tokens.lastIndex = start;
  let depth = 0;
  for (let token = tokens.exec(text); token; token = tokens.exec(text)) {
    if (token[0] === '[') depth += 1;
    if (token[0] !== ']') continue;
    if (depth > 0) {
      depth -= 1;
      continue;
    }
    const entries = text.slice(start, token.index).trimEnd();
    const indent = /^\s*/.exec(entries)?.[0] ?? '';
    const entry = `{ "path": ${JSON.stringify(path)} }`;
    const added = entries
      ? `,${indent.includes('\n') ? indent : ' '}${entry}`
      : entry;
    const end = start + entries.length;
    return `${text.slice(0, end)}${added}${text.slice(end)}`;
  }
  return text;
}

async function patchOxlintIgnore(
  appRoot: string,
  workspaceRoot: string,
): Promise<void> {
  const oxlintPath = findOxlintConfig(appRoot, workspaceRoot);
  if (!oxlintPath) return;
  const text = await readFile(oxlintPath, 'utf8');
  if (text.includes('architecture/catalog.ts')) return;
  const next = /ignorePatterns:\s*\[/.test(text)
    ? text.replace(
        /ignorePatterns:\s*\[/,
        "ignorePatterns: ['**/architecture/catalog.ts', ",
      )
    : text.replace(
        /export default\s*(?:defineConfig\s*\(\s*)?\{/,
        (match) =>
          `${match}\n  ignorePatterns: ['**/architecture/catalog.ts'],`,
      );
  if (next === text) return;
  await writeFile(oxlintPath, next, 'utf8');
}

function findOxlintConfig(
  startDir: string,
  stopDir: string,
): string | undefined {
  return findUpFile(startDir, OXLINT_CONFIG_NAMES, stopDir);
}

function findPackageJson(
  startDir: string,
  stopDir: string,
): string | undefined {
  return findUpFile(startDir, ['package.json'], stopDir);
}

function findUpFile(
  startDir: string,
  names: readonly string[],
  stopDir: string,
): string | undefined {
  const stop = resolve(stopDir);
  let current = resolve(startDir);
  while (true) {
    for (const name of names) {
      const candidate = join(current, name);
      if (existsSync(candidate)) return candidate;
    }
    if (current === stop) return undefined;
    const parent = dirname(current);
    if (parent === current) return undefined;
    current = parent;
  }
}
