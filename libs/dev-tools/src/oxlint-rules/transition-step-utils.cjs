/**
 * Recognises `transitionStep(...)` of `@craft-ts/core`, imported by name, under
 * another name or through a namespace.
 */
const { findVariable } = require('./craft-handle-utils.cjs');
const { propertyName } = require('./declarative-pattern-utils.cjs');

/**
 * The name `identifier` was exported under by `source`, or `undefined` when it
 * is not bound by an import of that package.
 */
function importedFrom(identifier, source, sourceCode) {
  if (identifier?.type !== 'Identifier') return undefined;
  const definition = findVariable(identifier, sourceCode)?.defs.find(
    ({ type, parent }) =>
      type === 'ImportBinding' && parent?.source.value === source,
  )?.node;
  return definition?.type === 'ImportSpecifier'
    ? propertyName(definition.imported)
    : undefined;
}

/** Whether `callee` designates the export `name` of `source`. */
function isImportedCallee(callee, name, source, sourceCode) {
  if (callee.type === 'Identifier') {
    return importedFrom(callee, source, sourceCode) === name;
  }
  if (
    callee.type !== 'MemberExpression' ||
    callee.computed ||
    callee.object.type !== 'Identifier' ||
    propertyName(callee.property) !== name
  ) {
    return false;
  }
  return Boolean(
    findVariable(callee.object, sourceCode)?.defs.some(
      ({ type, node, parent }) =>
        type === 'ImportBinding' &&
        node.type === 'ImportNamespaceSpecifier' &&
        parent?.source.value === source,
    ),
  );
}

function isInTransitionStep(node, sourceCode) {
  for (let current = node.parent; current; current = current.parent) {
    if (
      current.type === 'CallExpression' &&
      isImportedCallee(
        current.callee,
        'transitionStep',
        '@craft-ts/core',
        sourceCode,
      )
    ) {
      return true;
    }
  }
  return false;
}

module.exports = { importedFrom, isImportedCallee, isInTransitionStep };
