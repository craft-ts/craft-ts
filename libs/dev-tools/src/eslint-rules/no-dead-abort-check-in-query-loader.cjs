// A `query` generator loader is never resumed once its attempt is aborted: the
// program driver throws away the generator instead. Whatever its own frame
// reads on the signal is therefore the "not aborted" answer, every time.
//
// `mutation` and `asyncProcess` loaders ARE resumed, so they are left alone, and
// so is any callback declared in the loader: it can run after the abort.

const ABORT_READS = new Set(['aborted', 'reason', 'throwIfAborted']);

module.exports = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow reading abortSignal.aborted, reason, or throwIfAborted() in the body of a query generator loader, which is never resumed once aborted.',
    },
    schema: [],
    messages: {
      deadRead:
        "`abortSignal.{{property}}` cannot observe an abort here: an aborted `query` generator loader is never resumed, so the code after `yield*` (and `finally`) does not run. To release a resource, hook it on the abort before the first await: abortSignal.addEventListener('abort', () => void request.then(release, () => undefined), { once: true }). To cancel the request itself, pass abortSignal to the SDK.",
    },
  },

  create(context) {
    const queryBindings = new Set();
    const namespaces = new Set();
    const craftGenBindings = new Set();
    const checkedLoaders = new Set();

    return {
      ImportDeclaration(node) {
        if (node.source.value !== '@craft-ts/core') return;
        for (const specifier of node.specifiers) {
          if (specifier.type === 'ImportNamespaceSpecifier') {
            namespaces.add(specifier.local.name);
          } else if (specifier.type === 'ImportSpecifier') {
            const imported = keyName(specifier.imported);
            if (imported === 'query') queryBindings.add(specifier.local.name);
            if (imported === 'craftGen') {
              craftGenBindings.add(specifier.local.name);
            }
          }
        }
      },

      CallExpression(node) {
        if (!isQueryCall(node.callee)) return;

        // `query(name, config)`; insertions follow and are not the config.
        for (const argument of node.arguments.slice(0, 2)) {
          const config = resolveValue(argument);
          if (config?.type !== 'ObjectExpression') continue;

          for (const property of config.properties) {
            if (property.type !== 'Property' || property.computed) continue;
            if (keyName(property.key) !== 'loader') continue;

            const loader = resolveGenerator(property.value);
            if (loader && !checkedLoaders.has(loader)) {
              checkedLoaders.add(loader);
              checkLoader(loader);
            }
          }
        }
      },
    };

    function isQueryCall(callee) {
      if (callee.type === 'Identifier') return queryBindings.has(callee.name);
      return (
        callee.type === 'MemberExpression' &&
        namespaces.has(callee.object.name) &&
        memberName(callee) === 'query'
      );
    }

    function findVariable(identifier) {
      let scope = context.sourceCode.getScope(identifier);
      while (scope) {
        const variable = scope.set.get(identifier.name);
        if (variable) return variable;
        scope = scope.upper;
      }
      return undefined;
    }

    // Follows a local `const config = …` or `function* load() {}` declaration.
    function resolveValue(node) {
      if (node?.type !== 'Identifier') return unwrapTypes(node);
      const definition = findVariable(node)?.defs[0];
      if (definition?.type === 'FunctionName') return definition.node;
      if (
        definition?.type === 'Variable' &&
        definition.node.id.type === 'Identifier'
      ) {
        return unwrapTypes(definition.node.init);
      }
      return undefined;
    }

    function resolveGenerator(node) {
      const value = resolveValue(node);
      if (!value) return undefined;
      if (value.generator) return value;
      if (value.type !== 'CallExpression') return undefined;
      const { callee } = value;
      if (callee.type === 'Identifier' && craftGenBindings.has(callee.name)) {
        return resolveGenerator(value.arguments[0]);
      }
      // `craftGen(function* () {}).pipe(…)`
      return memberName(callee) === 'pipe'
        ? resolveGenerator(callee.object)
        : undefined;
    }

    function checkLoader(loader) {
      const parameter = loader.params[0];
      if (parameter) bind(parameter, 'context', loader);
    }

    // `kind` says what the pattern receives: the loader context or its signal.
    function bind(pattern, kind, loader) {
      if (pattern.type === 'AssignmentPattern') {
        bind(pattern.left, kind, loader);
      } else if (pattern.type === 'Identifier') {
        for (const reference of findVariable(pattern)?.references ?? []) {
          // Skips the declaration's own write, and every nested callback.
          if (!reference.isRead()) continue;
          if (enclosingFunction(reference.identifier) !== loader) continue;
          use(reference.identifier, kind, loader);
        }
      } else if (pattern.type === 'ObjectPattern') {
        for (const property of pattern.properties) {
          if (property.type === 'RestElement') {
            if (kind === 'context') bind(property.argument, kind, loader);
            continue;
          }
          const name = property.computed
            ? property.key.value
            : keyName(property.key);
          if (kind === 'context') {
            if (name === 'abortSignal') bind(property.value, 'signal', loader);
          } else if (ABORT_READS.has(name)) {
            report(property, name);
          }
        }
      }
    }

    function use(node, kind, loader) {
      let current = node;
      while (isTypeWrapper(current.parent)) current = current.parent;
      const parent = current.parent;

      if (parent.type === 'VariableDeclarator' && parent.init === current) {
        bind(parent.id, kind, loader);
      } else if (
        parent.type === 'MemberExpression' &&
        parent.object === current
      ) {
        const name = memberName(parent);
        if (kind === 'signal' && ABORT_READS.has(name)) report(parent, name);
        if (kind === 'context' && name === 'abortSignal') {
          use(parent, 'signal', loader);
        }
      }
    }

    function report(node, property) {
      context.report({ node, messageId: 'deadRead', data: { property } });
    }
  },
};

function enclosingFunction(node) {
  let current = node.parent;
  while (current && !/Function/.test(current.type)) current = current.parent;
  return current;
}

// `context?.abortSignal`, `signal!`, `signal as AbortSignal`.
function isTypeWrapper(node) {
  return (
    node?.type === 'ChainExpression' ||
    node?.type === 'TSNonNullExpression' ||
    node?.type === 'TSAsExpression' ||
    node?.type === 'TSSatisfiesExpression'
  );
}

function unwrapTypes(node) {
  return isTypeWrapper(node) ? unwrapTypes(node.expression) : node;
}

function memberName(node) {
  if (node.type !== 'MemberExpression') return undefined;
  if (!node.computed) return node.property.name;
  return node.property.type === 'Literal' ? node.property.value : undefined;
}

function keyName(node) {
  return node.type === 'Identifier' ? node.name : node.value;
}
