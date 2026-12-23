import { describe, expect, it } from 'vitest';
import { descendantsOfKind } from './descendants-of-kind';
import { Project, SyntaxKind } from './graph-ast';

const sourceFileOf = (text: string) =>
  new Project({ files: { '/a.ts': text } }).getSourceFileOrThrow('/a.ts');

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
});
