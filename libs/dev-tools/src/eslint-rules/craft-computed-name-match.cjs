const { createNameMatchRule } = require('./craft-name-match-utils.cjs');
const { isInsertionExposure } = require('./craft-insertion-utils.cjs');

// craftComputed always takes its name (it is the key a craftService or an
// insertion exposes it under); computedEffect may still take it from the key an
// insertion exposes it under with craftExpose('key', computedEffect(...)).
const namedRule = createNameMatchRule({
  calleeName: 'craftComputed',
  description:
    "Require a matching craftComputed name, and a matching computedEffect name outside an insertion exposure (craftExpose('key', computedEffect(...)) in an insertion provides its runtime name automatically).",
  supportsObjectConfigForm: false,
});

const computedEffectNamedRule = createNameMatchRule({
  calleeName: 'computedEffect',
  description:
    "Require a matching computedEffect name outside an insertion exposure; craftExpose('key', computedEffect(...)) in an insertion provides the runtime name automatically.",
  supportsObjectConfigForm: false,
});

module.exports = {
  ...namedRule,
  create(context) {
    const listeners = namedRule.create(context);
    const computedEffectListeners = computedEffectNamedRule.create(context);
    return {
      ...listeners,
      CallExpression(node) {
        if (node.callee.type !== 'Identifier') return;
        if (node.callee.name === 'craftComputed') {
          listeners.CallExpression?.(node);
        }
        if (
          node.callee.name === 'computedEffect' &&
          !isInsertionExposedValue(node)
        ) {
          computedEffectListeners.CallExpression?.(node);
        }
      },
    };
  },
};

/** `yield* craftExpose('total', computedEffect(...))` in an insertion. */
function isInsertionExposedValue(node) {
  const expose = node.parent;
  return (
    expose?.type === 'CallExpression' &&
    expose.callee.type === 'Identifier' &&
    expose.callee.name === 'craftExpose' &&
    expose.arguments[1] === node &&
    isInsertionExposure(expose)
  );
}
