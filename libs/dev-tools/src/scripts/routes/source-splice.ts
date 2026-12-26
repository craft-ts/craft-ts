/**
 * Edits that add text to a file the user wrote, and leave every existing line
 * as it is. Formatting the whole file, or letting ts-morph rewrite a node,
 * would impose its own indentation and quotes on code we did not write.
 *
 * Each edit makes ts-morph forget the nodes read before it: read them again.
 */
import {
  ArrayLiteralExpression,
  NewLineKind,
  Node,
  SourceFile,
  TypeAliasDeclaration,
} from 'ts-morph';

export type SourceStyle = {
  readonly eol: string;
  readonly quote: "'" | '"';
  readonly semicolon: ';' | '';
  /** One level of indentation. */
  readonly indent: string;
};

export function sourceStyle(sourceFile: SourceFile): SourceStyle {
  const text = sourceFile.getFullText();
  const imports = sourceFile.getImportDeclarations();
  const doubleQuoted = imports.filter((declaration) =>
    declaration.getModuleSpecifier().getText().startsWith('"'),
  ).length;
  const indents = [...text.matchAll(/^([ \t]+)(?=[^ \t\r\n*])/gm)]
    .map((match) => match[1])
    .sort((left, right) => left.length - right.length);
  return {
    eol: text.includes('\r\n') ? '\r\n' : '\n',
    quote: doubleQuoted * 2 > imports.length ? '"' : "'",
    semicolon:
      imports.length === 0 ||
      imports.some((declaration) => declaration.getText().endsWith(';'))
        ? ';'
        : '',
    indent: indents[0] ?? '  ',
  };
}

/**
 * The style to write in, once ts-morph is told the line break of the file: it
 * rewrites those of the inserted text with its own.
 */
function editStyle(sourceFile: SourceFile): SourceStyle {
  const style = sourceStyle(sourceFile);
  sourceFile.getProject().manipulationSettings.set({
    newLineKind:
      style.eol === '\r\n'
        ? NewLineKind.CarriageReturnLineFeed
        : NewLineKind.LineFeed,
  });
  return style;
}

export function quoted(value: string, { quote }: SourceStyle): string {
  return `${quote}${value.replaceAll('\\', '\\\\').replaceAll(quote, `\\${quote}`)}${quote}`;
}

/**
 * Adds an element to an array. `element` is written without indentation of its
 * own: the one of its siblings is put before each of its lines. It goes at the
 * end, or before the element `before` with the comments written above it.
 */
export function insertArrayElement(
  sourceFile: SourceFile,
  array: ArrayLiteralExpression,
  element: string,
  before?: Node,
): void {
  insertInList(sourceFile, {
    open: array.getStart(),
    close: array.getEnd() - 1,
    items: array.getElements(),
    item: element,
    before,
  });
}

export function addNamedImport(
  sourceFile: SourceFile,
  {
    name,
    isTypeOnly,
    moduleSpecifier,
  }: { name: string; isTypeOnly: boolean; moduleSpecifier: string },
): void {
  const style = editStyle(sourceFile);
  const declarations = sourceFile.getImportDeclarations();
  const target = declarations.find(
    (declaration) =>
      declaration.getModuleSpecifierValue() === moduleSpecifier &&
      declaration.getNamedImports().length > 0 &&
      (isTypeOnly || !declaration.isTypeOnly()),
  );
  const bindings = target?.getImportClause()?.getNamedBindings();
  if (target && bindings) {
    insertInList(sourceFile, {
      open: bindings.getStart(),
      close: bindings.getEnd() - 1,
      items: target.getNamedImports(),
      item: isTypeOnly && !target.isTypeOnly() ? `type ${name}` : name,
    });
    return;
  }
  const statement = `import ${isTypeOnly ? 'type ' : ''}{ ${name} } from ${quoted(moduleSpecifier, style)}${style.semicolon}`;
  const last = declarations.at(-1);
  if (last) {
    sourceFile.insertText(
      lineEnd(sourceFile.getFullText(), last.getEnd()),
      `${style.eol}${statement}`,
    );
    return;
  }
  const first = sourceFile.getStatements()[0];
  sourceFile.insertText(
    first?.getStart() ?? 0,
    `${statement}${style.eol}${style.eol}`,
  );
}

/** Adds statements at the end of the file, one blank line after the last one. */
export function appendStatements(
  sourceFile: SourceFile,
  statements: readonly string[],
): void {
  const { eol } = editStyle(sourceFile);
  const text = sourceFile.getFullText();
  sourceFile.insertText(
    text.length,
    `${text.endsWith('\n') ? eol : eol + eol}${statements.join(eol)}${eol}`,
  );
}

/** Adds members to a union of string literals. */
export function appendUnionMembers(
  sourceFile: SourceFile,
  alias: TypeAliasDeclaration,
  values: readonly string[],
): void {
  const style = editStyle(sourceFile);
  const type = alias.getTypeNodeOrThrow();
  const last = Node.isUnionTypeNode(type) ? type.getTypeNodes().at(-1) : type;
  if (!last) return;
  const text = sourceFile.getFullText();
  const prefix = text.slice(lineStart(text, last.getStart()), last.getStart());
  const literals = values.map((value) => quoted(value, style));
  const onePerLine = /^[ \t]*\|[ \t]*$/.test(prefix);
  if (!onePerLine || !/^[ \t]*;/.test(text.slice(last.getEnd()))) {
    const separator = onePerLine ? `${style.eol}${prefix}` : ' | ';
    sourceFile.insertText(
      last.getEnd(),
      literals.map((literal) => `${separator}${literal}`).join(''),
    );
    return;
  }
  // The last line ends the declaration: the new members go above it, so that
  // it stays as it is. The comments above that line stay with it.
  let position = lineStart(text, last.getStart());
  while (position > 0) {
    const above = lineStart(text, position - 1);
    if (!/^[ \t]*(?:\/\/|\/\*)/.test(text.slice(above, position))) break;
    position = above;
  }
  sourceFile.insertText(
    position,
    literals.map((literal) => `${prefix}${literal}${style.eol}`).join(''),
  );
}

/** A comma, possibly after blanks and comments. */
const NEXT_COMMA = /^(?:\s|\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)*,/;

/** A comma-separated list between two brackets or braces. */
function insertInList(
  sourceFile: SourceFile,
  {
    open,
    close,
    items,
    item,
    before,
  }: {
    open: number;
    close: number;
    items: readonly Node[];
    item: string;
    before?: Node;
  },
): void {
  const { eol, indent } = editStyle(sourceFile);
  const text = sourceFile.getFullText();
  const block = (base: string) =>
    item
      .split('\n')
      .map((line) => `${base}${line}`)
      .join(eol);
  const last = items.at(-1);

  if (before) {
    const start =
      before.getLeadingCommentRanges()[0]?.getPos() ?? before.getStart();
    const line = lineStart(text, start);
    if (text.slice(line, start).trim() === '') {
      sourceFile.insertText(line, `${block(leadingBlank(text, start))},${eol}`);
    } else {
      sourceFile.insertText(
        before.getStart(),
        `${block(leadingBlank(text, open)).trimStart()}, `,
      );
    }
    return;
  }

  if (!last) {
    const base = leadingBlank(text, open);
    if (text.slice(open + 1, close).trim() === '') {
      sourceFile.replaceWithText(
        `${text.slice(0, open + 1)}${eol}${block(base + indent)},${eol}${base}${text.slice(close)}`,
      );
      return;
    }
    // Only comments between the brackets: the element goes after them.
    sourceFile.insertText(
      lineStart(text, close),
      `${block(base + indent)},${eol}`,
    );
    return;
  }

  const comma = NEXT_COMMA.exec(text.slice(last.getEnd(), close));
  const after = comma ? last.getEnd() + comma[0].length : last.getEnd();
  if (!text.slice(open, close).includes('\n')) {
    const inline = block(leadingBlank(text, open)).trimStart();
    sourceFile.insertText(after, comma ? ` ${inline},` : `, ${inline}`);
    return;
  }

  // Past the comment that may end the line of the last element.
  const end = lineEnd(text, after);
  const trailing = text.slice(after, end).trim();
  const position = /^(?:$|\/\/|\/\*.*\*\/$)/.test(trailing) ? end : after;
  // An element that opens on the line of the bracket is one level out.
  const base =
    lineStart(text, last.getStart()) === lineStart(text, open)
      ? leadingBlank(text, open) + indent
      : leadingBlank(text, last.getStart());
  const added = `${eol}${block(base)}`;
  if (comma) {
    sourceFile.insertText(position, `${added},`);
    return;
  }
  sourceFile.replaceWithText(
    `${text.slice(0, after)},${text.slice(after, position)}${added}${text.slice(position)}`,
  );
}

function lineStart(text: string, position: number): number {
  return text.lastIndexOf('\n', position - 1) + 1;
}

/** Before the line break that ends the line of `position`. */
function lineEnd(text: string, position: number): number {
  const newline = text.indexOf('\n', position);
  if (newline === -1) return text.length;
  return text[newline - 1] === '\r' ? newline - 1 : newline;
}

/** The indentation of the line `position` is on. */
function leadingBlank(text: string, position: number): string {
  return /^[ \t]*/.exec(text.slice(lineStart(text, position)))?.[0] ?? '';
}
