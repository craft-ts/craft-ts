const { withTypes } = require('./rule-types.cjs');
const path = require('node:path');
const ts = require('typescript');
const {
  createCoreImportTracker,
  findProperty,
  unwrap,
  walk,
} = require('./declarative-pattern-utils.cjs');

/**
 * A query whose loader answers a list of objects with an `id` carries entities.
 * When another query reads the same entity (a detail, a preview), the two
 * should share it through `insertEntityCache` instead of loading it twice.
 *
 * The rule sees one file: it cannot know whether such a reader exists
 * elsewhere, so it asks the question where the list is declared. A list nobody
 * else reads (a search, a page of a pagination) is declared as such with
 * `// oxlint-disable-next-line craft-ts/prefer-insert-entity-cache -- <why>`;
 * `no-forbidden-oxlint-disable` requires the reason.
 *
 * Tests and documentation snippets build lists to exercise something else and
 * are not looked at.
 */

/** A spec, a test, or a file of a `tests/` or `e2e/` directory. */
const TEST_FILE =
  /\.(?:spec|test)\.[cm]?[jt]sx?$|(?:^|[\\/])(?:tests?|e2e)[\\/]/;

const WRAPPERS = new Set(['Promise', 'PromiseLike']);
const GENERATORS = new Set(['Generator', 'AsyncGenerator']);

/** What a loader resolves to: `Promise<T>` → `T`, `Generator<Y, R>` → `R`. */
function resolvedTypes(checker, type, depth = 0) {
  if (!type || depth > 4) return [];
  if (type.isUnion()) {
    return type.types.flatMap((part) => resolvedTypes(checker, part, depth));
  }
  // `getName()`, not `escapedName`: the latter doubles the underscores of a
  // name that starts with two of them.
  const name = type.getSymbol()?.getName();
  const args = name ? checker.getTypeArguments(type) : [];
  if (WRAPPERS.has(name) && args[0]) {
    return resolvedTypes(checker, args[0], depth + 1);
  }
  if (GENERATORS.has(name) && args[1]) {
    return resolvedTypes(checker, args[1], depth + 1);
  }
  return [type];
}

/** An object with an `id` that is a string or a number. */
function isEntity(checker, type, location) {
  if (type.isUnion()) {
    return type.types.some((part) => isEntity(checker, part, location));
  }
  const id = checker.getPropertyOfType(type, 'id');
  if (!id || id.getName() !== 'id') return false;
  const idType = checker.getTypeOfSymbolAtLocation(id, location);
  const parts = idType.isUnion() ? idType.types : [idType];
  return parts.every(
    (part) => part.flags & (ts.TypeFlags.StringLike | ts.TypeFlags.NumberLike),
  );
}

function isListOfEntities(checker, type, location) {
  if (!(checker.isArrayType(type) || checker.isTupleType(type))) return false;
  return checker
    .getTypeArguments(type)
    .some((element) => isEntity(checker, element, location));
}

/**
 * `true` when an insertion of the query names `insertEntityCache`, `false`
 * when they are all written in the call and none does, `undefined` when one is
 * not (a variable, a spread): it cannot be read from here.
 */
function sharesThroughTheCache(insertions) {
  let readable = true;
  let found = false;
  for (const insertion of insertions) {
    const node = unwrap(insertion);
    if (
      node?.type !== 'CallExpression' &&
      node?.type !== 'FunctionExpression' &&
      node?.type !== 'ArrowFunctionExpression'
    ) {
      readable = false;
      continue;
    }
    walk(node, (child) => {
      if (child.type === 'Identifier' && child.name === 'insertEntityCache') {
        found = true;
      }
    });
  }
  return found ? true : readable ? false : undefined;
}

module.exports = withTypes({
  meta: {
    type: 'suggestion',
    docs: {
      description:
        'Ask for `insertEntityCache` on a query whose loader lists entities with an `id`.',
    },
    schema: [],
    messages: {
      preferEntityCache:
        'This list carries entities with an `id`: if another query reads the same entity, share it with `insertEntityCache`. A list nobody else reads is declared so: `// oxlint-disable-next-line craft-ts/prefer-insert-entity-cache -- <why>`.',
    },
  },
  create(context) {
    const filename = context.filename ?? context.getFilename();
    const relative = path.relative(context.cwd ?? process.cwd(), filename);
    if (TEST_FILE.test(relative)) return {};

    const sourceCode = context.sourceCode ?? context.getSourceCode();
    const services = sourceCode.parserServices ?? context.parserServices;
    const checker = services?.program?.getTypeChecker?.();
    const nodeMap = services?.esTreeNodeToTSNodeMap;
    if (!checker || !nodeMap) return {};

    const imports = createCoreImportTracker();
    // A `query` imported from somewhere else is not the Craft one.
    const foreign = new Set();

    return {
      ImportDeclaration(node) {
        imports.ImportDeclaration(node);
        if (node.source.value === '@craft-ts/core') return;
        for (const specifier of node.specifiers) {
          foreign.add(specifier.local.name);
        }
      },
      CallExpression(node) {
        if (node.callee.type !== 'Identifier') return;
        if (foreign.has(node.callee.name)) return;
        if (imports.resolve(node.callee.name) !== 'query') return;
        if (node.arguments.length < 2) return;

        const loader = findProperty(node.arguments[1], 'loader');
        if (!loader) return;
        if (sharesThroughTheCache(node.arguments.slice(2)) !== false) return;

        const tsNode = nodeMap.get(loader.value);
        if (!tsNode) return;
        const type = checker.getTypeAtLocation(tsNode);
        const lists = type
          .getCallSignatures()
          .flatMap((signature) =>
            resolvedTypes(checker, checker.getReturnTypeOfSignature(signature)),
          )
          .some((resolved) => isListOfEntities(checker, resolved, tsNode));
        if (lists) {
          context.report({ node: node.callee, messageId: 'preferEntityCache' });
        }
      },
    };
  },
});
