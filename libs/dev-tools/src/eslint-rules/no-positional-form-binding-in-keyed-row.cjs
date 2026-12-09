function isInlineFunction(node) {
  return (
    node?.type === 'ArrowFunctionExpression' ||
    node?.type === 'FunctionExpression'
  );
}

// A selector may read the index at mount before returning a field. Do not
// follow arbitrary control flow or other function calls.
function resultOf(fn) {
  if (!isInlineFunction(fn)) return;
  if (fn.body.type !== 'BlockStatement') return fn.body;
  const statements = fn.body.body;
  if (
    statements
      .slice(0, -1)
      .every((s) => s.type === 'VariableDeclaration' && s.kind === 'const') &&
    statements.at(-1)?.type === 'ReturnStatement'
  ) {
    return statements.at(-1).argument;
  }
}

module.exports = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Keep editable form bindings in keyed forNode rows addressed by identity, not by the row index.',
    },
    schema: [],
    messages: {
      positionalField:
        'This row is tracked by {{key}}, but its editable field is selected by position. Inserting, removing or reordering rows can bind it to a different item. Select the field or write by the same stable identity as track.',
    },
  },
  create(context) {
    const source = context.sourceCode ?? context.getSourceCode();

    function variable(node) {
      if (node?.type !== 'Identifier') return;
      for (let scope = source.getScope(node); scope; scope = scope.upper) {
        const binding = scope.set.get(node.name);
        if (binding) return binding;
      }
    }

    function resolve(node, seen = new Set()) {
      while (
        [
          'TSAsExpression',
          'TSSatisfiesExpression',
          'TSNonNullExpression',
          'TSTypeAssertion',
          'ChainExpression',
        ].includes(node?.type)
      ) {
        node = node.expression;
      }
      const binding = variable(node);
      if (binding?.defs.length !== 1 || seen.has(binding)) return node;
      const { type, parent, node: def } = binding.defs[0];
      if (
        type !== 'Variable' ||
        parent.kind !== 'const' ||
        def.id.type !== 'Identifier' ||
        !def.init
      )
        return node;
      seen.add(binding);
      return resolve(def.init, seen);
    }

    function imported(node, name, pkg) {
      node = resolve(node);
      const def = variable(node)?.defs[0];
      return (
        def?.type === 'ImportBinding' &&
        def.node.type === 'ImportSpecifier' &&
        (def.node.imported.name ?? def.node.imported.value) === name &&
        def.parent.source.value === pkg
      );
    }

    function rowAt(fn) {
      const call = fn.parent;
      if (
        call?.type !== 'CallExpression' ||
        call.arguments[2] !== fn ||
        !imported(call.callee, 'forNode', '@craft-ts/component')
      )
        return;
      return call;
    }

    function trackKey(options) {
      if (
        options?.type !== 'ObjectExpression' ||
        options.properties.some(
          (prop) => prop.type !== 'Property' || prop.computed,
        )
      )
        return;
      const track = options.properties.findLast(
        (prop) => (prop.key.name ?? prop.key.value) === 'track',
      )?.value;
      const key = resultOf(track);
      const item = variable(track?.params?.[0]);
      if (
        item &&
        key?.type === 'MemberExpression' &&
        !key.computed &&
        !key.optional &&
        variable(key.object) === item
      )
        return key.property.name;
    }

    function selectsPosition(field, index) {
      field = resolve(field);
      if (isInlineFunction(field)) field = resolve(resultOf(field));
      const seen = new Set();
      while (field?.type === 'MemberExpression' && !field.computed) {
        if (seen.has(field)) return false;
        seen.add(field);
        field = resolve(field.object);
      }
      if (
        field?.type !== 'CallExpression' ||
        field.arguments.length !== 1 ||
        field.callee.type !== 'MemberExpression' ||
        field.callee.computed ||
        field.callee.property.name !== 'item'
      )
        return;
      let arg = resolve(field.arguments[0]);
      if (arg?.type === 'YieldExpression' && arg.delegate)
        arg = resolve(arg.argument);
      return (
        arg?.type === 'CallExpression' &&
        arg.arguments.length === 0 &&
        variable(resolve(arg.callee)) === index
      );
    }

    return {
      CallExpression(node) {
        if (!imported(node.callee, 'CraftFieldDirective', '@craft-ts/core'))
          return;
        for (let ancestor = node.parent; ancestor; ancestor = ancestor.parent) {
          const row = rowAt(ancestor);
          if (!row) continue;
          const index = variable(ancestor.params?.[1]);
          const key = trackKey(row.arguments[1]);
          if (index && key && selectsPosition(node.arguments[0], index)) {
            context.report({
              node: node.arguments[0],
              messageId: 'positionalField',
              data: { key },
            });
          }
          // Do not infer identity across nested row render callbacks.
          break;
        }
      },
    };
  },
};
