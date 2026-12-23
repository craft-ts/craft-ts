// A `query` generator loader is never resumed once its attempt is aborted: the
// program driver throws away the generator instead. Whatever its own frame
// reads on the signal is therefore the "not aborted" answer, every time, and a
// `finally` around one of its suspensions is skipped.
//
// The loader of a retriggered `mutation` / `asyncProcess` run IS resumed, so
// those are left alone, and so is any callback declared in the loader: it can
// run after the abort.
//
// Interim on the `finally` half: the driver could call `iterator.return()` on
// cancellation, as `break` does for `for…of`. Revisit this rule if it does.

const ABORT_READS = new Set(['aborted', 'reason', 'throwIfAborted']);

module.exports = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow abort checks and `finally` cleanup in the body of a query loader, which is never resumed once aborted.',
    },
    schema: [],
    messages: {
      deadRead:
        "`abortSignal.{{property}}` cannot observe an abort here: an aborted `query` loader is never resumed, so the code after `yield*` (and `finally`) does not run. To release a resource, hook it on the abort before the first await: abortSignal.addEventListener('abort', () => void request.then(release, () => undefined), { once: true }). To cancel the request itself, pass abortSignal to the SDK.",
      deadFinally:
        "This `finally` is skipped when the attempt is aborted: an aborted `query` loader is never resumed after `yield*`. To release what the load only uses, hook the request itself: `void request.then(release, release)`. To release what the loaded value holds, hook the abort: abortSignal.addEventListener('abort', () => void request.then(release, () => undefined), { once: true }).",
    },
  },

  create(context) {
    // Local binding -> exported name, for `@craft-ts/core`.
    const imports = new Map();
    const namespaces = new Set();
    const loaders = new Set();
    const suspendingTries = new Set();

    return {
      ImportDeclaration(node) {
        if (String(node.source.value) !== '@craft-ts/core') return;

        for (const specifier of node.specifiers) {
          const local = specifier.local.name;
          if (specifier.type === 'ImportSpecifier') {
            imports.set(local, keyName(specifier.imported));
          } else {
            namespaces.add(local);
          }
        }
      },

      CallExpression(node) {
        if (craftName(node.callee) !== 'query') return;

        // `query(name, config)`; insertions follow and are not the config.
        for (const argument of node.arguments.slice(0, 2)) {
          const config = resolveValue(argument);
          if (config?.type !== 'ObjectExpression') continue;

          for (const property of config.properties) {
            if (property.type !== 'Property' || property.computed) continue;
            if (keyName(property.key) !== 'loader') continue;

            const loader = resolveGenerator(property.value);
            if (loader && !loaders.has(loader)) {
              loaders.add(loader);
              checkLoader(loader);
            }
          }
        }
      },

      YieldExpression(node) {
        for (
          let current = node.parent;
          current && !isFunction(current);
          current = current.parent
        ) {
          if (current.type === 'TryStatement') suspendingTries.add(current);
        }
      },

      // Last, so that a loader declared before its `query` call is known.
      'Program:exit'() {
        for (const statement of suspendingTries) {
          if (!statement.finalizer) continue;
          const frame = enclosingFunction(statement);
          if ([...loaders].some((loader) => isLoaderFrame(frame, loader))) {
            context.report({
              node: statement.finalizer,
              messageId: 'deadFinally',
            });
          }
        }
      },
    };

    function craftName(callee) {
      if (callee.type === 'Identifier') {
        return imports.get(callee.name);
      }
      if (callee.type !== 'MemberExpression') return undefined;
      return namespaces.has(callee.object.name)
        ? memberName(callee)
        : undefined;
    }

    // The loader itself: it is dropped on abort. Any other function can still
    // run afterwards.
    function isLoaderFrame(frame, loader) {
      return frame === loader;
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

    // The function the loader runs, through the wrappers that keep its frame.
    function resolveFunction(node) {
      const value = resolveValue(node);
      if (!value) return undefined;
      if (isFunction(value)) return value;
      if (value.type !== 'CallExpression') return undefined;
      const { callee } = value;
      if (craftName(callee) === 'craftGen') {
        return resolveFunction(value.arguments[0]);
      }
      // `craftGen(function* () {}).pipe(…)`
      return memberName(callee) === 'pipe'
        ? resolveFunction(callee.object)
        : undefined;
    }

    // A `query` loader is only dropped when it is a generator; an `async` one
    // is resumed.
    function resolveGenerator(node) {
      const loader = resolveFunction(node);
      return loader?.generator ? loader : undefined;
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
          const frame = enclosingFunction(reference.identifier);
          if (!isLoaderFrame(frame, loader)) continue;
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

function isFunction(node) {
  return (
    node.type === 'FunctionExpression' ||
    node.type === 'FunctionDeclaration' ||
    node.type === 'ArrowFunctionExpression'
  );
}

function enclosingFunction(node) {
  let current = node.parent;
  while (current && !isFunction(current)) current = current.parent;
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
