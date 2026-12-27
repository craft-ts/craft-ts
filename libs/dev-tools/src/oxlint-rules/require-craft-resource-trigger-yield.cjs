const { findVariable } = require('./craft-handle-utils.cjs');
const { withTypes } = require('./rule-types.cjs');

const PRIMITIVE_METHODS = {
  query: new Set(['call']),
  mutation: new Set(['mutate']),
  asyncProcess: new Set(['method']),
};

const CORE_PACKAGE = '@craft-ts/core';

// `reload`/`refresh` of the public face of a resource is a generator: calling
// it without `yield*` runs nothing. The receiver must be proven to be one, so
// that `location.reload()` or `page.reload()` are left alone.
const LAZY_ACTIONS = new Set(['reload', 'refresh']);
// The brand `YieldableReactiveAction` puts on those actions, read from types.
const ACTION_BRAND = 'RAW_REACTIVE_ACTION';
const BOUNDARY_DECLARATIONS = /[\\/]browser-boundaries(\.d)?\.ts$/;

module.exports = withTypes({
  meta: {
    type: 'problem',
    docs: {
      description:
        'Require query, mutation, and asyncProcess triggers to be consumed with yield* inside generator functions, and resource reload()/refresh() actions wherever their result is dropped.',
    },
    schema: [],
    messages: {
      requireYield:
        '{{primitive}}.{{method}}(...) must be consumed with `yield*` inside a generator function.',
      lazyAction:
        '{{method}}() does nothing until it is consumed: write `yield* {{receiver}}.{{method}}()` inside a generator function.',
    },
  },

  create(context) {
    const sourceCode = context.sourceCode ?? context.getSourceCode();
    const imported = new Map();
    const primitiveNames = new Map();
    const primitiveRefs = new Map();
    const calls = [];
    // Lazy: typed services are only built for a receiver syntax cannot prove.
    let typeServices;

    return {
      ImportDeclaration(node) {
        if (node.source.value !== CORE_PACKAGE) return;
        for (const specifier of node.specifiers) {
          if (specifier.type !== 'ImportSpecifier') continue;
          imported.set(specifier.local.name, specifier.imported.name);
          if (PRIMITIVE_METHODS[specifier.imported.name]) {
            primitiveNames.set(specifier.local.name, specifier.imported.name);
          }
        }
      },

      VariableDeclarator(node) {
        if (node.id.type === 'Identifier') {
          const primitive = findPrimitiveCreation(node.init);
          if (primitive) {
            primitiveRefs.set(node.id.name, {
              primitive,
              methods: PRIMITIVE_METHODS[primitive],
            });
          }
        }

        if (node.id.type !== 'ObjectPattern') return;
        const primitive = findPrimitiveCreation(node.init);
        if (!primitive) return;

        for (const property of node.id.properties) {
          if (
            property.type !== 'Property' ||
            property.computed ||
            property.value.type !== 'Identifier'
          ) {
            continue;
          }

          primitiveRefs.set(property.value.name, {
            primitive,
            methods: PRIMITIVE_METHODS[primitive],
          });
        }
      },

      CallExpression(node) {
        calls.push(node);
      },

      'Program:exit'() {
        // Resolve simple aliases after all primitive destructuring declarations
        // have been collected (`const q = users`).
        let changed = true;
        while (changed) {
          changed = false;
          walk(sourceCode.ast, (node) => {
            if (
              node.type !== 'VariableDeclarator' ||
              node.id.type !== 'Identifier' ||
              node.init?.type !== 'Identifier'
            ) {
              return;
            }
            const ref = primitiveRefs.get(node.init.name);
            if (ref && !primitiveRefs.has(node.id.name)) {
              primitiveRefs.set(node.id.name, ref);
              changed = true;
            }
          });
        }

        for (const node of calls) {
          if (isDroppedLazyAction(node)) {
            context.report({
              node,
              messageId: 'lazyAction',
              data: {
                method: node.callee.property.name,
                receiver: sourceCode.getText(node.callee.object),
              },
            });
            continue;
          }
          if (!isInsideGeneratorFunction(node)) continue;
          const trigger = getTrigger(node);
          if (!trigger || isYieldStarConsumed(node)) continue;

          context.report({
            node,
            messageId: 'requireYield',
            data: trigger,
          });
        }
      },
    };

    function isDroppedLazyAction(node) {
      const callee = node.callee;
      return (
        callee.type === 'MemberExpression' &&
        !callee.computed &&
        LAZY_ACTIONS.has(callee.property.name) &&
        isDropped(node) &&
        (isLocalResource(callee.object) || hasActionType(callee))
      );
    }

    /**
     * A resource this file creates, or the `resource` an insertion of one
     * receives. The `reload` of the insertion context itself runs at once.
     */
    function isLocalResource(receiver) {
      if (receiver.type !== 'Identifier') return false;
      const definition = findVariable(receiver, sourceCode)?.defs[0];
      if (definition?.type === 'Variable') {
        return Boolean(findPrimitiveCreation(definition.node.init));
      }
      if (definition?.type !== 'Parameter') return false;
      const insertion = definition.name.parent;
      return (
        insertion?.type === 'Property' &&
        insertion.key.name === 'resource' &&
        definition.node.params[0] === insertion.parent &&
        definition.node.parent?.type === 'CallExpression' &&
        Boolean(findPrimitiveCreation(definition.node.parent))
      );
    }

    function hasActionType(callee) {
      typeServices ??= sourceCode.parserServices ?? {};
      const checker = typeServices.program?.getTypeChecker?.();
      const tsNode = typeServices.esTreeNodeToTSNodeMap?.get(callee);
      if (!checker || !tsNode) return false;
      if (isBrowserBoundaryMember(checker, callee)) return false;
      return checker
        .getTypeAtLocation(tsNode)
        .getProperties()
        .some((property) => property.getName().includes(ACTION_BRAND));
    }

    /**
     * The `reload` of a browser boundary (`BrowserLocationService`) is branded
     * by its service type but runs at once: consuming it would throw.
     */
    function isBrowserBoundaryMember(checker, callee) {
      const receiver = typeServices.esTreeNodeToTSNodeMap.get(callee.object);
      const member = receiver
        ? checker.getTypeAtLocation(receiver).getProperty(callee.property.name)
        : undefined;
      return (member?.getDeclarations?.() ?? []).some((declaration) =>
        BOUNDARY_DECLARATIONS.test(declaration.getSourceFile().fileName),
      );
    }

    function getTrigger(node) {
      if (node.callee.type !== 'MemberExpression') return null;
      if (node.callee.object.type !== 'Identifier') return null;

      const ref = primitiveRefs.get(node.callee.object.name);
      if (!ref) return null;

      const method = node.callee.computed
        ? node.callee.property.type === 'Literal'
          ? String(node.callee.property.value)
          : undefined
        : node.callee.property.name;
      if (!method || !ref.methods.has(method)) return null;

      return { primitive: ref.primitive, method };
    }

    function findPrimitiveCreation(node) {
      let current = node;
      while (current) {
        if (current.type === 'YieldExpression') {
          current = current.argument;
          continue;
        }
        if (
          current.type === 'TSAsExpression' ||
          current.type === 'TSTypeAssertion' ||
          current.type === 'ChainExpression'
        ) {
          current = current.expression;
          continue;
        }
        if (current.type !== 'CallExpression') return undefined;

        if (
          current.callee.type === 'Identifier' &&
          (current.callee.name === 'craftUse' ||
            imported.get(current.callee.name) === 'craftUse')
        ) {
          current = current.arguments[0];
          continue;
        }

        if (
          current.callee.type === 'Identifier' &&
          primitiveNames.has(current.callee.name)
        ) {
          return primitiveNames.get(current.callee.name);
        }
        return undefined;
      }
      return undefined;
    }
  },
});

function isInsideGeneratorFunction(node) {
  let current = node.parent;
  while (current) {
    if (current.type === 'ArrowFunctionExpression') return false;
    if (
      current.type === 'FunctionDeclaration' ||
      current.type === 'FunctionExpression'
    ) {
      return current.generator === true;
    }
    current = current.parent;
  }
  return false;
}

/** Whether nothing receives the value of `node`. */
function isDropped(node) {
  let current = node;
  for (let parent = current.parent; parent; parent = current.parent) {
    switch (parent.type) {
      case 'ExpressionStatement':
        return true;
      case 'YieldExpression':
        return !parent.delegate;
      case 'AwaitExpression':
      case 'ChainExpression':
      case 'ParenthesizedExpression':
        break;
      case 'UnaryExpression':
        if (parent.operator !== 'void') return false;
        break;
      case 'LogicalExpression':
        if (parent.right !== current) return false;
        break;
      case 'ConditionalExpression':
        if (parent.test === current) return false;
        break;
      default:
        return false;
    }
    current = parent;
  }
  return false;
}

function isYieldStarConsumed(node) {
  let parent = node.parent;
  while (parent && parent.type === 'ParenthesizedExpression') {
    parent = parent.parent;
  }
  return parent?.type === 'YieldExpression' && parent.delegate === true;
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
