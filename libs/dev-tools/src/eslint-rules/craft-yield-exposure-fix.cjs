const {
  enclosingFunction,
  unwrap,
} = require('./craft-service-exposure-utils.cjs');
const {
  craftCalleeName,
  craftPrimitiveName,
  isCraftModule,
  isCraftPrivate,
  namedPrimitiveOf,
  resolveBinding,
} = require('./craft-insertion-utils.cjs');

/**
 * Shared by the rules forbidding a `return` in a generator whose API is what
 * it yields (`craftService` factories, insertions): finds the function's own
 * returns, and builds the autofix removing a `return { x, y }` whose every
 * property is a shorthand of a top-level binding
 * `const x = yield* <primitive named 'x'>`.
 *
 * With a return, the generator's API was ONLY the returned object: nothing it
 * yielded was exposed. Without it, every exposure request it yields is
 * exposed. So the fix wraps in `craftPrivate(...)` — wherever the control
 * flow yields it — every delegation that may yield an exposure the return did
 * not list: the other named primitives, and any `yield*` it cannot prove
 * silent (a helper, a conditional, a variable…). `craftPrivate` relays every
 * yield and only strips the exposure requests, so the wrap is always safe.
 */

/** The `return` statements of `fn` itself (nested functions excluded). */
function ownReturns(fn) {
  const found = [];
  const visit = (node) => {
    if (!node || typeof node.type !== 'string') return;
    if (node.type === 'ReturnStatement' && enclosingFunction(node) === fn) {
      found.push(node);
    }
    for (const key of Object.keys(node)) {
      if (key === 'parent') continue;
      const child = node[key];
      if (Array.isArray(child)) child.forEach(visit);
      else if (child && typeof child.type === 'string') visit(child);
    }
  };
  visit(fn.body);
  return found;
}

const NOT_PART_OF_THE_BODY = new Set([
  'FunctionExpression',
  'FunctionDeclaration',
  'ArrowFunctionExpression',
  'ClassDeclaration',
  'ClassExpression',
]);

/**
 * Every `yield*` of the generator `fn` that may expose something, whatever
 * the control flow reaching it (blocks, branches, loops, `try`, `switch`,
 * labels, nested expressions). Nested functions and classes are not part of
 * the body; `skip` (the return being removed) is left out. Delegations to
 * `craftPrivate(...)` and silent ones (see {@link isSilentDelegation}) are
 * left out too.
 *
 * Each entry has the delegated `argument`; a named primitive also has its
 * `call` and `binding`: the name of a `const` declared at the top level of the
 * body with the yield as its initializer — the only binding sure to hold the
 * exposed value where the final return reads it (a `let` may be reassigned, a
 * block-scoped one is not the one the return sees).
 */
function exposingDelegations(fn, skip) {
  const body = fn.body;
  if (body?.type !== 'BlockStatement') return [];
  const result = [];
  const visit = (node) => {
    if (!node || typeof node.type !== 'string' || node === skip) return;
    if (NOT_PART_OF_THE_BODY.has(node.type)) return;
    if (
      node.type === 'YieldExpression' &&
      node.delegate &&
      node.argument &&
      !isCraftPrivate(node.argument) &&
      !isSilentDelegation(node.argument, fn)
    ) {
      const named = namedPrimitiveOf(node.argument) !== undefined;
      result.push({
        argument: node.argument,
        call: named ? unwrap(node.argument) : undefined,
        binding: named ? topLevelConstBinding(node, body) : undefined,
      });
    }
    for (const key of Object.keys(node)) {
      if (key === 'parent') continue;
      const child = node[key];
      if (Array.isArray(child)) child.forEach(visit);
      else if (child && typeof child.type === 'string') visit(child);
    }
  };
  body.body.forEach(visit);
  return result;
}

/** The named primitives `fn` yields outside `craftPrivate(...)`. */
function namedYields(fn, skip) {
  return exposingDelegations(fn, skip).filter((entry) => entry.call);
}

/**
 * `true` for a delegation that provably yields no exposure request:
 * `on$(...)` (a listener is never exposed), and a reader of the generator's
 * own context — `yield* state()` or `yield* insertions.reset()` where `state`
 * / `insertions` is a parameter of `fn` (destructured or not).
 */
function isSilentDelegation(argument, fn) {
  const call = unwrap(argument);
  if (call?.type !== 'CallExpression') return false;
  if (craftCalleeName(call) === 'on$') return true;
  let root = unwrap(call.callee);
  while (root?.type === 'MemberExpression') root = unwrap(root.object);
  if (root?.type !== 'Identifier') return false;
  const binding = resolveBinding(root);
  return binding.kind === 'parameter' && binding.fn === fn;
}

/** `x` when `yielded` initializes `const x` at the top level of `body`. */
function topLevelConstBinding(yielded, body) {
  let node = yielded;
  while (
    node.parent &&
    (node.parent.type === 'TSAsExpression' ||
      node.parent.type === 'TSSatisfiesExpression' ||
      node.parent.type === 'TSNonNullExpression' ||
      node.parent.type === 'ParenthesizedExpression')
  ) {
    node = node.parent;
  }
  const declarator = node.parent;
  if (
    declarator?.type !== 'VariableDeclarator' ||
    declarator.init !== node ||
    declarator.id.type !== 'Identifier'
  ) {
    return undefined;
  }
  const declaration = declarator.parent;
  return declaration?.kind === 'const' && declaration.parent === body
    ? declarator.id.name
    : undefined;
}

/**
 * The fix removing the final `return { x, y }` of `fn`, or `undefined` when the
 * return cannot be removed without changing the exposed API.
 */
function createReturnRemovalFix(fn, returnStatement, sourceCode) {
  const body = fn.body;
  if (body.type !== 'BlockStatement') return undefined;
  if (body.body[body.body.length - 1] !== returnStatement) return undefined;
  const object = unwrap(returnStatement.argument);
  if (object?.type !== 'ObjectExpression') return undefined;

  const delegations = exposingDelegations(fn, returnStatement);
  const returned = new Set();
  for (const property of object.properties) {
    if (
      property.type !== 'Property' ||
      !property.shorthand ||
      property.key.type !== 'Identifier'
    ) {
      return undefined;
    }
    const key = property.key.name;
    const yielded = delegations.find(
      (candidate) => candidate.call && candidate.binding === key,
    );
    if (!yielded || craftPrimitiveName(yielded.call) !== key) return undefined;
    returned.add(yielded);
  }

  return (fixer) => {
    const fixes = [removeStatementLine(fixer, returnStatement, sourceCode)];
    const hidden = delegations.filter((entry) => !returned.has(entry));
    if (hidden.length === 0) return fixes;
    const craftPrivate = coreReference(sourceCode, 'craftPrivate');
    for (const entry of hidden) {
      fixes.push(
        fixer.insertTextBefore(entry.argument, `${craftPrivate.text}(`),
      );
      fixes.push(fixer.insertTextAfter(entry.argument, ')'));
    }
    const importFix = craftPrivate.importFix?.(fixer);
    if (importFix) fixes.push(importFix);
    return fixes;
  };
}

function removeStatementLine(fixer, statement, sourceCode) {
  const text = sourceCode.getText();
  const [start, end] = statement.range;
  const lineStart = text.lastIndexOf('\n', start - 1) + 1;
  const lineEnd = text.indexOf('\n', end);
  const aloneOnLine =
    text.slice(lineStart, start).trim() === '' &&
    text.slice(end, lineEnd === -1 ? text.length : lineEnd).trim() === '';
  return aloneOnLine && lineEnd !== -1
    ? fixer.removeRange([lineStart, lineEnd + 1])
    : fixer.remove(statement);
}

function importedName(specifier) {
  return specifier.imported.type === 'Identifier'
    ? specifier.imported.name
    : specifier.imported.value;
}

/**
 * How the file refers to the `@craft-ts/core` export `name`: the local name of
 * an existing value import of it (`hide` after
 * `import { craftPrivate as hide }`), else the member of a `@craft-ts/core`
 * namespace import (`craft.craftPrivate`), else `name` itself with the fix
 * importing it — into the existing `@craft-ts/core` import, or as a new one.
 */
function coreReference(sourceCode, name) {
  const program = sourceCode.ast;
  const imports = program.body.filter(
    (statement) =>
      statement.type === 'ImportDeclaration' && statement.importKind !== 'type',
  );
  for (const statement of imports) {
    if (!isCraftModule(statement.source.value)) continue;
    for (const specifier of statement.specifiers) {
      if (
        specifier.type === 'ImportSpecifier' &&
        specifier.importKind !== 'type' &&
        importedName(specifier) === name
      ) {
        return { text: specifier.local.name };
      }
    }
  }
  for (const statement of imports) {
    if (statement.source.value !== '@craft-ts/core') continue;
    const namespace = statement.specifiers.find(
      (specifier) => specifier.type === 'ImportNamespaceSpecifier',
    );
    if (namespace) return { text: `${namespace.local.name}.${name}` };
  }
  const coreImport = imports.find(
    (statement) =>
      statement.source.value === '@craft-ts/core' &&
      statement.specifiers.some((s) => s.type === 'ImportSpecifier'),
  );
  return {
    text: name,
    importFix: (fixer) => {
      if (coreImport) {
        const specifiers = coreImport.specifiers.filter(
          (specifier) => specifier.type === 'ImportSpecifier',
        );
        return fixer.insertTextAfter(
          specifiers[specifiers.length - 1],
          `, ${name}`,
        );
      }
      return fixer.insertTextBefore(
        program.body[0] ?? program,
        `import { ${name} } from '@craft-ts/core';\n`,
      );
    },
  };
}

/**
 * Adds `name` to the `@craft-ts/core` import unless the file already imports
 * it (under any local name, or through a `@craft-ts/core` namespace import).
 */
function createCoreImportFix(fixer, sourceCode, name) {
  return coreReference(sourceCode, name).importFix?.(fixer);
}

module.exports = {
  coreReference,
  createCoreImportFix,
  createReturnRemovalFix,
  exposingDelegations,
  isSilentDelegation,
  ownReturns,
  namedYields,
  removeStatementLine,
};
