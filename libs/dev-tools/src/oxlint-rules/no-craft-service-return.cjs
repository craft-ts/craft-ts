const { serviceFactoryOf } = require('./craft-service-exposure-utils.cjs');
const {
  createReturnRemovalFix,
  ownReturns,
} = require('./craft-yield-exposure-fix.cjs');

/**
 * A `craftService` exposes the named primitives its factory yields; it never
 * returns. The autofix removes a `return { x, y }` whose every property is a
 * shorthand of a binding `const x = yield* <primitive named 'x'>`, and wraps
 * the named primitives that were not returned in `craftPrivate(...)` so they
 * stay internal. Any other `return` is reported without a fix: renaming a key
 * or flattening a member (`{ add: list.add }`) changes the service's API, so
 * `craftExpose(...)` or the consumers have to be written by hand.
 */
module.exports = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Forbid `return` in a craftService factory: the service exposes the named primitives it yields.',
    },
    fixable: 'code',
    schema: [],
    messages: {
      noReturn:
        'A craftService cannot return: its API is the named primitives it yields. Remove the return (wrap what must stay internal in craftPrivate(...), expose other values with craftExpose(name, value)).',
      notGenerator:
        'A craftService factory must be a generator (function* () { ... }): its API is the named primitives it yields.',
    },
  },
  create(context) {
    const sourceCode = context.sourceCode ?? context.getSourceCode();

    return {
      CallExpression(node) {
        const factory = serviceFactoryOf(node);
        if (!factory) return;

        if (
          factory.type === 'ArrowFunctionExpression' ||
          (factory.type === 'FunctionExpression' && !factory.generator)
        ) {
          context.report({ node: factory, messageId: 'notGenerator' });
          return;
        }
        if (factory.type !== 'FunctionExpression') return;

        const returns = ownReturns(factory).filter(
          (statement) => statement.argument,
        );
        if (returns.length === 0) return;

        const fix =
          returns.length === 1
            ? createReturnRemovalFix(factory, returns[0], sourceCode)
            : undefined;
        for (const statement of returns) {
          context.report({
            node: statement,
            messageId: 'noReturn',
            fix: statement === returns[0] ? fix : undefined,
          });
        }
      },
    };
  },
};
