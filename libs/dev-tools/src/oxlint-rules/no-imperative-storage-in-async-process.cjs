const { isFunctionNode } = require('./craft-insertion-utils.cjs');
const {
  STORAGE_WRITES,
  createBrowserBoundaries,
} = require('./browser-boundary-calls.cjs');
const { loaderOf } = require('./resource-loader-utils.cjs');

module.exports = {
  meta: {
    type: 'suggestion',
    docs: {
      description:
        'Disallow writing browser storage from the loader of an asyncProcess, except through a Craft boundary in a craftService.',
    },
    schema: [],
    messages: {
      storage:
        'This asyncProcess loader writes browser storage itself. Use insertPersisted(craftUnique({ storeName, key }), ...) to persist reactive state, or, for a key built from the params, declare the asyncProcess in a craftService and write with yield* LocalStorage.setItem(key, value).',
    },
  },

  create(context) {
    const sourceCode = context.sourceCode ?? context.getSourceCode();
    const { resolveReference, calleeName, callsOf } =
      createBrowserBoundaries(sourceCode);
    const loaders = new Map();

    return {
      CallExpression(node) {
        if (calleeName(node) !== 'asyncProcess') return;
        const loader = resolveReference(loaderOf(node));
        if (!isFunctionNode(loader)) return;
        const insideService = sourceCode
          .getAncestors(node)
          .some((ancestor) => calleeName(ancestor) === 'craftService');
        loaders.set(loader, insideService && loaders.get(loader) !== false);
      },

      'Program:exit'() {
        const reported = new Set();
        for (const [loader, insideService] of loaders) {
          for (const { node, kind, method, browserGlobal } of callsOf(loader)) {
            if (kind !== 'storage' || !STORAGE_WRITES.has(method)) continue;
            if (reported.has(node) || (insideService && !browserGlobal))
              continue;
            reported.add(node);
            context.report({ node, messageId: 'storage' });
          }
        }
      },
    };
  },
};
