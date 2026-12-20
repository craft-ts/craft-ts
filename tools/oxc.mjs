// Syntax-only access to TypeScript sources, without the TypeScript compiler.
//
// These scripts only read the shape of a file (its imports, its `any`s, its
// comments): no type is needed. `oxc-parser` and `jsonc-parser` do that and
// keep working when the `typescript` package, which TypeScript 7 no longer
// fills with a JavaScript compiler API, is no longer what they load.
import { readFileSync } from 'node:fs';
import { parse as parseJsonc, printParseErrorCode } from 'jsonc-parser';
import { parseSync } from 'oxc-parser';

/**
 * The ESTree-shaped program and the comments of one source text. `fileName`
 * only picks the dialect (`.ts`, `.tsx`, `.mts`, …). Syntax errors do not
 * throw: the parser recovers and the tree holds what it could read.
 */
export function parseSource(fileName, text) {
  const { program, comments } = parseSync(fileName, text);
  return { program, comments };
}

/** Calls `visit(node, parent)` for every node under `root`, depth first. */
export function walk(root, visit, parent = null) {
  if (Array.isArray(root)) {
    for (const child of root) walk(child, visit, parent);
    return;
  }
  if (root === null || typeof root !== 'object') return;
  if (typeof root.type === 'string') {
    if (visit(root, parent) === false) return;
    parent = root;
  }
  for (const key of Object.keys(root)) {
    if (key === 'parent') continue;
    walk(root[key], visit, parent);
  }
}

/** A tsconfig (comments and trailing commas allowed) as a plain object. */
export function readJsonc(file) {
  const errors = [];
  const value = parseJsonc(readFileSync(file, 'utf8'), errors, {
    allowTrailingComma: true,
  });
  if (errors.length > 0) {
    const [{ error, offset }] = errors;
    throw new Error(
      `${file}: ${printParseErrorCode(error)} at offset ${offset}`,
    );
  }
  return value;
}
