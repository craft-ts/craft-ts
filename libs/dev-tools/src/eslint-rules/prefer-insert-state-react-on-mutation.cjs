// A state that is written when a mutation's result changes is reacting to that
// mutation. `insertStateReactOnMutation(mutation, { filter, update })` declares
// the same thing on the state, with the result and the params in hand.
const {
  declaratorOf,
  delegatedCall,
  findVariable,
  isFunctionNode,
  isInsertionCallback,
  memberChain,
} = require('./craft-handle-utils.cjs');
const { calleeName, unwrap } = require('./craft-service-exposure-utils.cjs');

function containsInsertionWrite(fn, findVar) {
  let found = false;
  const visit = (node) => {
    if (found || !node || typeof node !== 'object') return;
    if (node.type === 'CallExpression' && node.callee.type === 'Identifier') {
      const definition = findVar(node.callee)?.defs[0];
      if (
        definition?.type === 'Parameter' &&
        isInsertionCallback(definition.node)
      ) {
        found = true;
        return;
      }
    }
    for (const [key, value] of Object.entries(node)) {
      if (key === 'parent') continue;
      if (Array.isArray(value)) value.forEach(visit);
      else if (value && typeof value.type === 'string') visit(value);
    }
  };
  visit(fn.body);
  return found;
}

module.exports = {
  meta: {
    type: 'suggestion',
    docs: {
      description:
        'Prefer insertStateReactOnMutation to afterRecomputation when a state is written because a mutation resolved.',
    },
    schema: [],
    messages: {
      react:
        "This state is written when '{{mutation}}' changes. Declare it on the state with insertStateReactOnMutation({{mutation}}, { filter, update }): the result and the params are in hand, and no relay writes the state.",
    },
  },
  create(context) {
    const code = context.sourceCode ?? context.getSourceCode();
    const findVar = (identifier) => findVariable(identifier, code);

    function isMutationBinding(identifier) {
      const declarator = declaratorOf(findVar(identifier));
      const call = declarator?.init ? delegatedCall(declarator.init) : undefined;
      return call !== undefined && calleeName(call) === 'mutation';
    }

    return {
      CallExpression(node) {
        if (
          node.callee.type !== 'Identifier' ||
          node.callee.name !== 'afterRecomputation'
        ) {
          return;
        }
        const [source, callback] = node.arguments;
        const chain = source ? memberChain(unwrap(source)) : undefined;
        if (!chain || chain.path.length === 0) return;
        if (!isMutationBinding(chain.root)) return;
        const fn = unwrap(callback);
        if (!isFunctionNode(fn) || !containsInsertionWrite(fn, findVar)) return;
        context.report({
          node,
          messageId: 'react',
          data: { mutation: chain.root.name },
        });
      },
    };
  },
};
