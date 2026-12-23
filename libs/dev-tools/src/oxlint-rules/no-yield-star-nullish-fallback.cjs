const { isCraftValueRead } = require('./craft-resource-read-utils.cjs');
const { unwrap } = require('./declarative-pattern-utils.cjs');

module.exports = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Apply a nullish fallback to the value read from Craft, not to the yieldable reader.',
    },
    schema: [],
    messages: {
      delegatedFallback:
        'This fallback is on the reader invocation, not the value it yields. Write `(yield* {{reader}}) ?? fallback` to handle the returned value.',
    },
  },
  create(context) {
    const sourceCode = context.sourceCode ?? context.getSourceCode();
    return {
      YieldExpression(node) {
        if (!node.delegate) return;
        const fallback = unwrap(node.argument);
        if (
          fallback?.type !== 'LogicalExpression' ||
          fallback.operator !== '??'
        )
          return;
        const read = unwrap(fallback.left);
        if (!isCraftValueRead(read, sourceCode)) return;
        context.report({
          node: fallback,
          messageId: 'delegatedFallback',
          data: { reader: sourceCode.getText(fallback.left) },
        });
      },
    };
  },
};
