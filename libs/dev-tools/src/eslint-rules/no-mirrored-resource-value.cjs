/**
 * A `state` that copies a resource's value whenever it changes is a second
 * source of truth (see "Which primitive should I use?": don't put a query
 * result into a state). The copy lags one recomputation behind, survives the
 * resource being reset, and needs its own write to clear it. Read the
 * resource's value where it is needed; when the value must also be cleared or
 * corrected locally, publish the resource's own `set` from its insertion.
 *
 * The same invariant, through the declarative reactions: an
 * `insertStateReactOnMutation` whose `update` returns `mutationValue`, or an
 * `insertReactOnQuery` that writes `queryValue` with `set` / `update`, copies a
 * remote value. Only the whole value counts: a transformed or extracted value
 * (`.map(...)`, `mutationValue.email`, `[...stateValue, mutationValue]`) may be
 * a legitimate derivation or local data and stays accepted.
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
const { insertionStatementCalls } = require('./craft-insertion-utils.cjs');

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
      mirrorReaction:
        "'{{state}}' copies the value of '{{source}}' as it is: a remote value duplicated in a local state, two sources of truth. Derive it instead of copying it: read '{{source}}.value' where it is needed (a craftComputed or the template) and let the mutation reload the query that owns it with insertReactOnMutation. Keep a state for purely local data, or store a transformation of the value.",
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
            const copied = copiedReactionSource(node.arguments.slice(2));
            if (copied) {
              context.report({
                node,
                messageId: 'mirrorReaction',
                data: { state: stateName(node), source: copied },
              });
              return false;
            }
            const mirrored = mirroredResource(node.arguments[2]);
            if (mirrored) {
              context.report({
                node,
                messageId: 'mirror',
                data: {
                  state: stateName(node),
                  resource: mirrored,
                },
              });
            }
            return false;
          });
        }
      },
    };

    function stateName(node) {
      return node.arguments[0]?.type === 'Literal'
        ? String(node.arguments[0].value)
        : 'This state';
    }

    /**
     * The mutation or query a state insertion copies as it is through
     * `insertStateReactOnMutation` / `insertReactOnQuery`, if any. Only a
     * direct copy counts: a transformed value may be a legitimate derivation.
     */
    function copiedReactionSource(insertions) {
      for (const insertion of insertions) {
        let found;
        walk(insertion, (node) => {
          if (found || isFunction(node)) return false;
          if (node.type !== 'CallExpression') return undefined;
          const name = imports.resolve(calleeName(node) ?? '');
          const source = unwrap(node.arguments[0]);
          const options = unwrap(node.arguments[1]);
          if (
            (name === 'insertStateReactOnMutation' ||
              name === 'insertReactOnQuery') &&
            source?.type === 'Identifier' &&
            options?.type === 'ObjectExpression'
          ) {
            const update = options.properties.find(
              (property) =>
                property.type === 'Property' &&
                propertyName(property.key) === 'update',
            )?.value;
            const key =
              name === 'insertStateReactOnMutation'
                ? 'mutationValue'
                : 'queryValue';
            const copies =
              name === 'insertStateReactOnMutation'
                ? returnsIncoming(update, key)
                : writesIncoming(update, key);
            if (copies) found = source.name;
          }
          return undefined;
        });
        if (found) return found;
      }
      return undefined;
    }

    /** The resource a state's insertion copies through a reaction, if any. */
    function mirroredResource(insertion) {
      if (!isFunction(insertion)) return undefined;
      for (const reaction of insertionStatementCalls(insertion)) {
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

/** The identifiers bound to `context[key]` in a reaction callback. */
function incomingBindings(callback, key) {
  if (!isFunction(callback)) return undefined;
  const [parameter] = callback.params;
  if (parameter?.type === 'ObjectPattern') {
    const names = new Set();
    for (const property of parameter.properties) {
      if (
        property.type === 'Property' &&
        propertyName(property.key) === key &&
        property.value.type === 'Identifier'
      ) {
        names.add(property.value.name);
      }
    }
    return { names, context: undefined };
  }
  if (parameter?.type === 'Identifier') {
    return { names: new Set(), context: parameter.name };
  }
  return undefined;
}

/** `value` or `context.key`: the whole incoming value, untouched. */
function isIncomingCopy(expression, bindings, key) {
  const node = unwrap(expression);
  if (node?.type === 'Identifier') return bindings.names.has(node.name);
  return (
    node?.type === 'MemberExpression' &&
    !node.computed &&
    bindings.context !== undefined &&
    node.object.type === 'Identifier' &&
    node.object.name === bindings.context &&
    propertyName(node.property) === key
  );
}

/** `update: ({ mutationValue }) => mutationValue` . */
function returnsIncoming(update, key) {
  const bindings = incomingBindings(update, key);
  return (
    bindings !== undefined &&
    isIncomingCopy(returnedExpression(update), bindings, key)
  );
}

/** `update: ({ queryValue }) => x.set(queryValue)` / `x.update(() => queryValue)`. */
function writesIncoming(update, key) {
  const bindings = incomingBindings(update, key);
  const call = bindings && returnedExpression(update);
  if (call?.type !== 'CallExpression') return false;
  const callee = unwrap(call.callee);
  const method =
    callee?.type === 'MemberExpression' && !callee.computed
      ? propertyName(callee.property)
      : callee?.type === 'Identifier'
        ? callee.name
        : undefined;
  const [argument] = call.arguments;
  if (method === 'set') return isIncomingCopy(argument, bindings, key);
  if (method === 'update' && isFunction(argument)) {
    return (
      argument.params.length === 0 &&
      isIncomingCopy(returnedExpression(argument), bindings, key)
    );
  }
  return false;
}
