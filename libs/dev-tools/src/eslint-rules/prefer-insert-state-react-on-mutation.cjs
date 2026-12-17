const {
  declaratorOf,
  delegatedCall,
  findVariable,
} = require('./craft-handle-utils.cjs');
const {
  findProperty,
  isFunction,
  propertyName,
  returnedExpression,
  unwrap,
} = require('./declarative-pattern-utils.cjs');

function isImportedCall(call, name, packageName, code) {
  if (call?.callee.type !== 'Identifier') return false;
  return (
    findVariable(call.callee, code)?.defs.some(
      ({ type, node, parent }) =>
        type === 'ImportBinding' &&
        node.type === 'ImportSpecifier' &&
        propertyName(node.imported) === name &&
        parent?.source.value === packageName,
    ) ?? false
  );
}

const isCoreCall = (call, name, code) =>
  isImportedCall(call, name, '@craft-ts/core', code);

/** `toStream(x)` / `toChanges(x)`: the reader a reaction watches. */
function watchedReader(node, code) {
  const call = unwrap(node);
  if (
    call?.type !== 'CallExpression' ||
    !['toStream', 'toChanges'].some((name) =>
      isImportedCall(call, name, '@craft-ts/stream', code),
    )
  ) {
    return undefined;
  }
  return unwrap(call.arguments[0]);
}

module.exports = {
  meta: {
    type: 'suggestion',
    docs: {
      description:
        'Prefer a state insertion reacting to successful mutation results over a hand-written relay.',
    },
    schema: [],
    messages: {
      react:
        "This state writes in response to '{{mutation}}.value'. Consider insertStateReactOnMutation({{mutation}}, { filter, update }) when the state should react only to successful loader results. The state must own purely local data: never copy remote data the mutation returns into a state.",
    },
  },
  create(context) {
    const code = context.sourceCode ?? context.getSourceCode();

    return {
      CallExpression(node) {
        if (!isCoreCall(node, 'on$', code)) return;
        const source = watchedReader(node.arguments[0], code);
        if (
          source?.type !== 'MemberExpression' ||
          source.computed ||
          propertyName(source.property) !== 'value' ||
          source.object.type !== 'Identifier'
        )
          return;

        const declaration = declaratorOf(findVariable(source.object, code));
        const mutation = delegatedCall(declaration?.init);
        if (!isCoreCall(mutation, 'mutation', code)) return;
        const config = mutation.arguments[1];
        if (
          !findProperty(config, 'loader') ||
          findProperty(config, 'identifier')
        )
          return;

        const callback = unwrap(node.arguments[1]);
        if (!isFunction(callback)) return;
        const result = returnedExpression(callback);
        const write =
          result?.type === 'YieldExpression' ? delegatedCall(result) : result;
        if (
          write?.type !== 'CallExpression' ||
          write.callee.type !== 'Identifier'
        )
          return;

        const definition = findVariable(write.callee, code)?.defs[0];
        const insertion = definition?.node;
        if (definition?.type !== 'Parameter' || !isFunction(insertion)) return;
        const state = insertion.parent;
        if (
          !isCoreCall(state, 'state', code) ||
          state.arguments[2] !== insertion
        )
          return;
        const parameter = insertion.params[0];
        if (
          parameter?.type !== 'ObjectPattern' ||
          !parameter.properties.some(
            (property) =>
              property.type === 'Property' &&
              property.value === definition.name &&
              ['set', 'update'].includes(propertyName(property.key)),
          )
        )
          return;

        context.report({
          node,
          messageId: 'react',
          data: { mutation: source.object.name },
        });
      },
    };
  },
};
