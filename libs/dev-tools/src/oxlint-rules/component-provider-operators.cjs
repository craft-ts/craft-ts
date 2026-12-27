'use strict';

/** The import policy shared by lint and the graph. */
function providerOperatorName(name, moduleName) {
  if (
    name === 'withProviders' &&
    (moduleName === '@craft-ts/core' || moduleName === '@craft-ts/component')
  ) {
    return name;
  }
  if (name === 'withDynamicProviders' && moduleName === '@craft-ts/component') {
    return name;
  }
  return undefined;
}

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

/** Resolve an aliased or namespaced import without accepting local homonyms. */
function importedCallee(callee, sourceCode) {
  const node = unwrap(callee);
  if (node?.type === 'Identifier') {
    const definition = bindingOf(node, sourceCode);
    if (definition?.node.type === 'ImportSpecifier') {
      return {
        name: definition.node.imported.name ?? definition.node.imported.value,
        moduleName: definition.parent?.source?.value,
      };
    }
  }
  if (
    node?.type === 'MemberExpression' &&
    node.object.type === 'Identifier' &&
    (!node.computed || node.property.type === 'Literal')
  ) {
    const definition = bindingOf(node.object, sourceCode);
    if (definition?.node.type === 'ImportNamespaceSpecifier') {
      return {
        name: node.property.name ?? node.property.value,
        moduleName: definition.parent?.source?.value,
      };
    }
  }
  return undefined;
}

function providerOperatorOf(callee, sourceCode) {
  const binding = importedCallee(callee, sourceCode);
  return binding && providerOperatorName(binding.name, binding.moduleName);
}

function bindingOf(identifier, sourceCode) {
  let scope = sourceCode.getScope(identifier);
  while (scope) {
    const variable = scope.set.get(identifier.name);
    if (variable)
      return variable.defs.length === 1 ? variable.defs[0] : undefined;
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
 * The provider array of the `providers` option of
 * `craftGenericComponent(name, template, callProps, options)`, which has no
 * `.pipe(withProviders(...))`.
 */
function genericOptionProviders(componentCall, sourceCode) {
  if (
    importedCallee(componentCall.callee, sourceCode)?.name !==
    'craftGenericComponent'
  ) {
    return undefined;
  }
  const options = unwrap(componentCall.arguments[3]);
  const property = options?.properties?.find(
    (entry) =>
      entry.type === 'Property' &&
      !entry.computed &&
      (entry.key.name ?? entry.key.value) === 'providers',
  );
  const returned = returnedBy(property?.value);
  return returned?.type === 'ArrayExpression' ? returned : undefined;
}

/**
 * Adds to `names` the services a `craftComponent(...)` call provides itself,
 * through the operators piped on it.
 */
function collectProvidedServices(componentCall, names, sourceCode) {
  const options = genericOptionProviders(componentCall, sourceCode);
  if (options) addProvidedNames(options, names);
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
  bindingOf,
  collectProvidedServices,
  importedCallee,
  providerOperatorName,
  providerOperatorOf,
};
