const WRITE_METHODS = new Set(['set', 'patch', 'update']);

module.exports = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Require set, patch, and update insertion writes to be delegated with yield* inside generator functions.',
    },
    schema: [],
    messages: {
      requireYield:
        'Insertion writes through set(...), patch(...), and update(...) must be delegated with `yield*` inside a generator function.',
    },
  },

  create(context) {
    const sourceCode = context.sourceCode ?? context.getSourceCode();
    const insertionWriteBindings = new Set();

    return {
      FunctionDeclaration: collectInsertionWriteBindings,
      FunctionExpression: collectInsertionWriteBindings,
      ArrowFunctionExpression: collectInsertionWriteBindings,

      CallExpression(node) {
        const generator = enclosingGeneratorFunction(node);
        if (!generator || isDelegated(node) || !isInsertionWrite(node)) {
          return;
        }
        // A write in the body of the insertion generator itself (the function
        // receiving the context) runs once at setup; only generator methods
        // declared inside it must delegate their writes.
        if (declaringFunction(node.callee) === generator) return;

        context.report({ node, messageId: 'requireYield' });
      },
    };

    function isInsertionWrite(node) {
      const callee = node.callee;
      if (callee.type === 'Identifier') {
        return insertionWriteBindings.has(callee.name);
      }
      return false;
    }

    function declaringFunction(identifier) {
      let scope = sourceCode.getScope
        ? sourceCode.getScope(identifier)
        : undefined;
      while (scope) {
        const variable = scope.set.get(identifier.name);
        if (variable) {
          const definition = variable.defs[0];
          return definition?.type === 'Parameter' ? definition.node : undefined;
        }
        scope = scope.upper;
      }
      return undefined;
    }

    function collectInsertionWriteBindings(node) {
      for (const parameter of node.params) {
        if (parameter.type !== 'ObjectPattern') continue;

        for (const property of parameter.properties) {
          if (
            property.type !== 'Property' ||
            property.computed ||
            property.key.type !== 'Identifier'
          ) {
            continue;
          }

          const key = property.key.name;
          if (!WRITE_METHODS.has(key)) continue;

          if (property.value.type === 'Identifier') {
            insertionWriteBindings.add(property.value.name);
          }
        }
      }
    }
  },
};

function enclosingGeneratorFunction(node) {
  let current = node.parent;
  while (current) {
    if (current.type === 'ArrowFunctionExpression') return undefined;
    if (
      current.type === 'FunctionDeclaration' ||
      current.type === 'FunctionExpression'
    ) {
      return current.generator === true ? current : undefined;
    }
    current = current.parent;
  }
  return undefined;
}

function isDelegated(node) {
  let parent = node.parent;
  while (
    parent &&
    ['ChainExpression', 'TSAsExpression', 'TSTypeAssertion'].includes(
      parent.type,
    )
  ) {
    parent = parent.parent;
  }
  return parent?.type === 'YieldExpression' && parent.delegate === true;
}
