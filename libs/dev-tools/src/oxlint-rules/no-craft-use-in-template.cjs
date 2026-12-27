const { isComponentFactory } = require('./component-factory-utils.cjs');
const { templateRegions } = require('./craft-template-region.cjs');

module.exports = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Forbid craftUse calls while constructing a Craft component template.',
    },
    schema: [],
    messages: {
      forbidden:
        '`craftUse(...)` is forbidden in Craft templates. Pass the reactive reader directly.',
    },
  },

  create(context) {
    const sourceCode = context.sourceCode ?? context.getSourceCode();
    const craftUseNames = new Set(['craftUse']);

    return {
      ImportDeclaration(node) {
        if (node.source.value !== '@craft-ts/core') return;

        for (const specifier of node.specifiers) {
          if (
            specifier.type === 'ImportSpecifier' &&
            specifier.imported.type === 'Identifier' &&
            specifier.imported.name === 'craftUse'
          ) {
            craftUseNames.add(specifier.local.name);
          }
        }
      },
      CallExpression(node) {
        if (
          node.callee.type !== 'Identifier' ||
          !isComponentFactory(node.callee.name) ||
          node.arguments.length < 2
        ) {
          return;
        }

        for (const region of templateRegions(node.arguments[1])) {
          inspectTemplate(region);
        }
      },
    };

    function inspectTemplate(template) {
      walk(template, (node) => {
        if (node !== template && isNestedCraftComponent(node)) {
          return 'skip';
        }

        if (isCraftUseCall(node)) {
          context.report({ node, messageId: 'forbidden' });
        }
      });
    }

    function isCraftUseCall(node) {
      return (
        node.type === 'CallExpression' &&
        node.callee.type === 'Identifier' &&
        craftUseNames.has(node.callee.name)
      );
    }

    function isNestedCraftComponent(node) {
      return (
        node.type === 'CallExpression' &&
        node.callee.type === 'Identifier' &&
        isComponentFactory(node.callee.name)
      );
    }

    function walk(node, visit) {
      if (!node || typeof node.type !== 'string') return;
      if (visit(node) === 'skip') return;

      const keys = sourceCode.visitorKeys[node.type] ?? [];
      for (const key of keys) {
        const child = node[key];
        if (Array.isArray(child)) {
          child.forEach((item) => walk(item, visit));
        } else {
          walk(child, visit);
        }
      }
    }
  },
};
