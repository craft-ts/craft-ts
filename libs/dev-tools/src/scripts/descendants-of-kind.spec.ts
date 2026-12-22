import { Project, SyntaxKind } from 'ts-morph';
import { describe, expect, it } from 'vitest';
import { descendantsOfKind } from './descendants-of-kind';

const sourceFileOf = (text: string) =>
  new Project({ useInMemoryFileSystem: true }).createSourceFile('a.ts', text);

const textsIn = (sourceFile: ReturnType<typeof sourceFileOf>) =>
  descendantsOfKind(sourceFile, SyntaxKind.CallExpression).map((call) =>
    call.getText(),
  );

describe('descendantsOfKind', () => {
  it('returns what getDescendantsOfKind returns, walked once per node and kind', () => {
    const sourceFile = sourceFileOf('a(b()); const c = () => d;');

    for (const kind of [SyntaxKind.CallExpression, SyntaxKind.Identifier]) {
      expect(descendantsOfKind(sourceFile, kind)).toEqual(
        sourceFile.getDescendantsOfKind(kind),
      );
      expect(descendantsOfKind(sourceFile, kind)).toBe(
        descendantsOfKind(sourceFile, kind),
      );
    }
  });

  it('sees the edits made to the file since the last walk', () => {
    const sourceFile = sourceFileOf('a();');
    expect(textsIn(sourceFile)).toEqual(['a()']);

    sourceFile.addStatements('b();');
    expect(textsIn(sourceFile)).toEqual(['a()', 'b()']);

    descendantsOfKind(sourceFile, SyntaxKind.CallExpression)[0].replaceWithText(
      'c()',
    );
    expect(textsIn(sourceFile)).toEqual(['c()', 'b()']);
  });
});
