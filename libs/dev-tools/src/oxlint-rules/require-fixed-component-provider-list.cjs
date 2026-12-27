const { isComponentFactory } = require('./component-factory-utils.cjs');
const { withTypes } = require('./rule-types.cjs');
const {
  bindingOf,
  importedCallee,
  providerOperatorName,
} = require('./component-provider-operators.cjs');

const COMPONENT_MODULE = '@craft-ts/component';
const CORE_MODULE = '@craft-ts/core';

/** The symbol key every component carries (see `CRAFT_COMPONENT`). */
const COMPONENT_BRAND = /^__@CRAFT_COMPONENT@\d+$/;

/** What the core `withProviders` can be piped onto besides a component. */
const HOST_ROOTS = new Set([
  'craftAppConfig',
  'state',
  'query',
  'mutation',
  'asyncProcess',
  'craftMethod',
]);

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

module.exports = withTypes({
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
        if (binding?.name === 'craftGenericComponent') {
          checkProvidersOption(node.arguments[3]);
          return;
        }
        if (
          !binding ||
          providerOperatorName(binding.name, binding.moduleName) !==
            'withProviders'
        ) {
          return;
        }
        const receiver = operatorReceiver(node);
        // Core shares this operator across hosts, and only a component needs
        // the stricter fixed list. Unless the receiver is proven to be a
        // primitive or an application — by its creation here or, when type
        // information is available, by its type — the list is checked: an
        // imported or returned component cannot be told from the syntax.
        const kind = receiver ? receiverKind(receiver, sourceCode) : 'unknown';
        if (
          kind === 'host' ||
          (kind === 'unknown' &&
            receiver &&
            typedReceiverKind(receiver, sourceCode) === 'host')
        ) {
          return;
        }
        checkList(node.arguments[0], node);
      },
    };

    function checkList(factory, reported) {
      if (
        factory?.type !== 'ArrowFunctionExpression' ||
        factory.async ||
        factory.body.type !== 'ArrayExpression' ||
        !isFixedEntry(factory.body)
      ) {
        context.report({ node: factory ?? reported, messageId: 'fixedList' });
      }
    }

    // A generic component declares its list in `{ providers }`. Options that
    // cannot be read here could hide any list: they are refused too.
    function checkProvidersOption(raw) {
      if (!raw) return;
      const options = unwrap(raw);
      if (
        options.type !== 'ObjectExpression' ||
        options.properties.some(
          (entry) => entry.type !== 'Property' || entry.computed,
        )
      ) {
        context.report({ node: raw, messageId: 'fixedList' });
        return;
      }
      const property = options.properties.find(
        (entry) => (entry.key.name ?? entry.key.value) === 'providers',
      );
      if (property) checkList(unwrap(property.value), property);
    }
  },
});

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

/**
 * Follow a pipe chain and unambiguous local const aliases to the call that
 * created the receiver: `component` or `host` (primitive, application) when it
 * is a known factory, `unknown` otherwise.
 */
function receiverKind(receiver, sourceCode) {
  const seen = new Set();
  let node = unwrap(receiver);
  while (node && !seen.has(node)) {
    seen.add(node);
    if (node.type === 'CallExpression') {
      const previous = pipeReceiver(node);
      if (!previous) {
        const binding = importedCallee(node.callee, sourceCode);
        if (
          binding?.moduleName === COMPONENT_MODULE &&
          isComponentFactory(binding.name)
        ) {
          return 'component';
        }
        return binding?.moduleName === CORE_MODULE &&
          HOST_ROOTS.has(binding.name)
          ? 'host'
          : 'unknown';
      }
      node = unwrap(previous);
    } else if (node.type === 'Identifier') {
      const binding = bindingOf(node, sourceCode);
      if (
        binding?.type !== 'Variable' ||
        binding.parent?.kind !== 'const' ||
        binding.node.id !== binding.name
      ) {
        return 'unknown';
      }
      node = unwrap(binding.node.init);
    } else {
      return 'unknown';
    }
  }
  return 'unknown';
}

/**
 * The kind of an unresolved receiver, read from its type when the parser has
 * type information: `host` for a resolved type that is not a component,
 * `component` for one that is, `undefined` when nothing can be proven.
 */
function typedReceiverKind(receiver, sourceCode) {
  const services = sourceCode.parserServices;
  const program = services?.program;
  const toTs = services?.esTreeNodeToTSNodeMap;
  if (!program || !toTs?.has(receiver)) return undefined;
  try {
    const checker = program.getTypeChecker();
    const type = checker.getTypeAtLocation(toTs.get(receiver));
    const members = type.isUnion() ? type.types : [type];
    // `any`, `unknown` and error types prove nothing.
    if (members.some((member) => member.flags & (1 | 2))) return undefined;
    const isComponent = (member) =>
      checker
        .getPropertiesOfType(member)
        .some((property) => COMPONENT_BRAND.test(property.escapedName));
    return members.some(isComponent) ? 'component' : 'host';
  } catch {
    return undefined;
  }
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
