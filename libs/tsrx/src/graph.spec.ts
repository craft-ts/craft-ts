import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// Le graphe lit les sources du dépôt, comme `tools/measure-graph.mjs`. Aucune
// dépendance inverse : `dev-tools` ne connaît ni ce paquet ni `@tsrx/core`.
// oxlint-disable @nx/enforce-module-boundaries
import {
  analyzeDependencyGraph,
  type AnalyzeDependencyGraphOptions,
} from '../../dev-tools/src/scripts/dependency-graph';
import { runArchitectureCheck } from '../../dev-tools/src/bin/craft-architecture-check';
import { assertReadableTsrx } from '../../dev-tools/src/scripts/unreadable-tsrx';
import { loadDependencyGraphForCommand } from '../../dev-tools/src/scripts/dependency-graph-cache';
import { Project } from '../../dev-tools/src/scripts/graph-ast';

const workspace = join(import.meta.dirname, '../../..');
let folder: string;

const page = `import { craftComponent } from '@craft-ts/component';

// Une ligne de commentaire.
export const fixturePage = craftComponent('fixturePage', {}, () => (
  <section node="panel">
    <button node="go">Go</button>
  </section>
));
`;

const consumer = `import { fixturePage } from './page.tsrx';

export const used = fixturePage;
`;

const write = (name: string, text: string) =>
  writeFileSync(join(folder, name), text);

const config = (mappers: boolean, compiler = '@craft-ts/tsrx') =>
  write(
    'tsconfig.json',
    JSON.stringify({
      extends: '../tsconfig.json',
      ...(mappers
        ? {
            contentMappers: [
              { package: '@tsrx/content-mapper', extensions: ['.tsrx'] },
            ],
            tsrx: { compiler },
          }
        : {}),
      compilerOptions: { types: [], skipLibCheck: true },
      files: [],
      include: ['*.ts', ...(mappers ? ['*.tsrx'] : [])],
      exclude: ['*.spec.ts'],
    }),
  );

const options = (
  extra: Partial<AnalyzeDependencyGraphOptions> = {},
): AnalyzeDependencyGraphOptions => ({
  rootDir: workspace,
  tsConfigFilePath: join(folder, 'tsconfig.json'),
  runExternalCode: true,
  ...extra,
});

const pageNode = (graph: ReturnType<typeof analyzeDependencyGraph>) =>
  graph.nodes.find(
    (node) => node.kind === 'component' && node.label === 'fixturePage',
  );

beforeEach(() => {
  // Sous `apps/demo` : le mappeur et le compilateur s'y résolvent.
  folder = mkdtempSync(join(workspace, 'apps/demo/tmp-tsrx-graph-'));
  config(true);
  write('page.tsrx', page);
  write('consumer.ts', consumer);
});

afterEach(() => rmSync(folder, { recursive: true, force: true }));

describe('graphe des fichiers .tsrx', () => {
  it('donne le composant, à sa ligne dans le .tsrx', () => {
    const graph = analyzeDependencyGraph(options());

    expect(pageNode(graph)).toMatchObject({
      filePath: join(folder, 'page.tsrx'),
      line: 4,
      endLine: 8,
    });
    expect(graph.diagnostics ?? []).not.toContainEqual(
      expect.objectContaining({ code: 'unreadable-source' }),
    );
  });

  it.each([
    ['une erreur de syntaxe', '<div>', /closing tag/],
    ['une syntaxe refusée', '<style>.a{}</style>', /style/],
    ['un nom manquant après un point', '<p>{window.}</p>', /après `.`/],
  ])('signale %s, avec le fichier', (_label, markup, message) => {
    write('page.tsrx', page.replace('<button node="go">Go</button>', markup));

    const graph = analyzeDependencyGraph(options());

    expect(graph.diagnostics).toContainEqual(
      expect.objectContaining({
        code: 'unreadable-source',
        message: expect.stringMatching(message),
        proof: expect.objectContaining({
          filePath: join(folder, 'page.tsrx'),
        }),
      }),
    );
  });

  it('signale un .tsrx non lu faute de runExternalCode', () => {
    const graph = analyzeDependencyGraph(options({ runExternalCode: false }));

    expect(graph.diagnostics).toContainEqual(
      expect.objectContaining({
        code: 'unreadable-source',
        message: expect.stringContaining('--runExternalCode'),
      }),
    );
  });

  it('signale un import .tsrx quand aucun mappeur n’est déclaré', () => {
    config(false);

    const graph = analyzeDependencyGraph(options());

    expect(graph.diagnostics).toContainEqual(
      expect.objectContaining({
        code: 'unreadable-source',
        message: expect.stringContaining('./page.tsrx'),
        proof: { filePath: join(folder, 'consumer.ts'), line: 1 },
      }),
    );
  });

  it('lit les exports et les symboles d’un .tsrx', () => {
    const project = new Project({
      tsConfigFilePath: join(folder, 'tsconfig.json'),
      runExternalCode: true,
    });
    try {
      const file = project.getSourceFileOrThrow(join(folder, 'page.tsrx'));

      expect([...file.getExportedDeclarations().keys()]).toEqual([
        'fixturePage',
      ]);
      const [declaration] =
        file.getExportedDeclarations().get('fixturePage') ?? [];
      expect(declaration?.getSymbol()?.getName()).toBe('fixturePage');
    } finally {
      project.close();
    }
  });

  it('garde les .tsrx quand des specs sont ajoutées au programme', () => {
    write('page.spec.ts', consumer);
    const project = new Project({
      tsConfigFilePath: join(folder, 'tsconfig.json'),
      runExternalCode: true,
    });
    try {
      project.addSourceFiles([join(folder, 'page.spec.ts')]);
      const spec = project.getSourceFileOrThrow(join(folder, 'page.spec.ts'));

      const [imported] = spec.getReferencedSourceFiles();
      expect(imported?.getFilePath()).toBe(join(folder, 'page.tsrx'));
      expect(imported?.getFullText()).toContain('craftComponent');
    } finally {
      project.close();
    }
  });

  it('invalide le cache quand le compilateur place autrement le même code', async () => {
    // Un compilateur de l’application, mis à jour sans que ses sources passent
    // par le programme : même code compilé, autres positions.
    const compiler = join(folder, 'node_modules/moved-compiler');
    mkdirSync(compiler, { recursive: true });
    write(
      'node_modules/moved-compiler/package.json',
      JSON.stringify({ name: 'moved-compiler', main: 'index.cjs' }),
    );
    const release = (kept: string) =>
      write(
        'node_modules/moved-compiler/index.cjs',
        `const real = require(${JSON.stringify(join(import.meta.dirname, 'index.ts'))});
exports.compile_to_volar_mappings = (source, filename) => {
  const result = real.compile_to_volar_mappings(source, filename);
  return { ...result, mappings: result.mappings${kept} };
};
`,
      );
    release('');
    config(true, 'moved-compiler');
    write('page.tsrx', `export const fixturePage = 1;\n`);
    const cacheDirectory = mkdtempSync(join(tmpdir(), 'craft-tsrx-cache-'));
    const load = () =>
      loadDependencyGraphForCommand(options(), { cacheDirectory });
    try {
      expect((await load()).cache).toBe('miss');
      expect((await load()).cache).toBe('hit');

      release('.slice(1)');

      expect((await load()).cache).toBe('miss');
    } finally {
      rmSync(cacheDirectory, { recursive: true, force: true });
    }
  });
});

describe('commandes devant un .tsrx illisible', () => {
  const check = (runExternalCode: boolean) =>
    runArchitectureCheck({
      rootDir: workspace,
      tsConfigFilePath: join(folder, 'tsconfig.json'),
      target: 'development',
      ...(runExternalCode ? { runExternalCode } : {}),
    });

  it('échoue sans l’option, en nommant le fichier et l’option', () => {
    expect(() => check(false)).toThrow(/page\.tsrx[\s\S]*--runExternalCode/);
  });

  it('échoue sans mappeur, en nommant l’import et l’option', () => {
    config(false);

    expect(() => check(false)).toThrow(
      /\.\/page\.tsrx[\s\S]*--runExternalCode/,
    );
  });

  it('échoue quand le fichier ne compile pas', () => {
    write('page.tsrx', 'export default <style />;\n');

    expect(() => check(true)).toThrow(/page\.tsrx:1 /);
  });

  it('laisse passer un projet sans .tsrx, mappeur déclaré ou non', () => {
    rmSync(join(folder, 'page.tsrx'));
    write('consumer.ts', 'export const used = 1;\n');

    const graph = analyzeDependencyGraph(options({ runExternalCode: false }));

    expect(() => assertReadableTsrx(graph)).not.toThrow();
  });
});
