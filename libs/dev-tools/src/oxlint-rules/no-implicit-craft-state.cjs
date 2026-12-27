const { COMPONENT_FACTORIES } = require('./component-factory-utils.cjs');
const MUTATORS = new Set([
  'push',
  'pop',
  'shift',
  'unshift',
  'splice',
  'sort',
  'reverse',
  'fill',
  'copyWithin',
  'set',
  'add',
  'delete',
  'clear',
]);
const FACTORIES = new Set(['craftService', ...COMPONENT_FACTORIES, 'craftGen']);

module.exports = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Keep application state in Craft primitives instead of stream accumulators or mutable module variables.',
    },
    schema: [],
    messages: {
      scan: 'Do not accumulate application state with scan inside a Craft entity. Declare state with state(...) and put its transitions in the insertion.',
      moduleState:
        "'{{name}}' is module-level mutable state in a Craft file. Declare persistent application state with state(...) in its owning service and put transitions in its insertion.",
    },
  },
  create(context) {
    const sourceCode = context.sourceCode ?? context.getSourceCode();
    const factoryVariables = new Set();
    const scanVariables = new Set();
    const streamNamespaces = new Set();
    const coreNamespaces = new Set();
    let hasEntity = false;
    const moduleDeclarations = [];

    function variable(node) {
      let scope = sourceCode.getScope(node);
      while (scope) {
        const found = scope.set.get(node.name);
        if (found) return found;
        scope = scope.upper;
      }
    }
    function matches(callee, names, namespaces) {
      if (callee?.type === 'Identifier') return names.has(variable(callee));
      return (
        callee?.type === 'MemberExpression' &&
        !callee.computed &&
        callee.object.type === 'Identifier' &&
        namespaces.has(variable(callee.object)) &&
        callee.property.type === 'Identifier' &&
        (names === scanVariables
          ? callee.property.name === 'scan'
          : FACTORIES.has(callee.property.name))
      );
    }
    function inEntity(node) {
      for (let current = node.parent; current; current = current.parent) {
        if (
          current.type !== 'CallExpression' ||
          !matches(current.callee, factoryVariables, coreNamespaces)
        )
          continue;
        if (
          current.arguments.some(
            (arg) =>
              (arg.type === 'FunctionExpression' ||
                arg.type === 'ArrowFunctionExpression') &&
              contains(arg, node),
          )
        )
          return true;
      }
      return false;
    }
    return {
      ImportDeclaration(node) {
        if (
          node.source.value !== '@craft-ts/core' &&
          node.source.value !== '@craft-ts/stream'
        )
          return;
        for (const specifier of node.specifiers) {
          const declared = sourceCode.getDeclaredVariables(specifier)[0];
          if (!declared) continue;
          if (specifier.type === 'ImportNamespaceSpecifier') {
            (node.source.value === '@craft-ts/core'
              ? coreNamespaces
              : streamNamespaces
            ).add(declared);
          } else if (specifier.type === 'ImportSpecifier') {
            const name = specifier.imported.name ?? specifier.imported.value;
            if (node.source.value === '@craft-ts/core' && FACTORIES.has(name))
              factoryVariables.add(declared);
            if (node.source.value === '@craft-ts/stream' && name === 'scan')
              scanVariables.add(declared);
          }
        }
      },
      VariableDeclaration(node) {
        const parent = node.parent;
        if (
          parent.type === 'Program' ||
          (parent.type === 'ExportNamedDeclaration' &&
            parent.parent.type === 'Program')
        ) {
          moduleDeclarations.push(...node.declarations);
        }
      },
      CallExpression(node) {
        if (matches(node.callee, factoryVariables, coreNamespaces))
          hasEntity = true;
        if (
          matches(node.callee, scanVariables, streamNamespaces) &&
          inEntity(node)
        ) {
          context.report({ node, messageId: 'scan' });
        }
      },
      'Program:exit'() {
        if (!hasEntity) return;
        for (const declaration of moduleDeclarations) {
          for (const binding of sourceCode.getDeclaredVariables(declaration)) {
            for (const ref of binding.references) {
              if (ref.init) continue;
              const id = ref.identifier;
              if (ref.isWrite() || isMemberMutation(id, declaration.init)) {
                context.report({
                  node: id,
                  messageId: 'moduleState',
                  data: { name: binding.name },
                });
              }
            }
          }
        }
      },
    };
  },
};

function contains(parent, node) {
  for (let current = node; current; current = current.parent)
    if (current === parent) return true;
  return false;
}

function isMemberMutation(identifier, initializer) {
  let target = identifier;
  while (
    target.parent?.type === 'MemberExpression' &&
    target.parent.object === target
  )
    target = target.parent;
  if (target === identifier) return false;
  const parent = target.parent;
  if (
    (parent?.type === 'AssignmentExpression' && parent.left === target) ||
    (parent?.type === 'UpdateExpression' && parent.argument === target) ||
    (parent?.type === 'UnaryExpression' &&
      parent.operator === 'delete' &&
      parent.argument === target)
  )
    return true;
  // Recognize built-in collection mutators only when the declaration creates a
  // collection, avoiding false positives for unrelated APIs such as source$.set.
  if (
    parent?.type !== 'CallExpression' ||
    parent.callee !== target ||
    target.type !== 'MemberExpression'
  )
    return false;
  const name = target.computed ? target.property.value : target.property.name;
  const collection =
    initializer?.type === 'ArrayExpression' ||
    (initializer?.type === 'NewExpression' &&
      initializer.callee.type === 'Identifier' &&
      ['Map', 'Set', 'WeakMap', 'WeakSet'].includes(initializer.callee.name));
  return collection && MUTATORS.has(name);
}
