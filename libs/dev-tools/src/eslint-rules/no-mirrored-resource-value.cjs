/**
 * A `state` that copies a resource's value whenever it changes is a second
 * source of truth (see "Which primitive should I use?": don't put a query
 * result into a state). The copy lags one recomputation behind, survives the
 * resource being reset, and needs its own write to clear it. Read the
 * resource's value where it is needed; when the value must also be cleared or
 * corrected locally, publish the resource's own `set` from its insertion.
 */
const {
  calleeName,
  createCoreImportTracker,
  isFunction,
  propertyName,
  returnedExpression,
  unwrap,
  walk,
} = require('./declarative-pattern-utils.cjs');
const {
  declaratorOf,
  delegatedCall,
  findVariable,
} = require('./craft-handle-utils.cjs');

const REACTIONS = new Set(['afterRecomputation', 'on$']);

module.exports = {
  meta: {
    type: 'suggestion',
    docs: {
      description:
        "Disallow a state that copies a resource's value; read the resource value and publish its set instead.",
    },
    schema: [],
    messages: {
      mirror:
        "'{{state}}' copies '{{resource}}.value' each time it changes: two sources of truth for one value. Read '{{resource}}.value' where it is needed, and publish the resource's own set() from its insertion to clear or correct it.",
    },
  },

  create(context) {
    const imports = createCoreImportTracker();
    const code = context.sourceCode ?? context.getSourceCode();

    return {
      ImportDeclaration: imports.ImportDeclaration,

      'FunctionExpression, FunctionDeclaration, ArrowFunctionExpression'(fn) {
        // One service factory at a time: its resources and the states beside them.
        if (fn.body.type !== 'BlockStatement') return;

        for (const statement of fn.body.body) {
          walk(statement, (node) => {
            if (isFunction(node)) return false;
            if (node.type !== 'CallExpression') return undefined;
            if (imports.resolve(calleeName(node) ?? '') !== 'state')
              return undefined;
            const mirrored = mirroredResource(node.arguments[2]);
            if (mirrored) {
              context.report({
                node,
                messageId: 'mirror',
                data: {
                  state:
                    node.arguments[0]?.type === 'Literal'
                      ? String(node.arguments[0].value)
                      : 'This state',
                  resource: mirrored,
                },
              });
            }
            return false;
          });
        }
      },
    };

    /** The resource a state's insertion copies through a reaction, if any. */
    function mirroredResource(insertion) {
      const members = returnedExpression(insertion);
      if (members?.type !== 'ObjectExpression') return undefined;
      for (const property of members.properties) {
        if (property.type !== 'Property') continue;
        const reaction = unwrap(property.value);
        if (reaction?.type !== 'CallExpression') continue;
        if (!REACTIONS.has(imports.resolve(calleeName(reaction) ?? '')))
          continue;
        const source = unwrap(reaction.arguments[0]);
        if (
          source?.type === 'MemberExpression' &&
          !source.computed &&
          propertyName(source.property) === 'value' &&
          source.object.type === 'Identifier' &&
          isReadResource(source.object) &&
          writesIncomingValue(reaction.arguments[1], insertion, code)
        ) {
          return source.object.name;
        }
      }
      return undefined;
    }

    function isReadResource(identifier) {
      const declaration = declaratorOf(findVariable(identifier, code));
      const call = delegatedCall(declaration?.init);
      const name = imports.resolve(calleeName(call) ?? '');
      return name === 'query' || name === 'asyncProcess';
    }
  },
};

/** Only a direct write of the incoming value to this insertion's state. */
function writesIncomingValue(callback, insertion, code) {
  if (!isFunction(callback) || callback.params[0]?.type !== 'Identifier') {
    return false;
  }
  const returned = returnedExpression(callback);
  const call =
    returned?.type === 'YieldExpression' && returned.delegate
      ? unwrap(returned.argument)
      : returned;
  if (
    call?.type !== 'CallExpression' ||
    call.callee.type !== 'Identifier' ||
    call.arguments.length !== 1
  ) {
    return false;
  }
  const incoming = call.arguments[0];
  if (
    incoming.type !== 'Identifier' ||
    incoming.name !== callback.params[0].name
  ) {
    return false;
  }
  const binding = findVariable(call.callee, code);
  return (
    binding?.defs.some((definition) => {
      const parameter = insertion.params[0];
      return (
        definition.type === 'Parameter' &&
        definition.node === insertion &&
        parameter?.type === 'ObjectPattern' &&
        parameter.properties.some(
          (property) =>
            property.type === 'Property' &&
            propertyName(property.key) === 'set' &&
            property.value === definition.name,
        )
      );
    }) ?? false
  );
}
