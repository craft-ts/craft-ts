const COMPONENT_MODULE = '@craft-ts/component';
const CORE_MODULE = '@craft-ts/core';
const EFFECT_MODULE = '@craft-ts/effect';
const STREAM_MODULE = '@craft-ts/stream';

// The primitives a component factory may declare and then read, by package.
const PRIMITIVES = new Map([
  [
    CORE_MODULE,
    new Set([
      'asyncProcess',
      'craftStateMachine',
      'mutation',
      'query',
      'queryParams',
      'state',
    ]),
  ],
  [
    EFFECT_MODULE,
    new Set(['asyncProcessEffect', 'mutationEffect', 'queryEffect']),
  ],
  [STREAM_MODULE, new Set(['streamSignal'])],
]);
// Calls that read the source handed to them rather than one of its members.
const SOURCE_READERS = new Set(['craftUse', 'settled']);

module.exports = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Do not read a primitive in the craftComponent factory that declares it.',
    },
    schema: [],
    messages: {
      readInBinding:
        "Do not call '{{name}}' in the craftComponent factory that declares it. The read makes the factory run again, which declares a new '{{name}}': its value is lost and its loader restarts, endlessly for a query. Pass the reader to a binding (p({{name}}.status)), read it inside a binding or a craft block, or declare '{{name}}' in the component's craftService.",
    },
  },

  create(context) {
    const sourceCode = context.sourceCode ?? context.getSourceCode();
    const imports = {
      [COMPONENT_MODULE]: new Map(),
      [CORE_MODULE]: new Map(),
      [EFFECT_MODULE]: new Map(),
      [STREAM_MODULE]: new Map(),
    };

    return {
      ImportDeclaration(node) {
        const locals = imports[node.source.value];
        if (!locals) return;
        for (const specifier of node.specifiers) {
          if (specifier.type !== 'ImportSpecifier') continue;
          locals.set(specifier.local.name, importedName(specifier.imported));
        }
      },

      CallExpression(node) {
        if (imported(node, COMPONENT_MODULE) !== 'craftComponent') return;
        const factory = node.arguments[1];
        if (!factory || !isFunction(factory)) return;

        const declared = new Set();
        walkBody(factory.body, (candidate) => {
          if (
            candidate.type !== 'VariableDeclarator' ||
            !isPrimitiveDeclaration(candidate.init)
          ) {
            return;
          }
          for (const variable of sourceCode.getDeclaredVariables(
            candidate.parent,
          )) {
            if (
              variable.defs.some((definition) => definition.node === candidate)
            ) {
              declared.add(variable);
            }
          }
        });
        if (declared.size === 0) return;

        walkBody(factory.body, (candidate) => {
          if (candidate.type !== 'CallExpression') return;
          const read = readTarget(candidate, declared);
          if (!read) return;
          context.report({
            node: candidate,
            messageId: 'readInBinding',
            data: { name: read.name },
          });
          return 'skip';
        });
      },
    };

    /** `yield* query(...)`, through `.pipe(...)` and `craftPrivate(...)`. */
    function isPrimitiveDeclaration(init) {
      if (init?.type !== 'YieldExpression' || !init.delegate) return false;
      let call = init.argument;
      while (call?.type === 'CallExpression') {
        if (isPrimitiveCall(call)) return true;
        if (imported(call, CORE_MODULE) === 'craftPrivate')
          call = call.arguments[0];
        else if (call.callee.type === 'MemberExpression') {
          call = call.callee.object;
        } else return false;
      }
      return false;
    }

    function isPrimitiveCall(call) {
      return [...PRIMITIVES].some(([moduleName, names]) =>
        names.has(imported(call, moduleName)),
      );
    }

    /**
     * The local primitive `call` reads, if any. A read is delegated with
     * `yield*`, or hands the source to a reader; a plain member call selects
     * without reading, and reading that way is refused by
     * `require-yieldable-reactive-read`.
     */
    function readTarget(call, declared) {
      const reader = SOURCE_READERS.has(imported(call, CORE_MODULE));
      const yielded =
        call.parent.type === 'YieldExpression' && call.parent.delegate;
      if (!reader && !yielded) return undefined;
      let root = reader ? call.arguments[0] : call.callee;
      while (
        root?.type === 'MemberExpression' ||
        root?.type === 'CallExpression' ||
        root?.type === 'ChainExpression' ||
        root?.type === 'TSNonNullExpression'
      ) {
        root =
          root.type === 'MemberExpression'
            ? root.object
            : root.type === 'CallExpression'
              ? root.callee
              : root.expression;
      }
      if (root?.type !== 'Identifier') return undefined;
      const variable = variableOf(root);
      return variable && declared.has(variable) ? variable : undefined;
    }

    function variableOf(identifier) {
      let scope = sourceCode.getScope(identifier);
      while (scope) {
        const found = scope.set.get(identifier.name);
        if (found) return found;
        scope = scope.upper;
      }
      return undefined;
    }

    function imported(node, moduleName) {
      return node?.type === 'CallExpression' &&
        node.callee.type === 'Identifier'
        ? imports[moduleName].get(node.callee.name)
        : undefined;
    }

    /** Visits what runs with the factory: nested functions run on their own. */
    function walkBody(node, visit) {
      if (!node || typeof node.type !== 'string' || isFunction(node)) return;
      if (visit(node) === 'skip') return;
      for (const key of sourceCode.visitorKeys[node.type] ?? []) {
        const child = node[key];
        if (Array.isArray(child))
          child.forEach((item) => walkBody(item, visit));
        else walkBody(child, visit);
      }
    }
  },
};

function isFunction(node) {
  return (
    node.type === 'FunctionDeclaration' ||
    node.type === 'FunctionExpression' ||
    node.type === 'ArrowFunctionExpression'
  );
}

function importedName(node) {
  return node.type === 'Identifier' ? node.name : node.value;
}
