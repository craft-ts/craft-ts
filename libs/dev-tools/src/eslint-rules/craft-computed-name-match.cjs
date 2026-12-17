const { createNameMatchRule } = require('./craft-name-match-utils.cjs');

// craftComputed always takes its name (it is the key a craftService or an
// insertion exposes it under).
const namedRule = createNameMatchRule({
  calleeName: 'craftComputed',
  description: 'Require a matching craftComputed name.',
  supportsObjectConfigForm: false,
});

module.exports = {
  ...namedRule,
  create(context) {
    const listeners = namedRule.create(context);
    return {
      ...listeners,
      CallExpression(node) {
        if (node.callee.type !== 'Identifier') return;
        if (node.callee.name === 'craftComputed') {
          listeners.CallExpression?.(node);
        }
      },
    };
  },
};
