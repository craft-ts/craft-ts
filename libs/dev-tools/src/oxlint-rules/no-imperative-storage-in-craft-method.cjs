const { isFunctionNode } = require('./craft-insertion-utils.cjs');
const { createBrowserBoundaries } = require('./browser-boundary-calls.cjs');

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
    const { resolveReference, calleeName, callsOf } =
      createBrowserBoundaries(sourceCode);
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
          for (const { node, kind, method, adapter } of callsOf(callback)) {
            // Injected adapters are allowed in services; direct boundaries aren't.
            if (reported.has(node) || (adapter && insideService)) continue;
            reported.add(node);
            context.report({ node, messageId: kind, data: { method } });
          }
        }
      },
    };
  },
};
