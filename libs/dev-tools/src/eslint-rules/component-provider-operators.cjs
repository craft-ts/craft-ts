'use strict';

/**
 * The operators a component pipes to declare its providers. Every tool that
 * reads a component's providers — the graph, the lint rules — starts from this
 * list, so that a new operator is known to all of them at once.
 */
const COMPONENT_PROVIDER_OPERATORS = ['withProviders', 'withDynamicProviders'];
const MODULE = '@craft-ts/component';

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

/**
 * The operator a callee names, resolved through its import: an alias still
 * names the operator, and a local function of the same name does not.
 */
function providerOperatorOf(callee, sourceCode) {
  if (callee.type === 'Identifier') {
    const definition = importDefinition(callee, sourceCode);
    return definition?.node.type === 'ImportSpecifier'
      ? knownOperator(definition.node.imported)
      : undefined;
  }
  if (
    callee.type === 'MemberExpression' &&
    callee.object.type === 'Identifier' &&
    importDefinition(callee.object, sourceCode)?.node.type ===
      'ImportNamespaceSpecifier'
  ) {
    return knownOperator(callee.property, callee.computed);
  }
  return undefined;
}

function knownOperator(node, computed = false) {
  const name = node.type === 'Literal' ? node.value : node.name;
  return !computed || node.type === 'Literal'
    ? COMPONENT_PROVIDER_OPERATORS.find((operator) => operator === name)
    : undefined;
}

function importDefinition(identifier, sourceCode) {
  let scope = sourceCode.getScope(identifier);
  while (scope) {
    const variable = scope.set.get(identifier.name);
    if (variable) {
      return variable.defs.find(
        (definition) =>
          definition.type === 'ImportBinding' &&
          definition.parent?.source?.value === MODULE,
      );
    }
    scope = scope.upper;
  }
  return undefined;
}

/** The provider arrays an operator call declares. */
function providerArrays(operator, name) {
  const returned = returnedBy(operator.arguments[0]);
  if (name === 'withProviders') {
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
function collectProvidedServices(componentCall, names, sourceCode) {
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
      const name =
        operator.type === 'CallExpression'
          ? providerOperatorOf(operator.callee, sourceCode)
          : undefined;
      if (name) {
        providerArrays(operator, name).forEach((list) =>
          addProvidedNames(list, names),
        );
      }
    }
    current = pipeCall;
  }
}

module.exports = {
  COMPONENT_PROVIDER_OPERATORS,
  collectProvidedServices,
  providerOperatorOf,
};
