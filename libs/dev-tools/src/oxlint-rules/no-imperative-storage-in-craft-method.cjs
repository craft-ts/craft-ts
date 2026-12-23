const { isFunctionNode } = require('./craft-insertion-utils.cjs');
const {
  CORE_PACKAGE,
  unwrap,
  walk,
} = require('./declarative-pattern-utils.cjs');

const methods = {
  storage: new Set([
    'getItem',
    'setItem',
    'removeItem',
    'clear',
    'key',
    'length',
  ]),
  location: new Set(['reload', 'assign', 'replace']),
};
const directBoundaries = new Map([
  ['LocalStorage', 'storage'],
  ['SessionStorage', 'storage'],
  ['BrowserLocation', 'location'],
]);
const browserGlobals = new Map([
  ['localStorage', 'storage'],
  ['sessionStorage', 'storage'],
  ['storage', 'storage'],
  ['storageService', 'storage'],
  ['location', 'location'],
]);
const adapters = new Map([
  ['LocalStorageService', 'storage'],
  ['SessionStorageService', 'storage'],
  ['BrowserLocationService', 'location'],
]);

module.exports = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow direct storage and imperative location access inside a craftMethod.',
    },
    schema: [],
    messages: {
      storage:
        'Direct storage access is forbidden inside a craftMethod. Use insertQueryCache(craftUnique({ storeName, key }), ...) to persist reactive state, or inject a storage adapter in a craftService for explicit storage operations.',
      location:
        'Imperative BrowserLocation.{{method}}(...) is forbidden inside a craftMethod. Use CraftRouter for app navigation, a route guard for access conditions, or inject a location adapter in a craftService for an intentional browser operation.',
    },
  },

  create(context) {
    const sourceCode = context.sourceCode ?? context.getSourceCode();
    const callbacks = new Map();

    return {
      CallExpression(node) {
        if (calleeName(node) !== 'craftMethod') return;
        // Both overloads take the callback last, even if the receiver is a function.
        const callback = resolveReference(node.arguments.at(-1));
        if (!isFunctionNode(callback)) return;
        const insideService = sourceCode
          .getAncestors(node)
          .some((ancestor) => calleeName(ancestor) === 'craftService');
        // A shared callback is exempt only if every registration is in a service.
        callbacks.set(
          callback,
          insideService && callbacks.get(callback) !== false,
        );
      },

      'Program:exit'() {
        const reported = new Set();
        for (const [callback, insideService] of callbacks) {
          walk(callback.body, (node) => {
            if (node.type !== 'CallExpression' || reported.has(node)) return;
            const callee = unwrap(node.callee);
            const method = memberName(callee);
            if (!methods.storage.has(method) && !methods.location.has(method))
              return;
            const receiver = resolveReference(callee.object);
            const initializer =
              receiver?.type === 'YieldExpression'
                ? unwrap(receiver.argument)
                : receiver;
            const adapter = adapters.get(calleeName(initializer));
            // Injected adapters are allowed in services; direct boundaries aren't.
            if (adapter && insideService) return;
            const kind =
              adapter ??
              directBoundaries.get(coreExport(receiver)) ??
              browserGlobals.get(globalName(receiver));
            if (!kind || !methods[kind].has(method)) return;
            reported.add(node);
            context.report({ node, messageId: kind, data: { method } });
          });
        }
      },
    };

    function binding(identifier) {
      for (
        let scope = sourceCode.getScope(identifier);
        scope;
        scope = scope.upper
      ) {
        const variable = scope.set.get(identifier.name);
        if (variable && variable.isValueVariable !== false) return variable;
      }
      return undefined;
    }

    // Follow same-file bindings with no writes beyond their initialisation.
    function resolveReference(expression, seen = new Set()) {
      const node = unwrap(expression);
      if (node?.type === 'TSTypeAssertion')
        return resolveReference(node.expression, seen);
      if (node?.type !== 'Identifier') return node;
      const variable = binding(node);
      if (variable?.defs.length !== 1) return node;
      const [definition] = variable.defs;
      if (
        variable.references.some(
          (reference) => reference.isWrite() && !reference.init,
        )
      )
        return node;
      if (definition.type === 'FunctionName') return definition.node;
      if (
        definition.type !== 'Variable' ||
        definition.node.id.type !== 'Identifier' ||
        !definition.node.init
      )
        return node;
      if (seen.has(variable)) return undefined;
      seen.add(variable);
      return resolveReference(definition.node.init, seen);
    }

    function coreImport(node) {
      if (node?.type !== 'Identifier') return undefined;
      const definition = binding(node)?.defs[0];
      return definition?.type === 'ImportBinding' &&
        definition.parent.source.value === CORE_PACKAGE &&
        definition.parent.importKind !== 'type' &&
        definition.node.importKind !== 'type'
        ? definition.node
        : undefined;
    }

    function coreExport(node) {
      if (node?.type === 'MemberExpression') {
        const namespace = coreImport(resolveReference(node.object));
        return namespace?.type === 'ImportNamespaceSpecifier'
          ? memberName(node)
          : undefined;
      }
      const specifier = coreImport(node);
      return specifier?.type === 'ImportSpecifier'
        ? (specifier.imported.name ?? specifier.imported.value)
        : undefined;
    }

    function globalName(node) {
      return node?.type === 'Identifier' && !binding(node)?.defs.length
        ? node.name
        : undefined;
    }

    function calleeName(call) {
      if (call?.type !== 'CallExpression') return undefined;
      const callee = resolveReference(call.callee);
      return coreExport(callee) ?? globalName(callee);
    }
  },
};

function memberName(node) {
  if (node?.type !== 'MemberExpression') return undefined;
  if (!node.computed && node.property.type === 'Identifier')
    return node.property.name;
  if (
    node.property.type === 'Literal' &&
    typeof node.property.value === 'string'
  ) {
    return node.property.value;
  }
  return undefined;
}
