import {
  chmod,
  mkdtemp,
  mkdir,
  readdir,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createRouteVerificationFixtures,
  matchRouteVerificationDiagnostics,
  runRouteVerification,
} from './verify-routes';

const temporaryDirectories: string[] = [];
const coreIndexPath = fileURLToPath(
  new URL('../../../../core/src/index.ts', import.meta.url),
);
const componentIndexPath = fileURLToPath(
  new URL('../../../../component/src/index.ts', import.meta.url),
);
const styleIndexPath = fileURLToPath(
  new URL('../../../../style/src/index.ts', import.meta.url),
);

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe('route verification', () => {
  it('publishes a balanced fixture catalog covering routing, DI, templates and exceptions', () => {
    const fixtures = createRouteVerificationFixtures();
    const ids = new Set(fixtures.map((fixture) => fixture.id));

    expect(ids).toEqual(
      new Set([
        'support',
        'valid-routes',
        'route-provider',
        'lazy-parent',
        'lazy-child',
        'pending',
        'exception-components',
        'template-component',
        'template-routes',
        'missing-provider',
        'missing-input',
        'pending-missing',
        'exception-component-missing',
        'exception-missing-handler',
        'exception-extra-handler',
        'pending-component',
        'pending-missing-component',
      ]),
    );
    expect(
      fixtures.filter((fixture) => fixture.kind === 'positive').length,
    ).toBeGreaterThan(0);
    expect(
      fixtures.filter((fixture) => fixture.kind === 'negative').length,
    ).toBeGreaterThan(0);
  });

  it('matches all expected diagnostic fragments', () => {
    expect(
      matchRouteVerificationDiagnostics(
        'Missing provider for the VerifyMissingService service in path: "missing-provider"',
        ['VerifyMissingService', 'path: "missing-provider"'],
      ),
    ).toEqual(['VerifyMissingService', 'path: "missing-provider"']);
  });

  it('fails when an existing component route has no active DI proof', async () => {
    const root = await createFakeProject(false);
    temporaryDirectories.push(root);
    await writeFile(
      join(root, 'demo.routes.ts'),
      `export const { demoRoutes } = craftRoutes('demo', [
  { path: 'full-demo', loadComponent: () => import('./page') },
]);
`,
      'utf8',
    );
    await writeFile(
      join(root, 'page.ts'),
      'export default class Page {}\n',
      'utf8',
    );

    const result = await runRouteVerification({
      rootDir: root,
      project: 'tsconfig.json',
      log: () => undefined,
    });

    expect(result.exitCode).toBe(1);
    expect(result.routeChecks.status).toBe('failed');
    expect(
      result.diagnostics.some((diagnostic) =>
        diagnostic.includes(
          'route "full-demo" is missing its route DI check. Add an active CanRun<RouteCheckedDI> proof in this file.',
        ),
      ),
    ).toBe(true);
  }, 60_000);

  it('fails when existing route exception bookkeeping reports a missing assert', async () => {
    const root = await createFakeProject(false);
    temporaryDirectories.push(root);
    const routeFile = join(root, 'demo.routes.ts');
    await writeFile(
      routeFile,
      `export const { demoRoutes } = craftRoutes('demo', [
  { path: 'page', ...loadCraftComponent(() => import('./page').then((m) => m.default)) },
]);
type _CanRun = CanRun<RouteCheckedDI<ComponentDepsOf<(typeof import('./page'))['default']>, never, Router, 'path: "page"'>>;
`,
      'utf8',
    );
    await writeFile(
      join(root, 'page.ts'),
      "import { craftComponent, p } from '@craft-ts/component';\nexport default craftComponent('Page', () => p('page'));\n",
      'utf8',
    );
    const lintPayload = JSON.stringify({
      diagnostics: [
        {
          message:
            'craftRoutes collection(s) missing assertExhaustiveRouteExceptions()',
          code: 'craft-ts(require-assert-exhaustive-route-exceptions)',
          severity: 'error',
          filename: routeFile,
          labels: [{ span: { line: 1, column: 1 } }],
        },
      ],
    });
    const oxlint = join(root, 'node_modules', '.bin', 'oxlint');
    await writeFile(
      oxlint,
      `#!/bin/sh
case "$*" in
  *--fix*) exit 0 ;;
esac
printf '%s' '${lintPayload}'
exit 1
`,
      'utf8',
    );
    await chmod(oxlint, 0o755);

    const result = await runRouteVerification({
      rootDir: root,
      project: 'tsconfig.json',
      log: () => undefined,
    });

    expect(result.exitCode).toBe(1);
    expect(result.projectLint.status).toBe('failed');
    expect(result.diagnostics.join('\n')).toContain(
      'missing assertExhaustiveRouteExceptions()',
    );
  }, 60_000);

  it('runs the positive and negative passes and removes temporary fixtures', async () => {
    const root = await createFakeProject(false);
    temporaryDirectories.push(root);

    const result = await runRouteVerification({
      rootDir: root,
      project: 'tsconfig.json',
      log: () => undefined,
    });

    expect(result.exitCode).toBe(0);
    expect(result.baseline.status).toBe('passed');
    expect(result.cases.every((item) => item.status === 'passed')).toBe(true);
    expect(result.fixtureDirectory).toBeUndefined();
    expect(
      (await readdir(root)).some((entry) =>
        entry.startsWith('craft-route-verify-'),
      ),
    ).toBe(false);
  }, 60_000);

  it.each([
    {
      shape: 'a project that includes every file',
      inclusion: { include: ['**/*.ts'] },
    },
    // The shape of a generated app: only the entry point's imports compile.
    {
      shape: 'a project that lists its entry point',
      inclusion: { files: ['baseline.ts'] },
    },
  ])(
    'runs the generated fixtures through the real TypeScript compiler ($shape)',
    async ({ inclusion }) => {
      const root = await mkdtemp(
        join(process.cwd(), '.craft-route-verify-integration-'),
      );
      temporaryDirectories.push(root);
      const binDirectory = join(root, 'node_modules', '.bin');
      await mkdir(binDirectory, { recursive: true });
      // The real linter: it rewrites the fixtures the compiler then reads.
      await symlink(
        join(process.cwd(), 'node_modules', '.bin', 'oxlint'),
        join(binDirectory, 'oxlint'),
      );
      await writeFile(
        join(root, 'tsconfig.json'),
        JSON.stringify({
          compilerOptions: {
            module: 'preserve',
            moduleResolution: 'bundler',
            allowImportingTsExtensions: true,
            paths: {
              '@craft-ts/core/testing': [
                coreIndexPath.replace(/index\.ts$/, 'testing.ts'),
              ],
              '@craft-ts/core/devtools': [
                coreIndexPath.replace(/index\.ts$/, 'devtools.ts'),
              ],
              '@craft-ts/core/internal': [
                coreIndexPath.replace(/index\.ts$/, 'internal.ts'),
              ],
              '@craft-ts/core': [coreIndexPath],
              '@craft-ts/component': [componentIndexPath],
              '@craft-ts/style': [styleIndexPath],
            },
            skipLibCheck: true,
            strict: true,
            target: 'ES2022',
          },
          exclude: ['node_modules'],
          ...inclusion,
        }),
        'utf8',
      );
      await writeFile(
        join(root, 'baseline.ts'),
        'export const baseline = true;\n',
        'utf8',
      );

      const result = await runRouteVerification({
        rootDir: root,
        project: 'tsconfig.json',
        log: () => undefined,
      });

      if (result.exitCode !== 0) throw new Error(JSON.stringify(result));
      expect(result.cases.every((item) => item.status === 'passed')).toBe(true);
    },
    120_000,
  );

  it('writes fixtures that a verbatimModuleSyntax project accepts', async () => {
    const root = await mkdtemp(
      join(process.cwd(), '.craft-route-verify-syntax-'),
    );
    temporaryDirectories.push(root);
    const fixtures = createRouteVerificationFixtures();
    await Promise.all(
      fixtures.map((item) =>
        writeFile(join(root, item.fileName), item.source.trimStart(), 'utf8'),
      ),
    );
    const program = ts.createProgram(
      fixtures.map((item) => join(root, item.fileName)),
      {
        module: ts.ModuleKind.Preserve,
        moduleResolution: ts.ModuleResolutionKind.Bundler,
        target: ts.ScriptTarget.ES2022,
        allowImportingTsExtensions: true,
        verbatimModuleSyntax: true,
        noEmit: true,
        skipLibCheck: true,
        strict: true,
        paths: {
          '@craft-ts/core': [coreIndexPath],
          '@craft-ts/component': [componentIndexPath],
        },
      },
    );

    // TS1484: a type imported without `type`.
    expect(
      fixtures.flatMap((item) =>
        program
          .getSemanticDiagnostics(
            program.getSourceFile(join(root, item.fileName)),
          )
          .filter((diagnostic) => diagnostic.code === 1484)
          .map(
            (diagnostic) =>
              `${item.fileName}: ${ts.flattenDiagnosticMessageText(diagnostic.messageText, ' ')}`,
          ),
      ),
    ).toEqual([]);
  }, 120_000);

  it('keeps fixtures only when explicitly requested', async () => {
    const root = await createFakeProject(false);
    temporaryDirectories.push(root);

    const result = await runRouteVerification({
      rootDir: root,
      project: 'tsconfig.json',
      keepFixtures: true,
      log: () => undefined,
    });

    expect(result.exitCode).toBe(0);
    expect(result.fixtureDirectory).toBeDefined();
    await rm(result.fixtureDirectory!, { recursive: true, force: true });
  }, 60_000);

  it('stops before creating fixtures when the project baseline is already broken', async () => {
    const root = await createFakeProject(true);
    temporaryDirectories.push(root);

    const result = await runRouteVerification({
      rootDir: root,
      project: 'tsconfig.json',
      log: () => undefined,
    });

    expect(result.exitCode).toBe(1);
    expect(result.baseline.status).toBe('failed');
    expect(result.cases).toEqual([]);
    expect(result.diagnostics[0]).toContain('baseline');
  });
});

async function createFakeProject(alwaysFail: boolean): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'craft-route-verify-test-'));
  const binDirectory = join(root, 'node_modules', '.bin');
  await mkdir(binDirectory, { recursive: true });
  await writeFile(join(root, 'tsconfig.json'), '{}\n', 'utf8');

  const expectedDiagnostics = createRouteVerificationFixtures()
    .filter((fixture) => fixture.kind === 'negative')
    .flatMap((fixture) => fixture.expected)
    .map((message) => `echo ${JSON.stringify(message)}`)
    .join('\n');
  const script = `#!/bin/sh
state="${join(binDirectory, 'verification-count')}"
count=0
if [ -f "$state" ]; then count=$(cat "$state"); fi
count=$((count + 1))
printf '%s' "$count" > "$state"
${
  alwaysFail
    ? 'echo "existing project error"\nexit 1'
    : `if [ "$count" -ge 3 ]; then
${expectedDiagnostics}
exit 1
fi
exit 0`
}
`;
  const compiler = join(binDirectory, 'tsc');
  await writeFile(compiler, script, 'utf8');
  await chmod(compiler, 0o755);
  const angularCompiler = join(binDirectory, 'ngc');
  await writeFile(angularCompiler, script, 'utf8');
  await chmod(angularCompiler, 0o755);
  return root;
}
