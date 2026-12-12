/**
 * `method: afterRecomputation(someState, ...)` runs the mutation with the value
 * the state is created with: on the first load, and again at every load of a
 * persisted or restored state. A write has to start from what happened, not
 * from what the value is.
 */
const {
  calleeName,
  createCoreImportTracker,
  findProperty,
  unwrap,
} = require('./declarative-pattern-utils.cjs');
const { findVariable } = require('./craft-handle-utils.cjs');

const VALUES = new Set(['state', 'queryParams']);

module.exports = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow a mutation bound to a state: it runs again each time the state is created.',
    },
    schema: [],
    messages: {
      boundToState:
        "A mutation bound to '{{name}}' runs when '{{name}}' is created, not only when it changes, unless the mapper filters it out. It can resend the restored value on reload. Bind the method to a source$ emitted by the user's action, or call mutate() from the template handler.",
    },
  },

  create(context) {
    const sourceCode = context.sourceCode ?? context.getSourceCode();
    const core = createCoreImportTracker();

    const isState = (identifier) => {
      let init = findVariable(identifier, sourceCode)?.defs[0]?.node?.init;
      if (!init) return false;
      init = unwrap(init);
      if (init.type === 'YieldExpression') init = unwrap(init.argument);
      return (
        init?.type === 'CallExpression' &&
        VALUES.has(core.resolve(calleeName(init) ?? ''))
      );
    };

    return {
      ImportDeclaration: core.ImportDeclaration,

      CallExpression(node) {
        if (node.callee.type !== 'Identifier') return;
        if (core.resolve(calleeName(node) ?? '') !== 'mutation') return;
        const method = findProperty(node.arguments[1], 'method');
        const value = method && unwrap(method.value);
        if (
          value?.type !== 'CallExpression' ||
          core.resolve(calleeName(value) ?? '') !== 'afterRecomputation'
        )
          return;
        let [source] = value.arguments;
        if (
          source?.type === 'CallExpression' &&
          core.resolve(calleeName(source) ?? '') === 'toSource'
        )
          [source] = source.arguments;
        if (source?.type !== 'Identifier' || !isState(source)) return;
        context.report({
          node: value,
          messageId: 'boundToState',
          data: { name: source.name },
        });
      },
    };
  },
};
