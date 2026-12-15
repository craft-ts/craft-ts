import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { ESLint } from 'eslint';
import ts from 'typescript';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createCraftProject,
  normalizeCreateOptions,
  parseCreateAgents,
} from './create-project';
import type { CreateAgent } from './create-project';

const temporaryDirectories: string[] = [];
// A starter asks for the release of the dev-tools that generate it.
const devToolsRange = `^${
  (
    JSON.parse(
      readFileSync(join(import.meta.dirname, '../../../package.json'), 'utf8'),
    ) as { version: string }
  ).version
}`;
// The `tsc` of a starter is the one this workspace type-checks with.
const workspaceTypeScriptNative = (
  JSON.parse(
    readFileSync(
      join(import.meta.dirname, '../../../../../package.json'),
      'utf8',
    ),
  ) as { devDependencies: Record<string, string> }
).devDependencies['@typescript/native'];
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
  mode: 'plain' | 'effect',
  agents: readonly CreateAgent[] = ['codex', 'cursor', 'cloud-code'],
) {
  // The real path: on macOS the temporary directory sits behind a symlink,
  // which the type-aware lint of a generated app does not follow.
  const root = realpathSync(await mkdtemp(join(tmpdir(), 'craft-ts-create-')));
  temporaryDirectories.push(root);
  return createCraftProject({
    directory: 'starter',
    rootDir: root,
    mode,
    agents,
  });
}

// Resolves a generated app's eslint.config.mjs against this checkout's
// packages, without installing another copy of the starter dependencies in
// the fixture.
async function localEslint(directory: string): Promise<ESLint> {
  const config = await readFile(join(directory, 'eslint.config.mjs'), 'utf8');
  const localConfig = config.replace(
    /from '([^']+)'/g,
    (_match, specifier: string) => {
      const resolved = require.resolve(
        specifier === '@craft-ts/dev-tools/eslint-rules'
          ? '../../eslint-rules/index.cjs'
          : specifier,
      );
      return `from '${pathToFileURL(resolved).href}'`;
    },
  );
  const configPath = join(directory, 'eslint.local.config.mjs');
  await writeFile(configPath, localConfig);
  return new ESLint({ cwd: directory, overrideConfigFile: configPath });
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
  it.each([
    { frontendRuntime: 'plain', backendRuntime: 'none' },
    { frontendRuntime: 'effect', backendRuntime: 'none' },
    { frontendRuntime: 'plain', backendRuntime: 'effect' },
  ] as const)(
    'creates the i18n runtime per application, never per process ($frontendRuntime frontend, $backendRuntime backend)',
    async ({ frontendRuntime, backendRuntime }) => {
      const root = await mkdtemp(join(tmpdir(), 'craft-ts-create-i18n-scope-'));
      temporaryDirectories.push(root);
      const result = await createCraftProject({
        directory: 'starter',
        rootDir: root,
        agents: [],
        frontendRuntime,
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

  it('normalizes legacy aliases and independent runtime axes', () => {
    expect(
      normalizeCreateOptions({ directory: 'starter', mode: 'effect' }),
    ).toMatchObject({
      frontendRuntime: 'effect',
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
        frontendRuntime: 'plain',
        backendRuntime: 'effect',
        i18n: 'none',
        designSystem: 'none',
      }),
    ).toMatchObject({ frontendRuntime: 'plain', backendRuntime: 'effect' });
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
      normalizeCreateOptions({ directory: 'starter', references: 'all' }),
    ).toThrow(/EffectTS references require/);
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

  it('keeps npm dependencies when both CraftTS and EffectTS references are vendored', async () => {
    const root = await mkdtemp(join(tmpdir(), 'craft-ts-both-references-'));
    temporaryDirectories.push(root);
    for (const name of ['craft-ts', 'effect-ts']) {
      const reference = join(root, `starter/.references/${name}`);
      await mkdir(reference, { recursive: true });
      await writeFile(join(reference, 'README.md'), name);
    }

    const result = await createCraftProject({
      directory: 'starter',
      rootDir: root,
      agents: ['codex'],
      frontendRuntime: 'effect',
      references: 'all',
      cloneCraftTs: true,
      cloneEffectTs: true,
      i18n: 'none',
      force: true,
    });
    const packageJson = JSON.parse(
      await readFile(join(result.directory, 'package.json'), 'utf8'),
    ) as {
      dependencies: Record<string, string>;
    };

    expect(packageJson.dependencies['effect']).toBe('^4.0.0-rc.112');
    expect(packageJson.dependencies['@craft-ts/effect']).toBe(devToolsRange);
    expect(
      Object.values(packageJson.dependencies).every(
        (value) => !value.startsWith('file:'),
      ),
    ).toBe(true);
    expect(
      await readFile(join(result.directory, 'tsconfig.json'), 'utf8'),
    ).not.toContain('.references/');
    expect(
      await readFile(join(result.directory, '.vscode/settings.json'), 'utf8'),
    ).toContain('files.exclude');
    expect(
      await readFile(join(result.directory, '.gitignore'), 'utf8'),
    ).not.toContain('.references/*');
    const agents = await readFile(join(result.directory, 'AGENTS.md'), 'utf8');
    expect(agents).toContain('.references/craft-ts');
    expect(agents).toContain('.references/effect-ts');
    expect(agents).toContain('.references/effect-ts/.patterns/effect.md');
    expect(agents).toContain(
      'application must always import CraftTS and EffectTS from the npm',
    );
    expect(agents).toContain('consult BEFORE writing code');
    expect(agents.indexOf('Local source references')).toBeLessThan(
      agents.indexOf('## Workflow'),
    );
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
    expect(result.frontendRuntime).toBe('plain');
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
      await readFile(join(result.directory, 'eslint.config.mjs'), 'utf8'),
    ).not.toContain('craftRules.configs.i18n.rules');
    expect(
      await readFile(join(result.directory, 'src/app/app.ts'), 'utf8'),
    ).toContain("'Home'");
    expect(
      await readFile(join(result.directory, 'src/app/app.routes.ts'), 'utf8'),
    ).toContain("craftRoute('services'");
    expect(
      await readFile(join(result.directory, 'AGENTS.md'), 'utf8'),
    ).toContain('Effect is not selected');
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
    expect(homePage).toContain('String((yield* welcomeQuery.value())?.title)');
    expect(homePage).toContain('String((yield* welcomeQuery.value())?.body)');

    const effectResult = await createCraftProject({
      directory: 'effect-starter',
      rootDir: root,
      mode: 'effect',
      agents: [],
      i18n: 'none',
      designSystem: 'none',
    });
    const effectDomain = await readFile(
      join(effectResult.directory, 'src/app/domain.ts'),
      'utf8',
    );
    expect(effectDomain).not.toContain("fetch('/api/welcome')");
    expect(effectDomain).toContain("Effect.sleep('10 millis')");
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
    const result = await createFixture('plain');
    const packageJson = JSON.parse(
      await readFile(join(result.directory, 'package.json'), 'utf8'),
    ) as {
      dependencies: Record<string, string>;
      devDependencies: Record<string, string>;
      overrides: Record<string, string>;
      scripts: Record<string, string>;
    };

    expect(result.mode).toBe('plain');
    expect(packageJson.dependencies['@craft-ts/core']).toBeDefined();
    expect(packageJson.dependencies['@craft-ts/i18n']).toBeDefined();
    expect(packageJson.dependencies['@craft-ts/i18n-effect']).toBeUndefined();
    expect(packageJson.dependencies['effect']).toBeUndefined();
    expect(packageJson.devDependencies['effect']).toBeUndefined();
    expect(packageJson.devDependencies?.['typescript']).toBe('^6.0.3');
    // Every variant type-checks with TypeScript 7, Effect or not.
    expect(packageJson.devDependencies?.['@typescript/native']).toBe(
      workspaceTypeScriptNative,
    );
    expect(packageJson.devDependencies['@vitest/browser-playwright']).toBe(
      '^4.0.0',
    );
    expect(packageJson.scripts).toMatchObject({
      lint: 'eslint .',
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
      await readFile(join(result.directory, 'eslint.config.mjs'), 'utf8'),
    ).toContain('craftRules.configs.i18n.rules');
    expect(
      await readFile(join(result.directory, 'src/i18n/typography.ts'), 'utf8'),
    ).toContain('lineHeight');
    expect(
      await readFile(join(result.directory, 'e2e/i18n.spec.ts'), 'utf8'),
    ).toContain('document.fonts.ready');
    expect(
      await readFile(join(result.directory, 'eslint.config.mjs'), 'utf8'),
    ).toContain('craftRules.configs.plainFrontend.rules');
    expect(
      await readFile(join(result.directory, 'eslint.config.mjs'), 'utf8'),
    ).not.toContain('craftRules.configs.declarative');
    expect(
      await readFile(join(result.directory, 'README.md'), 'utf8'),
    ).toContain(
      'Review new and changed reactive code with the [declarative ESLint preset]',
    );
    expect(
      await readFile(join(result.directory, 'eslint.config.mjs'), 'utf8'),
    ).toContain('remote placement');
    expect(
      await readFile(join(result.directory, 'eslint.config.mjs'), 'utf8'),
    ).toContain('filter params');
    expect(
      await readFile(join(result.directory, 'eslint.config.mjs'), 'utf8'),
    ).toContain('source-driven template actions');
    expect(
      await readFile(join(result.directory, 'eslint.config.mjs'), 'utf8'),
    ).toContain('craftRules.configs.security.rules');
    expect(
      await readFile(join(result.directory, 'eslint.config.mjs'), 'utf8'),
    ).toContain("console: 'readonly'");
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

  it.each(['plain', 'effect'] as const)(
    'enables fixed component provider lists in a generated %s app',
    async (mode) => {
      const result = await createFixture(mode, []);
      const eslint = await localEslint(result.directory);
      const effective = await eslint.calculateConfigForFile(
        join(result.directory, 'src/app/home-page.ts'),
      );
      expect(
        effective.rules['craft-ts/require-fixed-component-provider-list'],
      ).toEqual([2]);
      expect(
        effective.rules['craft-ts/prefer-stable-dynamic-providers'],
      ).toEqual([1]);
    },
  );

  it.each(['plain', 'effect'] as const)(
    'lets a generated %s app declare an unused _-prefixed input contract',
    async (mode) => {
      const result = await createFixture(mode, []);
      expect(
        await readFile(join(result.directory, 'eslint.config.mjs'), 'utf8'),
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
      const [report] = await (
        await localEslint(result.directory)
      ).lintFiles([file]);
      const unused = report.messages.filter(
        (message) => message.ruleId === '@typescript-eslint/no-unused-vars',
      );
      // `_inputs` is ignored; an unprefixed local is still reported.
      expect(
        unused.map((message) => /^'([^']+)'/.exec(message.message)?.[1]),
      ).toEqual(['unread']);
    },
  );

  it('ships a design system the build plugin can actually emit', async () => {
    const result = await createFixture('plain', ['codex']);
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

    // The variant travels as an attribute; the class stays constant. A starter
    // that shipped `class: 'error'` would teach the opposite on day one.
    const homePage = await readFile(
      join(result.directory, 'src/app/home-page.ts'),
      'utf8',
    );
    expect(homePage).toContain('class: surface.card');
    expect(homePage).toContain("'data-tone': 'danger'");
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

  it('generates Claude Code instructions and skills', async () => {
    const result = await createFixture('plain', ['claude-code']);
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
    const result = await createFixture('plain', ['claude-code']);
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
    const codex = await createFixture('plain', ['codex']);
    const cursor = await createFixture('plain', ['cursor']);
    // Gemini files are written for the cloud-code agent.
    const gemini = await createFixture('plain', ['cloud-code']);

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
    const result = await createFixture('plain', ['claude-code']);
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

  it('creates an Effect v4 starter with a separate Effect skill and Layer boundary', async () => {
    const result = await createFixture('effect', ['codex']);
    const packageJson = JSON.parse(
      await readFile(join(result.directory, 'package.json'), 'utf8'),
    ) as {
      dependencies: Record<string, string>;
      devDependencies: Record<string, string>;
    };

    expect(packageJson.dependencies['effect']).toBe('^4.0.0-rc.112');
    expect(packageJson.dependencies['@craft-ts/effect']).toBeDefined();
    expect(packageJson.dependencies['@craft-ts/i18n']).toBeDefined();
    expect(packageJson.dependencies['@craft-ts/i18n-effect']).toBeDefined();
    expect(packageJson.devDependencies?.['@effect/tsgo']).toBe('^0.24.3');
    expect(packageJson.devDependencies?.['aria-query']).toBe('^5.3.2');
    expect(packageJson.devDependencies?.['typescript']).toBe('^6.0.3');
    // Every variant type-checks with TypeScript 7, Effect or not.
    expect(packageJson.devDependencies?.['@typescript/native']).toBe(
      workspaceTypeScriptNative,
    );
    expect(
      await readFile(join(result.directory, 'src/app/domain.ts'), 'utf8'),
    ).toContain('Layer.succeed');
    expect(
      await readFile(join(result.directory, 'tsconfig.effect.json'), 'utf8'),
    ).toContain('@effect/language-service');
    const appConfig = await readFile(
      join(result.directory, 'src/app/app.config.ts'),
      'utf8',
    );
    expect(appConfig).toContain(
      'Layer.mergeAll(WelcomeRepositoryLive, i18nLayer)',
    );
    expect(appConfig).toContain("  withProviders,\n} from '@craft-ts/core';");
    expect(appConfig).not.toContain('provideCraftRootComponent, withProviders');
    expect(
      await readFile(join(result.directory, 'src/i18n/effect.ts'), 'utf8'),
    ).toContain('translateEffectRaw<AppLocales, Key>');
    expect(
      await readFile(join(result.directory, 'src/app/home-page.ts'), 'utf8'),
    ).toContain("I18n.translate('order.summary'");
    const homePage = await readFile(
      join(result.directory, 'src/app/home-page.ts'),
      'utf8',
    );
    expect(homePage).toContain('readWelcomeField');
    expect(homePage).toContain(
      "import { craftComputed, craftService, withProviders } from '@craft-ts/core';",
    );
    expect(homePage).toContain('welcomeQuery.errorText');
    expect(homePage).not.toContain('welcomeQuery.errorMessage()');
    expect(homePage).not.toContain('const welcome =');
    expect(
      await readFile(
        join(result.directory, '.agents/skills/craft-ts-effect-v4/SKILL.md'),
        'utf8',
      ),
    ).toContain('Effect v4');
    expect(
      await readFile(
        join(result.directory, '.agents/skills/craft-ts-effect-v4/SKILL.md'),
        'utf8',
      ),
    ).toContain('Effect.fnUntraced');
    expect(
      await readFile(
        join(result.directory, '.agents/skills/craft-ts-effect-v4/SKILL.md'),
        'utf8',
      ),
    ).toContain('return yield*');
    expect(
      await readFile(join(result.directory, 'README.md'), 'utf8'),
    ).toContain('effect-check');
    expect(
      await readFile(
        join(result.directory, '.github/workflows/ci.yml'),
        'utf8',
      ),
    ).toContain('npm run effect-check');
    expect(
      await readFile(join(result.directory, 'eslint.config.mjs'), 'utf8'),
    ).toContain('craftRules.configs.effect.rules');
    expect(
      await readFile(
        join(result.directory, '.agents/skills/craft-ts-effect-v4/SKILL.md'),
        'utf8',
      ),
    ).toContain('route-level');
  });

  it('shares Effect i18n helpers with an Effect backend and plain frontend', async () => {
    const root = await mkdtemp(
      join(tmpdir(), 'craft-ts-create-backend-effect-'),
    );
    temporaryDirectories.push(root);
    const result = await createCraftProject({
      directory: 'starter',
      rootDir: root,
      agents: [],
      frontendRuntime: 'plain',
      backendRuntime: 'effect',
      i18n: 'strict',
    });

    expect(result.frontendRuntime).toBe('plain');
    expect(result.backendRuntime).toBe('effect');
    const agents = await readFile(join(result.directory, 'AGENTS.md'), 'utf8');
    expect(agents).toContain('Frontend runtime: **plain**');
    expect(agents).toContain('Backend runtime: **effect**');
    expect(agents).toContain('The browser runtime is plain');
    expect(
      await readFile(
        join(result.directory, 'src/server/application.ts'),
        'utf8',
      ),
    ).toContain('executeEffect');
    expect(
      await readFile(
        join(result.directory, 'src/server/application.ts'),
        'utf8',
      ),
    ).toContain('runtimeLayer');
    const nodeHttp = await readFile(
      join(result.directory, 'src/server/node-http.ts'),
      'utf8',
    );
    expect(nodeHttp).toContain('new ReadableStream<Uint8Array>');
    expect(nodeHttp).not.toMatch(/\bas\s+/);
    expect(
      await readFile(join(result.directory, 'src/server/server.ts'), 'utf8'),
    ).not.toContain('IncomingMessage');
    expect(
      await readFile(
        join(result.directory, 'src/starter.fn-serveur.ts'),
        'utf8',
      ),
    ).toContain('ServerFunctionSuccess');
    expect(
      await readFile(
        join(result.directory, 'src/starter.fn-serveur.ts'),
        'utf8',
      ),
    ).toContain('.use(starterMiddleware)');
    expect(
      await readFile(join(result.directory, 'src/app/app.ts'), 'utf8'),
    ).not.toMatch(
      /@craft-ts\/effect|from ['"]effect['"]|provideLayer|queryEffect/,
    );
    expect(
      await readFile(join(result.directory, 'src/server/i18n.ts'), 'utf8'),
    ).toContain("from '@craft-ts/i18n-effect'");
    await expect(
      readFile(join(result.directory, 'src/i18n/effect.ts'), 'utf8'),
    ).rejects.toThrow();
    expect(
      await readFile(
        join(result.directory, 'src/server/application.ts'),
        'utf8',
      ),
    ).toContain('Layer.mergeAll(StarterRepositoryLive, serverI18nLayer)');
    await expect(
      readFile(join(result.directory, 'src/i18n/effect-layer.ts'), 'utf8'),
    ).rejects.toThrow();
  });

  it('uses the Craft query helper for an Effect frontend calling a server function', async () => {
    const root = await mkdtemp(
      join(tmpdir(), 'craft-ts-create-effect-frontend-promise-backend-'),
    );
    temporaryDirectories.push(root);
    const result = await createCraftProject({
      directory: 'starter',
      rootDir: root,
      agents: [],
      frontendRuntime: 'effect',
      backendRuntime: 'promise',
      i18n: 'strict',
    });
    const homePage = await readFile(
      join(result.directory, 'src/app/home-page.ts'),
      'utf8',
    );

    expect(homePage).toContain(
      "import { HomePageViewModel } from './home-page.service';",
    );
    expect(homePage).not.toContain("import { query } from '@craft-ts/core';");
    expect(homePage).toContain('yield* welcomeQuery.value()');
    const homePageService = await readFile(
      join(result.directory, 'src/app/home-page.service.ts'),
      'utf8',
    );
    expect(homePageService).toContain(
      "import { craftService, query } from '@craft-ts/core';",
    );
    expect(homePageService).toContain(
      "function* () { return yield* getStarterMessage({ filter: 'starter' }); }",
    );
    expect(homePage).not.toContain('queryEffect');
    expect(homePage).not.toContain('Effect.tryPromise');
    expect(homePage).not.toContain("from './api'");
    await expect(
      readFile(join(result.directory, 'src/app/api.ts'), 'utf8'),
    ).rejects.toThrow();
    await expect(
      readFile(join(result.directory, 'src/app/domain.ts'), 'utf8'),
    ).rejects.toThrow();
    expect(
      await readFile(join(result.directory, 'src/app/app.config.ts'), 'utf8'),
    ).not.toContain('WelcomeRepositoryLive');
  });

  it('generates the plain server client without a type assertion', async () => {
    const root = await mkdtemp(
      join(tmpdir(), 'craft-ts-create-backend-promise-'),
    );
    temporaryDirectories.push(root);
    const result = await createCraftProject({
      directory: 'starter',
      rootDir: root,
      agents: [],
      frontendRuntime: 'plain',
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
  });

  it('generates explicit locale parity and strict i18n scripts', async () => {
    const root = await mkdtemp(join(tmpdir(), 'craft-ts-create-i18n-'));
    temporaryDirectories.push(root);
    const result = await createCraftProject({
      directory: 'starter',
      rootDir: root,
      mode: 'plain',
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
    expect(
      await readFile(
        join(result.directory, '.github/workflows/ci.yml'),
        'utf8',
      ),
    ).toContain('npm run i18n:check');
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
    ).toContain("path: 'animal'");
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
  const typedCssStarter = async (
    workspace: 'standalone' | 'nx',
    mode: 'plain' | 'effect',
  ) => {
    const root = await mkdtemp(join(tmpdir(), 'craft-ts-contrast-'));
    temporaryDirectories.push(root);
    return createCraftProject({
      directory: workspace === 'nx' ? 'apps/starter' : 'starter',
      rootDir: root,
      workspace,
      mode,
      agents: [],
      i18n: 'none',
      designSystem: 'basic',
      force: true,
    });
  };

  it.each([
    ['standalone', 'plain'],
    ['standalone', 'effect'],
    ['nx', 'plain'],
    ['nx', 'effect'],
  ] as const)(
    'generates a named palette and a hovered axis (%s / %s)',
    async (workspace, mode) => {
      const result = await typedCssStarter(workspace, mode);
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
    const result = await typedCssStarter('standalone', 'plain');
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
    const withTypedCss = await typedCssStarter('standalone', 'plain');
    expect(
      await readFile(join(withTypedCss.directory, 'eslint.config.mjs'), 'utf8'),
    ).toContain('craftRules.configs.typedCss.rules');
  });

  it('writes the dump where style:check looks for it', async () => {
    const result = await typedCssStarter('standalone', 'plain');
    expect(
      await readFile(join(result.directory, 'vite.config.ts'), 'utf8'),
    ).toContain("dumpPath: '.craft/style-graph.json'");
  });

  it('puts style:check in the generated CI', async () => {
    const result = await typedCssStarter('standalone', 'plain');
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
      await readFile(join(result.directory, 'eslint.config.mjs'), 'utf8'),
    ).toContain('craftRules.configs.typedCss.rules');
    expect(existsSync(join(result.directory, 'src/app/ui'))).toBe(false);
    expect(existsSync(join(result.directory, 'src/app/app.style.ts'))).toBe(
      true,
    );
  });

  it('emits an architecture suite that reads the style dump', async () => {
    const result = await typedCssStarter('standalone', 'plain');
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

it.each(['plain', 'effect'] as const)(
  'enables reactive forNode index checks in generated %s apps',
  async (mode) => {
    const result = await createFixture(mode);
    const config = await readFile(
      join(result.directory, 'eslint.config.mjs'),
      'utf8',
    );
    const preset = mode === 'effect' ? 'effect' : 'plainFrontend';
    expect(config).toContain(`craftRules.configs.${preset}.rules`);
    const rules = require('../../eslint-rules/index.cjs');
    expect(rules.configs[preset].rules['craft-ts/no-raw-for-index']).toBe(
      'error',
    );
    const eslint = await localEslint(result.directory);
    const effective = await eslint.calculateConfigForFile('src/app/app.ts');
    expect(
      effective.rules['craft-ts/no-positional-form-binding-in-keyed-row'],
    ).toEqual([2]);
    expect(
      await readFile(
        join(result.directory, '.agents/skills/craft-ts-project/SKILL.md'),
        'utf8',
      ),
    ).toContain('use the same stable ID for forNode track and for writes');
  },
);

it.each(['plain', 'effect'] as const)(
  'requires Craft field bindings for submitted drafts in generated %s apps',
  async (mode) => {
    const result = await createFixture(mode);
    const eslint = await localEslint(result.directory);
    const effective = await eslint.calculateConfigForFile('src/app/app.ts');
    expect(
      effective.rules['craft-ts/require-craft-fields-in-submitted-forms'],
    ).toEqual([2]);
    expect(
      await readFile(
        join(result.directory, '.agents/skills/craft-ts-project/SKILL.md'),
        'utf8',
      ),
    ).toContain('When a form commits a draft on submit');
  },
);

it.each(['plain', 'effect'] as const)(
  'requires generator insertions that never return in generated %s apps',
  async (mode) => {
    const result = await createFixture(mode);
    const config = await readFile(
      join(result.directory, 'eslint.config.mjs'),
      'utf8',
    );
    const preset = mode === 'effect' ? 'effect' : 'plainFrontend';
    expect(config).toContain(`craftRules.configs.${preset}.rules`);
    const rules = require('../../eslint-rules/index.cjs');
    expect(rules.configs[preset].rules['craft-ts/no-insertion-return']).toBe(
      'error',
    );
  },
);

it.each(['plain', 'effect'] as const)(
  'keeps state insertion mutators private in generated %s apps',
  async (mode) => {
    const result = await createFixture(mode);
    const config = await readFile(
      join(result.directory, 'eslint.config.mjs'),
      'utf8',
    );
    const preset = mode === 'effect' ? 'effect' : 'plainFrontend';
    expect(config).toContain(`craftRules.configs.${preset}.rules`);
    const rules = require('../../eslint-rules/index.cjs');
    expect(
      rules.configs[preset].rules['craft-ts/no-external-state-mutator'],
    ).toBe('error');
  },
);

it.each(['plain', 'effect'] as const)(
  'rejects component inputs named like a host property in generated %s apps',
  async (mode) => {
    const result = await createFixture(mode);
    const config = await readFile(
      join(result.directory, 'eslint.config.mjs'),
      'utf8',
    );
    const preset = mode === 'effect' ? 'effect' : 'plainFrontend';
    expect(config).toContain(`craftRules.configs.${preset}.rules`);
    const rules = require('../../eslint-rules/index.cjs');
    expect(
      rules.configs[preset].rules['craft-ts/no-reserved-component-input-name'],
    ).toBe('error');
  },
);

it.each(['plain', 'effect'] as const)(
  'enables explicit Craft state checks in generated %s apps',
  async (mode) => {
    const result = await createFixture(mode);
    const config = await readFile(
      join(result.directory, 'eslint.config.mjs'),
      'utf8',
    );
    const preset = mode === 'effect' ? 'effect' : 'plainFrontend';
    expect(config).toContain(`craftRules.configs.${preset}.rules`);
    const rules = require('../../eslint-rules/index.cjs');
    expect(
      rules.configs[preset].rules['craft-ts/no-implicit-craft-state'],
    ).toBe('error');
  },
);

it.each(['plain', 'effect'] as const)(
  'inherits the Craft reader fallback rule in generated %s apps',
  async (mode) => {
    const result = await createFixture(mode);
    const eslint = await localEslint(result.directory);
    const config = await eslint.calculateConfigForFile('src/app/app.ts');
    expect(config.rules?.['craft-ts/no-yield-star-nullish-fallback']).toEqual([
      2,
    ]);
    expect(
      config.rules?.['craft-ts/prefer-settled-resource-read'],
    ).toBeUndefined();
  },
);

it.each(['plain', 'effect'] as const)(
  'reports nested ternaries but accepts guards and a single ternary in generated %s apps',
  async (mode) => {
    const result = await createFixture(mode);
    const sourcePath = 'src/app/label-example.ts';
    const fixture = join(result.directory, sourcePath);
    // Typed linting builds its program on the first lint, and in single-run
    // mode (CI=true) never rebuilds it: the file must exist before that.
    await writeFile(fixture, `export const label = 'ready';\n`);
    const lint = await localEslint(result.directory);
    const starterReports = await lint.lintFiles(['src/**/*.ts']);
    expect(starterReports.length).toBeGreaterThan(0);
    expect(
      starterReports.flatMap(({ messages }) =>
        messages.filter(
          ({ fatal, ruleId }) => fatal || ruleId === 'no-nested-ternary',
        ),
      ),
    ).toEqual([]);
    async function diagnostics(source: string) {
      await writeFile(fixture, source);
      const [report] = await lint.lintFiles([sourcePath]);
      expect(report.messages.filter((message) => message.fatal)).toEqual([]);
      return report.messages.filter(
        ({ ruleId }) => ruleId === 'no-nested-ternary',
      );
    }
    expect(
      await diagnostics(`
      export const label = (loading: boolean, failed: boolean) =>
        loading ? 'loading' : failed ? 'failed' : 'ready';
    `),
    ).toEqual([expect.objectContaining({ severity: 2 })]);
    expect(
      await diagnostics(`
      export function label(loading: boolean, failed: boolean) {
        if (loading) return 'loading';
        return failed ? 'failed' : 'ready';
      }
    `),
    ).toEqual([]);
    const effective = await lint.calculateConfigForFile(
      'src/app/label-example.spec.ts',
    );
    expect(effective.rules?.['no-nested-ternary']).toBeUndefined();
  },
);

it.each(['plain', 'effect'] as const)(
  'enables lifecycle review and the right frontend boundary in generated %s apps',
  async (mode) => {
    const result = await createFixture(mode);
    const config = await readFile(
      join(result.directory, 'eslint.config.mjs'),
      'utf8',
    );
    const preset = mode === 'effect' ? 'effect' : 'plainFrontend';
    expect(config).toContain(`craftRules.configs.${preset}.rules`);
    const { configs } = require('../../eslint-rules/index.cjs');
    expect(configs[preset].rules).toMatchObject({
      'craft-ts/server-function-client-match': 'error',
      'craft-ts/prefer-insert-state-react-on-mutation': 'error',
      'craft-ts/no-attempt-params-replay': 'error',
      'craft-ts/require-listener-cleanup': 'warn',
      'craft-ts/no-mutation-bound-to-state': 'warn',
      'craft-ts/no-event-started-timer': 'warn',
    });
    expect(configs[preset].rules['craft-ts/no-effect-import-in-frontend']).toBe(
      mode === 'plain' ? 'error' : undefined,
    );
    expect(
      configs.recommended.rules['craft-ts/no-effect-import-in-frontend'],
    ).toBeUndefined();
    expect(config).toContain("'src/server/**/*.ts'");
    expect(config).toContain("'src/**/*.fn-serveur.ts'");
  },
);
