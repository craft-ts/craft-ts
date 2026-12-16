// A `query` generator loader is never resumed once its attempt is aborted: the
// program driver throws away the generator instead. Whatever its own frame
// reads on the signal is therefore the "not aborted" answer, every time, and a
// `finally` around one of its suspensions is skipped. An Effect generator run by
// such a loader is interrupted the same way, which is what `queryEffect` does.
//
// The loader of a retriggered `mutation` / `asyncProcess` run IS resumed, so
// those are left alone, and so is any callback declared in the loader: it can
// run after the abort.
//
// Interim on the `finally` half: the driver could call `iterator.return()` on
// cancellation, as `break` does for `for…of`. Revisit this rule if it does.

const ABORT_READS = new Set(['aborted', 'reason', 'throwIfAborted']);
const EFFECT_GENERATORS = new Set(['gen', 'fn', 'fnUntraced']);

module.exports = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow abort checks and `finally` cleanup in the body of a query or queryEffect loader, which is never resumed once aborted.',
    },
    schema: [],
    messages: {
      deadRead:
        "`abortSignal.{{property}}` cannot observe an abort here: an aborted `query` loader is never resumed, so the code after `yield*` (and `finally`) does not run. To release a resource, hook it on the abort before the first await: abortSignal.addEventListener('abort', () => void request.then(release, () => undefined), { once: true }). To cancel the request itself, pass abortSignal to the SDK.",
      deadFinally:
        "This `finally` is skipped when the attempt is aborted: an aborted `query` loader is never resumed after `yield*`. To release what the load only uses, hook the request itself: `void request.then(release, release)`. To release what the loaded value holds, hook the abort: abortSignal.addEventListener('abort', () => void request.then(release, () => undefined), { once: true }). In an Effect, use Effect.ensuring or Effect.acquireUseRelease, which run on interruption.",
    },
  },

  create(context) {
    // Local binding -> exported name, for the two Craft packages.
    const imports = { core: new Map(), effect: new Map() };
    const namespaces = { core: new Set(), effect: new Set() };
    const effectModules = new Set();
    const loaders = new Set();
    const suspendingTries = new Set();

    return {
      ImportDeclaration(node) {
        const source = String(node.source.value);
        const craft = {
          '@craft-ts/core': 'core',
          '@craft-ts/effect': 'effect',
        }[source];

        for (const specifier of node.specifiers) {
          const local = specifier.local.name;
          const imported =
            specifier.type === 'ImportSpecifier'
              ? keyName(specifier.imported)
              : undefined;

          if (craft && imported) imports[craft].set(local, imported);
          else if (craft) namespaces[craft].add(local);
          else if (
            (source === 'effect' && imported === 'Effect') ||
            source === 'effect/Effect'
          ) {
            effectModules.add(local);
          }
        }
      },

      CallExpression(node) {
        const primitive = craftName(node.callee);
        if (primitive !== 'query' && primitive !== 'queryEffect') return;

        // `query(name, config)`; insertions follow and are not the config.
        for (const argument of node.arguments.slice(0, 2)) {
          const config = resolveValue(argument);
          if (config?.type !== 'ObjectExpression') continue;

          for (const property of config.properties) {
            if (property.type !== 'Property' || property.computed) continue;
            if (keyName(property.key) !== 'loader') continue;

            const loader =
              primitive === 'query'
                ? resolveGenerator(property.value)
                : resolveFunction(property.value);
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
        return imports.core.get(callee.name) ?? imports.effect.get(callee.name);
      }
      if (callee.type !== 'MemberExpression') return undefined;
      const object = callee.object.name;
      return namespaces.core.has(object) || namespaces.effect.has(object)
        ? memberName(callee)
        : undefined;
    }

    function isEffectGeneratorCall(node) {
      if (node?.type !== 'CallExpression') return false;
      // `Effect.gen(...)`, `Effect.fn(...)` and `Effect.fn('name')(...)`.
      const callee =
        node.callee.type === 'CallExpression'
          ? node.callee.callee
          : node.callee;
      return (
        callee.type === 'MemberExpression' &&
        effectModules.has(callee.object.name) &&
        EFFECT_GENERATORS.has(memberName(callee))
      );
    }

    // The loader itself, or an Effect generator it builds: both are dropped
    // together on abort. Any other function can still run afterwards.
    function isLoaderFrame(frame, loader) {
      let current = frame;
      while (current && current !== loader) {
        if (!current.generator || !isEffectGeneratorCall(current.parent)) {
          return false;
        }
        current = enclosingFunction(current);
      }
      return current === loader;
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
      const wrapper = craftName(callee);
      if (wrapper === 'craftGen' || wrapper === 'effectLoader') {
        return resolveFunction(value.arguments[0]);
      }
      if (isEffectGeneratorCall(value)) {
        return value.arguments.map(resolveFunction).find(Boolean);
      }
      // `craftGen(function* () {}).pipe(…)`
      return memberName(callee) === 'pipe'
        ? resolveFunction(callee.object)
        : undefined;
    }

    // A plain `query` loader is only dropped when it is a generator; an `async`
    // one is resumed. `effectLoader(...)` turns any function into a generator.
    function resolveGenerator(node) {
      const value = resolveValue(node);
      const loader = resolveFunction(node);
      if (!loader) return undefined;
      const isEffectLoader =
        value.type === 'CallExpression' &&
        craftName(value.callee) === 'effectLoader';
      return loader.generator || isEffectLoader ? loader : undefined;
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
