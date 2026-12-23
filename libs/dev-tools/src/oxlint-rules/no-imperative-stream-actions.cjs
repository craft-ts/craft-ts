const CORE_PACKAGE = '@craft-ts/core';
const STREAM_PACKAGE = '@craft-ts/stream';

const INSERTION_METHODS = {
  state: new Set(['set', 'update', 'reset', 'restore', 'unset']),
  query: new Set(['call', 'reload']),
  mutation: new Set(['mutate', 'reload']),
  asyncProcess: new Set(['method', 'reload']),
  queryParams: new Set(['set', 'update', 'reset']),
};

const STREAM_OPERATORS = new Set([
  'audit',
  'auditTime',
  'concatMap',
  'debounce',
  'delay',
  'delayWhen',
  'exhaustMap',
  'filter',
  'map',
  'mergeMap',
  'repeat',
  'retry',
  'sampleTime',
  'scan',
  'switchMap',
  'tap',
  'throttle',
  'timeout',
  'timestamp',
  'timeInterval',
]);

module.exports = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow imperative source emissions and Craft insertion calls inside stream operator callbacks.',
    },
    schema: [],
    messages: {
      emit: 'Do not emit into a source$ from a stream callback. Map the timed value into an event and merge it into the shared event stream.',
      insertion:
        'Do not call {{primitive}}.{{method}}() from a stream callback. Handle the transition in the owning primitive insertion; use a suitable event source or asyncProcess for timed work.',
    },
  },

  create(context) {
    const streamOperators = new Set();
    const streamNamespaces = new Set();
    const primitiveNames = new Map();
    const insertionRefs = new Map();
    const callbacks = [];

    return {
      ImportDeclaration(node) {
        if (node.source.value === STREAM_PACKAGE) {
          for (const specifier of node.specifiers) {
            if (specifier.type === 'ImportSpecifier') {
              const name = getName(specifier.imported);
              if (STREAM_OPERATORS.has(name)) {
                streamOperators.add(specifier.local.name);
              }
            } else if (specifier.type === 'ImportNamespaceSpecifier') {
              streamNamespaces.add(specifier.local.name);
            }
          }
        }

        if (node.source.value !== CORE_PACKAGE) return;
        for (const specifier of node.specifiers) {
          if (specifier.type !== 'ImportSpecifier') continue;
          const name = getName(specifier.imported);
          if (INSERTION_METHODS[name])
            primitiveNames.set(specifier.local.name, name);
        }
      },

      VariableDeclarator(node) {
        if (node.id.type !== 'Identifier') return;
        const primitive = findPrimitive(node.init, primitiveNames);
        if (primitive) insertionRefs.set(node.id.name, primitive);
      },

      CallExpression(node) {
        const operator = getStreamOperator(
          node.callee,
          streamOperators,
          streamNamespaces,
        );
        if (!operator) return;
        for (const argument of node.arguments) {
          if (isFunction(argument)) callbacks.push(argument);
        }
      },

      'Program:exit'() {
        for (const callback of callbacks) {
          walk(callback.body, (node) => {
            if (
              node.type !== 'CallExpression' ||
              node.callee.type !== 'MemberExpression'
            )
              return;
            const method = getName(node.callee.property);
            if (method === 'emit') {
              context.report({ node, messageId: 'emit' });
              return;
            }
            if (node.callee.object.type !== 'Identifier') return;
            const primitive = insertionRefs.get(node.callee.object.name);
            if (!primitive || !INSERTION_METHODS[primitive].has(method)) return;
            context.report({
              node,
              messageId: 'insertion',
              data: { primitive, method },
            });
          });
        }
      },
    };
  },
};

function findPrimitive(node, primitiveNames) {
  let primitive;
  walk(node, (child) => {
    if (
      !primitive &&
      child.type === 'CallExpression' &&
      child.callee.type === 'Identifier'
    ) {
      primitive = primitiveNames.get(child.callee.name);
    }
  });
  return primitive;
}

function getStreamOperator(callee, operators, namespaces) {
  if (callee.type === 'Identifier' && operators.has(callee.name))
    return callee.name;
  if (
    callee.type === 'MemberExpression' &&
    !callee.computed &&
    callee.object.type === 'Identifier' &&
    namespaces.has(callee.object.name)
  ) {
    const name = getName(callee.property);
    return STREAM_OPERATORS.has(name) ? name : undefined;
  }
  return undefined;
}

function getName(node) {
  return node?.type === 'Identifier' ? node.name : String(node?.value ?? '');
}

function isFunction(node) {
  return (
    node?.type === 'ArrowFunctionExpression' ||
    node?.type === 'FunctionExpression'
  );
}

function walk(root, visit) {
  if (!root || typeof root !== 'object') return;
  if (Array.isArray(root)) {
    for (const child of root) walk(child, visit);
    return;
  }
  if (typeof root.type === 'string') visit(root);
  for (const [key, value] of Object.entries(root)) {
    if (key === 'parent' || key === 'loc' || key === 'range') continue;
    if (Array.isArray(value)) {
      for (const child of value)
        if (child && typeof child === 'object') walk(child, visit);
    } else if (
      value &&
      typeof value === 'object' &&
      typeof value.type === 'string'
    ) {
      walk(value, visit);
    }
  }
}
