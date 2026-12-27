const {
  COMPONENT_FACTORIES,
  isComponentFactory,
} = require('./component-factory-utils.cjs');
const {
  getPropertyName,
  isEventProperty,
} = require('./template-event-utils.cjs');

const CRAFT_PACKAGE = /^@craft-ts\//;

/**
 * `event.target.closest('button')?.value`: the item a gesture belongs to is
 * rebuilt from the DOM, after it was written there. A list item already holds
 * its own data, so the handler reads it and calls one action.
 */
module.exports = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Forbid `.closest(...)` in a template event handler: an item hands its data to the action by closure, not through the DOM.',
    },
    schema: [],
    messages: {
      closest:
        '`.closest(...)` in a template event handler finds the item through the DOM. Let the item hand its data to one action by closure: `click: function* () { yield* todos.remove((yield* todo()).id) }`. The action takes the id, not the Event.',
    },
  },

  create(context) {
    const sourceCode = context.sourceCode ?? context.getSourceCode();
    const componentNames = new Set([...COMPONENT_FACTORIES]);

    return {
      ImportDeclaration(node) {
        if (!CRAFT_PACKAGE.test(String(node.source.value))) return;
        for (const specifier of node.specifiers) {
          if (
            specifier.type !== 'ImportSpecifier' ||
            specifier.imported.type !== 'Identifier'
          ) {
            continue;
          }
          const imported = specifier.imported.name;
          if (isComponentFactory(imported)) {
            componentNames.add(specifier.local.name);
          }
        }
      },

      CallExpression(node) {
        if (node.callee.type !== 'Identifier') return;
        const name = node.callee.name;

        if (componentNames.has(name) && node.arguments.length >= 2) {
          inspectTemplate(node.arguments[1]);
        }
      },
    };

    function inspectTemplate(template) {
      walkTemplate(template, (node) => {
        if (node.type !== 'Property' || node.computed) return;
        const callback = node.value;
        if (!isFunction(callback)) return;
        // Same reach as `no-imperative-template-action-chain`: a DOM event
        // property, or a generator prop (`trigger: function* () {}`) that the
        // component runs on a gesture.
        if (!isEventProperty(node) && !callback.generator) return;
        reportClosest(callback.body);
      });
    }

    function reportClosest(body) {
      walk(body, (node) => {
        if (
          node.type === 'CallExpression' &&
          node.callee.type === 'MemberExpression' &&
          getPropertyName(node.callee.property, node.callee.computed) ===
            'closest'
        ) {
          context.report({ node, messageId: 'closest' });
        }
      });
    }

    function walkTemplate(node, visitor) {
      if (!node || typeof node.type !== 'string') return;
      if (isNestedCraftComponent(node)) return;
      visitor(node);

      const keys = sourceCode.visitorKeys[node.type] ?? [];
      for (const key of keys) {
        const child = node[key];
        if (Array.isArray(child)) {
          for (const item of child) walkTemplate(item, visitor);
        } else {
          walkTemplate(child, visitor);
        }
      }
    }
  },
};

function isNestedCraftComponent(node) {
  return (
    node.type === 'CallExpression' &&
    node.callee.type === 'Identifier' &&
    isComponentFactory(node.callee.name)
  );
}

function isFunction(node) {
  return (
    node &&
    (node.type === 'FunctionDeclaration' ||
      node.type === 'FunctionExpression' ||
      node.type === 'ArrowFunctionExpression')
  );
}

function walk(node, visitor) {
  if (!node || typeof node !== 'object') return;
  if (node.type) visitor(node);

  for (const [key, value] of Object.entries(node)) {
    if (key === 'parent' || key === 'tokens' || key === 'comments') continue;
    if (Array.isArray(value)) {
      for (const child of value) {
        if (child && typeof child.type === 'string') walk(child, visitor);
      }
    } else if (value && typeof value.type === 'string') {
      walk(value, visitor);
    }
  }
}
