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
  collectResourceBindings,
  createCoreImportTracker,
  isFunction,
  propertyName,
  returnedExpression,
  unwrap,
  walk,
} = require('./declarative-pattern-utils.cjs');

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

    return {
      ImportDeclaration: imports.ImportDeclaration,

      'FunctionExpression, FunctionDeclaration, ArrowFunctionExpression'(fn) {
        // One service factory at a time: its resources and the states beside them.
        if (fn.body.type !== 'BlockStatement') return;
        const resources = collectResourceBindings(fn.body, imports);
        if (resources.size === 0) return;

        for (const statement of fn.body.body) {
          walk(statement, (node) => {
            if (isFunction(node)) return false;
            if (node.type !== 'CallExpression') return undefined;
            if (imports.resolve(calleeName(node) ?? '') !== 'state') return undefined;
            const mirrored = mirroredResource(node.arguments[2], resources);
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
    function mirroredResource(insertion, resources) {
      const members = returnedExpression(insertion);
      if (members?.type !== 'ObjectExpression') return undefined;
      for (const property of members.properties) {
        if (property.type !== 'Property') continue;
        const reaction = unwrap(property.value);
        if (reaction?.type !== 'CallExpression') continue;
        if (!REACTIONS.has(imports.resolve(calleeName(reaction) ?? ''))) continue;
        const source = unwrap(reaction.arguments[0]);
        if (
          source?.type === 'MemberExpression' &&
          !source.computed &&
          propertyName(source.property) === 'value' &&
          source.object.type === 'Identifier' &&
          resources.has(source.object.name) &&
          writesIncomingValue(reaction.arguments[1])
        ) {
          return source.object.name;
        }
      }
      return undefined;
    }
  },
};

/**
 * `(value) => set(value)`, `(r) => update((current) => r?.ok ? r.session : current)`:
 * the callback writes something it reads from the incoming value. A callback
 * that ignores the value (a counter of changes, a reset) is not a copy.
 */
function writesIncomingValue(callback) {
  if (!isFunction(callback) || callback.params[0]?.type !== 'Identifier') {
    return false;
  }
  const incoming = callback.params[0].name;
  let writes = false;
  walk(callback.body, (node) => {
    if (
      node.type === 'CallExpression' &&
      ['set', 'update', 'patch'].includes(calleeName(node))
    ) {
      walk(node, (child) => {
        if (child.type === 'Identifier' && child.name === incoming) {
          writes = true;
        }
      });
    }
  });
  return writes;
}
