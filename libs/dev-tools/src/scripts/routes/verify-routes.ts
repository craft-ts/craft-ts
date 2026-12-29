import { execFile, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { promisify } from 'node:util';
import craftRules from '../../oxlint-rules/index.cjs';
import { findLocalBinary, findTypeChecker } from '../local-binary.js';
import { parseOxlintReport } from '../oxlint-report.js';
import { listAngularProjects } from './route-command.js';

const execFileAsync = promisify(execFile);

export type RouteVerificationOptions = {
  rootDir?: string;
  project?: string;
  tsConfigFilePath?: string;
  json?: boolean;
  keepFixtures?: boolean;
  log?: (message: string) => void;
};

export type RouteVerificationCaseResult = {
  id: string;
  category: string;
  status: 'passed' | 'failed';
  expected: string[];
  matched: string[];
  output?: string;
};

export type RouteVerificationResult = {
  exitCode: number;
  project: string;
  tsConfigFilePath: string;
  sourceRoot: string;
  fixtureDirectory?: string;
  baseline: { status: 'passed' | 'failed'; output?: string };
  projectLint: {
    status: 'passed' | 'failed' | 'skipped';
    diagnostics?: string[];
    output?: string;
  };
  oxlint: {
    status: 'passed' | 'failed' | 'skipped';
    output?: string;
  };
  cases: RouteVerificationCaseResult[];
  diagnostics: string[];
};

export type RouteVerificationFixture = {
  id: string;
  category: string;
  fileName: string;
  source: string;
  expected: string[];
  kind: 'positive' | 'negative';
};

type ProjectContext = {
  rootDir: string;
  project: string;
  tsConfigFilePath: string;
  sourceRoot: string;
};

const serviceName = 'VerifyMissingService';
const routeContext = 'path: "missing-provider"';

/**
 * Runs a compile-time smoke suite against the real application tsconfig.
 *
 * The suite deliberately contains both valid and invalid route definitions. A
 * valid batch must type-check cleanly; an invalid batch must fail with the
 * expected route/pending/exception context. All files are removed in finally.
 */
export async function runRouteVerification(
  options: RouteVerificationOptions = {},
): Promise<RouteVerificationResult> {
  const rootDir = resolve(options.rootDir ?? process.cwd());
  const context = resolveProjectContext(rootDir, options);
  const log = options.log ?? (options.json ? () => undefined : console.log);
  const diagnostics: string[] = [];
  const compiler = findLocalBinary(rootDir, 'ngc') ?? findTypeChecker(rootDir);

  if (!compiler) {
    return failedResult(
      context,
      'No local ngc, tsrs or tsc binary was found. Install the project dependencies before running route verification.',
    );
  }

  log(`[route verify] Project: ${context.tsConfigFilePath}`);
  log('[route verify] 1/6 Checking the existing project...');
  const baselineOutput = await runTypeCheck(compiler, context, log, 'baseline');
  const baseline = {
    status: baselineOutput.ok ? ('passed' as const) : ('failed' as const),
    ...(baselineOutput.output ? { output: baselineOutput.output } : {}),
  };
  if (!baselineOutput.ok) {
    log('[route verify] Baseline failed; fixtures were not created.');
    return {
      exitCode: 1,
      ...context,
      baseline,
      projectLint: { status: 'skipped' },
      oxlint: { status: 'skipped' },
      cases: [],
      diagnostics: [
        'The project already has type-check errors. Fix the baseline before running route verification.',
      ],
    };
  }

  log('[route verify] 2/6 Checking existing route exception bookkeeping...');
  const projectLint = await runProjectRouteLint(
    rootDir,
    context.sourceRoot,
    log,
  );
  if (projectLint.status === 'failed') {
    diagnostics.push(...(projectLint.diagnostics ?? []));
  }

  let fixtureDirectory: string | undefined;
  let oxlint: RouteVerificationResult['oxlint'] = { status: 'skipped' };
  const cases: RouteVerificationCaseResult[] = [];

  try {
    log('[route verify] 3/6 Generating temporary fixtures...');
    fixtureDirectory = await mkdtemp(
      join(context.sourceRoot, 'craft-route-verify-'),
    );
    const fixtures = createRouteVerificationFixtures();
    const positive = fixtures.filter((fixture) => fixture.kind === 'positive');
    const negative = fixtures.filter((fixture) => fixture.kind === 'negative');

    await writeFixtures(fixtureDirectory, positive);

    log(
      `[route verify] 4/6 Running Oxlint on ${positive.length} positive fixtures...`,
    );
    oxlint = await runFixtureLint(
      rootDir,
      context.sourceRoot,
      fixtureDirectory,
      log,
    );
    if (oxlint.status === 'failed') {
      diagnostics.push(
        'The temporary route fixtures failed the Oxlint bookkeeping pass.',
      );
    }

    log('[route verify] 5/6 Compiling valid fixtures...');
    // The project's tsconfig may only list its entry point, which never
    // imports the fixtures: they are compiled through a config of their own.
    const fixtureContext = {
      ...context,
      tsConfigFilePath: await writeFixtureTsConfig(
        fixtureDirectory,
        context.tsConfigFilePath,
        positive,
      ),
    };
    const positiveCheck = await runTypeCheck(
      compiler,
      fixtureContext,
      log,
      'valid fixtures',
    );
    for (const fixture of positive) {
      cases.push({
        id: fixture.id,
        category: fixture.category,
        status: positiveCheck.ok ? 'passed' : 'failed',
        expected: [],
        matched: positiveCheck.ok ? [] : [],
        ...(positiveCheck.output ? { output: positiveCheck.output } : {}),
      });
    }

    if (!positiveCheck.ok) {
      diagnostics.push('Valid route verification fixtures do not compile.');
    }

    log(
      '[route verify] 6/6 Compiling invalid fixtures and matching expected diagnostics...',
    );
    log(
      '[route verify] The compiler errors printed in this phase are intentional.',
    );
    await writeFixtures(fixtureDirectory, negative);
    await writeFixtureTsConfig(
      fixtureDirectory,
      context.tsConfigFilePath,
      fixtures,
    );
    const negativeCheck = await runTypeCheck(
      compiler,
      fixtureContext,
      log,
      'invalid fixtures',
    );
    const output = negativeCheck.output;
    for (const fixture of negative) {
      const matched = matchRouteVerificationDiagnostics(
        output,
        fixture.expected,
      );
      const passed =
        !negativeCheck.ok && matched.length === fixture.expected.length;
      cases.push({
        id: fixture.id,
        category: fixture.category,
        status: passed ? 'passed' : 'failed',
        expected: fixture.expected,
        matched,
        ...(output ? { output } : {}),
      });
      if (!passed) {
        diagnostics.push(
          `${fixture.id}: expected ${fixture.expected.join(' / ')} in the compiler diagnostics.`,
        );
      }
    }

    const failedCases = cases.filter((item) => item.status === 'failed');
    const result: RouteVerificationResult = {
      exitCode: diagnostics.length === 0 ? 0 : 1,
      ...context,
      fixtureDirectory: options.keepFixtures ? fixtureDirectory : undefined,
      baseline,
      projectLint,
      oxlint,
      cases,
      diagnostics,
    };
    if (result.exitCode === 0) {
      log(`[route verify] Passed (${cases.length} fixture(s)).`);
    } else {
      const projectIssueCount = projectLint.diagnostics?.length ?? 0;
      const fixtureIssueCount =
        failedCases.length + (oxlint.status === 'failed' ? 1 : 0);
      const issues = [
        projectIssueCount > 0
          ? `${projectIssueCount} project issue${projectIssueCount === 1 ? '' : 's'}`
          : undefined,
        fixtureIssueCount > 0
          ? `${fixtureIssueCount} fixture failure${fixtureIssueCount === 1 ? '' : 's'}`
          : undefined,
      ].filter((issue): issue is string => issue !== undefined);
      log(`[route verify] Failed: ${issues.join(', ')}.`);
    }
    return result;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    diagnostics.push(message);
    return {
      exitCode: 1,
      ...context,
      fixtureDirectory: options.keepFixtures ? fixtureDirectory : undefined,
      baseline,
      projectLint,
      oxlint,
      cases,
      diagnostics,
    };
  } finally {
    if (fixtureDirectory && !options.keepFixtures) {
      await rm(fixtureDirectory, { recursive: true, force: true });
    }
  }
}

export function matchRouteVerificationDiagnostics(
  output: string,
  expected: readonly string[],
): string[] {
  const normalizedOutput = output.replace(/\\"/g, '"');
  return expected.filter((value) => normalizedOutput.includes(value));
}

function resolveProjectContext(
  rootDir: string,
  options: RouteVerificationOptions,
): ProjectContext {
  const tsConfigFilePath = resolveTsConfig(
    rootDir,
    options.tsConfigFilePath ?? options.project,
  );
  const project =
    options.project ?? relative(rootDir, dirname(tsConfigFilePath));
  const projectRoot = dirname(tsConfigFilePath);
  const sourceRoot =
    basename(tsConfigFilePath) === 'tsconfig.app.json'
      ? existsSync(join(projectRoot, 'src'))
        ? join(projectRoot, 'src')
        : projectRoot
      : rootDir;
  return {
    rootDir,
    project: project || '.',
    tsConfigFilePath,
    sourceRoot,
  };
}

function resolveTsConfig(rootDir: string, projectOption?: string): string {
  if (projectOption) {
    const direct = resolve(rootDir, projectOption);
    if (existsSync(direct) && direct.endsWith('.json')) return direct;
    for (const candidate of [
      join(direct, 'tsconfig.app.json'),
      join(rootDir, 'apps', projectOption, 'tsconfig.app.json'),
      join(rootDir, 'projects', projectOption, 'tsconfig.app.json'),
    ]) {
      if (existsSync(candidate)) return candidate;
    }
  }

  const detected = listAngularProjects(rootDir)
    .map((project) => join(rootDir, project, 'tsconfig.app.json'))
    .filter((candidate) => existsSync(candidate));
  if (detected.length === 1) return detected[0];
  for (const candidate of [
    join(rootDir, 'tsconfig.app.json'),
    join(rootDir, 'tsconfig.json'),
  ]) {
    if (existsSync(candidate)) return candidate;
  }
  return join(rootDir, 'tsconfig.json');
}

async function writeFixtures(
  directory: string,
  fixtures: readonly RouteVerificationFixture[],
) {
  await Promise.all(
    fixtures.map(async (fixture) => {
      const target = join(directory, fixture.fileName);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, fixture.source.trimStart(), 'utf8');
    }),
  );
}

/** A config that extends the project's and compiles the fixtures. */
async function writeFixtureTsConfig(
  directory: string,
  tsConfigFilePath: string,
  fixtures: readonly RouteVerificationFixture[],
): Promise<string> {
  const target = join(directory, 'tsconfig.json');
  await writeFile(
    target,
    JSON.stringify({
      extends: relative(directory, tsConfigFilePath),
      compilerOptions: { noEmit: true },
      files: fixtures.map((fixture) => `./${fixture.fileName}`),
    }),
    'utf8',
  );
  return target;
}

/** The route rules alone: a project's own style rules say nothing of fixtures. */
async function writeRouteLintConfig(): Promise<{
  directory: string;
  path: string;
}> {
  const directory = await mkdtemp(join(tmpdir(), 'craft-route-lint-'));
  const path = join(directory, 'oxlint.json');
  await writeFile(
    path,
    JSON.stringify({
      categories: { correctness: 'off' },
      jsPlugins: craftRules.configs.recommended.jsPlugins,
      rules: Object.fromEntries(
        projectRouteLintRules.map((rule) => [rule, 'error']),
      ),
    }),
    'utf8',
  );
  return { directory, path };
}

async function runFixtureLint(
  rootDir: string,
  sourceRoot: string,
  directory: string,
  log: (message: string) => void,
): Promise<RouteVerificationResult['oxlint']> {
  const oxlint = findLocalBinary(rootDir, 'oxlint');
  if (!oxlint) {
    log('[route verify] Oxlint not found; bookkeeping pass skipped.');
    return { status: 'skipped' };
  }
  const files = await listFiles(
    directory,
    (file) => file.endsWith('.routes.ts') || file.endsWith('.component.ts'),
  );
  if (files.length === 0) return { status: 'skipped' };
  const config = await writeRouteLintConfig();
  const fix = () =>
    execFileAsync(
      oxlint,
      [
        '--config',
        config.path,
        '--fix',
        '--format',
        'json',
        '--no-error-on-unmatched-pattern',
        ...files,
      ],
      { cwd: sourceRoot, maxBuffer: 20 * 1024 * 1024 },
    );
  try {
    // One pass applies only one of two fixes that overlap: the verdict is the
    // second one's.
    await fix().catch(() => undefined);
    const { stdout, stderr } = await fix();
    log('[route verify] Oxlint bookkeeping passed.');
    return {
      status: 'passed',
      output: `${stdout}${stderr}`.trim() || undefined,
    };
  } catch (error) {
    log('[route verify] Oxlint bookkeeping reported errors.');
    for (const line of commandOutput(error).split(/\r?\n/)) {
      if (line.trim()) log(`[route verify] oxlint: ${line}`);
    }
    return {
      status: 'failed',
      output: commandOutput(error),
    };
  } finally {
    await rm(config.directory, { recursive: true, force: true });
  }
}

const projectRouteLintRules = [
  'craft-ts/require-assert-exhaustive-route-exceptions',
  'craft-ts/require-craft-exception-handler',
  'craft-ts/require-lazy-load-with-retry',
  'craft-ts/global-exception-registry-match',
] as const;

async function runProjectRouteLint(
  rootDir: string,
  sourceRoot: string,
  log: (message: string) => void,
): Promise<RouteVerificationResult['projectLint']> {
  const oxlint = findLocalBinary(rootDir, 'oxlint');
  if (!oxlint) {
    log('[route verify] Oxlint not found; existing route checks skipped.');
    return { status: 'skipped' };
  }

  const files = await listFiles(sourceRoot, (file) =>
    file.endsWith('.routes.ts'),
  );
  if (files.length === 0) {
    log('[route verify] No existing route files found; route lint skipped.');
    return { status: 'skipped' };
  }

  // The project may turn these rules off: a config of our own does not ask.
  const config = await writeRouteLintConfig();
  const args = [
    '--config',
    config.path,
    '--format',
    'json',
    '--no-error-on-unmatched-pattern',
    ...files,
  ];

  try {
    const { stdout, stderr } = await execFileAsync(oxlint, args, {
      cwd: sourceRoot,
      maxBuffer: 20 * 1024 * 1024,
    });
    const diagnostics = readProjectLintDiagnostics(stdout, sourceRoot);
    if (diagnostics.length === 0) {
      log('[route verify] Existing route exception bookkeeping passed.');
      return {
        status: 'passed',
        output: `${stdout}${stderr}`.trim() || undefined,
      };
    }
    reportProjectLintDiagnostics(log, diagnostics);
    return {
      status: 'failed',
      diagnostics,
      output: `${stdout}${stderr}`.trim() || undefined,
    };
  } catch (error) {
    const stdout = commandStdout(error);
    const diagnostics = readProjectLintDiagnostics(stdout, sourceRoot);
    if (diagnostics.length === 0) {
      diagnostics.push(
        `Existing route Oxlint pass failed: ${commandOutput(error)}`,
      );
    }
    reportProjectLintDiagnostics(log, diagnostics);
    return {
      status: 'failed',
      diagnostics,
      output: commandOutput(error),
    };
  } finally {
    await rm(config.directory, { recursive: true, force: true });
  }
}

/** Oxlint names a file from `cwd`, the directory it ran in. */
function readProjectLintDiagnostics(output: string, cwd: string): string[] {
  return (parseOxlintReport(output) ?? []).map(
    ({ filePath, line, message }) =>
      `${relative(process.cwd(), resolve(cwd, filePath))}${line ? `:${line}` : ''}: ${message}`,
  );
}

function reportProjectLintDiagnostics(
  log: (message: string) => void,
  diagnostics: readonly string[],
): void {
  for (const diagnostic of diagnostics) {
    log(`[route verify] route lint: ${diagnostic}`);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function commandStdout(value: unknown): string {
  if (!isRecord(value)) return '';
  return typeof value['stdout'] === 'string' ? value['stdout'] : '';
}

async function runTypeCheck(
  compiler: string,
  context: ProjectContext,
  log: (message: string) => void,
  label: string,
): Promise<{ ok: boolean; output: string }> {
  const args = [
    '--project',
    context.tsConfigFilePath,
    '--noEmit',
    '--pretty',
    'false',
  ];
  return await new Promise((resolveResult) => {
    const child = spawn(compiler, args, { cwd: context.rootDir });
    let stdout = '';
    let stderr = '';
    let pendingLine = '';

    const stream = (chunk: Buffer, target: 'stdout' | 'stderr') => {
      const text = chunk.toString();
      if (target === 'stdout') stdout += text;
      else stderr += text;
      pendingLine += text;
      const lines = pendingLine.split(/\r?\n/);
      pendingLine = lines.pop() ?? '';
      for (const line of lines) {
        if (line.trim()) log(`[route verify] ${label}: ${line}`);
      }
    };

    child.stdout.on('data', (chunk: Buffer) => stream(chunk, 'stdout'));
    child.stderr.on('data', (chunk: Buffer) => stream(chunk, 'stderr'));
    child.on('error', (error) => {
      resolveResult({
        ok: false,
        output: [stdout, stderr, error.message].filter(Boolean).join('\n'),
      });
    });
    child.on('close', (code) => {
      if (pendingLine.trim()) log(`[route verify] ${label}: ${pendingLine}`);
      const output = [stdout, stderr].filter(Boolean).join('\n');
      log(
        `[route verify] ${label}: ${code === 0 ? 'passed' : `failed (exit ${code ?? 1})`}`,
      );
      resolveResult({ ok: code === 0, output });
    });
  });
}

async function listFiles(
  directory: string,
  predicate: (filePath: string) => boolean,
): Promise<string[]> {
  const result: string[] = [];
  const entries = await readdir(directory, { withFileTypes: true });
  for (const entry of entries) {
    const filePath = join(directory, entry.name);
    if (entry.isDirectory()) {
      result.push(...(await listFiles(filePath, predicate)));
    } else if (entry.isFile() && predicate(filePath)) {
      result.push(filePath);
    }
  }
  return result;
}

function commandOutput(value: unknown): string {
  if (typeof value === 'object' && value !== null) {
    const record = value as {
      stdout?: unknown;
      stderr?: unknown;
      message?: unknown;
    };
    return [record.stdout, record.stderr, record.message]
      .filter(
        (part): part is string => typeof part === 'string' && part.length > 0,
      )
      .join('\n');
  }
  return String(value);
}

function failedResult(
  context: ProjectContext,
  message: string,
): RouteVerificationResult {
  return {
    exitCode: 1,
    ...context,
    baseline: { status: 'failed' },
    projectLint: { status: 'skipped' },
    oxlint: { status: 'skipped' },
    cases: [],
    diagnostics: [message],
  };
}

export function createRouteVerificationFixtures(): RouteVerificationFixture[] {
  const support = `
import { CraftRouterOutlet, craftComponent, div, p, provideCraftRootComponent, type Input } from '@craft-ts/component';
import { craftAppConfig, craftExpose, craftService, provideCraftRouter, withProviders, type CraftCompiledRoute } from '@craft-ts/core';

export const { VerifyMissingService, provideVerifyMissingService } = craftService(
  { name: '${serviceName}', providedIn: 'toProvide' },
  function* () {
    yield* craftExpose('value', 1);
  },
);

export const VerifyComponent = craftComponent('VerifyComponent', () => p('verify'));
export const VerifyServiceComponent = craftComponent('VerifyServiceComponent', () => p(VerifyMissingService.value));
export const VerifyInputComponent = craftComponent('VerifyInputComponent', (inputs: { verifyId: Input<string> }) => p(inputs.verifyId));
export const VerifyApp = craftComponent('VerifyApp', () => div([CraftRouterOutlet()]));

/** The config an application starts from. */
export function verifyApp<const Routes extends readonly CraftCompiledRoute[]>(routes: Routes) {
  return craftAppConfig().pipe(
    withProviders(() => [
      provideCraftRootComponent(VerifyApp),
      provideCraftRouter(routes),
    ]),
  );
}
`;

  const validRoutes = `
import { bootstrapCraft, loadCraftComponent } from '@craft-ts/component';
import { assertExhaustiveRouteExceptions, craftRoute, craftRoutes } from '@craft-ts/core';
import { VerifyComponent, verifyApp } from './support';

export const { validRoutes } = craftRoutes('valid', [
  craftRoute('app-provider', {
    ...loadCraftComponent(async () => VerifyComponent),
  }),
]);

assertExhaustiveRouteExceptions(validRoutes);
export const startValid = () => bootstrapCraft({ config: verifyApp(validRoutes.toRoutes()) });
`;

  const lazyParent = `
import { bootstrapCraft } from '@craft-ts/component';
import { craftRoutes } from '@craft-ts/core';
import { verifyApp } from './support';

export const { lazyParentRoutes } = craftRoutes('lazyParent', [
  {
    path: 'lazy',
    loadChildren: ({ withRetry }) =>
      withRetry(import('./lazy-child.routes')).then((module) => module.lazyChildRoutes),
  },
]);

export const startLazyParent = () => bootstrapCraft({ config: verifyApp(lazyParentRoutes.toRoutes()) });
`;

  const routeProvider = `
import { bootstrapCraft, loadCraftComponent } from '@craft-ts/component';
import { craftRoute, craftRoutes } from '@craft-ts/core';
import { VerifyServiceComponent, provideVerifyMissingService, verifyApp } from './support';

export const { routeProviderRoutes } = craftRoutes('routeProvider', [
  craftRoute('provided', {
    ...loadCraftComponent(async () => VerifyServiceComponent),
  }).withProviders(() => [provideVerifyMissingService()]),
]);

export const startRouteProvider = () => bootstrapCraft({ config: verifyApp(routeProviderRoutes.toRoutes()) });
`;

  const lazyChild = `
import { loadCraftComponent } from '@craft-ts/component';
import { craftRoute, craftRoutes } from '@craft-ts/core';
import { VerifyComponent } from './support';

export const { lazyChildRoutes } = craftRoutes('lazyChild', [
  craftRoute('page', {
    ...loadCraftComponent(async () => VerifyComponent),
  }),
]);
`;

  const pending = `
import { bootstrapCraft, loadCraftComponent } from '@craft-ts/component';
import { craftRoute, craftRoutes } from '@craft-ts/core';
import { VerifyComponent, verifyApp } from './support';

export const { pendingRoutes } = craftRoutes('pending', [
  craftRoute('page', {
    ...loadCraftComponent(async () => VerifyComponent),
    pendingComponent: () => import('./pending-component'),
  }),
]);

export const startPending = () => bootstrapCraft({ config: verifyApp(pendingRoutes.toRoutes()) });
`;

  const exceptionComponents = `
import { bootstrapCraft, loadCraftComponent } from '@craft-ts/component';
import { craftException, craftExceptionHandler, craftRoute, craftRoutes, withProviders } from '@craft-ts/core';
import { VerifyServiceComponent, VerifyComponent, provideVerifyMissingService, verifyApp } from './support';

export const { exceptionRoutes } = craftRoutes('exception', [
  craftRoute('page', {
    ...loadCraftComponent(async () => VerifyComponent),
    errorComponent: { component: VerifyServiceComponent },
    canActivate: function* () {
      return craftException({ _tag: 'VERIFY_RENDERED' });
    },
  }, {
    VERIFY_RENDERED: craftExceptionHandler(function* ({ renderComponent }) {
      return renderComponent({ component: VerifyServiceComponent });
    }),
  }),
]);

export const startException = () => bootstrapCraft({
  config: verifyApp(exceptionRoutes.toRoutes()).pipe(withProviders(() => [provideVerifyMissingService()])),
});
`;

  const templateComponent = `
import { craftComponent, p } from '@craft-ts/component';
import { VerifyMissingService } from './support';

const TemplateMissingComponent = craftComponent('TemplateMissingComponent', function* () {
  yield* VerifyMissingService();
  return p('verify');
});
export default TemplateMissingComponent;
`;

  const templateRoutes = `
import { bootstrapCraft, loadCraftComponent } from '@craft-ts/component';
import { craftRoute, craftRoutes } from '@craft-ts/core';
import { verifyApp } from './support';

export const { templateRoutes } = craftRoutes('template', [
  craftRoute('missing-template-provider', {
    ...loadCraftComponent(({ withRetry }) => withRetry(import('./template-missing.component')).then((m) => m.default)),
  }),
]);

export const startTemplate = () => bootstrapCraft({ config: verifyApp(templateRoutes.toRoutes()) });
`;

  const missingProvider = `
import { bootstrapCraft, loadCraftComponent } from '@craft-ts/component';
import { craftRoute, craftRoutes } from '@craft-ts/core';
import { VerifyServiceComponent, verifyApp } from './support';

export const { missingProviderRoutes } = craftRoutes('missingProvider', [
  craftRoute('missing-provider', {
    ...loadCraftComponent(async () => VerifyServiceComponent),
  }),
]);

export const startMissingProvider = () => bootstrapCraft({ config: verifyApp(missingProviderRoutes.toRoutes()) });
`;

  const lazyChildMissing = `
import { bootstrapCraft, loadCraftComponent } from '@craft-ts/component';
import { craftRoute, craftRoutes } from '@craft-ts/core';
import { VerifyServiceComponent, verifyApp } from './support';

const { childRoutes } = craftRoutes('child', [
  craftRoute('page', {
    ...loadCraftComponent(async () => VerifyServiceComponent),
  }),
]);

export const { parentRoutes } = craftRoutes('parent', [
  { path: 'lazy', loadChildren: async () => childRoutes },
]);

export const startLazyChildMissing = () => bootstrapCraft({ config: verifyApp(parentRoutes.toRoutes()) });
`;

  const missingInput = `
import { bootstrapCraft, loadCraftComponent } from '@craft-ts/component';
import { craftRoute, craftRoutes } from '@craft-ts/core';
import { VerifyInputComponent, verifyApp } from './support';

export const { missingInputRoutes } = craftRoutes('missingInput', [
  craftRoute('missing-input', {
    ...loadCraftComponent(async () => VerifyInputComponent),
  }),
]);

export const startMissingInput = () => bootstrapCraft({ config: verifyApp(missingInputRoutes.toRoutes()) });
`;

  const pendingMissing = `
import { bootstrapCraft, loadCraftComponent } from '@craft-ts/component';
import { craftRoute, craftRoutes } from '@craft-ts/core';
import { VerifyComponent, verifyApp } from './support';

export const { pendingMissingRoutes } = craftRoutes('pendingMissing', [
  craftRoute('pending-missing', {
    ...loadCraftComponent(async () => VerifyComponent),
    pendingComponent: () => import('./pending-missing-component'),
  }),
]);

export const startPendingMissing = () => bootstrapCraft({ config: verifyApp(pendingMissingRoutes.toRoutes()) });
`;

  const exceptionMissing = `
import { bootstrapCraft, loadCraftComponent } from '@craft-ts/component';
import { craftException, craftExceptionHandler, craftRoute, craftRoutes } from '@craft-ts/core';
import { VerifyComponent, VerifyServiceComponent, verifyApp } from './support';

export const { renderMissingRoutes } = craftRoutes('renderMissing', [
  craftRoute('missing-render', {
    ...loadCraftComponent(async () => VerifyComponent),
    canActivate: function* () {
      return craftException({ _tag: 'VERIFY_RENDERED' });
    },
  }, {
    VERIFY_RENDERED: craftExceptionHandler(function* ({ renderComponent }) {
      return renderComponent({ component: VerifyServiceComponent });
    }),
  }),
]);

export const startRenderMissing = () => bootstrapCraft({ config: verifyApp(renderMissingRoutes.toRoutes()) });
`;

  const exceptionMissingRoutes = `
import { loadCraftComponent } from '@craft-ts/component';
import { assertExhaustiveRouteExceptions, craftException, craftGen, craftRoute, craftRoutes } from '@craft-ts/core';
import { VerifyComponent } from './support';

const verifyFailure = craftGen(function* () {
  return craftException({ _tag: 'VERIFY_UNHANDLED' });
});

export const { exceptionMissingRoutes } = craftRoutes('exceptionMissing', [
  craftRoute('missing-handler', {
    ...loadCraftComponent(async () => VerifyComponent),
    canActivate: function* () {
      return yield* verifyFailure();
    },
  }),
]);

assertExhaustiveRouteExceptions(exceptionMissingRoutes);
`;

  const exceptionExtraRoutes = `
import { loadCraftComponent } from '@craft-ts/component';
import { assertExhaustiveRouteExceptions, craftException, craftExceptionHandler, craftGen, craftRoute, craftRoutes } from '@craft-ts/core';
import { VerifyComponent } from './support';

const verifyFailure = craftGen(function* () {
  return craftException({ _tag: 'VERIFY_HANDLED' });
});

export const { exceptionExtraRoutes } = craftRoutes('exceptionExtra', [
  craftRoute('extra-handler', {
    ...loadCraftComponent(async () => VerifyComponent),
    canActivate: function* () {
      return yield* verifyFailure();
    },
  }, {
    VERIFY_HANDLED: craftExceptionHandler(function* ({ noop }) {
      return noop();
    }),
    VERIFY_EXTRA: craftExceptionHandler(function* ({ noop }) {
      return noop();
    }),
  }),
]);

assertExhaustiveRouteExceptions(exceptionExtraRoutes);
`;

  const pendingComponent = `
import { craftComponent, p } from '@craft-ts/component';
export default craftComponent('VerifyPendingComponent', () => p('pending'));
`;

  const pendingMissingComponent = `
import { craftComponent, p } from '@craft-ts/component';
import { VerifyMissingService } from './support';
export default craftComponent('VerifyPendingMissingComponent', function* () {
  yield* VerifyMissingService();
  return p('pending');
});
`;

  const missing = (where: string) =>
    `Missing provider for the ${serviceName} service in ${where}. Fix: withProviders(() => [provide${serviceName}()])`;

  return [
    fixture('support', 'support.ts', support, [], 'positive'),
    fixture('valid-routes', 'valid.routes.ts', validRoutes, [], 'positive'),
    fixture(
      'route-provider',
      'route-provider.routes.ts',
      routeProvider,
      [],
      'positive',
    ),
    fixture('lazy-parent', 'lazy-parent.routes.ts', lazyParent, [], 'positive'),
    fixture('lazy-child', 'lazy-child.routes.ts', lazyChild, [], 'positive'),
    fixture('pending', 'pending.routes.ts', pending, [], 'positive'),
    fixture(
      'exception-components',
      'exception-components.routes.ts',
      exceptionComponents,
      [],
      'positive',
    ),
    fixture(
      'template-component',
      'template-missing.component.ts',
      templateComponent,
      [],
      'positive',
    ),
    fixture(
      'template-routes',
      'template.routes.ts',
      templateRoutes,
      [missing('path: "missing-template-provider"')],
      'negative',
      true,
    ),
    fixture(
      'missing-provider',
      'missing-provider.routes.ts',
      missingProvider,
      [missing(routeContext)],
      'negative',
    ),
    fixture(
      'lazy-child-missing',
      'lazy-child-missing.routes.ts',
      lazyChildMissing,
      [missing('path: "lazy/page"')],
      'negative',
    ),
    fixture(
      'missing-input',
      'missing-input.routes.ts',
      missingInput,
      ['Input "verifyId" is not provided in path: "missing-input"'],
      'negative',
    ),
    fixture(
      'pending-missing',
      'pending-missing.routes.ts',
      pendingMissing,
      [missing('the pending component of path: "pending-missing"')],
      'negative',
    ),
    fixture(
      'exception-component-missing',
      'exception-component-missing.routes.ts',
      exceptionMissing,
      [missing('the VERIFY_RENDERED screen of path: "missing-render"')],
      'negative',
    ),
    fixture(
      'exception-missing-handler',
      'exception-missing-handler.routes.ts',
      exceptionMissingRoutes,
      ['VERIFY_UNHANDLED', 'missingHandlers'],
      'negative',
    ),
    fixture(
      'exception-extra-handler',
      'exception-extra-handler.routes.ts',
      exceptionExtraRoutes,
      ['VERIFY_EXTRA', 'ERROR_unhandled_or_extra_route_exceptions'],
      'negative',
    ),
    fixture(
      'pending-component',
      'pending-component.ts',
      pendingComponent,
      [],
      'positive',
    ),
    fixture(
      'pending-missing-component',
      'pending-missing-component.ts',
      pendingMissingComponent,
      [],
      'positive',
    ),
  ];
}

function fixture(
  id: string,
  fileName: string,
  source: string,
  expected: string[],
  kind: 'positive' | 'negative',
  template = false,
): RouteVerificationFixture {
  return {
    id,
    category: template
      ? 'template'
      : id.includes('exception')
        ? 'exceptions'
        : 'routing',
    fileName,
    source,
    expected,
    kind,
  };
}
