/**
 * Shared AST helpers of the declarative-pattern rules
 * (`no-reactive-navigation`, `prefer-resource-reload`, `no-delay-relay-primitive`,
 * `prefer-resource-default-value`, `prefer-resource-status-flags`,
 * `no-mirrored-resource-value`).
 *
 * They read syntax only, so every rule built on them gives the same answer
 * with or without type information.
 */
const CORE_PACKAGE = '@craft-ts/core';
const STREAM_PACKAGE = '@craft-ts/stream';

/**
 * The bridges that turn a reactive value into a stream: `toStream` emits the
 * value it holds and each change, `toChanges` only the changes.
 */
const REACTIVE_BRIDGES = new Set(['toStream', 'toChanges']);

/** Primitives whose loader runs again when their params change. */
const RESOURCE_PRIMITIVES = new Set(['query', 'mutation', 'asyncProcess']);

function isFunction(node) {
  return Boolean(
    node &&
      (node.type === 'FunctionExpression' ||
        node.type === 'ArrowFunctionExpression' ||
        node.type === 'FunctionDeclaration'),
  );
}

function unwrap(node) {
  let current = node;
  while (
    current &&
    (current.type === 'TSAsExpression' ||
      current.type === 'TSSatisfiesExpression' ||
      current.type === 'TSNonNullExpression' ||
      current.type === 'ChainExpression')
  ) {
    current = current.expression;
  }
  return current;
}

function propertyName(node) {
  if (!node) return undefined;
  if (node.type === 'Identifier') return node.name;
  if (node.type === 'Literal' && typeof node.value === 'string') {
    return node.value;
  }
  return undefined;
}

/** `foo(...)` → `foo`, `a.b.foo(...)` → `foo`. */
function calleeName(call) {
  const callee = unwrap(call?.callee);
  if (!callee) return undefined;
  if (callee.type === 'Identifier') return callee.name;
  if (callee.type === 'MemberExpression' && !callee.computed) {
    return propertyName(callee.property);
  }
  return undefined;
}

function findProperty(objectNode, name) {
  const object = unwrap(objectNode);
  if (!object || object.type !== 'ObjectExpression') return undefined;
  return object.properties.find(
    (property) =>
      property.type === 'Property' &&
      !property.computed &&
      propertyName(property.key) === name,
  );
}

/** Walks every child node; return `false` from the visitor to skip children. */
function walk(node, visitor) {
  if (!node || typeof node.type !== 'string') return;
  if (visitor(node) === false) return;
  for (const [key, value] of Object.entries(node)) {
    if (key === 'parent' || key === 'loc' || key === 'range') continue;
    if (Array.isArray(value)) {
      for (const child of value) {
        if (child && typeof child.type === 'string') walk(child, visitor);
      }
    } else if (value && typeof value.type === 'string') {
      walk(value, visitor);
    }
  }
}

/**
 * Tracks the local names of `@craft-ts/core` and `@craft-ts/stream` imports, so an aliased import
 * (`import { query as q }`) is still recognised. Unimported names keep their
 * own spelling: fixtures and re-exports still match.
 */
function createCoreImportTracker() {
  const aliases = new Map();
  return {
    ImportDeclaration(node) {
      if (
        node.source.value !== CORE_PACKAGE &&
        node.source.value !== STREAM_PACKAGE
      )
        return;
      for (const specifier of node.specifiers) {
        if (specifier.type !== 'ImportSpecifier') continue;
        const imported = propertyName(specifier.imported);
        if (imported) aliases.set(specifier.local.name, imported);
      }
    },
    /** The core name a local callee stands for. */
    resolve(name) {
      return aliases.get(name) ?? name;
    },
  };
}

/**
 * The reactive value a reaction watches: `toStream(x)` / `toChanges(x)` → `x`
 * and `bridge` the name that was used. `undefined` for any other expression.
 */
function bridgedReader(node, imports) {
  const call = unwrap(node);
  if (call?.type !== 'CallExpression') return undefined;
  const bridge = imports.resolve(calleeName(call) ?? '');
  if (!REACTIVE_BRIDGES.has(bridge)) return undefined;
  const reader = unwrap(call.arguments[0]);
  return reader ? { reader, bridge } : undefined;
}

/** `const x = yield* query(...)` → `{ x: CallExpression }` for every resource primitive in `root`. */
function collectResourceBindings(root, imports) {
  const bindings = new Map();
  walk(root, (node) => {
    if (node.type !== 'VariableDeclarator' || node.id.type !== 'Identifier') {
      return;
    }
    const init = unwrap(node.init);
    const call =
      init?.type === 'YieldExpression' && init.delegate
        ? unwrap(init.argument)
        : init;
    if (call?.type !== 'CallExpression') return;
    const name = calleeName(call);
    if (name && RESOURCE_PRIMITIVES.has(imports.resolve(name))) {
      bindings.set(node.id.name, call);
    }
  });
  return bindings;
}

/** The single expression a function returns: `() => x`, or `{ return x; }`. */
function returnedExpression(fn) {
  if (!isFunction(fn)) return undefined;
  if (fn.body.type !== 'BlockStatement') return unwrap(fn.body);
  const statements = fn.body.body;
  if (statements.length !== 1) return undefined;
  const [statement] = statements;
  return statement.type === 'ReturnStatement'
    ? unwrap(statement.argument)
    : undefined;
}

/** `yield* x.member()` → `{ object: x, member }`, else undefined. */
function yieldedMemberRead(node) {
  const expression = unwrap(node);
  if (expression?.type !== 'YieldExpression' || !expression.delegate) {
    return undefined;
  }
  const call = unwrap(expression.argument);
  if (call?.type !== 'CallExpression' || call.arguments.length > 0) {
    return undefined;
  }
  const callee = unwrap(call.callee);
  if (callee?.type !== 'MemberExpression' || callee.computed) return undefined;
  return { object: callee.object, member: propertyName(callee.property) };
}

module.exports = {
  CORE_PACKAGE,
  RESOURCE_PRIMITIVES,
  bridgedReader,
  calleeName,
  collectResourceBindings,
  createCoreImportTracker,
  findProperty,
  isFunction,
  propertyName,
  returnedExpression,
  unwrap,
  walk,
  yieldedMemberRead,
};
