import { assertMutationHasReactOn } from '../architecture-graph.js';
import { analyzeDependencyGraph } from '../dependency-graph.js';
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { OxlintConfig } from 'oxlint';
import ts from 'typescript';
import { tmpdir } from 'node:os';
import { dirname, join, matchesGlob } from 'node:path';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseOxlintReport, type OxlintMessage } from '../oxlint-report.js';
import {
  createCraftProject,
  normalizeCreateOptions,
  parseCreateAgents,
} from './create-project';
import type { CreateAgent } from './create-project';
import { runFormAdd } from '../forms/form-command';
import { RuleLinter } from '../../oxlint-rules/rule-linter';

const temporaryDirectories: string[] = [];
// A starter asks for the release of the dev-tools that generate it.
const devToolsRange = `^${
  (
    JSON.parse(
      readFileSync(join(import.meta.dirname, '../../../package.json'), 'utf8'),
    ) as { version: string }
  ).version
}`;
// A starter type-checks with the same compiler as this workspace.
const workspaceTsrs = (
  JSON.parse(
    readFileSync(
      join(import.meta.dirname, '../../../../../package.json'),
      'utf8',
    ),
  ) as { devDependencies: Record<string, string> }
).devDependencies['tsrs'];
const require = createRequire(import.meta.url);

// Vendoring a reference commits in the fixture repository: give Git an
// identity, so the suite does not depend on the machine's configuration (a CI
// runner has none).
beforeEach(() => {
  vi.stubEnv('GIT_AUTHOR_NAME', 'CraftTS test');
  vi.stubEnv('GIT_AUTHOR_EMAIL', 'test@craft-ts.invalid');
  vi.stubEnv('GIT_COMMITTER_NAME', 'CraftTS test');
  vi.stubEnv('GIT_COMMITTER_EMAIL', 'test@craft-ts.invalid');
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

async function createFixture(
  agents: readonly CreateAgent[] = ['codex', 'cursor', 'cloud-code'],
) {
  // The real path: on macOS the temporary directory sits behind a symlink,
  // which the type-aware lint of a generated app does not follow.
  const root = realpathSync(await mkdtemp(join(tmpdir(), 'craft-ts-create-')));
  temporaryDirectories.push(root);
  return createCraftProject({
    directory: 'starter',
    rootDir: root,
    agents,
  });
}

// Resolves a generated app's oxlint.config.mts against this checkout's
// packages, without installing another copy of the starter dependencies in
// the fixture.
async function localOxlint(directory: string) {
  const config = await readFile(join(directory, 'oxlint.config.mts'), 'utf8');
  const resolve = (specifier: string) =>
    specifier === '@craft-ts/dev-tools/oxlint-rules'
      ? require.resolve('../../oxlint-rules/index.cjs')
      : fileURLToPath(import.meta.resolve(specifier));
  const configPath = join(directory, 'oxlint.local.config.mts');
  await writeFile(
    configPath,
    config
      .replace(
        /from '([^']+)'/g,
        (_match, specifier: string) =>
          `from '${pathToFileURL(resolve(specifier)).href}'`,
      )
      .replace(
        /specifier: '([^']+)'/g,
        (_match, specifier: string) => `specifier: '${resolve(specifier)}'`,
      ),
  );
  const { default: loaded } = (await import(
    /* @vite-ignore */ pathToFileURL(configPath).href
  )) as { default: OxlintConfig };
  return {
    /** What the config sets for this file: later overrides win. */
    rulesFor(file: string): Record<string, unknown> {
      const matches = (patterns: readonly string[] = []) =>
        patterns.some((pattern) => matchesGlob(file, pattern));
      return Object.assign(
        {},
        loaded.rules,
        ...(loaded.overrides ?? [])
          .filter(
            ({ files, excludeFiles }) =>
              matches(files) && !matches(excludeFiles),
          )
          .map(({ rules }) => rules),
      );
    },
    lint(...paths: string[]): OxlintMessage[] {
      const run = spawnSync(
        process.execPath,
        [
          join(dirname(require.resolve('oxlint/package.json')), 'bin/oxlint'),
          '--config',
          configPath,
          '--format=json',
          ...paths,
        ],
        { cwd: directory, encoding: 'utf8' },
      );
      const messages = parseOxlintReport(run.stdout);
      // Oxlint prints its own failures (a config it rejects) as plain text.
      if (!messages) {
        throw new Error(`oxlint failed: ${run.stdout}${run.stderr}`);
      }
      return messages;
    },
  };
}

/** Every `createI18nRuntime(...)` call of a source file that no function encloses. */
function moduleLevelI18nRuntimes(fileName: string, source: string): string[] {
  const file = ts.createSourceFile(
    fileName,
    source,
    ts.ScriptTarget.Latest,
    true,
  );
  const found: string[] = [];
  const visit = (node: ts.Node, insideFunction: boolean): void => {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'createI18nRuntime' &&
      !insideFunction
    ) {
      found.push(
        `${fileName}:${file.getLineAndCharacterOfPosition(node.getStart()).line + 1}`,
      );
    }
    ts.forEachChild(node, (child) =>
      visit(child, insideFunction || ts.isFunctionLike(node)),
    );
  };
  visit(file, false);
  return found;
}

async function generatedTypeScriptSources(
  directory: string,
): Promise<Array<readonly [string, string]>> {
  const entries = await readdir(join(directory, 'src'), {
    recursive: true,
    withFileTypes: true,
  });
  return Promise.all(
    entries
      .filter((entry) => entry.isFile() && entry.name.endsWith('.ts'))
      .map(async (entry) => {
        const path = join(entry.parentPath, entry.name);
        return [
          path.slice(directory.length + 1),
          await readFile(path, 'utf8'),
        ] as const;
      }),
  );
}

describe('createCraftProject', () => {
  it.each(['none', 'promise'] as const)(
    'registers the global route exceptions of the demo pages (backend %s)',
    async (backendRuntime) => {
      const root = realpathSync(
        await mkdtemp(join(tmpdir(), 'craft-ts-create-')),
      );
      temporaryDirectories.push(root);
      const result = await createCraftProject({
        directory: 'starter',
        rootDir: root,
        agents: [],
        backendRuntime,
      });
      const linter = new RuleLinter({
        cwd: result.directory,
        plugins: {
          local: {
            rules: {
              registry: require('../../oxlint-rules/global-exception-registry-match.cjs'),
            },
          },
        },
        rules: { 'local/registry': 'error' },
      });

      expect(
        linter
          .lintFiles(['src/app/app.routes.ts'])
          .flatMap((file) => file.messages.map(({ message }) => message)),
      ).toEqual([]);
    },
    60_000,
  );

  it.each([
    { demoPages: true, paths: ['', 'about', 'services', '**'] },
    { demoPages: false, paths: ['', 'animal', '**'] },
  ])(
    'writes the registered route paths out and checks them (demo pages $demoPages)',
    async ({ demoPages, paths }) => {
      const root = realpathSync(
        await mkdtemp(join(tmpdir(), 'craft-ts-create-')),
      );
      temporaryDirectories.push(root);
      const result = await createCraftProject({
        directory: 'starter',
        rootDir: root,
        agents: [],
        demoPages,
        domain: 'animal',
      });
      const routes = await readFile(
        join(result.directory, 'src/app/app.routes.ts'),
        'utf8',
      );

      // The catch-all is the last route, on a page of the app.
      expect(routes.lastIndexOf('craftRoute(')).toBe(
        routes.indexOf("craftRoute('**'"),
      );
      expect(
        await readFile(
          join(result.directory, 'src/app/not-found-page.ts'),
          'utf8',
        ),
      ).toContain('export const NotFoundPage');
      // Without demo pages it is the only browser test: `npm run e2e` would
      // otherwise fail with "No tests found".
      expect(
        await readFile(join(result.directory, 'e2e/not-found.spec.ts'), 'utf8'),
      ).toContain('{ name: "Page not found" }');
      // A registry inferred from the routes would depend on the pages, which
      // read it through CraftRouterLink.
      expect(routes).toContain(
        `type AppRoutePath =${paths.map((path) => `\n  | '${path}'`).join('')};`,
      );
      expect(routes).toContain(
        'type AppRouteRegistry = CraftRouteRegistry<AppRoutePath>;',
      );
      expect(routes).toContain('App: AppRouteRegistry;');
      expect(routes).not.toContain('App: typeof appRoutes.META_PATHS');
      // Whole entries are compared, not only their paths.
      expect(routes).toContain(
        'CraftRouteRegistryMismatch<AppRouteRegistry, typeof appRoutes.META_PATHS>',
      );
      expect(routes).toContain('AssertCraftRouteRegistry<');
      for (const name of [
        'AssertCraftRouteRegistry',
        'CraftRouteRegistry',
        'CraftRouteRegistryMismatch',
      ])
        expect(routes).toContain(`  type ${name},`);
    },
    60_000,
  );

  it.each([{ backendRuntime: 'none' }, { backendRuntime: 'promise' }] as const)(
    'creates the i18n runtime per application, never per process ($backendRuntime backend)',
    async ({ backendRuntime }) => {
      const root = await mkdtemp(join(tmpdir(), 'craft-ts-create-i18n-scope-'));
      temporaryDirectories.push(root);
      const result = await createCraftProject({
        directory: 'starter',
        rootDir: root,
        agents: [],
        backendRuntime,
        i18n: 'strict',
      });
      const sources = await generatedTypeScriptSources(result.directory);

      // A server render runs every request of the process through the same
      // modules: a runtime built when a module loads would share one active
      // locale between concurrent requests.
      expect(
        sources.flatMap(([file, source]) =>
          moduleLevelI18nRuntimes(file, source),
        ),
      ).toEqual([]);
      const runtime = await readFile(
        join(result.directory, 'src/i18n/runtime.ts'),
        'utf8',
      );
      expect(runtime).toContain(
        "craftService(\n  { name: 'I18n', providedIn: 'global' }",
      );
      expect(
        sources
          .filter(([, source]) =>
            /import \{[^}]*\bi18n\b[^}]*\} from '[^']*(?:i18n|runtime)'/.test(
              source,
            ),
          )
          .map(([file]) => file),
      ).toEqual([]);
    },
  );

  it('normalizes the defaults and the backend runtime', () => {
    expect(normalizeCreateOptions({ directory: 'starter' })).toMatchObject({
      backendRuntime: 'none',
      i18n: {
        enabled: true,
        locales: ['en-US', 'fr-FR'],
        defaultLocale: 'en-US',
      },
      designSystem: 'basic',
    });
    expect(
      normalizeCreateOptions({
        directory: 'starter',
        backendRuntime: 'promise',
        i18n: 'none',
        designSystem: 'none',
      }),
    ).toMatchObject({ backendRuntime: 'promise' });
    expect(
      normalizeCreateOptions({
        directory: 'starter',
        references: 'craft-ts',
        referenceMode: 'context',
        cloneCraftTs: false,
      }).references.mode,
    ).toBe('context');
  });

  it('rejects contradictory locale and reference choices before writing', () => {
    expect(() =>
      normalizeCreateOptions({
        directory: 'starter',
        i18n: 'none',
        locales: ['fr-FR'],
      }),
    ).toThrow(/require i18n/);
    expect(() =>
      normalizeCreateOptions({
        directory: 'starter',
        // @ts-expect-error `effect` is no longer a backend runtime.
        backendRuntime: 'effect',
      }),
    ).toThrow(/Unknown backend runtime/);
    expect(() =>
      normalizeCreateOptions({
        directory: 'starter',
        // @ts-expect-error EffectTS references are no longer vendored.
        references: 'all',
      }),
    ).toThrow(/Unknown references selection/);
  });

  it('keeps npm dependencies when a CraftTS source reference is vendored', async () => {
    const root = await mkdtemp(join(tmpdir(), 'craft-ts-source-links-'));
    temporaryDirectories.push(root);
    const reference = join(root, 'starter/.references/craft-ts');
    await mkdir(reference, { recursive: true });
    await writeFile(join(reference, 'README.md'), 'fixture');
    const result = await createCraftProject({
      directory: 'starter',
      rootDir: root,
      agents: ['codex'],
      references: 'craft-ts',
      referenceMode: 'context',
      cloneCraftTs: true,
      i18n: 'none',
      force: true,
    });
    const packageJson = JSON.parse(
      await readFile(join(result.directory, 'package.json'), 'utf8'),
    ) as {
      dependencies: Record<string, string>;
    };
    expect(packageJson.dependencies['@craft-ts/core']).toBe(devToolsRange);
    expect(packageJson.dependencies['@craft-ts/core']).not.toContain('file:');
    expect(
      await readFile(join(result.directory, 'tsconfig.json'), 'utf8'),
    ).not.toContain('.references/craft-ts');
    const viteConfig = await readFile(
      join(result.directory, 'vite.config.ts'),
      'utf8',
    );
    expect(viteConfig).not.toContain('.references/craft-ts');
    expect(viteConfig).toContain("from '@craft-ts/style/vite'");
    const referenceUpdater = await readFile(
      join(result.directory, 'scripts/update-references.mjs'),
      'utf8',
    );
    expect(referenceUpdater).toContain("'git', ['subtree', 'pull'");
    expect(referenceUpdater).toContain('git-subtree-split');
    expect(referenceUpdater).not.toContain("'git', ['clone'");
    expect(referenceUpdater).not.toContain('npm install');
    expect(referenceUpdater).not.toContain('pnpm');
    expect(referenceUpdater).not.toContain('run build');
    expect(
      await readFile(join(result.directory, 'AGENTS.md'), 'utf8'),
    ).toContain('consult BEFORE writing code');
    expect(
      await readFile(join(result.directory, 'src/app/app.ts'), 'utf8'),
    ).toContain("from '@craft-ts/component'");
    const app = await readFile(
      join(result.directory, 'src/app/app.ts'),
      'utf8',
    );
    expect(app).toContain(
      "a('home', { class: shell.link, 'aria-label': 'Home' }, 'Home').pipe(CraftRouterLink({ to: '' }))",
    );
    expect(app).toContain(
      "span({ class: shell.badge }, 'Experimental · feedback welcome')",
    );
    expect(app).not.toContain('craftRouterLink:');
    expect(
      await readFile(join(result.directory, 'src/app/app.style.ts'), 'utf8'),
    ).toContain('badge: [');
  });

  it('omits disabled feature surfaces and returns the effective config', async () => {
    const root = await mkdtemp(join(tmpdir(), 'craft-ts-create-minimal-'));
    temporaryDirectories.push(root);
    const result = await createCraftProject({
      directory: 'starter',
      rootDir: root,
      agents: [],
      i18n: 'none',
      designSystem: 'none',
    });
    expect(result.backendRuntime).toBe('none');
    expect(result.config.i18n.enabled).toBe(false);
    await expect(
      readFile(join(result.directory, 'src/i18n/catalog.ts'), 'utf8'),
    ).rejects.toThrow();
    await expect(
      readFile(join(result.directory, 'src/app/ui/ui.style.ts'), 'utf8'),
    ).rejects.toThrow();
    // No catalogue, so no rule demanding one.
    expect(
      await readFile(join(result.directory, 'oxlint.config.mts'), 'utf8'),
    ).not.toContain('craftRules.configs.i18n.rules');
    expect(
      await readFile(join(result.directory, 'src/app/app.ts'), 'utf8'),
    ).toContain("'Home'");
    expect(
      await readFile(join(result.directory, 'src/app/app.routes.ts'), 'utf8'),
    ).toContain("craftRoute('services'");
    expect(
      await readFile(join(result.directory, 'AGENTS.md'), 'utf8'),
    ).toContain('CraftTS has no Effect adapter');
  });

  it('uses a local delayed welcome response when no backend is configured', async () => {
    const root = await mkdtemp(join(tmpdir(), 'craft-ts-local-welcome-'));
    temporaryDirectories.push(root);
    const result = await createCraftProject({
      directory: 'starter',
      rootDir: root,
      agents: [],
      i18n: 'none',
      designSystem: 'none',
    });
    const api = await readFile(
      join(result.directory, 'src/app/api.ts'),
      'utf8',
    );
    const homePage = await readFile(
      join(result.directory, 'src/app/home-page.ts'),
      'utf8',
    );

    expect(api).not.toContain('CraftHttpClient');
    expect(api).toContain('craftSleep');
    expect(api).toContain('title:');
    // Rendering a query without answering its loading state does not compile.
    expect(homePage).toContain('asyncStateNode(HomePageViewModel.welcomeQuery');
    expect(homePage).toContain('busy: () =>');
    expect(homePage).toContain('p(HomePageViewModel.welcomeQuery.title)');
    expect(homePage).toContain('p(HomePageViewModel.welcomeQuery.body)');
    // The local API declares no exception, so a handler would not compile.
    expect(homePage).not.toContain('catchNode');
  });

  it('initializes Git and ignores generated local artifacts', async () => {
    const root = await mkdtemp(join(tmpdir(), 'craft-ts-git-init-'));
    temporaryDirectories.push(root);
    const result = await createCraftProject({
      directory: 'starter',
      rootDir: root,
      agents: [],
    });
    const gitRoot = execFileSync('git', ['rev-parse', '--show-toplevel'], {
      cwd: result.directory,
      encoding: 'utf8',
    }).trim();
    const gitignore = await readFile(
      join(result.directory, '.gitignore'),
      'utf8',
    );

    expect(realpathSync(gitRoot)).toBe(realpathSync(result.directory));
    expect(gitignore).toContain('node_modules/');
    expect(gitignore).toContain('dist/');
    expect(
      execFileSync('git', ['check-ignore', '--quiet', 'node_modules/example'], {
        cwd: result.directory,
      }),
    ).toBeInstanceOf(Buffer);
  });

  it('creates a framework-independent plain starter with the complete quality gate', async () => {
    const result = await createFixture();
    const packageJson = JSON.parse(
      await readFile(join(result.directory, 'package.json'), 'utf8'),
    ) as {
      dependencies: Record<string, string>;
      devDependencies: Record<string, string>;
      overrides: Record<string, string>;
      scripts: Record<string, string>;
    };

    expect(packageJson.dependencies['@craft-ts/core']).toBeDefined();
    expect(packageJson.dependencies['@craft-ts/i18n']).toBeDefined();
    expect(packageJson.dependencies['@craft-ts/i18n-effect']).toBeUndefined();
    expect(packageJson.dependencies['effect']).toBeUndefined();
    expect(packageJson.devDependencies['effect']).toBeUndefined();
    expect(packageJson.devDependencies?.['typescript']).toBe('^6.0.3');
    // Every variant type-checks with TypeScript 7.
    expect(packageJson.devDependencies?.['tsrs']).toBe(workspaceTsrs);
    expect(packageJson.devDependencies['@vitest/browser-playwright']).toBe(
      '^4.0.0',
    );
    expect(packageJson.scripts).toMatchObject({
      lint: 'oxlint --disable-nested-config .',
      architecture: expect.stringContaining('vitest'),
      e2e: 'playwright test',
      typecheck: 'node scripts/typecheck.mjs',
      'logs:server': 'craft-ts-log-server',
      'logs:mcp': 'craft-ts-log-mcp',
      graph: expect.stringContaining('craft-graph --project tsconfig.app.json'),
      'graph:mcp': 'craft-ts-graph-mcp',
      'registry:mcp': 'craft-ts-registry-mcp',
    });
    expect(
      await readFile(join(result.directory, '.gitignore'), 'utf8'),
    ).toContain('craft-dependency-graph.*');
    expect(packageJson.scripts['attest:check']).toBeUndefined();
    expect(packageJson.devDependencies['@craft-ts/cli']).toBeUndefined();
    expect(packageJson.devDependencies['@craft-ts/log-server']).toBeDefined();
    expect(packageJson.devDependencies['@craft-ts/log-mcp']).toBeDefined();
    expect(packageJson.devDependencies['@craft-ts/graph-mcp']).toBeDefined();
    expect(
      packageJson.devDependencies['@craft-ts/function-registry-mcp'],
    ).toBeDefined();
    expect(
      await readFile(join(result.directory, 'vite.config.ts'), 'utf8'),
    ).toContain('forwardConsole: true');
    const appConfig = await readFile(
      join(result.directory, 'src/app/app.config.ts'),
      'utf8',
    );
    expect(appConfig).toContain('provideCraftDevTools');
    expect(appConfig).toContain("  withProviders,\n} from '@craft-ts/core';");
    expect(appConfig).not.toContain('provideCraftRootComponent, withProviders');
    expect(
      await readFile(join(result.directory, '.mcp.json'), 'utf8'),
    ).toContain('craft-ts-logs');
    expect(
      await readFile(join(result.directory, '.mcp.json'), 'utf8'),
    ).toContain(
      '"craft-ts-graph": { "command": "npx", "args": ["craft-ts-graph-mcp"] }',
    );
    expect(
      await readFile(
        join(result.directory, '.github/workflows/ci.yml'),
        'utf8',
      ),
    ).toContain('npm run typecheck');
    expect(
      await readFile(join(result.directory, 'scripts/typecheck.mjs'), 'utf8'),
    ).toContain('typecheck-status.json');
    expect(
      await readFile(
        join(result.directory, 'src/dev-typecheck-indicator.ts'),
        'utf8',
      ),
    ).toContain("i18n.t('ui.typecheck.failed')");
    expect(
      await readFile(
        join(result.directory, 'src/dev-typecheck-indicator.ts'),
        'utf8',
      ),
    ).toContain("i18n.t('ui.typecheck.dismiss')");
    // The indicator is built imperatively, but still styled by a sheet: its
    // failed state is an axis the script sets, not a class it assembles.
    expect(
      await readFile(
        join(result.directory, 'src/dev-typecheck-indicator.style.ts'),
        'utf8',
      ),
    ).toContain("defineStateAxis('typecheck', ['failed'])");
    expect(
      await readFile(
        join(result.directory, 'src/dev-typecheck-indicator.ts'),
        'utf8',
      ),
    ).toContain("indicator.setAttribute('data-typecheck', 'failed')");
    expect(
      await readFile(join(result.directory, 'src/app/app.routes.ts'), 'utf8'),
    ).toContain('craftRoutes');
    expect(
      await readFile(join(result.directory, 'src/app/api.ts'), 'utf8'),
    ).toContain('craftSleep');
    expect(
      await readFile(join(result.directory, 'src/i18n/catalog.ts'), 'utf8'),
    ).toContain('baseCatalog');
    // The starter must obey the rule it ships with: its own visible copy lives
    // in the catalogue, in every locale.
    expect(
      await readFile(join(result.directory, 'src/i18n/catalog.ts'), 'utf8'),
    ).toContain('home: msg`Home`');
    expect(
      await readFile(
        join(result.directory, 'src/i18n/locales/fr-FR.ts'),
        'utf8',
      ),
    ).toContain('home: msg`Accueil`');
    expect(
      await readFile(join(result.directory, 'src/app/app.ts'), 'utf8'),
    ).toContain("I18n.translate('ui.nav.home')");
    expect(
      await readFile(join(result.directory, 'src/app/home-page.ts'), 'utf8'),
    ).toContain("I18n.translate('ui.home.title')");
    expect(
      await readFile(join(result.directory, 'oxlint.config.mts'), 'utf8'),
    ).toContain('craftRules.configs.i18n.rules');
    expect(
      await readFile(join(result.directory, 'src/i18n/typography.ts'), 'utf8'),
    ).toContain('lineHeight');
    expect(
      await readFile(join(result.directory, 'e2e/i18n.spec.ts'), 'utf8'),
    ).toContain('document.fonts.ready');
    expect(
      await readFile(join(result.directory, 'oxlint.config.mts'), 'utf8'),
    ).toContain('craftRules.configs.plainFrontend.rules');
    expect(
      await readFile(join(result.directory, 'oxlint.config.mts'), 'utf8'),
    ).not.toContain('craftRules.configs.declarative');
    expect(
      await readFile(join(result.directory, 'README.md'), 'utf8'),
    ).toContain(
      'Review new and changed reactive code with the [declarative Oxlint preset]',
    );
    expect(
      await readFile(join(result.directory, 'oxlint.config.mts'), 'utf8'),
    ).toContain('remote placement');
    expect(
      await readFile(join(result.directory, 'oxlint.config.mts'), 'utf8'),
    ).toContain('filter params');
    expect(
      await readFile(join(result.directory, 'oxlint.config.mts'), 'utf8'),
    ).toContain('source-driven template actions');
    expect(
      await readFile(join(result.directory, 'oxlint.config.mts'), 'utf8'),
    ).toContain('craftRules.configs.security.rules');
    expect(
      await readFile(
        join(result.directory, 'architecture/architecture.spec.ts'),
        'utf8',
      ),
    ).toContain('loadArchitectureGraph');
    expect(
      await readFile(
        join(
          result.directory,
          'architecture/rules/resource-params-query-state.spec.ts',
        ),
        'utf8',
      ),
    ).toContain('assertResourceParamsPreferQueryParams');
    expect(
      await readFile(
        join(result.directory, '.cursor/skills/craft-ts-project/SKILL.md'),
        'utf8',
      ),
    ).toContain('architecture/');
    expect(
      await readFile(
        join(result.directory, '.cursor/skills/craft-ts-graph-mcp/SKILL.md'),
        'utf8',
      ),
    ).toContain('graph.impact');
    expect(
      await readFile(join(result.directory, 'GEMINI.md'), 'utf8'),
    ).toContain('CraftTS project');
  });

  it('enables fixed component provider lists in a generated app', async () => {
    const result = await createFixture([]);
    const oxlint = await localOxlint(result.directory);
    const effective = oxlint.rulesFor('src/app/home-page.ts');
    expect(effective['craft-ts/require-fixed-component-provider-list']).toBe(
      'error',
    );
    expect(effective['craft-ts/prefer-stable-dynamic-providers']).toBe('warn');
  });

  it('lets a generated app declare an unused _-prefixed input contract', async () => {
    const result = await createFixture([]);
    expect(
      await readFile(join(result.directory, 'oxlint.config.mts'), 'utf8'),
    ).toContain(
      "'@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }]",
    );

    // A component may declare its inputs before its template reads them.
    const file = join(result.directory, 'src/app/badge.ts');
    await writeFile(
      file,
      [
        'export function badge(_inputs: { tone: string }): string {',
        '  const unread = 1;',
        "  return 'badge';",
        '}',
        '',
      ].join('\n'),
    );
    const oxlint = await localOxlint(result.directory);
    const unused = oxlint
      .lint('src/app/badge.ts')
      .filter(({ ruleId }) => ruleId?.endsWith('/no-unused-vars'));
    // `_inputs` is ignored; an unprefixed local is still reported.
    expect(
      unused.map((message) => /'([^']+)'/.exec(message.message)?.[1]),
    ).toEqual(['unread']);
  });

  it('ships a design system the build plugin can actually emit', async () => {
    const result = await createFixture(['codex']);
    const packageJson = JSON.parse(
      await readFile(join(result.directory, 'package.json'), 'utf8'),
    ) as {
      dependencies: Record<string, string>;
      devDependencies: Record<string, string>;
    };

    // The vocabulary ships to the browser; the scenario matrix never does.
    expect(packageJson.dependencies['@craft-ts/style']).toBeDefined();
    expect(
      packageJson.devDependencies['@craft-ts/style-testing'],
    ).toBeUndefined();

    // Without the plugin the sheet below typechecks and emits nothing at all,
    // which is the failure mode this assertion exists to catch.
    const viteConfig = await readFile(
      join(result.directory, 'vite.config.ts'),
      'utf8',
    );
    expect(viteConfig).toContain("from '@craft-ts/style/vite'");
    expect(viteConfig).toContain('craftStyle(');
    expect(viteConfig).toContain('dumpPath');
    // craftStyle() resolves @craft-ts/style to its own package entry; an app
    // alias would only duplicate that default.
    expect(viteConfig).not.toContain('alias');
    expect(viteConfig).not.toContain('node_modules/@craft-ts/style');
    expect(
      await readFile(join(result.directory, 'src/main.ts'), 'utf8'),
    ).toContain("import 'virtual:craft-style.css'");
    expect(
      await readFile(join(result.directory, 'src/types.d.ts'), 'utf8'),
    ).toContain("declare module 'virtual:craft-style.css'");

    const sheet = await readFile(
      join(result.directory, 'src/app/ui/ui.style.ts'),
      'utf8',
    );
    expect(sheet).toContain('definePalette(');
    expect(sheet).toContain("defineStateAxis('tone'");
    expect(sheet).toContain("cssVars('app'");

    const components = await readFile(
      join(result.directory, 'src/app/ui/components.ts'),
      'utf8',
    );
    // The label now comes from the catalogue; the class and the named id are
    // what this assertion is about.
    expect(components).toContain(
      "button('continue', { class: surface.card, type: 'button', 'aria-label': I18n.translate('ui.components.continue') }, I18n.translate('ui.components.continue'))",
    );

    const homePage = await readFile(
      join(result.directory, 'src/app/home-page.ts'),
      'utf8',
    );
    expect(homePage).toContain('class: surface.card');
    expect(homePage).toContain('class: surface.note');
    expect(homePage).not.toContain("class: '");

    // No global stylesheet at all: the element defaults and the shell are a
    // sheet too, and main.ts imports only the generated CSS.
    expect(existsSync(join(result.directory, 'src/styles.css'))).toBe(false);
    const appSheet = await readFile(
      join(result.directory, 'src/app/app.style.ts'),
      'utf8',
    );
    expect(appSheet).toContain("craftGlobalStyles('page'");
    expect(appSheet).toContain("craftStyles('appShell'");
    expect(
      await readFile(join(result.directory, 'src/main.ts'), 'utf8'),
    ).not.toContain('styles.css');

    expect(
      await readFile(
        join(result.directory, '.agents/skills/craft-ts-project/SKILL.md'),
        'utf8',
      ),
    ).toContain('no-raw-class');
    const agentSkill = await readFile(
      join(result.directory, '.agents/skills/craft-ts-project/SKILL.md'),
      'utf8',
    );
    expect(agentSkill).toContain('npm run style:check');
    expect(agentSkill).toContain('when(interaction.hover');
    expect(agentSkill).toContain('Do not leave --allow-indeterminate in CI');
  });

  it('answers a failed server call with a tone, not a class', async () => {
    const root = await mkdtemp(join(tmpdir(), 'craft-ts-create-tone-'));
    temporaryDirectories.push(root);
    const result = await createCraftProject({
      directory: 'starter',
      rootDir: root,
      agents: [],
      backendRuntime: 'promise',
      designSystem: 'basic',
    });
    const homePage = await readFile(
      join(result.directory, 'src/app/home-page.ts'),
      'utf8',
    );
    // The variant travels as an attribute; the class stays constant. A starter
    // that shipped `class: 'error'` would teach the opposite on day one.
    expect(homePage).toContain(
      "p({ class: surface.message, 'data-tone': 'danger' }",
    );
    expect(homePage).not.toContain("class: '");
  });

  it('generates Claude Code instructions and skills', async () => {
    const result = await createFixture(['claude-code']);
    const instructions = await readFile(
      join(result.directory, 'CLAUDE.md'),
      'utf8',
    );
    const skill = await readFile(
      join(result.directory, '.claude/skills/craft-ts-project/SKILL.md'),
      'utf8',
    );
    const graphSkill = await readFile(
      join(result.directory, '.claude/skills/craft-ts-graph-mcp/SKILL.md'),
      'utf8',
    );

    expect(instructions).toContain(
      'Read `.claude/skills/craft-ts-project/SKILL.md`',
    );
    expect(skill).toContain('name: craft-ts-project');
    expect(skill).toContain('## Declarative review');
    expect(skill).toContain('craftRules.configs.declarative');
    expect(skill).toContain('keep the normal lint and CI gates separate');
    expect(graphSkill).toContain('name: craft-ts-graph-mcp');
    expect(graphSkill).toContain('graph.status');
    expect(graphSkill).toContain('npm run graph');
  });

  it('points Claude Code at the graph before a Grep, without blocking it', async () => {
    const result = await createFixture(['claude-code']);
    const settings = JSON.parse(
      await readFile(join(result.directory, '.claude/settings.json'), 'utf8'),
    ) as {
      hooks: {
        PreToolUse: {
          matcher: string;
          hooks: { type: string; command: string }[];
        }[];
      };
    };
    const hook = await readFile(
      join(result.directory, '.claude/hooks/graph-first.mjs'),
      'utf8',
    );

    expect(settings.hooks.PreToolUse[0]?.matcher).toBe('Grep|Glob');
    expect(settings.hooks.PreToolUse[0]?.hooks[0]).toMatchObject({
      type: 'command',
      command: expect.stringContaining('.claude/hooks/graph-first.mjs" claude'),
    });
    // Advisory: it adds context and exits 0, so the search still runs.
    expect(hook).toContain('additionalContext');
    expect(hook).toContain('graph.search');
    expect(hook).not.toContain('permissionDecision');
    // Once per session, so a reminder on every Grep never becomes noise.
    expect(hook).toContain('craft-graph-hint-');
  });

  it('names the graph tools at session start for Codex, Cursor and Gemini', async () => {
    const codex = await createFixture(['codex']);
    const cursor = await createFixture(['cursor']);
    // Gemini files are written for the cloud-code agent.
    const gemini = await createFixture(['cloud-code']);

    const codexHooks = JSON.parse(
      await readFile(join(codex.directory, '.codex/hooks.json'), 'utf8'),
    ) as { hooks: { SessionStart: { hooks: { command: string }[] }[] } };
    const cursorHooks = JSON.parse(
      await readFile(join(cursor.directory, '.cursor/hooks.json'), 'utf8'),
    ) as { version: number; hooks: { sessionStart: { command: string }[] } };
    const geminiSettings = JSON.parse(
      await readFile(join(gemini.directory, '.gemini/settings.json'), 'utf8'),
    ) as { hooks: { SessionStart: { hooks: { command: string }[] }[] } };

    expect(codexHooks.hooks.SessionStart[0]?.hooks[0]?.command).toContain(
      '.codex/hooks/graph-first.mjs" codex',
    );
    expect(cursorHooks.version).toBe(1);
    expect(cursorHooks.hooks.sessionStart[0]?.command).toContain(
      '.cursor/hooks/graph-first.mjs cursor',
    );
    expect(geminiSettings.hooks.SessionStart[0]?.hooks[0]?.command).toContain(
      '.gemini/hooks/graph-first.mjs" gemini',
    );
    await Promise.all(
      [
        join(codex.directory, '.codex/hooks/graph-first.mjs'),
        join(cursor.directory, '.cursor/hooks/graph-first.mjs'),
        join(gemini.directory, '.gemini/hooks/graph-first.mjs'),
      ].map(async (path) =>
        expect(await readFile(path, 'utf8')).toContain('graph.search'),
      ),
    );
  });

  it('runs the hook script in every agent flavour', async () => {
    const result = await createFixture(['claude-code']);
    const script = join(result.directory, '.claude/hooks/graph-first.mjs');
    // execFileSync throws on a non-zero exit, so a hook that crashes — or that
    // no longer parses — fails the suite instead of failing silently in a
    // generated project.
    const run = (format: string, event: Record<string, unknown>): string =>
      execFileSync(process.execPath, [script, format], {
        input: JSON.stringify(event),
        encoding: 'utf8',
      });
    // The once-per-session marker lives in the temp directory, so the session
    // has to be new on every run of this suite.
    const session = `spec-${Date.now()}`;

    const claude = JSON.parse(
      run('claude', {
        session_id: session,
        hook_event_name: 'PreToolUse',
        tool_name: 'Grep',
      }),
    ) as { additionalContext: string };
    const repeated = run('claude', {
      session_id: session,
      hook_event_name: 'PreToolUse',
      tool_name: 'Glob',
    });
    const codex = JSON.parse(
      run('codex', { session_id: session, hook_event_name: 'SessionStart' }),
    ) as { hookSpecificOutput: Record<string, unknown> };
    const cursor = JSON.parse(
      run('cursor', { session_id: session, hook_event_name: 'sessionStart' }),
    ) as { additional_context: string };

    expect(claude.additionalContext).toContain('graph.search');
    expect(codex.hookSpecificOutput).toMatchObject({
      hookEventName: 'SessionStart',
      additionalContext: expect.stringContaining('graph.impact'),
    });
    expect(cursor.additional_context).toContain('npm run graph');
    // Claude Code fires before every search, so it speaks once per session.
    expect(repeated).toBe('');
  });

  it('adds a review target to an Nx project and its root package scripts', async () => {
    const root = await mkdtemp(join(tmpdir(), 'craft-ts-create-nx-'));
    temporaryDirectories.push(root);
    const result = await createCraftProject({
      directory: 'apps/starter',
      rootDir: root,
      workspace: 'nx',
      agents: [],
      i18n: 'none',
      designSystem: 'basic',
      attest: true,
      force: true,
    });
    const packageJson = JSON.parse(
      await readFile(join(root, 'package.json'), 'utf8'),
    ) as {
      scripts: Record<string, string>;
      devDependencies: Record<string, string>;
    };
    const projectJson = JSON.parse(
      await readFile(join(result.directory, 'project.json'), 'utf8'),
    ) as {
      targets: Record<string, { options?: { command?: string } }>;
    };

    expect(packageJson.scripts['starter:review']).toBe(
      'npm --prefix apps/starter run review',
    );
    expect(packageJson.devDependencies['@craft-ts/cli']).toBeDefined();
    expect(projectJson.targets['review'].options?.command).toBe(
      'npm run starter:review',
    );
  });

  // An Nx workspace installs at its root: stand-ins for the two tools the
  // app's scripts start show that they are found from the app's folder.
  const nxWorkspace = async (target: string) => {
    const root = realpathSync(
      await mkdtemp(join(tmpdir(), 'craft-ts-create-nx-')),
    );
    temporaryDirectories.push(root);
    for (const [name, bin] of [
      ['vite', 'bin/vite.js'],
      ['tsrs', 'bin/tsrs'],
    ]) {
      const folder = join(root, 'node_modules', name);
      await mkdir(join(folder, 'bin'), { recursive: true });
      await writeFile(join(folder, 'package.json'), `{"name":"${name}"}`);
      await writeFile(join(folder, bin), 'process.exit(0);\n');
    }
    await writeFile(join(root, 'nx.json'), '{}');
    const result = await createCraftProject({
      directory: target,
      rootDir: root,
      agents: ['codex'],
      references: 'none',
    });
    return { root, result };
  };

  it.each(['nxapp', 'apps/my-app'])(
    'makes an Nx app runnable from the workspace root (%s)',
    async (target) => {
      const { root, result } = await nxWorkspace(target);
      const read = async (path: string) =>
        JSON.parse(await readFile(join(root, path), 'utf8'));
      const rootScripts: Record<string, string> = (await read('package.json'))
        .scripts;
      const app = await read(`${target}/package.json`);
      const project = await read(`${target}/project.json`);

      // Every root script runs a script the app really has.
      for (const command of Object.values(rootScripts)) {
        const match = /^npm --prefix (\S+) run (\S+)(?: --)?$/.exec(command);
        if (!match) continue;
        expect(match[1]).toBe(target);
        expect(app.scripts).toHaveProperty([match[2].replaceAll('\\', '')]);
      }
      expect(rootScripts).toHaveProperty([
        `${result.config.workspace.projectName}:dev`,
      ]);
      expect(app.dependencies).toBeUndefined();

      for (const script of ['scripts/typecheck.mjs', 'scripts/dev.mjs']) {
        const run = spawnSync(process.execPath, [script], {
          cwd: join(root, target),
          encoding: 'utf8',
          timeout: 30_000,
        });
        expect(run.stderr, script).toBe('');
        expect(run.status, script).toBe(0);
      }

      expect(project.sourceRoot).toBe(`${target}/src`);
      expect(project.$schema).toBe(
        `${'../'.repeat(target.split('/').length)}node_modules/nx/schemas/project-schema.json`,
      );
      // The style rules are kept: the workspace root declares @craft-ts/style.
      expect(
        await readFile(
          join(root, target, 'architecture/load-graph.ts'),
          'utf8',
        ),
      ).toContain('loadStyleDump');
      expect(result.workspaceDetected).toBe(true);
    },
    60_000,
  );

  it('reads an absolute path inside the current folder like the relative one', () => {
    const here = process.cwd();
    const workspaceOf = (directory: string) =>
      normalizeCreateOptions({ directory, workspace: 'nx' }).workspace;

    expect(workspaceOf(join(here, 'apps/shop'))).toEqual(
      workspaceOf('apps/shop'),
    );
    expect(workspaceOf(join(here, 'apps/shop'))).toMatchObject({
      rootDir: here,
      projectPath: 'apps/shop',
    });
    // A sibling whose name starts the same is outside the current folder.
    expect(workspaceOf(`${here}-other/shop`)).toMatchObject({
      rootDir: `${here}-other`,
      projectPath: 'shop',
    });
  });

  it('points the agents of a one-level Nx app at the workspace references', async () => {
    const root = await mkdtemp(join(tmpdir(), 'craft-ts-create-nx-'));
    temporaryDirectories.push(root);
    // Already vendored: nothing to download.
    await mkdir(join(root, '.references/craft-ts'), { recursive: true });
    const result = await createCraftProject({
      directory: 'nxapp',
      rootDir: root,
      workspace: 'nx',
      agents: ['codex'],
      references: 'craft-ts',
    });

    const agents = await readFile(join(result.directory, 'AGENTS.md'), 'utf8');
    expect(agents).toContain('`../.references/craft-ts`');
    expect(agents).not.toContain('../../.references');
    expect(result.workspaceDetected).toBeUndefined();
  }, 120_000);

  it('serves the domain page on / with exhaustive route exceptions (--no-demos)', async () => {
    const root = realpathSync(
      await mkdtemp(join(tmpdir(), 'craft-ts-create-')),
    );
    temporaryDirectories.push(root);
    const result = await createCraftProject({
      directory: 'starter',
      rootDir: root,
      agents: [],
      demoPages: false,
      domain: 'animal',
    });
    const routes = await readFile(
      join(result.directory, 'src/app/app.routes.ts'),
      'utf8',
    );

    expect(routes).toContain('assertExhaustiveRouteExceptions(appRoutes);');
    for (const path of ['', 'animal']) {
      expect(routes).toMatch(
        new RegExp(
          `craftRoute\\('${path}', \\{\\s+\\.\\.\\.loadCraftComponent\\([^\\n]*\\s+withRetry\\(import\\('\\./features/animal/animal-page'\\)`,
        ),
      );
    }
  }, 60_000);

  it('generates the plain server client without a type assertion', async () => {
    const root = await mkdtemp(
      join(tmpdir(), 'craft-ts-create-backend-promise-'),
    );
    temporaryDirectories.push(root);
    const result = await createCraftProject({
      directory: 'starter',
      rootDir: root,
      agents: [],
      backendRuntime: 'promise',
      i18n: 'none',
      designSystem: 'none',
    });

    const client = await readFile(
      join(result.directory, 'src/starter.fn-client.ts'),
      'utf8',
    );
    expect(client).toContain(
      'createServerFunctionClient<typeof ServerGetStarterMessage>',
    );
    expect(client).not.toContain(' as ServerFunctionClient');
    const homePage = await readFile(
      join(result.directory, 'src/app/home-page.ts'),
      'utf8',
    );
    expect(homePage).toContain(
      "import { HomePageViewModel } from './home-page.service';",
    );
    const homePageService = await readFile(
      join(result.directory, 'src/app/home-page.service.ts'),
      'utf8',
    );
    expect(homePageService).toContain(
      "function* () { return yield* getStarterMessage({ filter: 'starter' }); }",
    );
    expect(
      await readFile(
        join(result.directory, 'src/app/home-page.spec.ts'),
        'utf8',
      ),
    ).toContain('vi.fn(function* ()');
    expect(
      await readFile(
        join(result.directory, 'src/app/home-page.spec.ts'),
        'utf8',
      ),
    ).toContain('yield* craftSleep(0)');
    await expect(
      readFile(join(result.directory, 'src/app/api.ts'), 'utf8'),
    ).rejects.toThrow();
    expect(
      await readFile(
        join(result.directory, 'src/starter.fn-serveur.ts'),
        'utf8',
      ),
    ).not.toContain('type ServerFunctionSuccess');
    const packageJson = JSON.parse(
      await readFile(join(result.directory, 'package.json'), 'utf8'),
    ) as { dependencies: Record<string, string> };
    // `@craft-ts/core/server` imports `effect`, an optional peer of core.
    expect(packageJson.dependencies['effect']).toBe('^4.0.0-rc.112');
    expect(packageJson.dependencies['@craft-ts/effect']).toBeUndefined();
    const agents = await readFile(join(result.directory, 'AGENTS.md'), 'utf8');
    expect(agents).toContain('Backend runtime: **promise**');
    const nodeHttp = await readFile(
      join(result.directory, 'src/server/node-http.ts'),
      'utf8',
    );
    expect(nodeHttp).toContain('new ReadableStream<Uint8Array>');
    expect(nodeHttp).not.toMatch(/\bas\s+/);
    await expect(abortsWhenTheClientLeaves(nodeHttp)).resolves.toBe(true);
    expect(
      await readFile(join(result.directory, 'src/server/server.ts'), 'utf8'),
    ).not.toContain('IncomingMessage');
    expect(homePage).toContain('asyncStateNode(HomePageViewModel.welcomeQuery');
    expect(homePage).toContain(
      'catchNode.exhaustive({ HttpError: welcomeError })',
    );
  });

  it.each([{ backendRuntime: 'none' }, { backendRuntime: 'promise' }] as const)(
    'never emits an Effect adapter ($backendRuntime backend)',
    async ({ backendRuntime }) => {
      const root = await mkdtemp(join(tmpdir(), 'craft-ts-create-no-effect-'));
      temporaryDirectories.push(root);
      const result = await createCraftProject({
        directory: 'starter',
        rootDir: root,
        agents: ['codex', 'claude-code'],
        backendRuntime,
        i18n: 'strict',
      });
      const packageJson = await readFile(
        join(result.directory, 'package.json'),
        'utf8',
      );
      expect(packageJson).not.toMatch(
        /@craft-ts\/(?:effect|i18n-effect|stream-effect)|@effect\//,
      );
      const sources = await generatedTypeScriptSources(result.directory);
      expect(
        sources
          .filter(([, source]) =>
            /@craft-ts\/(?:effect|i18n-effect|stream-effect)/.test(source),
          )
          .map(([file]) => file),
      ).toEqual([]);
      for (const absent of [
        'tsconfig.effect.json',
        'scripts/run-effect-tsgo.mjs',
        '.agents/skills/craft-ts-effect-v4/SKILL.md',
        '.claude/skills/craft-ts-effect-v4/SKILL.md',
      ]) {
        expect(existsSync(join(result.directory, absent))).toBe(false);
      }
    },
  );

  it('generates explicit locale parity and strict i18n scripts', async () => {
    const root = await mkdtemp(join(tmpdir(), 'craft-ts-create-i18n-'));
    temporaryDirectories.push(root);
    const result = await createCraftProject({
      directory: 'starter',
      rootDir: root,
      agents: [],
      locales: ['en-US', 'fr-FR'],
      defaultLocale: 'fr-FR',
      i18n: 'strict',
    });
    const packageJson = JSON.parse(
      await readFile(join(result.directory, 'package.json'), 'utf8'),
    ) as {
      scripts: Record<string, string>;
    };
    expect(packageJson.scripts).toMatchObject({
      'i18n:check': 'craft i18n check',
      'i18n:test': 'craft i18n test',
    });
    expect(
      await readFile(join(result.directory, 'index.html'), 'utf8'),
    ).toContain('<html lang="fr-FR"');
    expect(
      await readFile(
        join(result.directory, 'src/i18n/locales/fr-FR.ts'),
        'utf8',
      ),
    ).toContain('defineLocaleLike');
    const frenchSource = await readFile(
      join(result.directory, 'src/i18n/locales/fr-FR.ts'),
      'utf8',
    );
    expect(frenchSource).toContain('many: msg`');
    expect(
      await readFile(join(result.directory, 'src/i18n/catalog.ts'), 'utf8'),
    ).not.toContain('many: msg`');
    expect(
      await readFile(join(result.directory, 'src/i18n/runtime.ts'), 'utf8'),
    ).toContain(
      'const locales = [enUS, frFR] satisfies readonly [typeof enUS, typeof frFR];',
    );
    expect(
      await readFile(join(result.directory, 'src/i18n/runtime.ts'), 'utf8'),
    ).toContain('createI18nRuntime<typeof locales>({');
    const workflow = await readFile(
      join(result.directory, '.github/workflows/ci.yml'),
      'utf8',
    );
    expect(workflow).toContain('npm run i18n:test');
    // `typecheck` already compiles the tsconfig `craft i18n check` compiles.
    expect(workflow).toContain('npm run typecheck\n');
    expect(workflow).not.toContain('npm run i18n:check');
    // The starter's architecture check refuses a method nothing calls.
    expect(
      await readFile(join(result.directory, 'src/app/app.ts'), 'utf8'),
    ).toContain('click: I18n.language.useenUS');
  });

  it('exposes no locale switch when there is only one locale', async () => {
    const root = await mkdtemp(join(tmpdir(), 'craft-ts-create-one-locale-'));
    temporaryDirectories.push(root);
    const result = await createCraftProject({
      directory: 'starter',
      rootDir: root,
      agents: [],
      locales: ['en-US'],
      defaultLocale: 'en-US',
      i18n: 'strict',
    });

    expect(
      await readFile(join(result.directory, 'src/i18n/runtime.ts'), 'utf8'),
    ).not.toContain('craftMethod');
    expect(
      await readFile(join(result.directory, 'src/app/app.ts'), 'utf8'),
    ).not.toContain('I18n.language');
  });

  it('generates the typed opt-in attestation workflow only when requested', async () => {
    const root = await mkdtemp(join(tmpdir(), 'craft-ts-create-attest-'));
    temporaryDirectories.push(root);
    const result = await createCraftProject({
      directory: 'starter',
      rootDir: root,
      agents: [],
      i18n: 'none',
      attest: true,
    });
    const packageJson = JSON.parse(
      await readFile(join(result.directory, 'package.json'), 'utf8'),
    ) as {
      scripts: Record<string, string>;
      devDependencies: Record<string, string>;
    };
    expect(
      await readFile(join(result.directory, 'review-attest.config.ts'), 'utf8'),
    ).toContain('defineReviewAttestConfig');
    expect(
      await readFile(join(result.directory, 'e2e/attestation.spec.ts'), 'utf8'),
    ).toContain('visualAppHappyPaths');
    expect(packageJson.scripts['attest:capture']).toBeDefined();
    expect(packageJson.scripts['attest:status']).toContain(
      '--config review-attest.config.ts',
    );
    expect(packageJson.scripts['attest:check']).toContain(
      'npm run architecture',
    );
    expect(packageJson.scripts['review']).toContain('npm run attest:review');
    expect(packageJson.devDependencies['@craft-ts/cli']).toBeDefined();
    expect(
      packageJson.devDependencies['@craft-ts/style-testing'],
    ).toBeDefined();
    // `craft-ts attest review` serves an app written with it.
    expect(packageJson.devDependencies['@craft-ts/ai']).toBeDefined();
    expect(result.config.attestation.viewports).toEqual({
      mobile: { width: 390, height: 844 },
      tablet: { width: 834, height: 1112 },
      desktop: { width: 1440, height: 1000 },
    });
  });

  it('keeps attestation surfaces independently configurable', async () => {
    const root = await mkdtemp(
      join(tmpdir(), 'craft-ts-create-attest-config-'),
    );
    temporaryDirectories.push(root);
    const result = await createCraftProject({
      directory: 'starter',
      rootDir: root,
      agents: [],
      i18n: 'none',
      attest: true,
      attestation: {
        mode: 'ai',
        viewports: {
          mobile: { width: 360, height: 800 },
          wide: { width: 1920, height: 1080 },
        },
        visualTests: true,
      },
    });

    expect(result.config.attestation).toEqual({
      mode: 'ai',
      viewports: {
        mobile: { width: 360, height: 800 },
        wide: { width: 1920, height: 1080 },
      },
      visualTests: true,
    });
    const config = await readFile(
      join(result.directory, 'review-attest.config.ts'),
      'utf8',
    );
    expect(config).toContain('"width": 360');
    expect(config).toContain('"width": 1920');
    expect(config).toContain('matrices: [');
    expect(config).not.toContain('template:');
  });

  it('does not generate a browser capture when no viewport is selected', async () => {
    const root = await mkdtemp(
      join(tmpdir(), 'craft-ts-create-attest-template-'),
    );
    temporaryDirectories.push(root);
    const result = await createCraftProject({
      directory: 'starter',
      rootDir: root,
      agents: [],
      i18n: 'none',
      attest: true,
      attestation: { viewports: {} },
    });

    await expect(
      readFile(join(result.directory, 'e2e/attestation.spec.ts'), 'utf8'),
    ).rejects.toThrow();
    const packageJson = JSON.parse(
      await readFile(join(result.directory, 'package.json'), 'utf8'),
    ) as { scripts: Record<string, string> };
    expect(packageJson.scripts['attest:capture']).toBeUndefined();
    expect(
      await readFile(join(result.directory, 'review-attest.config.ts'), 'utf8'),
    ).not.toContain('visual:');
    expect(
      await readFile(join(result.directory, 'review-attest.config.ts'), 'utf8'),
    ).not.toContain('template:');
  });

  it('can generate a domain-first starter without explanatory demo pages', async () => {
    const root = await mkdtemp(join(tmpdir(), 'craft-ts-create-domain-first-'));
    temporaryDirectories.push(root);
    const result = await createCraftProject({
      directory: 'starter',
      rootDir: root,
      agents: [],
      demoPages: false,
      domain: 'animal',
      i18n: 'none',
      designSystem: 'none',
    });

    expect(result.config.demoPages).toBe(false);
    expect(result.config.domain).toBe('animal');
    await expect(
      readFile(join(result.directory, 'src/app/home-page.ts'), 'utf8'),
    ).rejects.toThrow();
    await expect(
      readFile(join(result.directory, 'src/app/about-page.ts'), 'utf8'),
    ).rejects.toThrow();
    expect(
      await readFile(
        join(result.directory, 'src/app/features/animal/animal-page.ts'),
        'utf8',
      ),
    ).toContain('animal feature boundary');
    expect(
      await readFile(join(result.directory, 'src/app/app.routes.ts'), 'utf8'),
    ).toContain("craftRoute('animal'");
    expect(
      await readFile(join(result.directory, 'README.md'), 'utf8'),
    ).toContain('no explanatory demo pages');
    expect(
      await readFile(join(result.directory, 'src/app/app.ts'), 'utf8'),
    ).not.toContain('  span,');
  });

  it('generates a one-shot reset command for the default demo starter', async () => {
    const root = await mkdtemp(join(tmpdir(), 'craft-ts-create-reset-'));
    temporaryDirectories.push(root);
    const result = await createCraftProject({
      directory: 'starter',
      rootDir: root,
      agents: [],
      i18n: 'none',
      designSystem: 'none',
    });
    const packageJson = JSON.parse(
      await readFile(join(result.directory, 'package.json'), 'utf8'),
    ) as {
      scripts: Record<string, string>;
    };
    expect(packageJson.scripts['reset:starter']).toBe(
      'node scripts/reset-starter.mjs',
    );
    expect(
      await readFile(join(result.directory, '.craft/starter.json'), 'utf8'),
    ).toContain('"status": "demo"');

    const output = execFileSync(
      process.execPath,
      ['scripts/reset-starter.mjs'],
      {
        cwd: result.directory,
        encoding: 'utf8',
      },
    );
    expect(output).toContain('Reset complete');
    await expect(
      readFile(join(result.directory, 'src/app/home-page.ts'), 'utf8'),
    ).rejects.toThrow();
    expect(
      await readFile(
        join(result.directory, 'src/app/features/feature/feature-page.ts'),
        'utf8',
      ),
    ).toContain('feature feature boundary');
    expect(
      await readFile(join(result.directory, '.craft/starter.json'), 'utf8'),
    ).toContain('"status": "domain"');
    await expect(
      readFile(join(result.directory, 'e2e/starter.spec.ts'), 'utf8'),
    ).rejects.toThrow();
    expect(
      await readFile(join(result.directory, 'e2e/not-found.spec.ts'), 'utf8'),
    ).toContain('/no-such-page');

    const secondOutput = execFileSync(
      process.execPath,
      ['scripts/reset-starter.mjs'],
      {
        cwd: result.directory,
        encoding: 'utf8',
      },
    );
    expect(secondOutput).toContain('already in domain-first state');
  });
});

/**
 * What a fresh project gets for free.
 *
 * The plan's requirement is that a starter passes the contrast rule with no
 * manual configuration — which means the generator has to produce a named
 * palette, at least one hovered component written as an axis, and a
 * `style:check` that actually proves something. The last one is the reason
 * these cases exist: the script it replaced checked that `vite.config.ts` was
 * on disk, so every generated project had a green `style:check` and no
 * contrast guarantee at all.
 */
describe('the contrast guarantee in a generated project', () => {
  const typedCssStarter = async (workspace: 'standalone' | 'nx') => {
    const root = await mkdtemp(join(tmpdir(), 'craft-ts-contrast-'));
    temporaryDirectories.push(root);
    return createCraftProject({
      directory: workspace === 'nx' ? 'apps/starter' : 'starter',
      rootDir: root,
      workspace,
      agents: [],
      i18n: 'none',
      designSystem: 'basic',
      force: true,
    });
  };

  it.each(['standalone', 'nx'] as const)(
    'generates a named palette and a hovered axis (%s)',
    async (workspace) => {
      const result = await typedCssStarter(workspace);
      const sheet = await readFile(
        join(result.directory, 'src/app/ui/ui.style.ts'),
        'utf8',
      );

      // Named, so a failure can say `ui.accent.dangerHover` rather than a hex.
      expect(sheet).toContain("definePalette('ui', {");
      // Hover as an axis, not a selector: the point lands in the class contract
      // and the analysis measures the colours it writes.
      expect(sheet).toContain('when(interaction.hover');
      expect(sheet).not.toContain(':hover');
      // And the axis is inside a declared budget, so its cost was a decision.
      expect(sheet).toContain('{ axes: [tone, interaction] }');
    },
  );

  it('runs a real analysis under style:check, not a file-existence test', async () => {
    const result = await typedCssStarter('standalone');
    const script = await readFile(
      join(result.directory, 'scripts/style-check.mjs'),
      'utf8',
    );

    // Build first — the dump only exists because the plugin evaluated the
    // sheets — then analyse the dump together with the program.
    expect(script).toContain("'vite', 'build'");
    expect(script).toContain('--style-contrast');
    expect(script).toContain('.craft/style-graph.json');
    // Indeterminates are not waved through: the flag that would do it is
    // absent, and its absence is the default.
    expect(script).not.toContain('--allow-indeterminate');
    // The check it replaced.
    expect(script).not.toContain('Typed CSS configuration present');
  });

  it('switches on the typedCss lint preset', async () => {
    const withTypedCss = await typedCssStarter('standalone');
    expect(
      await readFile(join(withTypedCss.directory, 'oxlint.config.mts'), 'utf8'),
    ).toContain('craftRules.configs.typedCss.rules');
  });

  it('writes the dump where style:check looks for it', async () => {
    const result = await typedCssStarter('standalone');
    expect(
      await readFile(join(result.directory, 'vite.config.ts'), 'utf8'),
    ).toContain("dumpPath: '.craft/style-graph.json'");
  });

  it('puts style:check in the generated CI', async () => {
    const result = await typedCssStarter('standalone');
    expect(
      await readFile(
        join(result.directory, '.github/workflows/ci.yml'),
        'utf8',
      ),
    ).toContain('npm run style:check');
  });

  it('keeps the guarantee without the starter design system', async () => {
    // There is no plain-CSS starter any more: without the design system the
    // project still styles through @craft-ts/style, so the dump, the check
    // and the lint preset are all there.
    const root = await mkdtemp(join(tmpdir(), 'craft-ts-no-design-system-'));
    temporaryDirectories.push(root);
    const result = await createCraftProject({
      directory: 'starter',
      rootDir: root,
      agents: [],
      i18n: 'none',
      designSystem: 'none',
      force: true,
    });
    const packageJson = JSON.parse(
      await readFile(join(result.directory, 'package.json'), 'utf8'),
    ) as {
      dependencies: Record<string, string>;
      scripts: Record<string, string>;
    };
    expect(packageJson.scripts['style:check']).toBe(
      'node scripts/style-check.mjs',
    );
    expect(packageJson.dependencies['@craft-ts/style']).toBeDefined();
    expect(
      await readFile(join(result.directory, 'oxlint.config.mts'), 'utf8'),
    ).toContain('craftRules.configs.typedCss.rules');
    expect(existsSync(join(result.directory, 'src/app/ui'))).toBe(false);
    expect(existsSync(join(result.directory, 'src/app/app.style.ts'))).toBe(
      true,
    );
  });

  it('emits an architecture suite that reads the style dump', async () => {
    const result = await typedCssStarter('standalone');
    const loadGraph = await readFile(
      join(result.directory, 'architecture/load-graph.ts'),
      'utf8',
    );
    expect(loadGraph).toContain(
      'export async function loadArchitectureGraph()',
    );
    expect(loadGraph).toContain('mergeStyleDump(graph, styleDump)');
    expect(
      await readFile(
        join(result.directory, 'architecture/architecture.spec.ts'),
        'utf8',
      ),
    ).toContain(
      'assertArchitecture(graph.graph, { waivers: architectureWaiverList })',
    );
    expect(existsSync(join(result.directory, 'architecture/waivers.ts'))).toBe(
      true,
    );
  });
});

describe('parseCreateAgents', () => {
  it('supports the three editor/agent families and aliases', () => {
    expect(parseCreateAgents('codex,cursor,claude,cloud-code,gemini')).toEqual([
      'codex',
      'cursor',
      'claude-code',
      'cloud-code',
    ]);
    expect(parseCreateAgents('none')).toEqual([]);
  });
});

it('enables reactive forNode index checks in generated apps', async () => {
  const result = await createFixture();
  const config = await readFile(
    join(result.directory, 'oxlint.config.mts'),
    'utf8',
  );
  expect(config).toContain(`craftRules.configs.plainFrontend.rules`);
  const rules = require('../../oxlint-rules/index.cjs');
  expect(rules.configs.plainFrontend.rules['craft-ts/no-raw-for-index']).toBe(
    'error',
  );
  const oxlint = await localOxlint(result.directory);
  const effective = oxlint.rulesFor('src/app/app.ts');
  expect(effective['craft-ts/no-positional-form-binding-in-keyed-row']).toBe(
    'error',
  );
  expect(
    await readFile(
      join(result.directory, '.agents/skills/craft-ts-project/SKILL.md'),
      'utf8',
    ),
  ).toContain('use the same stable ID for forNode track and for writes');
});

it('requires Craft field bindings for submitted drafts in generated apps', async () => {
  const result = await createFixture();
  const oxlint = await localOxlint(result.directory);
  const effective = oxlint.rulesFor('src/app/app.ts');
  expect(effective['craft-ts/require-craft-fields-in-submitted-forms']).toBe(
    'error',
  );
  expect(
    await readFile(
      join(result.directory, '.agents/skills/craft-ts-project/SKILL.md'),
      'utf8',
    ),
  ).toContain('When a form commits a draft on submit');
});

it('requires generator insertions that never return in generated apps', async () => {
  const result = await createFixture();
  const config = await readFile(
    join(result.directory, 'oxlint.config.mts'),
    'utf8',
  );
  expect(config).toContain(`craftRules.configs.plainFrontend.rules`);
  const rules = require('../../oxlint-rules/index.cjs');
  expect(
    rules.configs.plainFrontend.rules['craft-ts/no-insertion-return'],
  ).toBe('error');
});

it('keeps state insertion mutators private in generated apps', async () => {
  const result = await createFixture();
  const config = await readFile(
    join(result.directory, 'oxlint.config.mts'),
    'utf8',
  );
  expect(config).toContain(`craftRules.configs.plainFrontend.rules`);
  const rules = require('../../oxlint-rules/index.cjs');
  expect(
    rules.configs.plainFrontend.rules['craft-ts/no-external-state-mutator'],
  ).toBe('error');
});

it('rejects component inputs named like a host property in generated apps', async () => {
  const result = await createFixture();
  const config = await readFile(
    join(result.directory, 'oxlint.config.mts'),
    'utf8',
  );
  expect(config).toContain(`craftRules.configs.plainFrontend.rules`);
  const rules = require('../../oxlint-rules/index.cjs');
  expect(
    rules.configs.plainFrontend.rules[
      'craft-ts/no-reserved-component-input-name'
    ],
  ).toBe('error');
});

it('enables explicit Craft state checks in generated apps', async () => {
  const result = await createFixture();
  const config = await readFile(
    join(result.directory, 'oxlint.config.mts'),
    'utf8',
  );
  expect(config).toContain(`craftRules.configs.plainFrontend.rules`);
  const rules = require('../../oxlint-rules/index.cjs');
  expect(
    rules.configs.plainFrontend.rules['craft-ts/no-implicit-craft-state'],
  ).toBe('error');
});

it('inherits the Craft reader fallback rule in generated apps', async () => {
  const result = await createFixture();
  const oxlint = await localOxlint(result.directory);
  const config = oxlint.rulesFor('src/app/app.ts');
  expect(config['craft-ts/no-yield-star-nullish-fallback']).toBe('error');
  expect(config['craft-ts/require-settled-template-read']).toBe('error');
  expect(config['craft-ts/prefer-settled-resource-read']).toBeUndefined();
});

it('reports nested ternaries but accepts guards and a single ternary in generated apps', async () => {
  const result = await createFixture();
  const sourcePath = 'src/app/label-example.ts';
  const fixture = join(result.directory, sourcePath);
  const oxlint = await localOxlint(result.directory);
  const isNested = ({ ruleId }: OxlintMessage) =>
    ruleId?.endsWith('no-nested-ternary');
  expect(
    oxlint.lint('.').filter(({ severity }) => severity === 'error'),
  ).toEqual([]);
  async function diagnostics(source: string) {
    await writeFile(fixture, source);
    return oxlint.lint(sourcePath).filter(isNested);
  }
  expect(
    await diagnostics(`
      export const label = (loading: boolean, failed: boolean) =>
        loading ? 'loading' : failed ? 'failed' : 'ready';
    `),
  ).toEqual([expect.objectContaining({ severity: 'error' })]);
  expect(
    await diagnostics(`
      export function label(loading: boolean, failed: boolean) {
        if (loading) return 'loading';
        return failed ? 'failed' : 'ready';
      }
    `),
  ).toEqual([]);
  expect(
    oxlint.rulesFor('src/app/label-example.spec.ts')['no-nested-ternary'],
  ).toBeUndefined();
});

it('enables lifecycle review and the right frontend boundary in generated apps', async () => {
  const result = await createFixture();
  const config = await readFile(
    join(result.directory, 'oxlint.config.mts'),
    'utf8',
  );
  expect(config).toContain(`craftRules.configs.plainFrontend.rules`);
  const { configs } = require('../../oxlint-rules/index.cjs');
  expect(configs.plainFrontend.rules).toMatchObject({
    'craft-ts/server-function-client-match': 'error',
    'craft-ts/prefer-insert-state-react-on-mutation': 'error',
    'craft-ts/prefer-insert-entity-cache': 'error',
    'craft-ts/no-attempt-params-replay': 'error',
    'craft-ts/prefer-query-inline-service-read': 'error',
    'craft-ts/prefer-route-param-codec': 'error',
    'craft-ts/require-listener-cleanup': 'warn',
    'craft-ts/no-mutation-bound-to-state': 'warn',
    'craft-ts/no-event-started-timer': 'warn',
    'craft-ts/no-delayed-transition': 'warn',
  });
  expect(
    configs.plainFrontend.rules['craft-ts/no-effect-import-in-frontend'],
  ).toBe('error');
  expect(
    configs.recommended.rules['craft-ts/no-effect-import-in-frontend'],
  ).toBeUndefined();
  expect(config).toContain("'src/server/**/*.ts'");
  expect(config).toContain("'src/**/*.fn-serveur.ts'");
});

describe('createCraftProject over an existing repository', () => {
  const git = (cwd: string, ...args: string[]) =>
    execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

  /** A repository standing for craft-ts, so vendoring needs no network. */
  async function offlineReference(reachable = true) {
    const source = realpathSync(
      await mkdtemp(join(tmpdir(), 'craft-ts-source-')),
    );
    temporaryDirectories.push(source);
    git(source, 'init', '--quiet');
    await writeFile(join(source, 'README.md'), 'craft-ts');
    git(source, 'add', '.');
    git(source, 'commit', '--quiet', '-m', 'init');
    git(source, 'tag', 'fixture');
    vi.stubEnv('GIT_CONFIG_COUNT', '1');
    vi.stubEnv(
      'GIT_CONFIG_KEY_0',
      `url.${reachable ? source : join(source, 'missing')}.insteadOf`,
    );
    vi.stubEnv(
      'GIT_CONFIG_VALUE_0',
      'https://github.com/craft-ts/craft-ts.git',
    );
  }

  async function repository() {
    const root = realpathSync(await mkdtemp(join(tmpdir(), 'craft-ts-own-')));
    temporaryDirectories.push(root);
    git(root, 'init', '--quiet');
    await writeFile(join(root, 'README.md'), 'mine\n');
    git(root, 'add', '.');
    git(root, 'commit', '--quiet', '-m', 'mine');
    return root;
  }

  const options = (root: string) =>
    ({
      directory: '.',
      rootDir: root,
      agents: [],
      i18n: 'none',
      references: 'craft-ts',
      craftTsRef: 'fixture',
      force: true,
    }) as const;

  it('lists what it overwrites before writing, over a tracked README', async () => {
    await offlineReference();
    const root = await repository();
    const announced: { files: string[]; readme: string }[] = [];

    await createCraftProject({
      ...options(root),
      onOverwrite: (files) =>
        announced.push({
          files: [...files],
          readme: readFileSync(join(root, 'README.md'), 'utf8'),
        }),
    });

    expect(announced).toEqual([{ files: ['README.md'], readme: 'mine\n' }]);
    expect(existsSync(join(root, '.references/craft-ts/README.md'))).toBe(true);
    const manifest = JSON.parse(
      git(root, 'show', 'HEAD:.references/manifest.json'),
    ) as { craftTs: { resolvedSha: string } };
    expect(manifest.craftTs.resolvedSha).toMatch(/^[0-9a-f]{40}$/);
    // The generated app is left for its owner to commit.
    expect(git(root, 'show', 'HEAD:README.md')).toBe('mine');
  });

  it.each([
    ['a modified tracked file', 'README.md', 'craft-ts'],
    ['a staged file', 'notes.txt', 'craft-ts'],
    ['a modified file it would overwrite', 'README.md', 'none'],
    ['an untracked file it would overwrite', 'index.html', 'none'],
  ] as const)('refuses before writing with %s', async (_, file, references) => {
    await offlineReference();
    const root = await repository();
    await writeFile(join(root, file), 'in progress\n');
    if (file === 'notes.txt') git(root, 'add', file);
    const head = git(root, 'rev-parse', 'HEAD');

    await expect(
      createCraftProject({ ...options(root), references }),
    ).rejects.toThrow(/commit|stash/);

    expect(await readFile(join(root, file), 'utf8')).toBe('in progress\n');
    expect(existsSync(join(root, 'package.json'))).toBe(false);
    expect(git(root, 'rev-parse', 'HEAD')).toBe(head);
  });

  it('leaves nothing behind when the reference cannot be fetched', async () => {
    await offlineReference(false);
    const root = realpathSync(await mkdtemp(join(tmpdir(), 'craft-ts-net-')));
    temporaryDirectories.push(root);

    await expect(
      createCraftProject({ ...options(root), directory: 'starter' }),
    ).rejects.toThrow();

    expect(existsSync(join(root, 'starter'))).toBe(false);
  });
});

describe('craft add form in a generated app', () => {
  it.each([
    ['simple', false, 'strict'],
    ['advanced', true, 'strict'],
    ['simple', false, 'none'],
    ['advanced', true, 'none'],
  ] as const)(
    'writes a %s form that passes lint and architecture (advanced: %s, i18n: %s)',
    async (_, advanced, i18n) => {
      const root = realpathSync(
        await mkdtemp(join(tmpdir(), 'craft-ts-form-')),
      );
      temporaryDirectories.push(root);
      const { directory } = await createCraftProject({
        directory: 'starter',
        rootDir: root,
        agents: [],
        i18n,
        demoPages: false,
        domain: 'pet-shop',
      });
      const readme = join(directory, 'src/app/features/pet-shop/README.md');
      const featureReadme = await readFile(readme, 'utf8');

      const result = await runFormAdd({
        name: 'pet-shop',
        rootDir: directory,
        advanced,
      });

      expect(result.changedFiles).toContain(
        'src/app/features/pet-shop/pet-shop-form.ts',
      );
      expect(existsSync(join(directory, 'src/app/pet-shop'))).toBe(false);
      expect(await readFile(readme, 'utf8')).toBe(featureReadme);
      const oxlint = await localOxlint(directory);
      expect(
        oxlint.lint(
          ...result.changedFiles.filter((file) => file.endsWith('.ts')),
        ),
      ).toEqual([]);
      // `npm run architecture` wants a reaction to every mutation.
      const graph = analyzeDependencyGraph({
        rootDir: directory,
        tsConfigFilePath: 'tsconfig.graph.json',
      });
      expect(() => assertMutationHasReactOn(graph)).not.toThrow();
    },
    60_000,
  );
});

describe('the first minutes with a generated app', () => {
  it.each(['standalone', 'nx'] as const)(
    'gives Vite the options of npm run dev, after its own (%s)',
    async (workspace) => {
      const root = await mkdtemp(join(tmpdir(), 'craft-create-dev-'));
      temporaryDirectories.push(root);
      const result = await createCraftProject({
        directory: join(root, 'app'),
        workspace,
        rootDir: root,
      });
      // A Vite that records its arguments, and a type-check that does nothing.
      const vite = join(result.directory, 'node_modules/vite');
      await mkdir(join(vite, 'bin'), { recursive: true });
      await writeFile(join(vite, 'package.json'), '{"name":"vite"}');
      await writeFile(
        join(vite, 'bin/vite.js'),
        "require('node:fs').writeFileSync('vite-args.json', JSON.stringify(process.argv.slice(2)));",
      );
      await writeFile(join(result.directory, 'scripts/typecheck.mjs'), '');

      const run = spawnSync(
        process.execPath,
        ['scripts/dev.mjs', '--port', '4600', '--host', '0.0.0.0'],
        { cwd: result.directory, encoding: 'utf8' },
      );

      expect(run.stderr).toBe('');
      expect(
        JSON.parse(
          await readFile(join(result.directory, 'vite-args.json'), 'utf8'),
        ),
      ).toEqual(['--host', '127.0.0.1', '--port', '4600', '--host', '0.0.0.0']);
      if (workspace === 'nx') {
        const { scripts } = JSON.parse(
          await readFile(join(root, 'package.json'), 'utf8'),
        ) as { scripts: Record<string, string> };
        expect(scripts['app:dev']).toBe('npm --prefix app run dev --');
      }
    },
  );

  const starter = async () => {
    const root = await mkdtemp(join(tmpdir(), 'craft-ts-first-run-'));
    temporaryDirectories.push(root);
    const { directory } = await createCraftProject({
      directory: 'starter',
      rootDir: root,
      agents: [],
    });
    return (path: string) => readFile(join(directory, path), 'utf8');
  };

  it('gives each command that keeps running its own block', async () => {
    const read = await starter();
    const readme = await read('README.md');
    const start = readme.slice(
      readme.indexOf('## Start'),
      readme.indexOf('## MCP'),
    );

    expect(
      [...start.matchAll(/```sh\n([\s\S]*?)\n```/g)].map((match) => match[1]),
    ).toEqual([
      'npm install',
      'npm run dev',
      'npm run logs:server',
      'npm run registry:mcp',
    ]);
  });

  it('ships the icon its page asks for', async () => {
    const read = await starter();

    expect(await read('index.html')).toContain(
      '<link rel="icon" href="/favicon.svg" type="image/svg+xml" />',
    );
    expect(await read('public/favicon.svg')).toContain('<svg ');
  });
});

describe('the dev-tools README', () => {
  it('installs the latest release and offers no removed option', async () => {
    const readme = await readFile(
      new URL('../../../README.md', import.meta.url),
      'utf8',
    );

    expect(readme).not.toContain('@craft-ts/dev-tools@');
    expect(readme).not.toMatch(/typed[- ]CSS/i);
  });
});

/**
 * Runs the generated Node adapter behind a real server, with an application
 * that never answers, then drops the client once the body has been read.
 */
async function abortsWhenTheClientLeaves(nodeHttp: string): Promise<boolean> {
  let received: AbortSignal | undefined;
  const application = {
    async handle(request: Request) {
      await request.text();
      received = request.signal;
      return new Promise<Response>(() => undefined);
    },
  };
  const adapter = {} as {
    handleRequest(
      request: IncomingMessage,
      response: ServerResponse,
    ): Promise<void>;
  };
  new Function(
    'require',
    'exports',
    ts.transpileModule(nodeHttp, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
  )(() => ({ application }), adapter);
  const server = createServer((request, response) => {
    void adapter.handleRequest(request, response);
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const client = new AbortController();
  try {
    const { port } = server.address() as AddressInfo;
    void fetch(`http://127.0.0.1:${port}/__server-functions`, {
      method: 'POST',
      body: '{}',
      signal: client.signal,
    }).catch(() => undefined);
    await vi.waitFor(() => expect(received).toBeDefined());
    client.abort();
    await vi.waitFor(() => expect(received?.aborted).toBe(true));
    return true;
  } finally {
    server.closeAllConnections();
    server.close();
  }
}
