/**
 * Which calls of a callback reach browser storage or the browser location.
 * Shared by the storage rules and by the rule that advises `queryParams`.
 */
const {
  CORE_PACKAGE,
  unwrap,
  walk,
} = require('./declarative-pattern-utils.cjs');

const methods = {
  storage: new Set([
    'getItem',
    'setItem',
    'removeItem',
    'clear',
    'key',
    'length',
  ]),
  location: new Set(['reload', 'assign', 'replace']),
};
const directBoundaries = new Map([
  ['LocalStorage', 'storage'],
  ['SessionStorage', 'storage'],
  ['BrowserLocation', 'location'],
]);
const browserGlobals = new Map([
  ['localStorage', 'storage'],
  ['sessionStorage', 'storage'],
  ['storage', 'storage'],
  ['storageService', 'storage'],
  ['location', 'location'],
]);
const adapters = new Map([
  ['LocalStorageService', 'storage'],
  ['SessionStorageService', 'storage'],
  ['BrowserLocationService', 'location'],
]);

/** The methods that change what is stored. */
const STORAGE_WRITES = new Set(['setItem', 'removeItem', 'clear']);

function createBrowserBoundaries(sourceCode) {
  return { resolveReference, calleeName, callsOf };

  /**
   * Every call of `callback` on a storage or location boundary. `adapter` tells
   * whether the receiver is an injected adapter rather than the boundary, and
   * `browserGlobal` whether it is the global itself, which no test can replace.
   */
  function callsOf(callback) {
    const calls = [];
    walk(callback.body, (node) => {
      if (node.type !== 'CallExpression') return;
      const callee = unwrap(node.callee);
      const method = memberName(callee);
      if (!methods.storage.has(method) && !methods.location.has(method)) return;
      const receiver = resolveReference(callee.object);
      const initializer =
        receiver?.type === 'YieldExpression'
          ? unwrap(receiver.argument)
          : receiver;
      const adapter = adapters.get(calleeName(initializer));
      const boundary = adapter ?? directBoundaries.get(coreExport(receiver));
      const kind = boundary ?? browserGlobals.get(globalName(receiver));
      if (!kind || !methods[kind].has(method)) return;
      calls.push({
        node,
        kind,
        method,
        adapter: Boolean(adapter),
        browserGlobal: !boundary,
      });
    });
    return calls;
  }

  function binding(identifier) {
    for (
      let scope = sourceCode.getScope(identifier);
      scope;
      scope = scope.upper
    ) {
      const variable = scope.set.get(identifier.name);
      if (variable && variable.isValueVariable !== false) return variable;
    }
    return undefined;
  }

  // Follow same-file bindings with no writes beyond their initialisation.
  function resolveReference(expression, seen = new Set()) {
    const node = unwrap(expression);
    if (node?.type === 'TSTypeAssertion')
      return resolveReference(node.expression, seen);
    if (node?.type !== 'Identifier') return node;
    const variable = binding(node);
    if (variable?.defs.length !== 1) return node;
    const [definition] = variable.defs;
    if (
      variable.references.some(
        (reference) => reference.isWrite() && !reference.init,
      )
    )
      return node;
    if (definition.type === 'FunctionName') return definition.node;
    if (
      definition.type !== 'Variable' ||
      definition.node.id.type !== 'Identifier' ||
      !definition.node.init
    )
      return node;
    if (seen.has(variable)) return undefined;
    seen.add(variable);
    return resolveReference(definition.node.init, seen);
  }

  function coreImport(node) {
    if (node?.type !== 'Identifier') return undefined;
    const definition = binding(node)?.defs[0];
    return definition?.type === 'ImportBinding' &&
      definition.parent.source.value === CORE_PACKAGE &&
      definition.parent.importKind !== 'type' &&
      definition.node.importKind !== 'type'
      ? definition.node
      : undefined;
  }

  function coreExport(node) {
    if (node?.type === 'MemberExpression') {
      const namespace = coreImport(resolveReference(node.object));
      return namespace?.type === 'ImportNamespaceSpecifier'
        ? memberName(node)
        : undefined;
    }
    const specifier = coreImport(node);
    return specifier?.type === 'ImportSpecifier'
      ? (specifier.imported.name ?? specifier.imported.value)
      : undefined;
  }

  function globalName(node) {
    return node?.type === 'Identifier' && !binding(node)?.defs.length
      ? node.name
      : undefined;
  }

  function calleeName(call) {
    if (call?.type !== 'CallExpression') return undefined;
    const callee = resolveReference(call.callee);
    return coreExport(callee) ?? globalName(callee);
  }
}

function memberName(node) {
  if (node?.type !== 'MemberExpression') return undefined;
  if (!node.computed && node.property.type === 'Identifier')
    return node.property.name;
  if (
    node.property.type === 'Literal' &&
    typeof node.property.value === 'string'
  ) {
    return node.property.value;
  }
  return undefined;
}

module.exports = { STORAGE_WRITES, createBrowserBoundaries };
