'use strict';

const { isComponentFactory } = require('./component-factory-utils.cjs');

// A component factory runs once. A value read there and handed to a child
// component is a constant: the child never sees it change. Since an input also
// takes a plain value, the types no longer report it.

const FUNCTIONS = new Set([
  'ArrowFunctionExpression',
  'FunctionDeclaration',
  'FunctionExpression',
]);

// `yield* name()`: no argument, and not a service, whose name is capitalised.
function isRead(node) {
  if (node.type !== 'YieldExpression' || !node.delegate) return false;
  const call = node.argument;
  if (call?.type !== 'CallExpression' || call.arguments.length > 0)
    return false;
  const callee = call.callee;
  const name =
    callee.type === 'Identifier'
      ? callee.name
      : callee.type === 'MemberExpression' && !callee.computed
        ? callee.property.name
        : undefined;
  return name !== undefined && /^[a-z_$]/.test(name);
}

function isFactoryArgument(node) {
  const parent = node.parent;
  return (
    parent?.type === 'CallExpression' &&
    parent.callee.type === 'Identifier' &&
    isComponentFactory(parent.callee.name) &&
    parent.arguments.includes(node)
  );
}

function enclosingFunction(node) {
  let current = node.parent;
  while (current && !FUNCTIONS.has(current.type)) current = current.parent;
  return current;
}

module.exports = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow passing a value read in a component factory to a child component.',
    },
    schema: [],
    messages: {
      earlyRead:
        'This value is read once, when the component is created: `{{prop}}` will never change. Pass the reader itself, or a `function* () { … }` that reads it.',
    },
  },
  create(context) {
    const sourceCode = context.sourceCode ?? context.getSourceCode();

    function declaredByRead(identifier, factory) {
      let scope = sourceCode.getScope(identifier);
      let variable;
      while (scope && !variable) {
        variable = scope.set.get(identifier.name);
        scope = scope.upper;
      }
      const definition = variable?.defs[0];
      if (definition?.type !== 'Variable') return false;
      const { init } = definition.node;
      return (
        init !== null &&
        isRead(init) &&
        enclosingFunction(definition.node) === factory
      );
    }

    // Looks into the expression only: a function written there runs later.
    function readsEarly(node, factory) {
      if (!node || typeof node.type !== 'string') return false;
      if (FUNCTIONS.has(node.type)) return false;
      if (isRead(node)) return true;
      if (node.type === 'Identifier') return declaredByRead(node, factory);
      if (node.type === 'MemberExpression') {
        return (
          readsEarly(node.object, factory) ||
          (node.computed && readsEarly(node.property, factory))
        );
      }
      if (node.type === 'Property') return readsEarly(node.value, factory);
      return Object.entries(node).some(([key, child]) => {
        if (key === 'parent' || child === null || typeof child !== 'object') {
          return false;
        }
        return Array.isArray(child)
          ? child.some((item) => readsEarly(item, factory))
          : readsEarly(child, factory);
      });
    }

    return {
      CallExpression(node) {
        const { callee } = node;
        const [props] = node.arguments;
        if (
          callee.type !== 'Identifier' ||
          !/^[A-Z]/.test(callee.name) ||
          props?.type !== 'ObjectExpression' ||
          // A service is yielded; a component call is not.
          node.parent?.type === 'YieldExpression'
        ) {
          return;
        }
        const factory = enclosingFunction(node);
        if (!factory || !isFactoryArgument(factory)) return;
        for (const property of props.properties) {
          if (property.type !== 'Property') continue;
          if (!readsEarly(property.value, factory)) continue;
          context.report({
            node: property,
            messageId: 'earlyRead',
            data: { prop: property.key.name ?? property.key.value },
          });
        }
      },
    };
  },
};
