import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { Node, Project, SyntaxKind } from './graph-ast';

const projects: Project[] = [];
const directories: string[] = [];

afterEach(() => {
  for (const project of projects.splice(0)) project.close();
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

function open(options: ConstructorParameters<typeof Project>[0]): Project {
  const project = new Project(options);
  projects.push(project);
  return project;
}

function workspace(files: Record<string, string>): string {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'graph-ast-')));
  directories.push(root);
  for (const [name, text] of Object.entries(files)) {
    writeFileSync(join(root, name), text);
  }
  return root;
}

describe('Project', () => {
  it('gives one wrapper per node, so that nodes compare by identity', () => {
    const file = open({
      files: { '/a.ts': 'export const a = 1;\na;' },
    }).getSourceFileOrThrow('/a.ts');

    const [declaration] = file.getDescendantsOfKind(
      SyntaxKind.VariableDeclaration,
    );
    const use = file.getDescendantsOfKind(SyntaxKind.Identifier).at(-1);
    expect(use?.getSymbol()?.getDeclarations()).toEqual([declaration]);
    expect(use?.getSymbol()?.getDeclarations()[0]).toBe(declaration);
  });

  it('lists shallow directories first, then files by name', () => {
    const paths = open({
      files: {
        '/src/b/z.ts': '',
        '/src/b.ts': '',
        '/src/a/y.ts': '',
        '/src/a.ts': '',
      },
    })
      .getSourceFiles()
      .map((file) => file.getFilePath());

    expect(paths).toEqual([
      '/src/a.ts',
      '/src/b.ts',
      '/src/a/y.ts',
      '/src/b/z.ts',
    ]);
  });

  it('adds files, then goes back to those of the tsconfig', () => {
    const root = workspace({
      'tsconfig.json': '{"files":["a.ts"],"compilerOptions":{"types":[]}}',
      'a.ts': 'export const a = 1;',
      'a.spec.ts': "import { a } from './a';\na;",
    });
    const project = open({ tsConfigFilePath: join(root, 'tsconfig.json') });
    const a = project.getSourceFileOrThrow(join(root, 'a.ts'));

    project.addSourceFiles([join(root, 'a.spec.ts')]);
    const spec = project.getSourceFileOrThrow(join(root, 'a.spec.ts'));
    const use = spec.getDescendantsOfKind(SyntaxKind.Identifier).at(-1);
    const [declaration] =
      use?.getSymbol()?.getAliasedSymbol()?.getDeclarations() ?? [];
    expect(Node.isVariableDeclaration(declaration)).toBe(true);
    expect(declaration?.getSourceFile()).toBe(a);

    project.removeAddedSourceFiles();
    expect(project.getSourceFiles()).toEqual([a]);
  });

  it('reports every file the compiler reads, the tsconfig included', () => {
    const root = workspace({
      'tsconfig.json': '{"extends":"./base.json","files":["a.ts"]}',
      'base.json': '{"compilerOptions":{"types":[]}}',
      'a.ts': 'export const a = 1;',
    });
    const read: string[] = [];
    open({
      tsConfigFilePath: join(root, 'tsconfig.json'),
      observer: { read: (path) => void read.push(path), link: () => undefined },
    });

    expect(read).toEqual(
      expect.arrayContaining(
        ['tsconfig.json', 'base.json', 'a.ts'].map((name) => join(root, name)),
      ),
    );
  });

  it('keeps text and syntax readable once closed', () => {
    const project = open({ files: { '/a.ts': 'f(1);' } });
    const file = project.getSourceFileOrThrow('/a.ts');
    project.close();
    project.close();

    expect(
      file.getDescendantsOfKind(SyntaxKind.CallExpression)[0]?.getText(),
    ).toBe('f(1)');
  });

  it('starts a JSDoc after the ordinary comments above it', () => {
    const file = open({
      files: {
        '/a.ts': '// WHY: local\n/** Typed by the user. */\nconst a = 1;',
      },
    }).getSourceFileOrThrow('/a.ts');
    const [statement] = file.getDescendantsOfKind(SyntaxKind.VariableStatement);

    expect(statement?.getJsDocs()[0]?.getText()).toBe(
      '/** Typed by the user. */',
    );
    expect(statement?.getJsDocs()[0]?.getDescription()).toBe(
      'Typed by the user.',
    );
  });
});
