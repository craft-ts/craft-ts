const {
  bindingOf,
  importedCallee,
  providerOperatorName,
} = require('./component-provider-operators.cjs');

const COMPONENT_MODULE = '@craft-ts/component';

const LIST_METHODS = new Set([
  'map',
  'flatMap',
  'filter',
  'concat',
  'flat',
  'slice',
  'splice',
  'sort',
  'toSorted',
  'reverse',
  'toReversed',
  'toSpliced',
]);

module.exports = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Require a structurally fixed provider list for each component instance.',
    },
    schema: [],
    messages: {
      fixedList:
        'withProviders requires a concise arrow returning an array literal with fixed entries and order. Choose providers that are always present and pass reactive readers in their configuration instead of varying the list, or choose them with withDynamicProviders.',
    },
  },
  create(context) {
    const sourceCode = context.sourceCode ?? context.getSourceCode();
    return {
      CallExpression(node) {
        const binding = importedCallee(node.callee, sourceCode);
        if (
          !binding ||
          providerOperatorName(binding.name, binding.moduleName) !==
            'withProviders'
        ) {
          return;
        }
        const receiver = operatorReceiver(node);
        // Core shares this operator across hosts. A component's stricter list
        // rule must not reject a valid app or primitive callback. Keep the
        // legacy component import's diagnostic for standalone declarations.
        if (
          receiver
            ? !isComponentReceiver(receiver, sourceCode)
            : binding.moduleName !== COMPONENT_MODULE
        ) {
          return;
        }
        const factory = node.arguments[0];
        if (
          factory?.type !== 'ArrowFunctionExpression' ||
          factory.async ||
          factory.body.type !== 'ArrayExpression' ||
          !isFixedEntry(factory.body)
        ) {
          context.report({ node: factory ?? node, messageId: 'fixedList' });
        }
      },
    };
  },
};

function unwrap(node) {
  while (
    node &&
    [
      'TSAsExpression',
      'TSTypeAssertion',
      'TSNonNullExpression',
      'TSSatisfiesExpression',
    ].includes(node.type)
  ) {
    node = node.expression;
  }
  return node;
}

function pipeReceiver(node) {
  if (node?.type !== 'CallExpression') return undefined;
  const callee = unwrap(node.callee);
  if (
    callee?.type === 'MemberExpression' &&
    (callee.computed ? callee.property.value : callee.property.name) === 'pipe'
  ) {
    return callee.object;
  }
  return undefined;
}

function operatorReceiver(operator) {
  let argument = operator;
  while (unwrap(argument.parent) === operator) argument = argument.parent;
  const pipe = argument.parent;
  return pipe?.type === 'CallExpression' && pipe.arguments.includes(argument)
    ? pipeReceiver(pipe)
    : undefined;
}

/** Follow a component's pipe chain and unambiguous local const aliases. */
function isComponentReceiver(receiver, sourceCode) {
  const seen = new Set();
  let node = unwrap(receiver);
  while (node && !seen.has(node)) {
    seen.add(node);
    if (node.type === 'CallExpression') {
      const previous = pipeReceiver(node);
      if (!previous) {
        const binding = importedCallee(node.callee, sourceCode);
        return (
          binding?.moduleName === COMPONENT_MODULE &&
          binding.name === 'craftComponent'
        );
      }
      node = unwrap(previous);
    } else if (node.type === 'Identifier') {
      const binding = bindingOf(node, sourceCode);
      if (
        binding?.type !== 'Variable' ||
        binding.parent?.kind !== 'const' ||
        binding.node.id !== binding.name
      ) {
        return false;
      }
      node = unwrap(binding.node.init);
    } else {
      return false;
    }
  }
  return false;
}

// Inspect the declared list and provider selection only. Provider arguments
// and helper implementations may contain reactive computations of any shape.
function isFixedEntry(raw) {
  const node = unwrap(raw);
  if (!node) return false;
  switch (node.type) {
    case 'ArrayExpression':
      return node.elements.every(isFixedEntry);
    case 'Identifier':
    case 'ObjectExpression':
      return true;
    case 'MemberExpression':
      return !node.computed && isFixedEntry(node.object);
    case 'CallExpression':
      return isFixedCallee(node.callee) && !assemblesList(node.callee);
    default:
      return false;
  }
}

function assemblesList(raw) {
  const callee = unwrap(raw);
  if (callee?.type !== 'MemberExpression') return false;
  const method = callee.computed ? callee.property.value : callee.property.name;
  return (
    LIST_METHODS.has(method) ||
    (callee.object.type === 'Identifier' &&
      callee.object.name === 'Array' &&
      (method === 'of' || method === 'from'))
  );
}

function isFixedCallee(raw) {
  const node = unwrap(raw);
  return (
    node?.type === 'Identifier' ||
    (node?.type === 'MemberExpression' &&
      !node.computed &&
      isFixedCallee(node.object))
  );
}
