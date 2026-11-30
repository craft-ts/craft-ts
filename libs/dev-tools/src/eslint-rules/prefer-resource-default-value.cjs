/**
 * A computed that only returns `resource.value() ?? fallback` re-declares
 * what the resource can say itself: `defaultValue: fallback` makes the value
 * start (and return, when params go back to undefined) at the fallback. The
 * template then reads the resource's own `value`, and there is one reader
 * less to name, track and keep in sync.
 */
const {
  calleeName,
  createCoreImportTracker,
  isFunction,
  returnedExpression,
  yieldedMemberRead,
} = require('./declarative-pattern-utils.cjs');

module.exports = {
  meta: {
    type: 'suggestion',
    docs: {
      description:
        'Disallow a craftComputed that only defaults a resource value; use the resource defaultValue option.',
    },
    schema: [],
    messages: {
      fallback:
        "'{{name}}' only returns '{{resource}}.value()' with a fallback. Give the resource `defaultValue: {{fallback}}` and read its `value` directly.",
    },
  },

  create(context) {
    const imports = createCoreImportTracker();
    const sourceCode = context.sourceCode ?? context.getSourceCode();

    return {
      ImportDeclaration: imports.ImportDeclaration,

      CallExpression(node) {
        if (imports.resolve(calleeName(node) ?? '') !== 'craftComputed') return;
        const callback = [...node.arguments].reverse().find(isFunction);
        const returned = returnedExpression(callback);
        if (
          returned?.type !== 'LogicalExpression' ||
          (returned.operator !== '??' && returned.operator !== '||')
        ) {
          return;
        }
        const read = yieldedMemberRead(returned.left);
        if (read?.member !== 'value' || !isConstant(returned.right)) return;
        context.report({
          node,
          messageId: 'fallback',
          data: {
            name:
              node.arguments[0]?.type === 'Literal'
                ? String(node.arguments[0].value)
                : 'This computed',
            resource: sourceCode.getText(read.object),
            fallback: sourceCode.getText(returned.right),
          },
        });
      },
    };
  },
};

/** A value that cannot change: a literal, an empty literal, or a named constant. */
function isConstant(node) {
  if (!node) return false;
  if (node.type === 'Literal') return true;
  if (node.type === 'Identifier') return node.name === node.name.toUpperCase();
  if (node.type === 'ArrayExpression') return node.elements.length === 0;
  if (node.type === 'ObjectExpression') return node.properties.length === 0;
  return false;
}
