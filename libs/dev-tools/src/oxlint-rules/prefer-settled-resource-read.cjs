const {
  CORE,
  importedCall,
  isCraftValueRead,
} = require('./craft-resource-read-utils.cjs');
const { delegatedCall, memberChain } = require('./craft-handle-utils.cjs');
const { isFunction, unwrap, walk } = require('./declarative-pattern-utils.cjs');

module.exports = {
  meta: {
    type: 'suggestion',
    docs: {
      description:
        'Consider a settled resource read when a derived computation hides missing data behind an empty collection.',
    },
    schema: [],
    messages: {
      emptyFallback:
        'This computation substitutes an empty collection for data that may not be ready. If it needs real resource data, read `settled(resource)` in the computed and answer its states with an `asyncStateNode`; handle resource exceptions separately. Keep the fallback if this is intentionally a partial view.',
    },
  },
  create(context) {
    const sourceCode = context.sourceCode ?? context.getSourceCode();
    return {
      CallExpression(node) {
        const binding = importedCall(node, sourceCode);
        if (binding?.pkg !== CORE || binding.name !== 'craftComputed') return;
        const callback = node.arguments.at(-1);
        if (!isFunction(callback) || callback.body.type !== 'BlockStatement')
          return;
        // A computed that explicitly examines resource state may be presenting
        // pending data on purpose. Avoid prescribing a suspension boundary.
        let managesStatus = false;
        walk(callback.body, (child) => {
          if (isFunction(child)) return false;
          if (
            child.type === 'CallExpression' &&
            ['status', 'isLoading', 'hasValue', 'hasException'].includes(
              memberChain(child.callee)?.path.at(-1),
            )
          ) {
            managesStatus = true;
          }
        });
        if (managesStatus) return;
        // Only local fallback variables at the top level, used before deriving
        // output. Leave standalone reads, conditional branches and the direct
        // aliases covered by prefer-resource-default-value alone.
        for (const statement of callback.body.body) {
          if (statement.type !== 'VariableDeclaration') continue;
          for (const variable of statement.declarations) {
            const fallback = unwrap(variable.init);
            if (
              fallback?.type !== 'LogicalExpression' ||
              fallback.operator !== '??'
            )
              continue;
            const empty = unwrap(fallback.right);
            if (
              !(
                (empty?.type === 'ArrayExpression' &&
                  empty.elements.length === 0) ||
                (empty?.type === 'ObjectExpression' &&
                  empty.properties.length === 0)
              )
            )
              continue;
            if (
              !isCraftValueRead(delegatedCall(fallback.left), sourceCode, {
                resourcesOnly: true,
              })
            )
              continue;
            context.report({ node: fallback, messageId: 'emptyFallback' });
          }
        }
      },
    };
  },
};
