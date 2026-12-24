import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { runArchitectureMigration } from './migrate-architecture';
import { runMigration } from '../migrate';

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

async function fixture(files: Record<string, string>): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'craft-architecture-'));
  temporaryDirectories.push(root);
  await Promise.all(
    Object.entries(files).map(async ([path, contents]) => {
      const fullPath = join(root, path);
      await mkdir(dirname(fullPath), { recursive: true });
      await writeFile(fullPath, contents, 'utf8');
    }),
  );
  return root;
}

function cliAppFiles(): Record<string, string> {
  return {
    'package.json': JSON.stringify({
      name: 'my-app',
      scripts: { test: 'ng test' },
    }),
    'tsconfig.json': JSON.stringify({
      compilerOptions: { strict: true },
      files: [],
      include: [],
      references: [{ path: './tsconfig.app.json' }],
    }),
    'tsconfig.app.json': JSON.stringify({
      extends: './tsconfig.json',
      files: ['src/main.ts'],
    }),
    'src/main.ts': 'export const app = true;\n',
  };
}

describe('architecture migration', () => {
  it('writes the baseline architecture suite into an Angular CLI app on --write', async () => {
    const root = await fixture(cliAppFiles());

    const result = await runArchitectureMigration({
      tsConfigFilePath: join(root, 'tsconfig.app.json'),
      rootDir: join(root, 'src'),
      write: true,
      log: () => undefined,
    });

    expect(result.exitCode).toBe(0);
    expect(existsSync(join(root, 'architecture/load-graph.ts'))).toBe(true);
    expect(existsSync(join(root, 'architecture/catalog.ts'))).toBe(true);
    expect(
      existsSync(join(root, 'architecture/rules/craft-unique.spec.ts')),
    ).toBe(true);
    expect(
      existsSync(join(root, 'architecture/rules/http-endpoint-unique.spec.ts')),
    ).toBe(true);
    expect(
      existsSync(join(root, 'architecture/rules/craft-computed-pure.spec.ts')),
    ).toBe(true);
    expect(
      existsSync(
        join(root, 'architecture/rules/primitive-method-usage.spec.ts'),
      ),
    ).toBe(true);
    expect(
      existsSync(
        join(root, 'architecture/rules/no-unused-primitive-method.spec.ts'),
      ),
    ).toBe(true);
    expect(
      existsSync(join(root, 'architecture/rules/no-dependency-cycles.spec.ts')),
    ).toBe(true);
    expect(
      existsSync(join(root, 'architecture/rules/route-di-proofs.spec.ts')),
    ).toBe(true);
    expect(
      await readFile(
        join(root, 'architecture/rules/lazy-route-imports.spec.ts'),
        'utf8',
      ),
    ).toContain("entryPoints: ['src/main.ts']");
    expect(
      existsSync(join(root, 'architecture/rules/mutation-react-on.spec.ts')),
    ).toBe(true);
    expect(
      existsSync(
        join(root, 'architecture/rules/resource-params-query-state.spec.ts'),
      ),
    ).toBe(true);
    expect(
      existsSync(
        join(root, 'architecture/rules/persisted-primitive-unique.spec.ts'),
      ),
    ).toBe(true);
    expect(
      existsSync(join(root, 'architecture/rules/insert-select-unique.spec.ts')),
    ).toBe(true);
    expect(
      existsSync(
        join(root, 'architecture/rules/craft-effect-no-network.spec.ts'),
      ),
    ).toBe(true);
    expect(
      existsSync(
        join(
          root,
          'architecture/rules/craft-effect-no-imperative-sync.spec.ts',
        ),
      ),
    ).toBe(true);
    expect(
      existsSync(
        join(root, 'architecture/rules/interactive-element-named.spec.ts'),
      ),
    ).toBe(true);
    expect(existsSync(join(root, 'architecture/architecture.spec.ts'))).toBe(
      true,
    );
    expect(existsSync(join(root, 'tsconfig.graph.json'))).toBe(true);
    expect(existsSync(join(root, 'tsconfig.architecture.json'))).toBe(true);
    expect(existsSync(join(root, 'vitest.architecture.config.ts'))).toBe(true);
    expect(
      JSON.parse(await readFile(join(root, 'tsconfig.graph.json'), 'utf8'))
        .files,
    ).toEqual([]);

    const packageJson = JSON.parse(
      await readFile(join(root, 'package.json'), 'utf8'),
    ) as { scripts: Record<string, string> };
    expect(packageJson.scripts['architecture']).toBe(
      'vitest run --config vitest.architecture.config.ts',
    );

    const loadGraph = await readFile(
      join(root, 'architecture/load-graph.ts'),
      'utf8',
    );
    expect(loadGraph).toContain(
      'export async function loadArchitectureGraph()',
    );
    expect(loadGraph).toContain("tsConfigFilePath: 'tsconfig.graph.json'");
    expect(loadGraph).not.toContain('nxViteTsPaths');
    // No @craft-ts/style in the project: nothing to evaluate, no dump.
    expect(loadGraph).not.toContain('loadStyleDump');

    const spec = await readFile(
      join(root, 'architecture/architecture.spec.ts'),
      'utf8',
    );
    expect(spec).toContain(
      'assertArchitecture(graph.graph, { waivers: architectureWaiverList })',
    );
    expect(
      await readFile(join(root, 'architecture/waivers.ts'), 'utf8'),
    ).toContain('defineArchitectureWaivers(');

    const vitestConfig = await readFile(
      join(root, 'vitest.architecture.config.ts'),
      'utf8',
    );
    expect(vitestConfig).not.toContain('nxViteTsPaths');
    expect(vitestConfig).toContain("include: ['architecture/**/*.spec.ts']");
  });

  it('does not write files on dry-run and reports the planned paths', async () => {
    const root = await fixture(cliAppFiles());

    const result = await runArchitectureMigration({
      tsConfigFilePath: join(root, 'tsconfig.app.json'),
      rootDir: join(root, 'src'),
      write: false,
      log: () => undefined,
    });

    expect(result.exitCode).toBe(0);
    expect(existsSync(join(root, 'architecture/load-graph.ts'))).toBe(false);
    expect(
      result.changedFiles.some((file) =>
        file.endsWith(join('architecture', 'load-graph.ts')),
      ),
    ).toBe(true);
  });

  it('overwrites an existing architecture scaffold on --write', async () => {
    const root = await fixture({
      ...cliAppFiles(),
      'architecture/architecture.spec.ts': 'export const keep = false;\n',
    });

    await runArchitectureMigration({
      tsConfigFilePath: join(root, 'tsconfig.app.json'),
      rootDir: join(root, 'src'),
      write: true,
      log: () => undefined,
    });

    const spec = await readFile(
      join(root, 'architecture/architecture.spec.ts'),
      'utf8',
    );
    expect(spec).toContain('loadArchitectureGraph');
    expect(spec).not.toContain('export const keep = false');
  });

  it('patches Nx project.json and enables native tsconfig paths in the Vitest config', async () => {
    const root = await fixture({
      'nx.json': '{}',
      'project.json': JSON.stringify({
        name: 'shop',
        targets: {
          build: { executor: '@angular/build:application' },
        },
      }),
      'tsconfig.json': JSON.stringify({
        compilerOptions: { strict: true },
        files: [],
        include: [],
        references: [{ path: './tsconfig.app.json' }],
      }),
      'tsconfig.app.json': JSON.stringify({
        extends: './tsconfig.json',
        files: ['src/main.ts'],
      }),
      'src/main.ts': 'export const app = true;\n',
    });

    await runArchitectureMigration({
      tsConfigFilePath: join(root, 'tsconfig.app.json'),
      rootDir: join(root, 'src'),
      write: true,
      log: () => undefined,
    });

    const project = JSON.parse(
      await readFile(join(root, 'project.json'), 'utf8'),
    ) as {
      targets: Record<string, { options?: { command?: string; cwd?: string } }>;
    };
    expect(project.targets['architecture']?.options?.command).toBe(
      'npx vitest run --config vitest.architecture.config.ts',
    );
    expect(
      project.targets['typecheck-architecture']?.options?.command,
    ).toContain('tsconfig.architecture.json');

    const vitestConfig = await readFile(
      join(root, 'vitest.architecture.config.ts'),
      'utf8',
    );
    expect(vitestConfig).toContain('tsconfigPaths: true');
    expect(vitestConfig).toContain('shop-architecture');
    expect(existsSync(join(root, 'package.json'))).toBe(false);
  });

  it('fails --check when the suite is missing and passes after --write', async () => {
    const root = await fixture(cliAppFiles());

    const missing = await runArchitectureMigration({
      tsConfigFilePath: join(root, 'tsconfig.app.json'),
      rootDir: join(root, 'src'),
      check: true,
      log: () => undefined,
    });
    expect(missing.exitCode).toBe(1);
    expect(existsSync(join(root, 'architecture/load-graph.ts'))).toBe(false);

    const written = await runArchitectureMigration({
      tsConfigFilePath: join(root, 'tsconfig.app.json'),
      rootDir: join(root, 'src'),
      write: true,
      check: true,
      log: () => undefined,
    });
    expect(written.exitCode).toBe(0);

    const checked = await runArchitectureMigration({
      tsConfigFilePath: join(root, 'tsconfig.app.json'),
      rootDir: join(root, 'src'),
      check: true,
      log: () => undefined,
    });
    expect(checked.exitCode).toBe(0);
  });

  it('keeps --check green when architecture.spec.ts has app-specific lookups', async () => {
    const root = await fixture(cliAppFiles());

    await runArchitectureMigration({
      tsConfigFilePath: join(root, 'tsconfig.app.json'),
      rootDir: join(root, 'src'),
      write: true,
      log: () => undefined,
    });
    await writeFile(
      join(root, 'architecture/architecture.spec.ts'),
      `import { beforeAll, describe, expect, it } from 'vitest';
import { loadArchitectureGraph } from './load-graph';

describe('architecture', () => {
  let graph: Awaited<ReturnType<typeof loadArchitectureGraph>>;
  beforeAll(async () => {
    graph = await loadArchitectureGraph();
  }, 180_000);
  it('indexes a feature route', () => {
    expect(graph.graph.nodes.length).toBeGreaterThanOrEqual(0);
  });
});
`,
      'utf8',
    );

    const checked = await runArchitectureMigration({
      tsConfigFilePath: join(root, 'tsconfig.app.json'),
      rootDir: join(root, 'src'),
      check: true,
      log: () => undefined,
    });
    expect(checked.exitCode).toBe(0);
  });

  it('merges the style dump when the project styles with @craft-ts/style', async () => {
    const files = cliAppFiles();
    const root = await fixture({
      ...files,
      'package.json': JSON.stringify({
        name: 'my-app',
        dependencies: { '@craft-ts/style': '^0.8.7' },
      }),
    });

    await runArchitectureMigration({
      tsConfigFilePath: join(root, 'tsconfig.app.json'),
      rootDir: join(root, 'src'),
      write: true,
      log: () => undefined,
    });

    const loadGraph = await readFile(
      join(root, 'architecture/load-graph.ts'),
      'utf8',
    );
    expect(loadGraph).toContain(
      "import { loadStyleDump } from '@craft-ts/style/vite'",
    );
    expect(loadGraph).toContain('mergeStyleDump(graph, styleDump)');
    expect(loadGraph).toContain("resolve(import.meta.dirname, '../src')");
  });

  it('never overwrites the waivers a project wrote', async () => {
    const root = await fixture(cliAppFiles());
    const options = {
      tsConfigFilePath: join(root, 'tsconfig.app.json'),
      rootDir: join(root, 'src'),
      write: true,
      log: () => undefined,
    };

    await runArchitectureMigration(options);
    const waivers = join(root, 'architecture/waivers.ts');
    await writeFile(waivers, '// reasoned bypasses\n', 'utf8');
    await runArchitectureMigration(options);

    expect(await readFile(waivers, 'utf8')).toBe('// reasoned bypasses\n');
    const checked = await runArchitectureMigration({
      ...options,
      write: false,
      check: true,
    });
    expect(checked.exitCode).toBe(0);
  });

  it('adds a tsconfig.architecture.json project reference', async () => {
    const root = await fixture(cliAppFiles());

    await runArchitectureMigration({
      tsConfigFilePath: join(root, 'tsconfig.app.json'),
      rootDir: join(root, 'src'),
      write: true,
      log: () => undefined,
    });

    const tsconfig = JSON.parse(
      await readFile(join(root, 'tsconfig.json'), 'utf8'),
    ) as { references?: { path: string }[] };
    expect(tsconfig.references).toEqual(
      expect.arrayContaining([{ path: './tsconfig.architecture.json' }]),
    );
  });

  it('leaves a tsconfig.json without references byte for byte', async () => {
    const original = '{ "compilerOptions": {"strict": true} }';
    const root = await fixture({ ...cliAppFiles(), 'tsconfig.json': original });

    await runArchitectureMigration({
      tsConfigFilePath: join(root, 'tsconfig.app.json'),
      rootDir: join(root, 'src'),
      write: true,
      log: () => undefined,
    });

    expect(await readFile(join(root, 'tsconfig.json'), 'utf8')).toBe(original);
    const architecture = JSON.parse(
      await readFile(join(root, 'tsconfig.architecture.json'), 'utf8'),
    ) as { compilerOptions: { composite?: boolean } };
    expect(architecture.compilerOptions.composite).toBeUndefined();
  });

  it.each([
    [
      '{\n    "files": [],\n    "references": [\n        { "path": "./tsconfig.app.json" }\n    ]\n}',
      '{\n    "files": [],\n    "references": [\n        { "path": "./tsconfig.app.json" },\n        { "path": "./tsconfig.architecture.json" }\n    ]\n}',
    ],
    [
      '{"files":[],"references":[]}\n',
      '{"files":[],"references":[{ "path": "./tsconfig.architecture.json" }]}\n',
    ],
  ])(
    'adds the reference without reformatting the tsconfig (%#)',
    async (original, expected) => {
      const root = await fixture({
        ...cliAppFiles(),
        'tsconfig.json': original,
      });

      await runArchitectureMigration({
        tsConfigFilePath: join(root, 'tsconfig.app.json'),
        rootDir: join(root, 'src'),
        write: true,
        log: () => undefined,
      });

      expect(await readFile(join(root, 'tsconfig.json'), 'utf8')).toBe(
        expected,
      );
    },
  );

  it('keeps tsc -b free of project reference errors', async () => {
    const root = await fixture({
      ...cliAppFiles(),
      // A root that compiles files of its own: tsc then checks its references.
      'tsconfig.json': JSON.stringify({
        compilerOptions: { strict: true, noEmit: true },
        include: ['src'],
        references: [],
      }),
      'tsconfig.app.json': JSON.stringify({
        extends: './tsconfig.json',
        files: ['src/main.ts'],
      }),
      // tsc checks the references only once every project compiles, and the
      // fixture installs no package: stand in for all of them.
      'node_modules/@types/node/index.d.ts':
        "declare module '*';\ninterface ImportMeta { dirname: string }\n",
      'node_modules/vitest/globals.d.ts': '',
    });
    await runArchitectureMigration({
      tsConfigFilePath: join(root, 'tsconfig.app.json'),
      rootDir: join(root, 'src'),
      write: true,
      log: () => undefined,
    });

    // The fixture installs no package: only the reference errors matter here.
    const { stdout } = spawnSync(
      process.execPath,
      [
        resolve(import.meta.dirname, '../../../../../tools/tsc.mjs'),
        '-b',
        '--pretty',
        'false',
      ],
      { cwd: root, encoding: 'utf8' },
    );

    expect(stdout).toBe('');
    expect(existsSync(join(root, 'architecture/catalog.js'))).toBe(false);
    expect(existsSync(join(root, 'architecture/catalog.d.ts'))).toBe(false);
  }, 60_000);

  it('ignores the generated catalog in the Oxlint config', async () => {
    const root = await fixture({
      ...cliAppFiles(),
      'oxlint.config.mts': `export default {
  overrides: [{ files: ['**/*.ts'], rules: {} }],
};
`,
    });

    await runArchitectureMigration({
      tsConfigFilePath: join(root, 'tsconfig.app.json'),
      rootDir: join(root, 'src'),
      write: true,
      log: () => undefined,
    });

    const oxlint = await readFile(join(root, 'oxlint.config.mts'), 'utf8');
    expect(oxlint).toContain('architecture/catalog.ts');

    await runArchitectureMigration({
      tsConfigFilePath: join(root, 'tsconfig.app.json'),
      rootDir: join(root, 'src'),
      write: true,
      log: () => undefined,
    });
    const second = await readFile(join(root, 'oxlint.config.mts'), 'utf8');
    expect(second.split('architecture/catalog.ts').length).toBe(2);
  });

  it.each([
    ['its source directory', 'apps/x/src'],
    ['the workspace root', '.'],
  ])(
    'writes workspace-relative paths for a nested app, given %s',
    async (_name, rootDir) => {
      const root = await fixture({
        'nx.json': '{}',
        'apps/x/project.json': JSON.stringify({ name: 'x', targets: {} }),
        'apps/x/tsconfig.app.json': JSON.stringify({ files: ['src/main.ts'] }),
        'apps/x/src/main.ts': 'export const app = true;\n',
      });

      await runArchitectureMigration({
        tsConfigFilePath: join(root, 'apps/x/tsconfig.app.json'),
        rootDir: join(root, rootDir),
        write: true,
        log: () => undefined,
      });

      const spec = await readFile(
        join(root, 'apps/x/architecture/rules/lazy-route-imports.spec.ts'),
        'utf8',
      );
      expect(spec).toContain("entryPoints: ['apps/x/src/main.ts']");
      const graph = await readFile(
        join(root, 'apps/x/tsconfig.graph.json'),
        'utf8',
      );
      expect(JSON.parse(graph).include).toEqual(['src/**/*.ts']);
    },
  );

  it('says how --project is resolved when the tsconfig is missing', async () => {
    const root = await fixture(cliAppFiles());

    await expect(
      runArchitectureMigration({
        tsConfigFilePath: join(root, 'apps/x/tsconfig.app.json'),
        log: () => undefined,
      }),
    ).rejects.toThrow('--project is resolved from the current directory');
  });

  it('points the Nx suite at the workspace root from a nested app', async () => {
    const root = await fixture({
      'nx.json': '{}',
      'apps/shop/project.json': JSON.stringify({
        name: 'shop',
        targets: { build: { executor: '@angular/build:application' } },
      }),
      'apps/shop/tsconfig.json': JSON.stringify({
        compilerOptions: { strict: true },
        files: [],
        include: [],
        references: [{ path: './tsconfig.app.json' }],
      }),
      'apps/shop/tsconfig.app.json': JSON.stringify({
        extends: './tsconfig.json',
        files: ['src/main.ts'],
      }),
      'apps/shop/src/main.ts': 'export const app = true;\n',
    });

    await runArchitectureMigration({
      tsConfigFilePath: join(root, 'apps/shop/tsconfig.app.json'),
      rootDir: join(root, 'apps/shop/src'),
      write: true,
      log: () => undefined,
    });

    const loadGraph = await readFile(
      join(root, 'apps/shop/architecture/load-graph.ts'),
      'utf8',
    );
    expect(loadGraph).toContain("resolve(import.meta.dirname, '../../..')");
    expect(loadGraph).toContain(
      "tsConfigFilePath: 'apps/shop/tsconfig.graph.json'",
    );

    const project = JSON.parse(
      await readFile(join(root, 'apps/shop/project.json'), 'utf8'),
    ) as { targets: { architecture: { options: { cwd: string } } } };
    expect(project.targets.architecture.options.cwd).toBe('apps/shop');
  });

  it('adds an architecture script on the workspace package.json for a nested Angular CLI app', async () => {
    const root = await fixture({
      'package.json': JSON.stringify({
        name: 'workspace',
        scripts: { test: 'ng test' },
      }),
      'angular.json': '{}',
      'projects/my-app/tsconfig.json': JSON.stringify({
        compilerOptions: { strict: true },
        files: [],
        include: [],
        references: [{ path: './tsconfig.app.json' }],
      }),
      'projects/my-app/tsconfig.app.json': JSON.stringify({
        extends: './tsconfig.json',
        files: ['src/main.ts'],
      }),
      'projects/my-app/src/main.ts': 'export const app = true;\n',
    });

    await runArchitectureMigration({
      tsConfigFilePath: join(root, 'projects/my-app/tsconfig.app.json'),
      rootDir: join(root, 'projects/my-app/src'),
      write: true,
      log: () => undefined,
    });

    const pkg = JSON.parse(
      await readFile(join(root, 'package.json'), 'utf8'),
    ) as { scripts: Record<string, string> };
    expect(pkg.scripts['architecture']).toBe(
      'vitest run --config projects/my-app/vitest.architecture.config.ts',
    );
    expect(pkg.scripts['typecheck-architecture']).toBe(
      'tsc -p projects/my-app/tsconfig.architecture.json --noEmit --pretty false',
    );
  });

  it('runs as the last craft-migrate step', async () => {
    const root = await fixture(cliAppFiles());

    const result = await runMigration({
      tsConfigFilePath: join(root, 'tsconfig.app.json'),
      rootDir: join(root, 'src'),
      write: true,
      oxlint: false,
      log: () => undefined,
    });

    expect(result.architecture.exitCode).toBe(0);
    expect(existsSync(join(root, 'architecture/load-graph.ts'))).toBe(true);
    expect(
      result.changedFiles.some((file) => file.includes('architecture')),
    ).toBe(true);
  });
});
