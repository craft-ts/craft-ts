'use strict';

/**
 * The operators a component pipes to declare its providers. Every tool that
 * reads a component's providers — the graph, the lint rules — starts from this
 * list, so that a new operator is known to all of them at once.
 */
const COMPONENT_PROVIDER_OPERATORS = ['withProviders', 'withDynamicProviders'];

const TYPE_WRAPPERS = new Set([
  'TSAsExpression',
  'TSTypeAssertion',
  'TSNonNullExpression',
  'TSSatisfiesExpression',
]);

function unwrap(node) {
  while (node && TYPE_WRAPPERS.has(node.type)) node = node.expression;
  return node;
}

/** What a function returns, when it is a concise arrow or a lone `return`. */
function returnedBy(fn) {
  if (
    fn?.type !== 'ArrowFunctionExpression' &&
    fn?.type !== 'FunctionExpression'
  ) {
    return undefined;
  }
  if (fn.body.type !== 'BlockStatement') return unwrap(fn.body);
  const [only] = fn.body.body;
  return fn.body.body.length === 1 && only.type === 'ReturnStatement'
    ? unwrap(only.argument)
    : undefined;
}

/** The provider arrays an operator call declares. */
function providerArrays(operator) {
  const returned = returnedBy(operator.arguments[0]);
  if (operator.callee.name === 'withProviders') {
    return returned?.type === 'ArrayExpression' ? [returned] : [];
  }
  if (returned?.type !== 'ObjectExpression') return [];
  return returned.properties
    .filter(
      (property) =>
        property.type === 'Property' &&
        !property.computed &&
        ['then', 'else'].includes(property.key.name),
    )
    .map((property) => returnedBy(property.value))
    .filter((list) => list?.type === 'ArrayExpression');
}

function addProvidedNames(list, names) {
  for (const element of list.elements) {
    if (
      element?.type === 'CallExpression' &&
      element.callee.type === 'Identifier' &&
      element.callee.name.startsWith('provide')
    ) {
      const provided = element.callee.name.slice('provide'.length);
      names.add(provided.charAt(0).toLowerCase() + provided.slice(1));
      names.add(provided);
    }
  }
}

/**
 * Adds to `names` the services a `craftComponent(...)` call provides itself,
 * through the operators piped on it.
 */
function collectProvidedServices(componentCall, names) {
  let current = componentCall;
  for (;;) {
    const access = current.parent;
    if (
      access?.type !== 'MemberExpression' ||
      access.object !== current ||
      access.computed ||
      access.property.type !== 'Identifier' ||
      access.property.name !== 'pipe'
    ) {
      return;
    }
    const pipeCall = access.parent;
    if (pipeCall?.type !== 'CallExpression' || pipeCall.callee !== access) {
      return;
    }
    for (const operator of pipeCall.arguments) {
      if (
        operator.type === 'CallExpression' &&
        operator.callee.type === 'Identifier' &&
        COMPONENT_PROVIDER_OPERATORS.includes(operator.callee.name)
      ) {
        providerArrays(operator).forEach((list) =>
          addProvidedNames(list, names),
        );
      }
    }
    current = pipeCall;
  }
}

module.exports = { COMPONENT_PROVIDER_OPERATORS, collectProvidedServices };
